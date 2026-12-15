import type { dashboard as en } from "../en/dashboard";

export const dashboard: typeof en = {
  connectTitle: "Conecta Stripe para recibir pagos por transferencia bancaria",
  connectBody: "Toma unos 5 minutos. Mientras tanto, puedes enviar facturas y registrar cheques.",
  readyToBill: (amount) => `${amount} en gastos por facturar`,
  projectCount: (n) => `${n} proyectos`,
  tapToBill: "toca para cobrarlos",
  newInvoice: "Nueva factura",
  noInvoices: "Todavía no hay facturas. Agrega un cliente y luego crea tu primera factura.",
  owedToYou: "Dinero que te deben",
  lateShare: (amount) => `${amount} está atrasado`,
  paidThisMonthLine: (amount) => `Pagado este mes: ${amount}`,
  addCost: "Agregar un gasto",
  needsAttention: "Necesita tu atención",
  nothingNeeded: "Nada necesita tu atención por ahora.",
  daysLate: (name, days) => `${name} lleva ${days} ${days === 1 ? "día" : "días"} de atraso`,
  transferFailed: (name) => `La transferencia bancaria de ${name} no se completó`,
  invoiceLine: (num, amount) => `Factura #${num} · ${amount}`,
};
