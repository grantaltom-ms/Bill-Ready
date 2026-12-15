import type { dashboard as en } from "../en/dashboard";

export const dashboard: typeof en = {
  connectTitle: "Conecta Stripe para recibir pagos por transferencia bancaria",
  connectBody: "Toma unos 5 minutos. Mientras tanto, puedes enviar facturas y registrar cheques.",
  outstanding: "Por cobrar",
  overdue: "Vencido",
  paidThisMonth: "Pagado este mes",
  readyToBill: (amount) => `${amount} en gastos por facturar`,
  projectCount: (n) => `${n} proyectos`,
  tapToBill: "toca para cobrarlos",
  newInvoice: "Nueva factura",
  recentInvoices: "Facturas recientes",
  all: "Todas",
  noInvoices: "Todavía no hay facturas. Agrega un cliente y luego crea tu primera factura.",
  due: (date) => `vence el ${date}`,
};
