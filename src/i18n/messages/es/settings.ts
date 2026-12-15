import type { settings as en } from "../en/settings";

export const settings: typeof en = {
  title: "Configuración",
  onlinePayments: "Pagos en línea",
  stripeConnected:
    "Stripe está conectado. Tus clientes pueden pagar facturas en línea por transferencia bancaria (ACH), y el dinero llega a tu banco.",
  stripeConnect: (feePct) =>
    `Conecta una cuenta de Stripe para que tus clientes paguen facturas en línea por transferencia bancaria (ACH). No se aceptan tarjetas. Stripe verifica tu identidad y tu banco; Bill Ready nunca ve los datos de tu banco. A cada pago en línea se le suma una comisión de plataforma de ${feePct}% además de la comisión de Stripe.`,
  finishStripe: "Terminar de configurar Stripe",
  connectStripe: "Conectar Stripe",
  openingStripe: "Abriendo Stripe…",
  businessDetails: "Datos del negocio",
  businessName: "Nombre del negocio",
  email: "Correo",
  phone: "Teléfono",
  address: "Dirección",
  taxRate: "Tasa de impuesto sobre las ventas por defecto (%)",
  taxRateHint: "En Seattle es 10.35%. Solo se cobra impuesto en las líneas que marques con impuesto.",
  quickbooks: "Exportar a QuickBooks Online",
  quickbooksBody:
    "Archivos CSV listos para el importador de QuickBooks. Importa primero los clientes, luego las facturas y luego los pagos. Los nombres de los clientes tienen que ser iguales a los de QuickBooks: pon un “Nombre en QuickBooks” a cualquier cliente que sea diferente.",
  exportCustomers: "Clientes",
  exportInvoices: "Facturas",
  exportPayments: "Pagos",
  signOut: "Cerrar sesión",
};
