import { toLocale } from "@/i18n/config";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Store } from "./store";
import type {
  Contractor,
  Customer,
  Expense,
  NewExpense,
  Project,
  ProjectWithCustomer,
  Invoice,
  InvoiceLine,
  InvoiceWithDetails,
  InvoiceEvent,
  NewInvoice,
  Payment,
} from "@/lib/types";
import { supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { round2 } from "@/lib/money";
import { projectTotals } from "@/lib/expenses";
import { fromSupabasePhone } from "@/lib/phone-auth/phone";

const RECEIPTS_BUCKET = "br-receipts";

// Postgres returns numeric columns as strings; normalize to numbers once, here.
const NUM_INVOICE = ["subtotal", "tax_rate", "tax_amount", "total", "amount_paid"] as const;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

function invoiceRow(r: Record<string, unknown>): Invoice {
  const out = { ...r } as Record<string, unknown>;
  for (const k of NUM_INVOICE) out[k] = num(r[k]);
  out.bank_payment_amount = r.bank_payment_amount === null || r.bank_payment_amount === undefined ? null : Number(r.bank_payment_amount);
  out.bank_payment_status = r.bank_payment_status ?? null;
  out.bank_payment_updated_at = r.bank_payment_updated_at ?? null;
  out.bank_payment_note = r.bank_payment_note ?? null;
  out.reminders_paused = Boolean(r.reminders_paused);
  out.first_viewed_at = r.first_viewed_at ?? null;
  out.last_viewed_at = r.last_viewed_at ?? null;
  return out as unknown as Invoice;
}
function lineRow(r: Record<string, unknown>): InvoiceLine {
  return { ...r, quantity: num(r.quantity), rate: num(r.rate), amount: num(r.amount) } as InvoiceLine;
}
function paymentRow(r: Record<string, unknown>): Payment {
  return { ...r, amount: num(r.amount) } as Payment;
}
function expenseRow(r: Record<string, unknown>): Expense {
  return { ...r, amount: num(r.amount), markup_pct: num(r.markup_pct) } as Expense;
}
function projectRow(r: Record<string, unknown>): ProjectWithCustomer {
  const { customer, ...rest } = r as Record<string, unknown> & { customer: Customer };
  return { ...(rest as unknown as Project), customer };
}
function expenseFields(input: NewExpense) {
  return {
    expense_date: input.expense_date,
    vendor: input.vendor ?? null,
    description: input.description,
    amount: round2(input.amount),
    billable: input.billable,
    markup_pct: input.markup_pct,
    taxable: input.taxable,
  };
}

/** One scanned receipt can back several costs; only remove the file when none point at it. */
async function dropReceiptIfUnused(sb: Awaited<ReturnType<typeof supabaseServer>>, contractorId: string, path: string | null) {
  if (!path) return;
  const { data, error } = await sb.from("br_expenses").select("id").eq("contractor_id", contractorId).eq("receipt_path", path).limit(1);
  // If the check fails, keep the file: a stray file costs little, a missing receipt can't be recovered.
  if (error || !data) return;
  if (data.length === 0) await sb.storage.from(RECEIPTS_BUCKET).remove([path]);
}

function contractorRow(r: Record<string, unknown>): Contractor {
  return {
    ...r,
    default_tax_rate: num(r.default_tax_rate),
    locale: toLocale(r.locale),
    reminders_enabled: Boolean(r.reminders_enabled),
    reminder_days: Array.isArray(r.reminder_days) ? (r.reminder_days as unknown[]).map(Number) : [0, 3, 7, 14],
    alert_emails: r.alert_emails === undefined || r.alert_emails === null ? true : Boolean(r.alert_emails),
  } as Contractor;
}
function eventRow(r: Record<string, unknown>): InvoiceEvent {
  return { ...r, amount: r.amount === null || r.amount === undefined ? null : Number(r.amount) } as InvoiceEvent;
}

function fail(msg: string, err: { message: string } | null): never {
  throw new Error(`${msg}: ${err?.message ?? "unknown error"}`);
}

async function loadDetails(
  sb: SupabaseClient,
  inv: Invoice,
): Promise<InvoiceWithDetails> {
  const [{ data: customer }, { data: lines }, { data: payments }] = await Promise.all([
    sb.from("br_customers").select("*").eq("id", inv.customer_id).single(),
    sb.from("br_invoice_lines").select("*").eq("invoice_id", inv.id).order("position"),
    sb.from("br_payments").select("*").eq("invoice_id", inv.id).order("received_at"),
  ]);
  return {
    ...inv,
    customer: customer as Customer,
    lines: (lines ?? []).map(lineRow),
    payments: (payments ?? []).map(paymentRow),
  };
}

/** Replaces the invoice's lines all at once: if any line is refused, the old lines stay. */
async function writeLines(sb: SupabaseClient, inv: Pick<Invoice, "id">, input: NewInvoice) {
  const rows = input.lines.map((l, i) => ({
    position: i,
    description: l.description,
    quantity: l.quantity,
    rate: l.rate,
    amount: round2(l.quantity * l.rate),
    taxable: l.taxable,
    expense_id: l.expense_id ?? null,
  }));
  const { error } = await sb.rpc("br_replace_invoice_lines", { p_invoice: inv.id, p_lines: rows });
  if (error) fail("Could not save invoice lines", error);
}

async function refetchInvoice(sb: SupabaseClient, id: string): Promise<InvoiceWithDetails> {
  const { data, error } = await sb.from("br_invoices").select("*").eq("id", id).single();
  if (error) fail("Could not load invoice", error);
  return loadDetails(sb, invoiceRow(data));
}

export const supabaseStore: Store = {
  async currentUser() {
    const sb = await supabaseServer();
    const { data } = await sb.auth.getUser();
    return data.user
      ? { id: data.user.id, email: data.user.email || null, phone: fromSupabasePhone(data.user.phone) }
      : null;
  },

  async contractorForUser(userId) {
    const sb = await supabaseServer();
    const { data } = await sb
      .from("br_contractor_members")
      .select("contractor_id, br_contractors(*)")
      .eq("user_id", userId)
      .limit(1)
      .maybeSingle();
    const c = (data as { br_contractors?: Record<string, unknown> } | null)?.br_contractors;
    return c ? contractorRow(c) : null;
  },

  async createContractor(userId, input) {
    const sb = await supabaseServer();
    const { data, error } = await sb
      .from("br_contractors")
      .insert({ owner_user_id: userId, ...input })
      .select("*")
      .single();
    if (error) fail("Could not create business", error);
    return contractorRow(data);
  },

  async updateContractor(id, patch) {
    const sb = await supabaseServer();
    const { data, error } = await sb.from("br_contractors").update(patch).eq("id", id).select("*").single();
    if (error) fail("Could not update business", error);
    return contractorRow(data);
  },

  async listCustomers(contractorId) {
    const sb = await supabaseServer();
    const { data, error } = await sb
      .from("br_customers")
      .select("*")
      .eq("contractor_id", contractorId)
      .order("display_name");
    if (error) fail("Could not list customers", error);
    return data as Customer[];
  },

  async getCustomer(contractorId, id) {
    const sb = await supabaseServer();
    const { data } = await sb
      .from("br_customers")
      .select("*")
      .eq("contractor_id", contractorId)
      .eq("id", id)
      .maybeSingle();
    return (data as Customer) ?? null;
  },

  async createCustomer(contractorId, input) {
    const sb = await supabaseServer();
    const { data, error } = await sb
      .from("br_customers")
      .insert({ contractor_id: contractorId, ...input })
      .select("*")
      .single();
    if (error) fail("Could not create customer", error);
    return data as Customer;
  },

  async updateCustomer(contractorId, id, input) {
    const sb = await supabaseServer();
    const { data, error } = await sb
      .from("br_customers")
      .update(input)
      .eq("contractor_id", contractorId)
      .eq("id", id)
      .select("*")
      .single();
    if (error) fail("Could not update customer", error);
    return data as Customer;
  },

  async listInvoices(contractorId) {
    const sb = await supabaseServer();
    const { data, error } = await sb
      .from("br_invoices")
      .select("*, customer:br_customers(*)")
      .eq("contractor_id", contractorId)
      .order("invoice_number", { ascending: false });
    if (error) fail("Could not list invoices", error);
    return (data ?? []).map((r) => {
      const { customer, ...rest } = r as Record<string, unknown> & { customer: Customer };
      return { ...invoiceRow(rest), customer };
    });
  },

  async getInvoice(contractorId, id) {
    const sb = await supabaseServer();
    const { data } = await sb
      .from("br_invoices")
      .select("*")
      .eq("contractor_id", contractorId)
      .eq("id", id)
      .maybeSingle();
    if (!data) return null;
    return loadDetails(sb, invoiceRow(data));
  },

  async createInvoice(contractorId, input) {
    const sb = await supabaseServer();
    const { data: n, error: nErr } = await sb.rpc("br_next_invoice_number", { c: contractorId });
    if (nErr) fail("Could not assign invoice number", nErr);
    const { data, error } = await sb
      .from("br_invoices")
      .insert({
        contractor_id: contractorId,
        customer_id: input.customer_id,
        project_id: input.project_id ?? null,
        invoice_number: n,
        issue_date: input.issue_date,
        due_date: input.due_date,
        tax_rate: input.tax_rate,
        notes: input.notes ?? null,
      })
      .select("*")
      .single();
    if (error) fail("Could not create invoice", error);
    const inv = invoiceRow(data);
    try {
      await writeLines(sb, inv, input);
    } catch (err) {
      // A brand-new draft whose lines were refused shouldn't linger as an empty invoice.
      await sb.from("br_invoices").delete().eq("contractor_id", contractorId).eq("id", inv.id);
      throw err;
    }
    return refetchInvoice(sb, inv.id);
  },

  async updateInvoice(contractorId, id, input) {
    const sb = await supabaseServer();
    // Lines first: if they're refused, nothing about the invoice has changed yet.
    const { data: existing, error: findErr } = await sb
      .from("br_invoices")
      .select("id")
      .eq("contractor_id", contractorId)
      .eq("id", id)
      .single();
    if (findErr) fail("Could not load invoice", findErr);
    await writeLines(sb, existing as { id: string }, input);
    const { data, error } = await sb
      .from("br_invoices")
      .update({
        customer_id: input.customer_id,
        project_id: input.project_id ?? null,
        issue_date: input.issue_date,
        due_date: input.due_date,
        tax_rate: input.tax_rate,
        notes: input.notes ?? null,
      })
      .eq("contractor_id", contractorId)
      .eq("id", id)
      .select("*")
      .single();
    if (error) fail("Could not update invoice", error);
    const inv = invoiceRow(data);
    // Lines trigger recalculates totals, but a tax-rate-only change needs a nudge.
    await sb.rpc("br_recalc_invoice", { inv: inv.id });
    return refetchInvoice(sb, inv.id);
  },

  async setInvoiceTaxLocation(contractorId, id, input) {
    const sb = await supabaseServer();
    const { error } = await sb
      .from("br_invoices")
      .update({
        work_city: input.work_city,
        tax_location_code: input.tax_location_code,
        tax_rate_source: input.tax_rate_source,
        tax_rate: input.tax_rate,
      })
      .eq("contractor_id", contractorId)
      .eq("id", id);
    if (error) fail("Could not save where the work was done", error);
    await sb.rpc("br_recalc_invoice", { inv: id });
    return refetchInvoice(sb, id);
  },

  async markTaxRateManual(contractorId, id) {
    const sb = await supabaseServer();
    const { error } = await sb
      .from("br_invoices")
      .update({ tax_rate_source: "manual" })
      .eq("contractor_id", contractorId)
      .eq("id", id)
      .not("work_city", "is", null);
    if (error) fail("Could not update the tax rate", error);
  },

  async setRemindersPaused(contractorId, id, paused) {
    const sb = await supabaseServer();
    const { error } = await sb
      .from("br_invoices")
      .update({ reminders_paused: paused })
      .eq("id", id)
      .eq("contractor_id", contractorId);
    if (error) fail("Could not update reminders", error);
  },

  async listInvoiceEvents(contractorId, invoiceId) {
    const sb = await supabaseServer();
    const { data, error } = await sb
      .from("br_invoice_events")
      .select("*")
      .eq("contractor_id", contractorId)
      .eq("invoice_id", invoiceId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) fail("Could not load invoice activity", error);
    return (data ?? []).map(eventRow);
  },

  async addInvoiceEvent(contractorId, invoiceId, input) {
    const sb = await supabaseServer();
    const { data, error } = await sb
      .from("br_invoice_events")
      .insert({ contractor_id: contractorId, invoice_id: invoiceId, ...input })
      .select("*")
      .single();
    if (error) fail("Could not save invoice activity", error);
    return eventRow(data);
  },

  async setInvoiceStatus(contractorId, id, status, extra) {
    const sb = await supabaseServer();
    const { error } = await sb
      .from("br_invoices")
      .update({ status, ...(extra ?? {}) })
      .eq("contractor_id", contractorId)
      .eq("id", id);
    if (error) fail("Could not update invoice status", error);
  },

  async addPayment(contractorId, invoiceId, input) {
    const sb = await supabaseServer();
    const { data, error } = await sb
      .from("br_payments")
      .insert({ contractor_id: contractorId, invoice_id: invoiceId, ...input })
      .select("*")
      .single();
    if (error) fail("Could not record payment", error);
    return paymentRow(data);
  },

  // ---- projects and expenses

  async listProjects(contractorId) {
    const sb = await supabaseServer();
    const [{ data, error }, { data: costs, error: cErr }] = await Promise.all([
      sb.from("br_projects").select("*, customer:br_customers(*)").eq("contractor_id", contractorId).order("created_at", { ascending: false }),
      sb.from("br_expenses").select("project_id, amount, billable, markup_pct, invoice_id").eq("contractor_id", contractorId),
    ]);
    if (error) fail("Could not list projects", error);
    if (cErr) fail("Could not total project costs", cErr);
    const byProject = new Map<string, Expense[]>();
    for (const r of costs ?? []) {
      const e = expenseRow(r);
      byProject.set(e.project_id, [...(byProject.get(e.project_id) ?? []), e]);
    }
    return (data ?? [])
      .map((r) => {
        const p = projectRow(r);
        const t = projectTotals(byProject.get(p.id) ?? []);
        return { ...p, cost_total: t.cost, unbilled_count: t.unbilledCount, unbilled_charge: t.unbilledCharge };
      })
      .sort((a, b) => (a.status === b.status ? 0 : a.status === "active" ? -1 : 1));
  },

  async getProject(contractorId, id) {
    const sb = await supabaseServer();
    const { data } = await sb
      .from("br_projects")
      .select("*, customer:br_customers(*)")
      .eq("contractor_id", contractorId)
      .eq("id", id)
      .maybeSingle();
    return data ? projectRow(data) : null;
  },

  async createProject(contractorId, input) {
    const sb = await supabaseServer();
    const { data, error } = await sb
      .from("br_projects")
      .insert({ contractor_id: contractorId, ...input })
      .select("*, customer:br_customers(*)")
      .single();
    if (error) fail("Could not create project", error);
    return projectRow(data);
  },

  async updateProject(contractorId, id, input) {
    const sb = await supabaseServer();
    const { data, error } = await sb
      .from("br_projects")
      .update({ ...input, updated_at: new Date().toISOString() })
      .eq("contractor_id", contractorId)
      .eq("id", id)
      .select("*, customer:br_customers(*)")
      .single();
    if (error) fail("Could not update project", error);
    return projectRow(data);
  },

  async listExpenses(contractorId, projectId) {
    const sb = await supabaseServer();
    const { data, error } = await sb
      .from("br_expenses")
      .select("*")
      .eq("contractor_id", contractorId)
      .eq("project_id", projectId)
      .order("expense_date", { ascending: false })
      .order("created_at", { ascending: false });
    if (error) fail("Could not list expenses", error);
    return (data ?? []).map(expenseRow);
  },

  async getExpenses(contractorId, ids) {
    if (ids.length === 0) return [];
    const sb = await supabaseServer();
    const { data, error } = await sb.from("br_expenses").select("*").eq("contractor_id", contractorId).in("id", ids);
    if (error) fail("Could not load expenses", error);
    return (data ?? []).map(expenseRow);
  },

  async createExpense(contractorId, projectId, input) {
    const sb = await supabaseServer();
    const { data, error } = await sb
      .from("br_expenses")
      .insert({
        contractor_id: contractorId,
        project_id: projectId,
        ...expenseFields(input),
        source: input.source ?? "manual",
        source_ref: input.source_ref ?? null,
      })
      .select("*")
      .single();
    if (error && error.code === "23505") throw new Error("That transaction is already on a project");
    if (error) fail("Could not save expense", error);
    return expenseRow(data);
  },

  async updateExpense(contractorId, id, input) {
    const sb = await supabaseServer();
    const { data, error } = await sb
      .from("br_expenses")
      .update({ ...expenseFields(input), updated_at: new Date().toISOString() })
      .eq("contractor_id", contractorId)
      .eq("id", id)
      .select("*")
      .single();
    if (error) fail("Could not update expense", error);
    return expenseRow(data);
  },

  async deleteExpense(contractorId, id) {
    const sb = await supabaseServer();
    const { data } = await sb.from("br_expenses").select("receipt_path").eq("contractor_id", contractorId).eq("id", id).maybeSingle();
    const { error } = await sb.from("br_expenses").delete().eq("contractor_id", contractorId).eq("id", id);
    if (error) fail("Could not delete expense", error);
    await dropReceiptIfUnused(sb, contractorId, data?.receipt_path ?? null);
  },

  async saveReceipt(contractorId, expenseId, file) {
    const sb = await supabaseServer();
    const { data: existing } = await sb
      .from("br_expenses")
      .select("receipt_path")
      .eq("contractor_id", contractorId)
      .eq("id", expenseId)
      .single();
    const path = `${contractorId}/${expenseId}-${Date.now()}.${file.ext}`;
    const { error: upErr } = await sb.storage.from(RECEIPTS_BUCKET).upload(path, file.bytes, { contentType: file.contentType });
    if (upErr) fail("Could not upload receipt", upErr);
    const { error } = await sb.from("br_expenses").update({ receipt_path: path }).eq("contractor_id", contractorId).eq("id", expenseId);
    if (error) fail("Could not attach receipt", error);
    await dropReceiptIfUnused(sb, contractorId, existing?.receipt_path ?? null);
    return path;
  },

  async addReceiptCosts(contractorId, projectId, inputs, file) {
    const sb = await supabaseServer();
    const path = `${contractorId}/receipt-${crypto.randomUUID()}.${file.ext}`;
    const { error: upErr } = await sb.storage.from(RECEIPTS_BUCKET).upload(path, file.bytes, { contentType: file.contentType });
    if (upErr) fail("Could not upload receipt", upErr);
    // One insert, so the receipt's items are added together or not at all.
    const { data, error } = await sb
      .from("br_expenses")
      .insert(
        inputs.map((input) => ({
          contractor_id: contractorId,
          project_id: projectId,
          ...expenseFields(input),
          source: input.source ?? "receipt_scan",
          source_ref: input.source_ref ?? null,
          receipt_path: path,
        })),
      )
      .select("*");
    if (error) {
      await sb.storage.from(RECEIPTS_BUCKET).remove([path]);
      fail("Could not save the receipt's costs", error);
    }
    return (data ?? []).map(expenseRow);
  },

  async readReceipt(contractorId, path) {
    if (!path.startsWith(`${contractorId}/`)) return null;
    const sb = await supabaseServer();
    const { data, error } = await sb.storage.from(RECEIPTS_BUCKET).download(path);
    if (error || !data) return null;
    return { bytes: new Uint8Array(await data.arrayBuffer()), contentType: data.type || "application/octet-stream" };
  },

  // ---- service-role paths

  async getInvoiceByToken(token) {
    const sb = supabaseAdmin();
    const { data } = await sb.from("br_invoices").select("*").eq("public_token", token).maybeSingle();
    if (!data) return null;
    const inv = invoiceRow(data);
    const [details, { data: contractor }] = await Promise.all([
      loadDetails(sb, inv),
      sb.from("br_contractors").select("*").eq("id", inv.contractor_id).single(),
    ]);
    return { ...details, contractor: contractorRow(contractor) };
  },

  async getInvoiceAdmin(id) {
    const sb = supabaseAdmin();
    const { data } = await sb.from("br_invoices").select("*").eq("id", id).maybeSingle();
    if (!data) return null;
    const inv = invoiceRow(data);
    const [details, { data: contractor }] = await Promise.all([
      loadDetails(sb, inv),
      sb.from("br_contractors").select("*").eq("id", inv.contractor_id).single(),
    ]);
    return { ...details, contractor: contractorRow(contractor) };
  },

  async recordStripeEvent(eventId, type) {
    const sb = supabaseAdmin();
    const { error } = await sb.from("br_stripe_events").insert({ id: eventId, type });
    if (error && error.code === "23505") return false; // already processed
    if (error) fail("Could not record Stripe event", error);
    return true;
  },

  async addPaymentAdmin(invoiceId, input) {
    const sb = supabaseAdmin();
    const { data: inv } = await sb.from("br_invoices").select("contractor_id").eq("id", invoiceId).maybeSingle();
    if (!inv) return null;
    const { data, error } = await sb
      .from("br_payments")
      .insert({ contractor_id: inv.contractor_id, invoice_id: invoiceId, ...input })
      .select("*")
      .single();
    if (error && error.code === "23505") {
      const { data: existing } = await sb
        .from("br_payments")
        .select("*")
        .eq("stripe_payment_intent_id", input.stripe_payment_intent_id!)
        .single();
      return paymentRow(existing);
    }
    if (error) fail("Could not record payment", error);
    return paymentRow(data);
  },

  async setBankPaymentAdmin(id, patch) {
    const sb = supabaseAdmin();
    const { error } = await sb
      .from("br_invoices")
      .update({
        bank_payment_status: patch.status,
        bank_payment_amount: patch.amount ?? null,
        bank_payment_note: patch.note ?? null,
        bank_payment_updated_at: new Date().toISOString(),
      })
      .eq("id", id);
    if (error) fail("Could not update bank transfer status", error);
  },

  async setInvoiceStatusAdmin(id, status, extra) {
    const sb = supabaseAdmin();
    await sb.from("br_invoices").update({ status, ...(extra ?? {}) }).eq("id", id);
  },

  async updateContractorAdmin(id, patch) {
    const sb = supabaseAdmin();
    await sb.from("br_contractors").update(patch).eq("id", id);
  },

  async addInvoiceEventAdmin(invoiceId, input) {
    const sb = supabaseAdmin();
    const { data: inv } = await sb.from("br_invoices").select("contractor_id").eq("id", invoiceId).maybeSingle();
    if (!inv) return null;
    const { data, error } = await sb
      .from("br_invoice_events")
      .insert({ contractor_id: inv.contractor_id, invoice_id: invoiceId, ...input })
      .select("*")
      .single();
    if (error) fail("Could not save invoice activity", error);
    return eventRow(data);
  },

  async markViewedAdmin(invoiceId) {
    const sb = supabaseAdmin();
    const at = new Date().toISOString();
    // Only one request can fill first_viewed_at, so only one gets "first time" back.
    const { data } = await sb
      .from("br_invoices")
      .update({ first_viewed_at: at, last_viewed_at: at })
      .eq("id", invoiceId)
      .is("first_viewed_at", null)
      .select("id");
    if (data && data.length > 0) return true;
    await sb.from("br_invoices").update({ last_viewed_at: at }).eq("id", invoiceId);
    return false;
  },

  async listReminderCandidatesAdmin() {
    const sb = supabaseAdmin();
    const { data: contractors, error: cErr } = await sb.from("br_contractors").select("*").eq("reminders_enabled", true);
    if (cErr) fail("Could not load businesses", cErr);
    if (!contractors?.length) return [];
    const byId = new Map(contractors.map((c) => [c.id as string, contractorRow(c)]));
    const { data: invoices, error: iErr } = await sb
      .from("br_invoices")
      .select("*, customer:br_customers(*)")
      .eq("status", "sent")
      .eq("reminders_paused", false)
      .in("contractor_id", [...byId.keys()]);
    if (iErr) fail("Could not load invoices", iErr);
    if (!invoices?.length) return [];
    const { data: events, error: eErr } = await sb
      .from("br_invoice_events")
      .select("invoice_id, step")
      .eq("kind", "reminder")
      .in("invoice_id", invoices.map((i) => i.id as string));
    if (eErr) fail("Could not load reminders", eErr);
    return invoices.map((r) => {
      const { customer, ...rest } = r as Record<string, unknown> & { customer: Customer };
      return {
        invoice: { ...invoiceRow(rest), customer },
        contractor: byId.get(rest.contractor_id as string)!,
        sentSteps: (events ?? [])
          .filter((e) => e.invoice_id === rest.id && e.step !== null)
          .map((e) => Number(e.step)),
      };
    });
  },

  async claimReminderAdmin(invoiceId, step) {
    const sb = supabaseAdmin();
    const { data: inv } = await sb.from("br_invoices").select("contractor_id").eq("id", invoiceId).maybeSingle();
    if (!inv) return false;
    const { error } = await sb
      .from("br_invoice_events")
      .insert({ contractor_id: inv.contractor_id, invoice_id: invoiceId, kind: "reminder", step });
    if (error && error.code === "23505") return false; // this reminder already went out
    if (error) fail("Could not record reminder", error);
    return true;
  },

  async releaseReminderAdmin(invoiceId, step) {
    const sb = supabaseAdmin();
    await sb.from("br_invoice_events").delete().eq("invoice_id", invoiceId).eq("kind", "reminder").eq("step", step);
  },
};
