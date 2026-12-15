/**
 * Where each invoice stands (sent, opened, payment started, paid, bounced), its activity
 * timeline, automatic payment reminders, and the alert emails a contractor gets.
 */
export const activity = {
  tracker: {
    heading: "Where it stands",
    sent: "Sent",
    opened: "Opened",
    paymentStarted: "Payment started",
    paid: "Money arrived",
    bounced: "Payment bounced",
    notYet: "Not yet",
    openedHint: "Counts when your customer opens the invoice's pay link.",
  },
  timeline: {
    heading: "Activity",
    empty: "Nothing yet. Activity shows here once the invoice goes out.",
    sent: "Invoice sent",
    viewed: "Customer opened the invoice",
    reminder: (step: number) =>
      step < 0
        ? `Reminder emailed (${-step} ${-step === 1 ? "day" : "days"} before due)`
        : step === 0
          ? "Reminder emailed (due today)"
          : `Reminder emailed (${step} ${step === 1 ? "day" : "days"} past due)`,
    paymentStarted: (amount: string) => `Bank transfer of ${amount} started`,
    paymentReceived: (amount: string) => `Payment of ${amount} arrived`,
    paymentFailed: (amount: string) => `Bank transfer of ${amount} bounced`,
  },
  reminders: {
    heading: "Payment reminders",
    offForBusiness: "Automatic reminders are off. Turn them on in Settings and pick when they go out.",
    openSettings: "Reminder settings",
    paused: "This invoice is left out of automatic reminders.",
    include: "Include in reminders",
    leaveOut: "Leave out of reminders",
    next: (date: string) => `Next reminder email: ${date}.`,
    noneLeft: "No more reminders are scheduled for this invoice.",
    notOut: "Reminders start once the invoice is sent.",
    noEmail: "This customer has no email address, so no reminders can go out.",
    pending: "No reminders while a bank transfer is on its way.",
    done: "Reminders stopped: nothing is owed.",
    savedOn: "This invoice will get reminders.",
    savedOff: "This invoice won't get reminders.",
  },
  settings: {
    heading: "Payment reminders and alerts",
    body: "Bill Ready can email your customers a polite reminder with the pay link when an invoice is coming due or late. Reminders stop as soon as the invoice is paid, voided or a bank transfer is on its way.",
    enable: "Send automatic payment reminders",
    when: "When to send them",
    step: (d: number) =>
      d < 0
        ? `${-d} ${-d === 1 ? "day" : "days"} before it's due`
        : d === 0
          ? "On the due date"
          : `${d} ${d === 1 ? "day" : "days"} after it's due`,
    alerts: "Email me when a customer opens an invoice, starts a payment, pays, or a payment bounces",
    alertsHint: (email: string | null) =>
      email ? `Alerts go to ${email}.` : "Add your business email above to get alerts.",
    pickOne: "Pick at least one time to send reminders.",
    saved: "Reminder settings saved.",
  },
  alert: {
    openInvoice: "Open the invoice",
    viewedSubject: (num: number, customer: string) => `${customer} opened invoice #${num}`,
    viewedBody: (num: number, customer: string, amount: string) =>
      `${customer} just opened invoice #${num} (${amount} due).`,
    startedSubject: (num: number, customer: string) => `${customer} started paying invoice #${num}`,
    startedBody: (num: number, customer: string, amount: string) =>
      `${customer} started a bank transfer of ${amount} for invoice #${num}. Bank transfers take about 4 business days to clear. We'll email you when the money arrives.`,
    paidSubject: (num: number, customer: string) => `Money arrived: invoice #${num} from ${customer}`,
    paidBody: (num: number, customer: string, amount: string) =>
      `${customer}'s payment of ${amount} for invoice #${num} arrived.`,
    failedSubject: (num: number, customer: string) => `Payment bounced: invoice #${num} from ${customer}`,
    failedBody: (num: number, customer: string, amount: string) =>
      `${customer}'s bank transfer of ${amount} for invoice #${num} didn't go through, so nothing was paid. They can try again from the same pay link.`,
  },
};
