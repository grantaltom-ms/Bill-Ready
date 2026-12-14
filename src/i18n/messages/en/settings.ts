export const settings = {
  title: "Settings",
  onlinePayments: "Online payments",
  stripeConnected: "Stripe connected. Customers can pay invoices online by bank transfer (ACH), and payouts go to your bank.",
  stripeConnect: (feePct: number) =>
    `Connect a Stripe account so customers can pay invoices online by bank transfer (ACH). Cards aren't accepted. Stripe verifies your identity and bank; Bill Ready never sees your bank details. A ${feePct}% platform fee is added to Stripe's processing fee on each online payment.`,
  finishStripe: "Finish Stripe setup",
  connectStripe: "Connect Stripe",
  openingStripe: "Opening Stripe…",
  businessDetails: "Business details",
  businessName: "Business name",
  email: "Email",
  phone: "Phone",
  address: "Address",
  taxRate: "Default sales tax rate (%)",
  taxRateHint: "Seattle is 10.35%. Only lines you mark taxable get taxed.",
  quickbooks: "QuickBooks Online export",
  quickbooksBody:
    "CSV files shaped for QuickBooks' built-in importer. Import customers first, then invoices, then payments. Customer names must match QuickBooks exactly — set a “QuickBooks display name” on any customer that differs.",
  exportCustomers: "Customers",
  exportInvoices: "Invoices",
  exportPayments: "Payments",
  signOut: "Sign out",
};
