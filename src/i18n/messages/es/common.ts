import type { common as en } from "../en/common";

export const common: typeof en = {
  appName: "Bill Ready",
  nav: {
    label: "Principal",
    home: "Inicio",
    projects: "Proyectos",
    invoices: "Facturas",
    customers: "Clientes",
    settings: "Configuración",
  },
  demoBanner: "Demo con datos de ejemplo. Los cambios pueden borrarse, y no se envía ni se cobra nada.",
  saving: "Guardando…",
  save: "Guardar",
  cancel: "Cancelar",
  edit: "Editar",
  delete: "Borrar",
  back: "Volver",
  optional: "Opcional",
  status: {
    draft: "borrador",
    sent: "enviada",
    paid: "pagada",
    overdue: "vencida",
    void: "anulada",
    opened: "abierta",
    transferPending: "transferencia pendiente",
    transferFailed: "transferencia fallida",
  },
  language: {
    label: "Idioma",
    setupHeading: "Idioma · Language",
    setupHint: "Bill Ready se muestra en el idioma que elijas. Puedes cambiarlo después en Configuración.",
    settingsHint: "El idioma en que ves Bill Ready. Las facturas y páginas de pago que ven tus clientes siguen en inglés.",
    choose: "Elige un idioma",
  },
  landing: {
    eyebrow: "Para contratistas",
    pitch: "Factura el trabajo desde tu camioneta. Cobra por transferencia bancaria. Dale a tu contador un archivo que se importa sin problemas a QuickBooks.",
    signIn: "Iniciar sesión",
    createAccount: "Crear cuenta",
  },
};
