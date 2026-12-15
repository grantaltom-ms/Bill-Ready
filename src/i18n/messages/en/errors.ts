/** Messages that server actions send back to the contractor's screen (form errors and confirmations). */
export const errors = {
  // sign-in
  validEmail: "Enter a valid email address",
  checkEmail: "Check your email for a sign-in link. Open it on this same device and browser.",
  // business details
  businessNameRequired: "Business name is required",
  saved: "Saved",
  stripeCouldNotStart: "Stripe couldn't start setup right now. Please try again in a minute.",
  // customers
  nameRequired: "Name is required",
  // invoices
  lineNeedsDescription: "Each line needs a description",
  quantityPositive: "Quantity must be greater than 0",
  pickCustomer: "Pick a customer",
  invoiceDateRequired: "Invoice date is required",
  dueDateRequired: "Due date is required",
  addLine: "Add at least one line item",
  projectNotFound: "That project wasn't found",
  projectOtherCustomer: "That project belongs to a different customer",
  lineAlreadyBilled: (invoiceNumber: string) => `A cost on this invoice is already billed on invoice #${invoiceNumber}`,
  sameCostTwice: "The same cost is on this invoice twice",
  costGone: "A cost on this invoice no longer exists",
  costNotBilled: (description: string) => `"${description}" is marked as not billed`,
  costBilledElsewhere: (description: string, invoiceNumber: number) =>
    `"${description}" is already billed on invoice #${invoiceNumber}`,
  invoiceNotFound: "Invoice not found",
  invoiceVoid: "Invoice is void",
  noCustomerEmail: "Customer has no email address",
  sentTo: (email: string) => `Sent to ${email}`,
  // where the work was done
  typeCity: "Type the city where the work was done",
  rateRange: "Enter a tax rate between 0 and 20%",
  alreadyOut: "This invoice has already gone out, so its tax can't change here",
  savedManualRate: (city: string, rate: string) => `Saved: work done in ${city}, taxed at ${rate}.`,
  savedCity: (label: string, rate: string) => `Saved: ${label}, ${rate} sales tax.`,
  pickTaxArea: (city: string) => `Washington has more than one tax area called ${city}. Which one was it?`,
  cityUnknown: (city: string) =>
    `I couldn't find ${city} in Washington's tax rate list. Pick one below, check the spelling, or type the rate yourself.`,
  ratesUnreachable:
    "Washington's tax rate list can't be reached right now. Type the rate for this city yourself, or try again in a minute.",
  // payments
  amountPositive: "Amount must be greater than 0",
  paymentRecorded: "Payment recorded",
  // projects
  projectName: "Give the project a name",
  // costs
  pickPaidDate: "Pick the date you paid",
  sayWhatFor: "Say what the cost was for",
  enterPaid: "Enter what you paid",
  amountNotNegative: "Amount can't be negative",
  markupNotNegative: "Markup can't be negative",
  markupTooHigh: "Markup looks too high",
  enterMarkup: "Enter a markup percent",
  receiptTypesHeic: "Receipts can be a photo (JPG, PNG, HEIC) or a PDF",
  receiptTypes: "Receipts can be a photo (JPG or PNG) or a PDF",
  receiptTooBig: "That receipt file is too big. Try a photo instead of a scan.",
  costNotFound: "That cost wasn't found",
  costOnInvoicePrice: "This cost is already on an invoice. Remove it from the invoice first, then change the price.",
  costAdded: "Cost added",
  costOnInvoiceDelete: (invoiceNumber: string) =>
    `This cost is on invoice #${invoiceNumber}. Remove it from the invoice first.`,
  costDeleted: "Cost deleted",
  // receipt scanning
  pickReceipt: "Pick a receipt photo or PDF first",
  receiptUnreadable: "Couldn't read that receipt. Try a clearer, flatter photo, or add the costs by hand.",
  itemNeedsName: "Every item needs a name",
  itemNeedsAmount: "Every item needs an amount",
  amountsNotNegative: "Amounts can't be negative",
  tickOneItem: "Tick at least one item to add",
  tooManyItems: "That's more items than one receipt can hold",
  itemListBroken: "Something went wrong with the item list. Try again.",
  addedFromReceipt: (n: number) => `Added ${n} ${n === 1 ? "cost" : "costs"} from the receipt`,
  // language
  languageSaved: "Saved",
};
