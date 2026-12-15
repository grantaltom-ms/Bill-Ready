import type { Locale } from "@/i18n/config";
import type {
  BankPaymentStatus,
  Contractor,
  Expense,
  NewExpense,
  NewProject,
  ProjectSummary,
  ProjectWithCustomer,
  Customer,
  Invoice,
  InvoiceWithDetails,
  InvoiceTaxLocation,
  InvoiceEvent,
  NewInvoiceEvent,
  ReminderCandidate,
  NewCustomer,
  NewInvoice,
  NewPayment,
  Payment,
  SessionUser,
} from "@/lib/types";

/**
 * Everything the app needs from the database, behind one interface.
 * Production uses Supabase (RLS-scoped to the signed-in user).
 * Tests use an in-memory store so end-to-end runs are fast, free and deterministic.
 */
export interface Store {
  // --- auth / contractor
  currentUser(): Promise<SessionUser | null>;
  contractorForUser(userId: string): Promise<Contractor | null>;
  createContractor(userId: string, input: { business_name: string; email?: string | null; phone?: string | null; address?: string | null; locale?: Locale }): Promise<Contractor>;
  updateContractor(id: string, patch: Partial<Pick<Contractor, "business_name" | "email" | "phone" | "address" | "default_tax_rate" | "stripe_account_id" | "stripe_onboarded" | "locale" | "reminders_enabled" | "reminder_days" | "alert_emails">>): Promise<Contractor>;

  // --- customers
  listCustomers(contractorId: string): Promise<Customer[]>;
  getCustomer(contractorId: string, id: string): Promise<Customer | null>;
  createCustomer(contractorId: string, input: NewCustomer): Promise<Customer>;
  updateCustomer(contractorId: string, id: string, input: NewCustomer): Promise<Customer>;

  // --- invoices
  listInvoices(contractorId: string): Promise<(Invoice & { customer: Customer })[]>;
  getInvoice(contractorId: string, id: string): Promise<InvoiceWithDetails | null>;
  createInvoice(contractorId: string, input: NewInvoice): Promise<InvoiceWithDetails>;
  updateInvoice(contractorId: string, id: string, input: NewInvoice): Promise<InvoiceWithDetails>;
  setInvoiceStatus(contractorId: string, id: string, status: Invoice["status"], extra?: Partial<Pick<Invoice, "sent_at" | "stripe_checkout_session_id" | "stripe_payment_url">>): Promise<void>;
  addPayment(contractorId: string, invoiceId: string, input: NewPayment): Promise<Payment>;
  /** Save where the work was done and the tax rate it sets; totals are recalculated. */
  setInvoiceTaxLocation(contractorId: string, id: string, input: InvoiceTaxLocation): Promise<InvoiceWithDetails>;
  /** The contractor typed a different rate on the invoice form: keep the city, mark the rate as theirs. */
  markTaxRateManual(contractorId: string, id: string): Promise<void>;
  /** Leave one invoice out of automatic reminders, or put it back in. */
  setRemindersPaused(contractorId: string, id: string, paused: boolean): Promise<void>;
  /** What happened to an invoice, newest first. */
  listInvoiceEvents(contractorId: string, invoiceId: string): Promise<InvoiceEvent[]>;
  addInvoiceEvent(contractorId: string, invoiceId: string, input: NewInvoiceEvent): Promise<InvoiceEvent>;

  // --- projects and their costs
  listProjects(contractorId: string): Promise<ProjectSummary[]>;
  getProject(contractorId: string, id: string): Promise<ProjectWithCustomer | null>;
  createProject(contractorId: string, input: NewProject): Promise<ProjectWithCustomer>;
  updateProject(contractorId: string, id: string, input: NewProject): Promise<ProjectWithCustomer>;
  listExpenses(contractorId: string, projectId: string): Promise<Expense[]>;
  getExpenses(contractorId: string, ids: string[]): Promise<Expense[]>;
  createExpense(contractorId: string, projectId: string, input: NewExpense): Promise<Expense>;
  updateExpense(contractorId: string, id: string, input: NewExpense): Promise<Expense>;
  deleteExpense(contractorId: string, id: string): Promise<void>;
  /** Store a receipt photo/PDF and point the expense at it. Replaces any earlier receipt. */
  saveReceipt(contractorId: string, expenseId: string, file: { bytes: Uint8Array; contentType: string; ext: string }): Promise<string>;
  /**
   * Add several costs from one scanned receipt in one go (all or none), each pointing at the
   * same stored receipt file.
   */
  addReceiptCosts(contractorId: string, projectId: string, inputs: NewExpense[], file: { bytes: Uint8Array; contentType: string; ext: string }): Promise<Expense[]>;
  readReceipt(contractorId: string, path: string): Promise<{ bytes: Uint8Array; contentType: string } | null>;

  // --- unauthenticated / service-role access (public pay page, webhooks)
  getInvoiceByToken(token: string): Promise<(InvoiceWithDetails & { contractor: Contractor }) | null>;
  getInvoiceAdmin(id: string): Promise<(InvoiceWithDetails & { contractor: Contractor }) | null>;
  recordStripeEvent(eventId: string, type: string): Promise<boolean>; // false if already processed
  addPaymentAdmin(invoiceId: string, input: NewPayment): Promise<Payment | null>;
  /** Where the customer's online bank transfer stands (null = none in flight). */
  setBankPaymentAdmin(id: string, patch: { status: BankPaymentStatus | null; amount?: number | null; note?: string | null }): Promise<void>;
  setInvoiceStatusAdmin(id: string, status: Invoice["status"], extra?: Partial<Pick<Invoice, "sent_at" | "stripe_checkout_session_id" | "stripe_payment_url">>): Promise<void>;
  /** Add an activity row from a server path (webhook, pay page, reminder job). */
  addInvoiceEventAdmin(invoiceId: string, input: NewInvoiceEvent): Promise<InvoiceEvent | null>;
  /** The customer opened the pay page. Returns true the first time only. */
  markViewedAdmin(invoiceId: string): Promise<boolean>;
  /** Sent invoices of businesses with reminders on, with the reminder steps already sent. */
  listReminderCandidatesAdmin(): Promise<ReminderCandidate[]>;
  /**
   * Claim one reminder step for an invoice before sending it. false = already claimed (sent),
   * so it is never sent twice. releaseReminderAdmin undoes a claim whose email failed.
   */
  claimReminderAdmin(invoiceId: string, step: number): Promise<boolean>;
  releaseReminderAdmin(invoiceId: string, step: number): Promise<void>;
  updateContractorAdmin(id: string, patch: Partial<Pick<Contractor, "stripe_account_id" | "stripe_onboarded">>): Promise<void>;
}
