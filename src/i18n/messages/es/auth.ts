import type { auth as en } from "../en/auth";

export const auth: typeof en = {
  title: "Inicia sesión en Bill Ready",
  intro: "Sin contraseña. Te mandaremos por correo un enlace para iniciar sesión. ¿Primera vez aquí? El mismo botón crea tu cuenta.",
  email: "Correo",
  emailPlaceholder: "tu@empresa.com",
  sendLink: "Mándame un enlace para iniciar sesión",
  sending: "Enviando…",
  errors: {
    rateLimit:
      "Se mandaron demasiados correos para iniciar sesión hace poco. Espera unos minutos y vuelve a intentarlo, o usa el enlace más reciente que ya tienes en tu bandeja de entrada.",
    badEmail: "Ese correo electrónico no parece correcto.",
    linkFailed:
      "Ese enlace para iniciar sesión no funcionó. Puede que haya vencido, que ya se haya usado o que se haya abierto en otro navegador distinto al que lo pidió. Pide un enlace nuevo y ábrelo en este mismo dispositivo.",
    signInFailed: "No se pudo iniciar sesión. Pide un enlace nuevo y vuelve a intentarlo.",
  },
};
