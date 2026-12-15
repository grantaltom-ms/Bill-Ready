import { randomUUID, randomBytes } from "node:crypto";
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
  NewInvoiceEvent,
  Payment,
  SessionUser,
} from "@/lib/types";
import { computeTotals, round2 } from "@/lib/money";
import { projectTotals } from "@/lib/expenses";
import { isDemoMode } from "@/lib/mode";
import { seedDemo } from "./demo-seed";

/**
 * In-memory store used when BILLREADY_TEST_MODE=1.
 * Mirrors the Postgres triggers (totals recalculated from lines + payments).
 * State lives on globalThis so it survives Next.js module reloads in dev/test.
 */
interface State {
  user: SessionUser;
  contractors: Contractor[];
  customers: Customer[];
  invoices: Invoice[];
  lines: InvoiceLine[];
  payments: Payment[];
  stripeEvents: Set<string>;
  projects: Project[];
  expenses: Expense[];
  receipts: Map<string, { bytes: Uint8Array; contentType: string }>;
  events: InvoiceEvent[];
}

declare global {
  var __billreadyMemoryState: State | undefined;
  var __billreadyDemoSeed: Promise<void> | undefined;
}

/** One scanned receipt can back several costs; only remove the file when none point at it. */
function dropReceiptIfUnused(path: string | null) {
  if (path && !state().expenses.some((x) => x.receipt_path === path)) state().receipts.delete(path);
}

/** In demo mode, load the sample business once per server instance. */
function demoReady(): Promise<void> {
  if (!isDemoMode) return Promise.resolve();
  if (!state().contractors.length && !globalThis.__billreadyDemoSeed) {
    globalThis.__billreadyDemoSeed = seedDemo(memoryStore, state().user.id).catch((err) => {
      globalThis.__billreadyDemoSeed = undefined;
      throw err;
    });
  }
  return globalThis.__billreadyDemoSeed ?? Promise.resolve();
}

function state(): State {
  if (!globalThis.__billreadyMemoryState) {
    globalThis.__billreadyMemoryState = {
      user: { id: "test-user-1", email: "tester@example.com", phone: null },
      contractors: [],
      customers: [],
      invoices: [],
      lines: [],
      payments: [],
      stripeEvents: new Set(),
      projects: [],
      expenses: [],
      receipts: new Map(),
      events: [],
    };
  }
  return globalThis.__billreadyMemoryState;
}

/** Test mode: change the signed-in sample user's sign-in email or phone (Settings, e2e setup). */
export function updateMemoryUser(patch: Partial<Pick<SessionUser, "email" | "phone">>) {
  Object.assign(state().user, patch);
}

export function resetMemoryStore() {
  globalThis.__billreadyMemoryState = undefined;
  globalThis.__billreadyDemoSeed = undefined;
}

const now = () => new Date().toISOString();

function recalc(inv: Invoice) {
  const s = state();
  const lines = s.lines.filter((l) => l.invoice_id === inv.id);
  const t = computeTotals({ lines, taxRate: inv.tax_rate });
  const paid = round2(
    s.payments.filter((p) => p.invoice_id === inv.id).reduce((a, p) => a + p.amount, 0),
  );
  inv.subtotal = t.subtotal;
  inv.tax_amount = t.tax_amount;
  inv.total = t.total;
  inv.amount_paid = paid;
  if (inv.status !== "void") {
    if (paid >= inv.total && inv.total > 0) {
      inv.status = "paid";
      inv.paid_at = inv.paid_at ?? now();
    } else if (inv.status === "paid") {
      inv.status = "sent";
      inv.paid_at = null;
    }
  }
  inv.updated_at = now();
}

function details(inv: Invoice): InvoiceWithDetails {
  const s = state();
  return {
    ...inv,
    customer: s.customers.find((c) => c.id === inv.customer_id)!,
    lines: s.lines.filter((l) => l.invoice_id === inv.id).sort((a, b) => a.position - b.position),
    payments: s.payments.filter((p) => p.invoice_id === inv.id),
  };
}

/** Mirrors the br_expense_line_linked trigger: an expense sits on at most one live invoice. */
function assertExpensesFree(inv: Invoice, input: NewInvoice) {
  const s = state();
  for (const l of input.lines) {
    if (!l.expense_id) continue;
    const e = s.expenses.find((x) => x.id === l.expense_id);
    if (!e || !e.invoice_id || e.invoice_id === inv.id) continue;
    const other = s.invoices.find((x) => x.id === e.invoice_id);
    if (other && other.status !== "void") throw new Error(`expense already billed on invoice #${other.invoice_number}`);
  }
}

function replaceLines(inv: Invoice, input: NewInvoice) {
  const s = state();
  assertExpensesFree(inv, input);
  for (const e of s.expenses) if (e.invoice_id === inv.id) e.invoice_id = null;
  s.lines = s.lines.filter((l) => l.invoice_id !== inv.id);
  input.lines.forEach((l, i) => {
    if (l.expense_id) {
      const e = s.expenses.find((x) => x.id === l.expense_id && x.contractor_id === inv.contractor_id);
      if (e) {
        e.invoice_id = inv.id;
        e.updated_at = now();
      }
    }
    s.lines.push({
      id: randomUUID(),
      invoice_id: inv.id,
      contractor_id: inv.contractor_id,
      position: i,
      service_id: null,
      description: l.description,
      quantity: l.quantity,
      rate: l.rate,
      amount: round2(l.quantity * l.rate),
      taxable: l.taxable,
      expense_id: l.expense_id ?? null,
    });
  });
}

/** Mirrors the br_invoice_voided_release_expenses trigger. */
function applyStatus(inv: Invoice, status: Invoice["status"]) {
  if (status === "void" && inv.status !== "void") {
    for (const e of state().expenses) if (e.invoice_id === inv.id) e.invoice_id = null;
  }
  inv.status = status;
}

function withCustomer(p: Project): ProjectWithCustomer {
  return { ...p, customer: state().customers.find((c) => c.id === p.customer_id)! };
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

export const memoryStore: Store = {
  async currentUser() {
    await demoReady();
    return state().user;
  },
  async contractorForUser(userId) {
    return state().contractors.find((c) => c.owner_user_id === userId) ?? null;
  },
  async createContractor(userId, input) {
    const c: Contractor = {
      id: randomUUID(),
      owner_user_id: userId,
      business_name: input.business_name,
      email: input.email ?? null,
      phone: input.phone ?? null,
      address: input.address ?? null,
      logo_url: null,
      default_tax_rate: 0,
      platform_fee_bps: 100,
      stripe_account_id: null,
      stripe_onboarded: false,
      next_invoice_number: 1001,
      locale: input.locale ?? "en",
      reminders_enabled: false,
      reminder_days: [0, 3, 7, 14],
      alert_emails: true,
      created_at: now(),
    };
    state().contractors.push(c);
    return c;
  },
  async updateContractor(id, patch) {
    const c = state().contractors.find((x) => x.id === id)!;
    Object.assign(c, patch);
    return c;
  },
  async listCustomers(contractorId) {
    return state()
      .customers.filter((c) => c.contractor_id === contractorId)
      .sort((a, b) => a.display_name.localeCompare(b.display_name));
  },
  async getCustomer(contractorId, id) {
    return state().customers.find((c) => c.id === id && c.contractor_id === contractorId) ?? null;
  },
  async createCustomer(contractorId, input) {
    const c: Customer = {
      id: randomUUID(),
      contractor_id: contractorId,
      display_name: input.display_name,
      company: input.company ?? null,
      email: input.email ?? null,
      phone: input.phone ?? null,
      billing_address: input.billing_address ?? null,
      service_address: input.service_address ?? null,
      qbo_display_name: input.qbo_display_name ?? null,
      notes: input.notes ?? null,
      created_at: now(),
    };
    state().customers.push(c);
    return c;
  },
  async updateCustomer(contractorId, id, input) {
    const c = state().customers.find((x) => x.id === id && x.contractor_id === contractorId);
    if (!c) throw new Error("Customer not found");
    Object.assign(c, {
      display_name: input.display_name,
      company: input.company ?? null,
      email: input.email ?? null,
      phone: input.phone ?? null,
      billing_address: input.billing_address ?? null,
      service_address: input.service_address ?? null,
      qbo_display_name: input.qbo_display_name ?? null,
      notes: input.notes ?? null,
    });
    return c;
  },
  async listInvoices(contractorId) {
    const s = state();
    return s.invoices
      .filter((i) => i.contractor_id === contractorId)
      .sort((a, b) => b.invoice_number - a.invoice_number)
      .map((i) => ({ ...i, customer: s.customers.find((c) => c.id === i.customer_id)! }));
  },
  async getInvoice(contractorId, id) {
    const inv = state().invoices.find((i) => i.id === id && i.contractor_id === contractorId);
    return inv ? details(inv) : null;
  },
  async createInvoice(contractorId, input) {
    const s = state();
    const contractor = s.contractors.find((c) => c.id === contractorId)!;
    assertExpensesFree({ id: "" } as Invoice, input);
    const number = contractor.next_invoice_number++;
    const inv: Invoice = {
      id: randomUUID(),
      contractor_id: contractorId,
      customer_id: input.customer_id,
      project_id: input.project_id ?? null,
      invoice_number: number,
      status: "draft",
      issue_date: input.issue_date,
      due_date: input.due_date,
      subtotal: 0,
      tax_rate: input.tax_rate,
      tax_amount: 0,
      total: 0,
      amount_paid: 0,
      notes: input.notes ?? null,
      work_city: null,
      tax_location_code: null,
      tax_rate_source: null,
      bank_payment_status: null,
      bank_payment_amount: null,
      bank_payment_updated_at: null,
      bank_payment_note: null,
      reminders_paused: false,
      first_viewed_at: null,
      last_viewed_at: null,
      public_token: randomBytes(18).toString("hex"),
      stripe_checkout_session_id: null,
      stripe_payment_url: null,
      sent_at: null,
      paid_at: null,
      created_at: now(),
      updated_at: now(),
    };
    s.invoices.push(inv);
    replaceLines(inv, input);
    recalc(inv);
    return details(inv);
  },
  async updateInvoice(contractorId, id, input) {
    const inv = state().invoices.find((i) => i.id === id && i.contractor_id === contractorId);
    if (!inv) throw new Error("Invoice not found");
    inv.customer_id = input.customer_id;
    inv.project_id = input.project_id ?? null;
    inv.issue_date = input.issue_date;
    inv.due_date = input.due_date;
    inv.tax_rate = input.tax_rate;
    inv.notes = input.notes ?? null;
    replaceLines(inv, input);
    recalc(inv);
    return details(inv);
  },
  async setInvoiceTaxLocation(contractorId, id, input) {
    const inv = state().invoices.find((i) => i.id === id && i.contractor_id === contractorId);
    if (!inv) throw new Error("Invoice not found");
    Object.assign(inv, input);
    recalc(inv);
    return details(inv);
  },
  async markTaxRateManual(contractorId, id) {
    const inv = state().invoices.find((i) => i.id === id && i.contractor_id === contractorId);
    if (inv && inv.work_city) inv.tax_rate_source = "manual";
  },
  async setRemindersPaused(contractorId, id, paused) {
    const inv = state().invoices.find((i) => i.id === id && i.contractor_id === contractorId);
    if (!inv) throw new Error("Invoice not found");
    inv.reminders_paused = paused;
    inv.updated_at = now();
  },
  async listInvoiceEvents(contractorId, invoiceId) {
    return state()
      .events.filter((e) => e.invoice_id === invoiceId && e.contractor_id === contractorId)
      .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
  },
  async addInvoiceEvent(contractorId, invoiceId, input) {
    const inv = state().invoices.find((i) => i.id === invoiceId && i.contractor_id === contractorId);
    if (!inv) throw new Error("Invoice not found");
    return pushEvent(inv, input);
  },
  async setInvoiceStatus(contractorId, id, status, extra) {
    const inv = state().invoices.find((i) => i.id === id && i.contractor_id === contractorId);
    if (!inv) throw new Error("Invoice not found");
    applyStatus(inv, status);
    Object.assign(inv, extra ?? {});
    inv.updated_at = now();
  },
  async addPayment(contractorId, invoiceId, input) {
    const inv = state().invoices.find((i) => i.id === invoiceId && i.contractor_id === contractorId);
    if (!inv) throw new Error("Invoice not found");
    return (await memoryStore.addPaymentAdmin(invoiceId, input))!;
  },
  async listProjects(contractorId) {
    const s = state();
    return s.projects
      .filter((p) => p.contractor_id === contractorId)
      .sort((a, b) => (a.status === b.status ? b.created_at.localeCompare(a.created_at) : a.status === "active" ? -1 : 1))
      .map((p) => {
        const t = projectTotals(s.expenses.filter((e) => e.project_id === p.id));
        return { ...withCustomer(p), cost_total: t.cost, unbilled_count: t.unbilledCount, unbilled_charge: t.unbilledCharge };
      });
  },
  async getProject(contractorId, id) {
    const p = state().projects.find((x) => x.id === id && x.contractor_id === contractorId);
    return p ? withCustomer(p) : null;
  },
  async createProject(contractorId, input) {
    const p: Project = {
      id: randomUUID(),
      contractor_id: contractorId,
      customer_id: input.customer_id,
      name: input.name,
      site_address: input.site_address ?? null,
      status: input.status ?? "active",
      notes: input.notes ?? null,
      created_at: now(),
      updated_at: now(),
    };
    state().projects.push(p);
    return withCustomer(p);
  },
  async updateProject(contractorId, id, input) {
    const p = state().projects.find((x) => x.id === id && x.contractor_id === contractorId);
    if (!p) throw new Error("Project not found");
    Object.assign(p, {
      customer_id: input.customer_id,
      name: input.name,
      site_address: input.site_address ?? null,
      status: input.status ?? p.status,
      notes: input.notes ?? null,
      updated_at: now(),
    });
    return withCustomer(p);
  },
  async listExpenses(contractorId, projectId) {
    return state()
      .expenses.filter((e) => e.contractor_id === contractorId && e.project_id === projectId)
      .sort((a, b) => b.expense_date.localeCompare(a.expense_date) || b.created_at.localeCompare(a.created_at));
  },
  async getExpenses(contractorId, ids) {
    return state().expenses.filter((e) => e.contractor_id === contractorId && ids.includes(e.id));
  },
  async createExpense(contractorId, projectId, input) {
    const s = state();
    if (input.source_ref && s.expenses.some((e) => e.contractor_id === contractorId && e.source === (input.source ?? "manual") && e.source_ref === input.source_ref)) {
      throw new Error("That transaction is already on a project");
    }
    const e: Expense = {
      id: randomUUID(),
      contractor_id: contractorId,
      project_id: projectId,
      ...expenseFields(input),
      source: input.source ?? "manual",
      source_ref: input.source_ref ?? null,
      receipt_path: null,
      invoice_id: null,
      created_at: now(),
      updated_at: now(),
    };
    s.expenses.push(e);
    return e;
  },
  async updateExpense(contractorId, id, input) {
    const e = state().expenses.find((x) => x.id === id && x.contractor_id === contractorId);
    if (!e) throw new Error("Expense not found");
    Object.assign(e, expenseFields(input), { updated_at: now() });
    return e;
  },
  async deleteExpense(contractorId, id) {
    const s = state();
    const e = s.expenses.find((x) => x.id === id && x.contractor_id === contractorId);
    if (!e) return;
    s.expenses = s.expenses.filter((x) => x !== e);
    for (const l of s.lines) if (l.expense_id === id) l.expense_id = null;
    dropReceiptIfUnused(e.receipt_path);
  },
  async saveReceipt(contractorId, expenseId, file) {
    const s = state();
    const e = s.expenses.find((x) => x.id === expenseId && x.contractor_id === contractorId);
    if (!e) throw new Error("Expense not found");
    const old = e.receipt_path;
    const path = `${contractorId}/${expenseId}-${Date.now()}.${file.ext}`;
    s.receipts.set(path, { bytes: file.bytes, contentType: file.contentType });
    e.receipt_path = path;
    dropReceiptIfUnused(old);
    return path;
  },
  async addReceiptCosts(contractorId, projectId, inputs, file) {
    const s = state();
    const path = `${contractorId}/receipt-${randomUUID()}.${file.ext}`;
    s.receipts.set(path, { bytes: file.bytes, contentType: file.contentType });
    const made = inputs.map<Expense>((input) => ({
      id: randomUUID(),
      contractor_id: contractorId,
      project_id: projectId,
      ...expenseFields(input),
      source: input.source ?? "receipt_scan",
      source_ref: input.source_ref ?? null,
      receipt_path: path,
      invoice_id: null,
      created_at: now(),
      updated_at: now(),
    }));
    s.expenses.push(...made);
    return made;
  },
  async readReceipt(contractorId, path) {
    if (!path.startsWith(`${contractorId}/`)) return null;
    return state().receipts.get(path) ?? null;
  },
  async getInvoiceByToken(token) {
    const inv = state().invoices.find((i) => i.public_token === token);
    if (!inv) return null;
    const contractor = state().contractors.find((c) => c.id === inv.contractor_id)!;
    return { ...details(inv), contractor };
  },
  async getInvoiceAdmin(id) {
    const inv = state().invoices.find((i) => i.id === id);
    if (!inv) return null;
    const contractor = state().contractors.find((c) => c.id === inv.contractor_id)!;
    return { ...details(inv), contractor };
  },
  async recordStripeEvent(eventId) {
    const s = state();
    if (s.stripeEvents.has(eventId)) return false;
    s.stripeEvents.add(eventId);
    return true;
  },
  async addPaymentAdmin(invoiceId, input) {
    const s = state();
    const inv = s.invoices.find((i) => i.id === invoiceId);
    if (!inv) return null;
    if (
      input.stripe_payment_intent_id &&
      s.payments.some((p) => p.stripe_payment_intent_id === input.stripe_payment_intent_id)
    ) {
      return s.payments.find((p) => p.stripe_payment_intent_id === input.stripe_payment_intent_id)!;
    }
    const p: Payment = {
      id: randomUUID(),
      invoice_id: invoiceId,
      contractor_id: inv.contractor_id,
      amount: round2(input.amount),
      method: input.method,
      stripe_payment_intent_id: input.stripe_payment_intent_id ?? null,
      received_at: input.received_at ?? now(),
      note: input.note ?? null,
      created_at: now(),
    };
    s.payments.push(p);
    recalc(inv);
    return p;
  },
  async setBankPaymentAdmin(id, patch) {
    const inv = state().invoices.find((i) => i.id === id);
    if (!inv) return;
    inv.bank_payment_status = patch.status;
    inv.bank_payment_amount = patch.amount ?? null;
    inv.bank_payment_note = patch.note ?? null;
    inv.bank_payment_updated_at = now();
    inv.updated_at = now();
  },
  async setInvoiceStatusAdmin(id, status, extra) {
    const inv = state().invoices.find((i) => i.id === id);
    if (!inv) return;
    applyStatus(inv, status);
    Object.assign(inv, extra ?? {});
    inv.updated_at = now();
  },
  async updateContractorAdmin(id, patch) {
    const c = state().contractors.find((x) => x.id === id);
    if (c) Object.assign(c, patch);
  },
  async addInvoiceEventAdmin(invoiceId, input) {
    const inv = state().invoices.find((i) => i.id === invoiceId);
    return inv ? pushEvent(inv, input) : null;
  },
  async markViewedAdmin(invoiceId) {
    const inv = state().invoices.find((i) => i.id === invoiceId);
    if (!inv) return false;
    const first = !inv.first_viewed_at;
    inv.first_viewed_at = inv.first_viewed_at ?? now();
    inv.last_viewed_at = now();
    return first;
  },
  async listReminderCandidatesAdmin() {
    const s = state();
    return s.invoices
      .filter((i) => i.status === "sent")
      .map((i) => ({ i, contractor: s.contractors.find((c) => c.id === i.contractor_id)! }))
      .filter(({ contractor }) => contractor.reminders_enabled)
      .map(({ i, contractor }) => ({
        invoice: { ...i, customer: s.customers.find((c) => c.id === i.customer_id)! },
        contractor,
        sentSteps: s.events.filter((e) => e.invoice_id === i.id && e.kind === "reminder" && e.step !== null).map((e) => e.step!),
      }));
  },
  async claimReminderAdmin(invoiceId, step) {
    const s = state();
    const inv = s.invoices.find((i) => i.id === invoiceId);
    if (!inv) return false;
    // Mirrors the unique index on (invoice_id, step) for reminders.
    if (s.events.some((e) => e.invoice_id === invoiceId && e.kind === "reminder" && e.step === step)) return false;
    pushEvent(inv, { kind: "reminder", step });
    return true;
  },
  async releaseReminderAdmin(invoiceId, step) {
    const s = state();
    s.events = s.events.filter((e) => !(e.invoice_id === invoiceId && e.kind === "reminder" && e.step === step));
  },
};

/** Activity rows get strictly increasing times so "newest first" is stable within one test. */
let lastEventAt = 0;
function pushEvent(inv: Invoice, input: NewInvoiceEvent): InvoiceEvent {
  lastEventAt = Math.max(Date.now(), lastEventAt + 1);
  const e: InvoiceEvent = {
    id: randomUUID(),
    contractor_id: inv.contractor_id,
    invoice_id: inv.id,
    kind: input.kind,
    step: input.step ?? null,
    amount: input.amount ?? null,
    detail: input.detail ?? null,
    created_at: new Date(lastEventAt).toISOString(),
  };
  state().events.push(e);
  return e;
}
