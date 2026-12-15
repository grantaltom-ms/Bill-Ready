"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getStore } from "@/lib/db";
import { requireContractor, requireUser } from "@/lib/auth";
import { createConnectOnboardingLink, createInvoiceCheckout, appUrl } from "@/lib/stripe";
import { sendInvoiceEmail } from "@/lib/email";
import { supabaseServer } from "@/lib/supabase/server";
import { isTestMode } from "@/lib/db";
import { requestOrigin } from "@/lib/origin";
import { friendlyAuthError } from "@/lib/auth-messages";
import { answerWorkCity, checkReadyToFinalize } from "@/lib/tax/job-city";
import { pct } from "@/lib/tax/wa-rates";
import { getLocale, getT, setLocaleCookie } from "@/i18n/server";
import type { Messages } from "@/i18n/messages/en";
import { readReceiptFile, READABLE_RECEIPT_TYPES, type ReceiptReading } from "@/lib/receipts/reader";

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string };

const str = (max = 500) => z.string().trim().max(max);
const optStr = (max = 500) => str(max).transform((s) => (s === "" ? null : s)).nullable().optional();

// ---------- auth

export async function sendMagicLink(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const t = await getT();
  const email = z.string().email().safeParse(String(form.get("email") ?? "").trim());
  if (!email.success) return { ok: false, error: t.errors.validEmail };
  if (isTestMode) {
    // Like the real sign-in link (auth/callback): show the app in the language this contractor saved.
    const store = getStore();
    const user = await store.currentUser();
    const contractor = user ? await store.contractorForUser(user.id) : null;
    if (contractor) await setLocaleCookie(contractor.locale);
    revalidatePath("/", "layout");
    redirect("/dashboard");
  }
  const sb = await supabaseServer();
  const { error } = await sb.auth.signInWithOtp({
    email: email.data,
    options: { emailRedirectTo: `${await requestOrigin()}/auth/callback` },
  });
  if (error) return { ok: false, error: friendlyAuthError(error.message, t) };
  return { ok: true, message: t.errors.checkEmail };
}

export async function signOut() {
  if (!isTestMode) {
    const sb = await supabaseServer();
    await sb.auth.signOut();
  }
  redirect("/login");
}

// ---------- contractor

const contractorSchema = (t: Messages) => z.object({
  business_name: str(120).min(1, t.errors.businessNameRequired),
  email: optStr(200),
  phone: optStr(40),
  address: optStr(400),
});

export async function createContractorAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const t = await getT();
  const parsed = contractorSchema(t).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const store = getStore();
  const existing = await store.contractorForUser(user.id);
  if (!existing) await store.createContractor(user.id, { ...parsed.data, locale: await getLocale() });
  revalidatePath("/", "layout"); // the app layout's "no business yet → onboarding" decision is now stale
  redirect("/dashboard");
}

export async function updateSettingsAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const { contractor } = await requireContractor();
  const t = await getT();
  const parsed = contractorSchema(t)
    .extend({ default_tax_rate: z.coerce.number().min(0).max(100) })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { default_tax_rate, ...rest } = parsed.data;
  await getStore().updateContractor(contractor.id, { ...rest, default_tax_rate: default_tax_rate / 100 });
  revalidatePath("/settings");
  return { ok: true, message: t.errors.saved };
}

export async function startStripeOnboarding(): Promise<ActionResult | void> {
  const { contractor } = await requireContractor();
  let url: string;
  try {
    const link = await createConnectOnboardingLink(contractor);
    if (link.accountId !== contractor.stripe_account_id) {
      await getStore().updateContractor(contractor.id, { stripe_account_id: link.accountId });
    }
    url = link.url;
  } catch (err) {
    console.error("Stripe onboarding failed", err);
    return { ok: false, error: (await getT()).errors.stripeCouldNotStart };
  }
  redirect(url);
}

// ---------- customers

const customerSchema = (t: Messages) => z.object({
  display_name: str(120).min(1, t.errors.nameRequired),
  company: optStr(120),
  email: optStr(200),
  phone: optStr(40),
  billing_address: optStr(400),
  service_address: optStr(400),
  qbo_display_name: optStr(120),
  notes: optStr(2000),
});

export async function saveCustomerAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const { contractor } = await requireContractor();
  const parsed = customerSchema(await getT()).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const id = String(form.get("id") ?? "");
  const store = getStore();
  const c = id
    ? await store.updateCustomer(contractor.id, id, parsed.data)
    : await store.createCustomer(contractor.id, parsed.data);
  revalidatePath("/customers");
  const next = String(form.get("next") ?? "");
  redirect(next ? `${next}?customer=${c.id}` : `/customers/${c.id}`);
}

// ---------- invoices

const lineSchema = (t: Messages) => z.object({
  description: str(500).min(1, t.errors.lineNeedsDescription),
  quantity: z.coerce.number().positive(t.errors.quantityPositive),
  rate: z.coerce.number().min(0),
  taxable: z.boolean(),
  expense_id: z.string().uuid().nullable(),
});

const invoiceSchema = (t: Messages) => z.object({
  customer_id: z.string().min(1, t.errors.pickCustomer),
  project_id: z.string().uuid().nullable(),
  issue_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, t.errors.invoiceDateRequired),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, t.errors.dueDateRequired),
  tax_rate: z.coerce.number().min(0).max(100),
  notes: optStr(2000),
  lines: z.array(lineSchema(t)).min(1, t.errors.addLine),
});

function parseLines(form: FormData) {
  const descs = form.getAll("line_description").map(String);
  const qtys = form.getAll("line_quantity").map(String);
  const rates = form.getAll("line_rate").map(String);
  const taxIdx = new Set(form.getAll("line_taxable").map(String));
  const expenseIds = form.getAll("line_expense_id").map(String);
  return descs
    .map((description, i) => ({
      description,
      quantity: qtys[i],
      rate: rates[i],
      taxable: taxIdx.has(String(i)),
      expense_id: expenseIds[i] ? expenseIds[i] : null,
    }))
    .filter((l) => l.description.trim() !== "" || l.rate.trim() !== "");
}

export async function saveInvoiceAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const { contractor } = await requireContractor();
  const t = await getT();
  const parsed = invoiceSchema(t).safeParse({
    customer_id: form.get("customer_id"),
    project_id: String(form.get("project_id") ?? "") || null,
    issue_date: form.get("issue_date"),
    due_date: form.get("due_date"),
    tax_rate: form.get("tax_rate"),
    notes: form.get("notes"),
    lines: parseLines(form),
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const input = { ...parsed.data, tax_rate: parsed.data.tax_rate / 100 };
  const id = String(form.get("id") ?? "");
  const store = getStore();

  if (input.project_id) {
    const project = await store.getProject(contractor.id, input.project_id);
    if (!project) return { ok: false, error: t.errors.projectNotFound };
    if (project.customer_id !== input.customer_id) return { ok: false, error: t.errors.projectOtherCustomer };
  }
  const problem = await checkExpenseLines(contractor.id, id || null, input.lines, t);
  if (problem) return { ok: false, error: problem };

  // A rate looked up for the job's city that the contractor then changes by hand is theirs now.
  const before = id ? await store.getInvoice(contractor.id, id) : null;
  if (before?.tax_rate_source === "wa_dor" && Math.abs(before.tax_rate - input.tax_rate) > 1e-7) {
    await store.markTaxRateManual(contractor.id, id);
  }

  let inv;
  try {
    inv = id ? await store.updateInvoice(contractor.id, id, input) : await store.createInvoice(contractor.id, input);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("already billed")) return { ok: false, error: t.errors.lineAlreadyBilled(/#(\S+)/.exec(msg)?.[1] ?? "") };
    throw err;
  }
  revalidatePath("/invoices");
  revalidatePath("/projects");
  if (inv.project_id) revalidatePath(`/projects/${inv.project_id}`);
  redirect(`/invoices/${inv.id}`);
}

/**
 * Before any lines are rewritten: every cost on the invoice must be this contractor's,
 * meant to be billed, used once, and not already on another live invoice.
 */
async function checkExpenseLines(
  contractorId: string,
  invoiceId: string | null,
  lines: { expense_id: string | null }[],
  t: Messages,
): Promise<string | null> {
  const ids = lines.map((l) => l.expense_id).filter((x): x is string => !!x);
  if (ids.length === 0) return null;
  if (new Set(ids).size !== ids.length) return t.errors.sameCostTwice;
  const store = getStore();
  const expenses = await store.getExpenses(contractorId, ids);
  if (expenses.length !== ids.length) return t.errors.costGone;
  for (const e of expenses) {
    if (!e.billable) return t.errors.costNotBilled(e.description);
    if (e.invoice_id && e.invoice_id !== invoiceId) {
      const other = await store.getInvoice(contractorId, e.invoice_id);
      if (other && other.status !== "void") return t.errors.costBilledElsewhere(e.description, other.invoice_number);
    }
  }
  return null;
}

export async function sendInvoiceAction(invoiceId: string): Promise<ActionResult> {
  const { contractor } = await requireContractor();
  const t = await getT();
  const store = getStore();
  const inv = await store.getInvoice(contractor.id, invoiceId);
  if (!inv) return { ok: false, error: t.errors.invoiceNotFound };
  if (inv.status === "void") return { ok: false, error: t.errors.invoiceVoid };
  const notReady = await checkReadyToFinalize(contractor.id, inv, t);
  if (notReady) {
    revalidatePath(`/invoices/${invoiceId}`);
    return { ok: false, error: notReady };
  }
  if (!inv.customer.email) return { ok: false, error: t.errors.noCustomerEmail };
  const payUrl = `${appUrl()}/pay/${inv.public_token}`;
  const res = await sendInvoiceEmail({ ...inv, contractor }, payUrl);
  if (!res.ok) return res;
  if (inv.status === "draft") {
    await store.setInvoiceStatus(contractor.id, invoiceId, "sent", { sent_at: new Date().toISOString() });
  }
  await store.addInvoiceEvent(contractor.id, invoiceId, { kind: "sent", detail: inv.customer.email });
  revalidatePath(`/invoices/${invoiceId}`);
  revalidatePath("/invoices");
  return { ok: true, message: t.errors.sentTo(inv.customer.email) };
}

export async function markSentAction(invoiceId: string): Promise<ActionResult> {
  const { contractor } = await requireContractor();
  const t = await getT();
  const inv = await getStore().getInvoice(contractor.id, invoiceId);
  if (!inv) return { ok: false, error: t.errors.invoiceNotFound };
  const notReady = await checkReadyToFinalize(contractor.id, inv, t);
  if (notReady) {
    revalidatePath(`/invoices/${invoiceId}`);
    return { ok: false, error: notReady };
  }
  const wasDraft = inv.status === "draft";
  await getStore().setInvoiceStatus(contractor.id, invoiceId, "sent", { sent_at: new Date().toISOString() });
  if (wasDraft) await getStore().addInvoiceEvent(contractor.id, invoiceId, { kind: "sent" });
  revalidatePath(`/invoices/${invoiceId}`);
  revalidatePath("/invoices");
  return { ok: true };
}

export async function voidInvoiceAction(invoiceId: string): Promise<ActionResult> {
  const { contractor } = await requireContractor();
  const store = getStore();
  const inv = await store.getInvoice(contractor.id, invoiceId);
  await store.setInvoiceStatus(contractor.id, invoiceId, "void");
  revalidatePath(`/invoices/${invoiceId}`);
  revalidatePath("/invoices");
  if (inv?.project_id) revalidatePath(`/projects/${inv.project_id}`);
  return { ok: true };
}

// ---------- where the work was done (sets the invoice's sales tax)

export type WorkCityResult =
  | { ok: true; message: string }
  | { ok: false; error: string; options?: { label: string; rate: string }[]; askRate?: boolean };

const citySchema = (t: Messages) => z.object({
  invoice_id: z.string().min(1),
  city: str(80).min(1, t.errors.typeCity),
  manual_rate: z
    .string()
    .trim()
    .optional()
    .transform((s) => (s ? Number(s) : null))
    .refine((n) => n === null || (Number.isFinite(n) && n >= 0 && n <= 20), t.errors.rateRange),
});

/** The question before an invoice is finalized: what city was the work done in? */
export async function setWorkCityAction(_prev: WorkCityResult | null, form: FormData): Promise<WorkCityResult> {
  const { contractor } = await requireContractor();
  const t = await getT();
  const parsed = citySchema(t).safeParse({
    invoice_id: form.get("invoice_id"),
    city: form.get("city") ?? "",
    manual_rate: form.get("manual_rate") ?? undefined,
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { invoice_id, city, manual_rate } = parsed.data;
  const store = getStore();
  const inv = await store.getInvoice(contractor.id, invoice_id);
  if (!inv) return { ok: false, error: t.errors.invoiceNotFound };
  if (inv.status !== "draft") return { ok: false, error: t.errors.alreadyOut };

  if (manual_rate !== null) {
    await store.setInvoiceTaxLocation(contractor.id, inv.id, {
      work_city: city,
      tax_location_code: null,
      tax_rate_source: "manual",
      tax_rate: manual_rate / 100,
    });
    revalidatePath(`/invoices/${inv.id}`);
    return { ok: true, message: t.errors.savedManualRate(city, pct(manual_rate / 100)) };
  }

  const answer = await answerWorkCity(contractor.id, inv, city);
  switch (answer.kind) {
    case "saved":
      revalidatePath(`/invoices/${inv.id}`);
      revalidatePath("/invoices");
      return { ok: true, message: t.errors.savedCity(answer.location.label, pct(answer.location.rate)) };
    case "pick":
      return {
        ok: false,
        error: t.errors.pickTaxArea(city),
        options: answer.options.map((o) => ({ label: o.label, rate: pct(o.rate) })),
      };
    case "unknown":
      return {
        ok: false,
        error: t.errors.cityUnknown(city),
        options: answer.suggestions.map((o) => ({ label: o.label, rate: pct(o.rate) })),
        askRate: true,
      };
    case "unreachable":
      return {
        ok: false,
        error: t.errors.ratesUnreachable,
        askRate: true,
      };
  }
}

const paymentSchema = (t: Messages) => z.object({
  amount: z.coerce.number().positive(t.errors.amountPositive),
  method: z.enum(["card", "check", "cash", "ach", "other"]),
  received_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: optStr(500),
});

export async function recordPaymentAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const { contractor } = await requireContractor();
  const invoiceId = String(form.get("invoice_id") ?? "");
  const t = await getT();
  const parsed = paymentSchema(t).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  await getStore().addPayment(contractor.id, invoiceId, {
    amount: parsed.data.amount,
    method: parsed.data.method,
    received_at: new Date(parsed.data.received_at + "T12:00:00Z").toISOString(),
    note: parsed.data.note ?? null,
  });
  await getStore().addInvoiceEvent(contractor.id, invoiceId, {
    kind: "payment_received",
    amount: parsed.data.amount,
    detail: parsed.data.method,
  });
  revalidatePath(`/invoices/${invoiceId}`);
  revalidatePath("/invoices");
  return { ok: true, message: t.errors.paymentRecorded };
}

/** Public pay page → Stripe Checkout. Uses the invoice's public token, not a login. */
export async function startCheckoutAction(token: string) {
  const store = getStore();
  const inv = await store.getInvoiceByToken(token);
  if (!inv) redirect("/");
  // A draft the contractor hasn't said where the work was done for isn't finished yet.
  if (inv.status === "draft" && !inv.work_city) redirect(`/pay/${token}`);
  // A bank transfer is already on its way; a second one would pay twice.
  if (inv.bank_payment_status === "processing" && inv.status !== "paid") redirect(`/pay/${token}`);
  const { sessionId, url } = await createInvoiceCheckout(inv);
  await store.setInvoiceStatusAdmin(inv.id, inv.status === "draft" ? "sent" : inv.status, {
    stripe_checkout_session_id: sessionId,
    stripe_payment_url: url,
  });
  redirect(url);
}

// ---------- projects

const projectSchema = (t: Messages) => z.object({
  customer_id: z.string().uuid(t.errors.pickCustomer),
  name: str(120).min(1, t.errors.projectName),
  site_address: optStr(400),
  status: z.enum(["active", "done"]).default("active"),
  notes: optStr(2000),
});

export async function saveProjectAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const { contractor } = await requireContractor();
  const t = await getT();
  const parsed = projectSchema(t).safeParse({
    customer_id: form.get("customer_id"),
    name: form.get("name"),
    site_address: form.get("site_address"),
    status: form.get("status") || undefined,
    notes: form.get("notes"),
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const store = getStore();
  if (!(await store.getCustomer(contractor.id, parsed.data.customer_id))) return { ok: false, error: t.errors.pickCustomer };
  const id = String(form.get("id") ?? "");
  const p = id
    ? await store.updateProject(contractor.id, id, parsed.data)
    : await store.createProject(contractor.id, parsed.data);
  revalidatePath("/projects");
  revalidatePath(`/projects/${p.id}`);
  if (id) return { ok: true, message: t.errors.saved };
  redirect(`/projects/${p.id}`);
}

// ---------- expenses

const RECEIPT_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "application/pdf": "pdf",
};
const MAX_RECEIPT_BYTES = 4 * 1024 * 1024;

const expenseSchema = (t: Messages) =>
  z
    .object({
      expense_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, t.errors.pickPaidDate),
      vendor: optStr(120),
      description: str(500).min(1, t.errors.sayWhatFor),
      amount: z.coerce.number({ message: t.errors.enterPaid }).min(0, t.errors.amountNotNegative).max(10_000_000),
      pricing: z.enum(["cost", "markup", "none"]),
      markup_pct: z.coerce.number().min(0, t.errors.markupNotNegative).max(1000, t.errors.markupTooHigh),
      taxable: z.boolean(),
    })
    .refine((v) => v.pricing !== "markup" || v.markup_pct > 0, { message: t.errors.enterMarkup, path: ["markup_pct"] });

export async function saveExpenseAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const { contractor } = await requireContractor();
  const t = await getT();
  const parsed = expenseSchema(t).safeParse({
    expense_date: form.get("expense_date"),
    vendor: form.get("vendor"),
    description: form.get("description"),
    amount: String(form.get("amount") ?? "").replace(/[$,\s]/g, "") || undefined,
    pricing: form.get("pricing") ?? "cost",
    markup_pct: form.get("markup_pct") || 0,
    taxable: form.get("taxable") === "on",
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { pricing, ...v } = parsed.data;
  const input = {
    ...v,
    billable: pricing !== "none",
    markup_pct: pricing === "markup" ? v.markup_pct : 0,
    taxable: pricing === "none" ? false : v.taxable,
  };

  const receipt = form.get("receipt");
  const file = receipt instanceof File && receipt.size > 0 ? receipt : null;
  if (file && !RECEIPT_TYPES[file.type]) return { ok: false, error: t.errors.receiptTypesHeic };
  if (file && file.size > MAX_RECEIPT_BYTES) return { ok: false, error: t.errors.receiptTooBig };

  const store = getStore();
  const id = String(form.get("id") ?? "");
  const projectId = String(form.get("project_id") ?? "");
  const project = await store.getProject(contractor.id, projectId);
  if (!project) return { ok: false, error: t.errors.projectNotFound };

  let expenseId = id;
  if (id) {
    const [existing] = await store.getExpenses(contractor.id, [id]);
    if (!existing) return { ok: false, error: t.errors.costNotFound };
    if (existing.invoice_id && (existing.amount !== input.amount || existing.markup_pct !== input.markup_pct || existing.taxable !== input.taxable || !input.billable)) {
      return { ok: false, error: t.errors.costOnInvoicePrice };
    }
    await store.updateExpense(contractor.id, id, input);
  } else {
    expenseId = (await store.createExpense(contractor.id, project.id, { ...input, source: "manual" })).id;
  }
  if (file) {
    await store.saveReceipt(contractor.id, expenseId, {
      bytes: new Uint8Array(await file.arrayBuffer()),
      contentType: file.type,
      ext: RECEIPT_TYPES[file.type],
    });
  }
  revalidatePath(`/projects/${project.id}`);
  revalidatePath("/projects");
  if (id) redirect(`/projects/${project.id}`);
  return { ok: true, message: t.errors.costAdded };
}

export async function deleteExpenseAction(expenseId: string): Promise<ActionResult> {
  const { contractor } = await requireContractor();
  const t = await getT();
  const store = getStore();
  const [e] = await store.getExpenses(contractor.id, [expenseId]);
  if (!e) return { ok: false, error: t.errors.costNotFound };
  if (e.invoice_id) {
    const inv = await store.getInvoice(contractor.id, e.invoice_id);
    return { ok: false, error: t.errors.costOnInvoiceDelete(String(inv?.invoice_number ?? "")) };
  }
  await store.deleteExpense(contractor.id, expenseId);
  revalidatePath(`/projects/${e.project_id}`);
  revalidatePath("/projects");
  return { ok: true, message: t.errors.costDeleted };
}

// ---------- receipt scanning

/** The receipt from a scan form, checked for type and size. */
function receiptFrom(form: FormData, t: Messages): { file: File } | { error: string } {
  const f = form.get("receipt");
  if (!(f instanceof File) || f.size === 0) return { error: t.errors.pickReceipt };
  if (!(READABLE_RECEIPT_TYPES as readonly string[]).includes(f.type) || !RECEIPT_TYPES[f.type]) {
    return { error: t.errors.receiptTypes };
  }
  if (f.size > MAX_RECEIPT_BYTES) return { error: t.errors.receiptTooBig };
  return { file: f };
}

export type ReceiptReadResult = { ok: true; reading: ReceiptReading } | { ok: false; error: string };

/** Step 1: read the items off a receipt. Nothing is saved yet. */
export async function readReceiptAction(form: FormData): Promise<ReceiptReadResult> {
  const { contractor } = await requireContractor();
  const t = await getT();
  const projectId = String(form.get("project_id") ?? "");
  if (!(await getStore().getProject(contractor.id, projectId))) return { ok: false, error: t.errors.projectNotFound };
  const got = receiptFrom(form, t);
  if ("error" in got) return { ok: false, error: got.error };
  try {
    const reading = await readReceiptFile({ bytes: new Uint8Array(await got.file.arrayBuffer()), contentType: got.file.type });
    return { ok: true, reading };
  } catch (err) {
    console.error("receipt read failed", err);
    return { ok: false, error: t.errors.receiptUnreadable };
  }
}

const receiptItemsSchema = (t: Messages) => z.object({
  expense_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, t.errors.pickPaidDate),
  vendor: optStr(120),
  pricing: z.enum(["cost", "markup", "none"]),
  markup_pct: z.coerce.number().min(0, t.errors.markupNotNegative).max(1000, t.errors.markupTooHigh),
  taxable: z.boolean(),
  items: z
    .array(
      z.object({
        description: str(500).min(1, t.errors.itemNeedsName),
        amount: z.coerce.number({ message: t.errors.itemNeedsAmount }).min(0, t.errors.amountsNotNegative).max(10_000_000),
      }),
    )
    .min(1, t.errors.tickOneItem)
    .max(100, t.errors.tooManyItems),
});

/** Step 2: add the items the contractor kept as costs on the job, all sharing the receipt. */
export async function addReceiptItemsAction(form: FormData): Promise<ActionResult> {
  const { contractor } = await requireContractor();
  const t = await getT();
  let items: unknown;
  try {
    items = JSON.parse(String(form.get("items") ?? "[]"));
  } catch {
    return { ok: false, error: t.errors.itemListBroken };
  }
  const parsed = receiptItemsSchema(t)
    .refine((v) => v.pricing !== "markup" || v.markup_pct > 0, { message: t.errors.enterMarkup, path: ["markup_pct"] })
    .safeParse({
      expense_date: form.get("expense_date"),
      vendor: form.get("vendor"),
      pricing: form.get("pricing") ?? "cost",
      markup_pct: form.get("markup_pct") || 0,
      taxable: form.get("taxable") === "on",
      items,
    });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const got = receiptFrom(form, t);
  if ("error" in got) return { ok: false, error: got.error };

  const store = getStore();
  const project = await store.getProject(contractor.id, String(form.get("project_id") ?? ""));
  if (!project) return { ok: false, error: t.errors.projectNotFound };

  const v = parsed.data;
  const billable = v.pricing !== "none";
  await store.addReceiptCosts(
    contractor.id,
    project.id,
    v.items.map((i) => ({
      expense_date: v.expense_date,
      vendor: v.vendor ?? null,
      description: i.description,
      amount: i.amount,
      billable,
      markup_pct: v.pricing === "markup" ? v.markup_pct : 0,
      taxable: billable && v.taxable,
      source: "receipt_scan" as const,
    })),
    { bytes: new Uint8Array(await got.file.arrayBuffer()), contentType: got.file.type, ext: RECEIPT_TYPES[got.file.type] },
  );
  revalidatePath(`/projects/${project.id}`);
  revalidatePath("/projects");
  return { ok: true, message: t.errors.addedFromReceipt(v.items.length) };
}

/** Project page → invoice form, with the chosen costs already turned into lines. */
export async function billExpensesAction(form: FormData) {
  const { contractor } = await requireContractor();
  const projectId = String(form.get("project_id") ?? "");
  const ids = form.getAll("expense_id").map(String).filter(Boolean);
  const target = String(form.get("target") ?? "new");
  if (ids.length === 0) redirect(`/projects/${projectId}?pick=none`);
  const qs = `expenses=${ids.join(",")}`;
  if (target !== "new") {
    const inv = await getStore().getInvoice(contractor.id, target);
    if (inv && inv.status === "draft") redirect(`/invoices/${inv.id}/edit?${qs}`);
  }
  redirect(`/invoices/new?project=${projectId}&${qs}`);
}
