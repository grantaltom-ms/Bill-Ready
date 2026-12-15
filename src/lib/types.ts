import type { Locale } from "@/i18n/config";

export type InvoiceStatus = "draft" | "sent" | "paid" | "overdue" | "void";
export type TaxRateSource = "wa_dor" | "manual";
/**
 * Where the customer's online bank transfer (ACH) stands, before it becomes a payment.
 * "processing": started at Stripe, not cleared yet (takes a few business days).
 * "failed": the bank turned it down; the customer can try again from the same pay link.
 * null: no transfer in flight. A cleared transfer is a Payment row, not a status here.
 */
export type BankPaymentStatus = "processing" | "failed";
export type PaymentMethod = "card" | "check" | "cash" | "ach" | "other";

export interface Contractor {
  id: string;
  owner_user_id: string;
  business_name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  logo_url: string | null;
  default_tax_rate: number;
  platform_fee_bps: number;
  stripe_account_id: string | null;
  stripe_onboarded: boolean;
  next_invoice_number: number;
  /** The language the contractor picked for the app. */
  locale: Locale;
  created_at: string;
}

export interface Customer {
  id: string;
  contractor_id: string;
  display_name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  billing_address: string | null;
  service_address: string | null;
  qbo_display_name: string | null;
  notes: string | null;
  created_at: string;
}

export interface InvoiceLine {
  id: string;
  invoice_id: string;
  contractor_id: string;
  position: number;
  service_id: string | null;
  description: string;
  quantity: number;
  rate: number;
  amount: number;
  taxable: boolean;
  expense_id: string | null;
}

export interface Invoice {
  id: string;
  contractor_id: string;
  customer_id: string;
  project_id: string | null;
  invoice_number: number;
  status: InvoiceStatus;
  issue_date: string;
  due_date: string;
  subtotal: number;
  tax_rate: number;
  tax_amount: number;
  total: number;
  amount_paid: number;
  notes: string | null;
  /** Where the work was done, as the contractor answered before finalizing (e.g. "Renton"). */
  work_city: string | null;
  /** Washington DOR location code for work_city, when the rate came from DOR. */
  tax_location_code: string | null;
  /** "wa_dor" = rate looked up for work_city; "manual" = the contractor typed or changed it. */
  tax_rate_source: TaxRateSource | null;
  bank_payment_status: BankPaymentStatus | null;
  /** Amount of the transfer in flight (or the one that failed). */
  bank_payment_amount: number | null;
  bank_payment_updated_at: string | null;
  /** Short reason shown when a transfer failed. */
  bank_payment_note: string | null;
  public_token: string;
  stripe_checkout_session_id: string | null;
  stripe_payment_url: string | null;
  sent_at: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Payment {
  id: string;
  invoice_id: string;
  contractor_id: string;
  amount: number;
  method: PaymentMethod;
  stripe_payment_intent_id: string | null;
  received_at: string;
  note: string | null;
  created_at: string;
}

export interface InvoiceWithDetails extends Invoice {
  customer: Customer;
  lines: InvoiceLine[];
  payments: Payment[];
}

export interface NewCustomer {
  display_name: string;
  company?: string | null;
  email?: string | null;
  phone?: string | null;
  billing_address?: string | null;
  service_address?: string | null;
  qbo_display_name?: string | null;
  notes?: string | null;
}

export interface NewLine {
  description: string;
  quantity: number;
  rate: number;
  taxable: boolean;
  expense_id?: string | null;
}

export interface NewInvoice {
  customer_id: string;
  project_id?: string | null;
  issue_date: string;
  due_date: string;
  tax_rate: number;
  notes?: string | null;
  lines: NewLine[];
}

/** The answer to "where was the work done?" and the rate it sets. */
export interface InvoiceTaxLocation {
  work_city: string;
  tax_location_code: string | null;
  tax_rate_source: TaxRateSource;
  tax_rate: number;
}

export interface NewPayment {
  amount: number;
  method: PaymentMethod;
  stripe_payment_intent_id?: string | null;
  received_at?: string;
  note?: string | null;
}

export interface SessionUser {
  id: string;
  email: string | null;
}

// ---------- projects and expenses

export type ProjectStatus = "active" | "done";
/** Where an expense came from. Only "manual" exists today; feeds come later. */
export type ExpenseSource = "manual" | "receipt_scan" | "bank_feed" | "card_feed" | "whatsapp";

export interface Project {
  id: string;
  contractor_id: string;
  customer_id: string;
  name: string;
  site_address: string | null;
  status: ProjectStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface Expense {
  id: string;
  contractor_id: string;
  project_id: string;
  expense_date: string;
  vendor: string | null;
  description: string;
  /** What the contractor paid. */
  amount: number;
  /** false = a job cost that never goes on an invoice. */
  billable: boolean;
  /** 0 = pass through at cost. 15 = bill the customer cost + 15%. */
  markup_pct: number;
  taxable: boolean;
  source: ExpenseSource;
  source_ref: string | null;
  receipt_path: string | null;
  /** The live invoice this cost is billed on, if any. */
  invoice_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectWithCustomer extends Project {
  customer: Customer;
}

export interface ProjectSummary extends ProjectWithCustomer {
  cost_total: number;
  unbilled_count: number;
  unbilled_charge: number; // what the waiting costs will bill for, markup included
}

export interface NewProject {
  customer_id: string;
  name: string;
  site_address?: string | null;
  status?: ProjectStatus;
  notes?: string | null;
}

export interface NewExpense {
  expense_date: string;
  vendor?: string | null;
  description: string;
  amount: number;
  billable: boolean;
  markup_pct: number;
  taxable: boolean;
  source?: ExpenseSource;
  source_ref?: string | null;
}
