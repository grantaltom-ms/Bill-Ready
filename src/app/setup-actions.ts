"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getStore } from "@/lib/db";
import { requireContractor, requireUser } from "@/lib/auth";
import { readPastInvoiceFile, type PastInvoiceReading } from "@/lib/invoice-import/reader";
import { sameCustomer, type KnownCustomer } from "@/lib/invoice-import/merge";
import type { ActionResult } from "@/app/actions";
import { getLocale, getT } from "@/i18n/server";
import type { Messages } from "@/i18n/messages";

/**
 * First-time setup from past invoices, and importing customers from them later.
 * Uploaded invoices are read in memory and thrown away: never stored, never logged.
 */

const PAST_INVOICE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];
const MAX_PAST_INVOICE_BYTES = 4 * 1024 * 1024;

export type PastInvoiceReadResult = { ok: true; reading: PastInvoiceReading } | { ok: false; error: string };

/** Read one past invoice. Nothing is saved. Works before the business exists (first-time setup). */
export async function readPastInvoiceAction(form: FormData): Promise<PastInvoiceReadResult> {
  await requireUser();
  const t = await getT();
  const f = form.get("invoice");
  if (!(f instanceof File) || f.size === 0) return { ok: false, error: t.setup.errors.pickFile };
  if (!PAST_INVOICE_TYPES.includes(f.type)) return { ok: false, error: t.setup.errors.fileType };
  if (f.size > MAX_PAST_INVOICE_BYTES) return { ok: false, error: t.setup.errors.tooBig };
  try {
    const reading = await readPastInvoiceFile({ bytes: new Uint8Array(await f.arrayBuffer()), contentType: f.type, name: f.name });
    return { ok: true, reading };
  } catch (err) {
    // Only the error's own message (a status code), never the invoice's contents.
    console.error("past invoice read failed:", err instanceof Error ? err.message : "unknown error");
    return { ok: false, error: t.setup.errors.readFailed };
  }
}

const str = (max: number) => z.string().trim().max(max);
const optStr = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((s) => (s ? s : null));

/** Built per request so its messages are in the contractor's language. */
const businessSchema = (t: Messages) =>
  z.object({
    business_name: str(120).min(1, t.setup.errors.businessNameRequired),
    email: optStr(200),
    phone: optStr(40),
    address: optStr(400),
  });

const foundCustomerSchema = (t: Messages) =>
  z.object({
    display_name: str(120).min(1, t.setup.errors.customerNeedsName),
    company: optStr(120),
    email: z
      .string()
      .trim()
      .max(200)
      .optional()
      .transform((s) => (s ? s.toLowerCase() : null))
      .refine((s) => s === null || z.email().safeParse(s).success, t.setup.errors.badCustomerEmail),
    phone: optStr(40),
    billing_address: optStr(400),
    service_address: optStr(400),
  });

const customersSchema = (t: Messages) => z.array(foundCustomerSchema(t)).max(200, t.setup.errors.tooMany);

type FoundCustomers = z.infer<ReturnType<typeof customersSchema>>;

function parseCustomers(form: FormData, t: Messages) {
  let raw: unknown;
  try {
    raw = JSON.parse(String(form.get("customers") ?? "[]"));
  } catch {
    return { ok: false as const, error: t.setup.errors.listBroken };
  }
  const parsed = customersSchema(t).safeParse(raw);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0].message };
  return { ok: true as const, customers: parsed.data };
}

/**
 * Add customers, skipping anyone already saved (checked again here, so a double tap or a second
 * import never makes duplicates). Returns how many were added and skipped.
 */
async function addCustomers(contractorId: string, customers: FoundCustomers, t: Messages) {
  const store = getStore();
  const known: KnownCustomer[] = await store.listCustomers(contractorId);
  let added = 0;
  let skipped = 0;
  for (const c of customers) {
    if (known.some((k) => sameCustomer(k, c))) {
      skipped += 1;
      continue;
    }
    await store.createCustomer(contractorId, { ...c, notes: t.setup.addedNote });
    known.push(c);
    added += 1;
  }
  return { added, skipped };
}

function doneUrl(added: number, skipped: number) {
  const qs = new URLSearchParams();
  if (added) qs.set("added", String(added));
  if (skipped) qs.set("skipped", String(skipped));
  return `/customers?${qs}`;
}

/** Finish first-time setup: create the business, then add the customers the contractor kept. */
export async function finishSetupAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const t = await getT();
  const business = businessSchema(t).safeParse({
    business_name: form.get("business_name") ?? "",
    email: form.get("email") ?? "",
    phone: form.get("phone") ?? "",
    address: form.get("address") ?? "",
  });
  if (!business.success) return { ok: false, error: business.error.issues[0].message };
  const customers = parseCustomers(form, t);
  if (!customers.ok) return customers;

  const store = getStore();
  const contractor = (await store.contractorForUser(user.id)) ?? (await store.createContractor(user.id, { ...business.data, locale: await getLocale() }));
  let result = { added: 0, skipped: 0 };
  if (customers.customers.length) {
    try {
      result = await addCustomers(contractor.id, customers.customers, t);
    } catch (err) {
      console.error("setup customer import failed:", err instanceof Error ? err.message : "unknown error");
      revalidatePath("/", "layout");
      return { ok: false, error: t.setup.errors.partialSetup };
    }
  }
  revalidatePath("/", "layout"); // the app layout's "no business yet → onboarding" decision is now stale
  redirect(result.added || result.skipped ? doneUrl(result.added, result.skipped) : "/dashboard");
}

/** Later on: add customers found on past invoices to an existing business. */
export async function importCustomersAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const { contractor } = await requireContractor();
  const t = await getT();
  const customers = parseCustomers(form, t);
  if (!customers.ok) return customers;
  if (customers.customers.length === 0) return { ok: false, error: t.setup.errors.tickOne };
  let result;
  try {
    result = await addCustomers(contractor.id, customers.customers, t);
  } catch (err) {
    console.error("customer import failed:", err instanceof Error ? err.message : "unknown error");
    revalidatePath("/customers");
    return { ok: false, error: t.setup.errors.importFailed };
  }
  revalidatePath("/customers");
  redirect(doneUrl(result.added, result.skipped));
}
