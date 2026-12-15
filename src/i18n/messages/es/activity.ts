import type { activity as en } from "../en/activity";

export const activity: typeof en = {
  tracker: {
    heading: "Cómo va",
    sent: "Enviada",
    opened: "Abierta",
    paymentStarted: "Pago iniciado",
    paid: "Dinero recibido",
    bounced: "Pago rechazado",
    notYet: "Todavía no",
    openedHint: "Cuenta cuando tu cliente abre el enlace de pago de la factura.",
  },
  timeline: {
    heading: "Actividad",
    empty: "Nada todavía. La actividad aparece aquí cuando envías la factura.",
    sent: "Factura enviada",
    viewed: "El cliente abrió la factura",
    reminder: (step) =>
      step < 0
        ? `Recordatorio enviado (${-step} ${-step === 1 ? "día" : "días"} antes del vencimiento)`
        : step === 0
          ? "Recordatorio enviado (vence hoy)"
          : `Recordatorio enviado (${step} ${step === 1 ? "día" : "días"} de atraso)`,
    paymentStarted: (amount) => `Se inició una transferencia bancaria de ${amount}`,
    paymentReceived: (amount) => `Llegó un pago de ${amount}`,
    paymentFailed: (amount) => `Se rechazó una transferencia bancaria de ${amount}`,
  },
  reminders: {
    heading: "Recordatorios de pago",
    offForBusiness: "Los recordatorios automáticos están apagados. Actívalos en Configuración y elige cuándo se envían.",
    openSettings: "Configurar recordatorios",
    paused: "Esta factura no recibe recordatorios automáticos.",
    include: "Incluir en los recordatorios",
    leaveOut: "Sacar de los recordatorios",
    next: (date) => `Próximo recordatorio por correo: ${date}.`,
    noneLeft: "No quedan recordatorios programados para esta factura.",
    notOut: "Los recordatorios empiezan cuando envías la factura.",
    noEmail: "Este cliente no tiene correo, así que no se le pueden enviar recordatorios.",
    pending: "No se envían recordatorios mientras hay una transferencia bancaria en camino.",
    done: "Recordatorios detenidos: no se debe nada.",
    savedOn: "Esta factura recibirá recordatorios.",
    savedOff: "Esta factura no recibirá recordatorios.",
  },
  settings: {
    heading: "Recordatorios de pago y avisos",
    body: "Bill Ready puede mandarle a tu cliente un recordatorio amable por correo, con el enlace de pago, cuando una factura está por vencer o atrasada. Los recordatorios se detienen en cuanto la factura se paga, se anula o hay una transferencia bancaria en camino.",
    enable: "Enviar recordatorios de pago automáticos",
    when: "Cuándo enviarlos",
    step: (d) =>
      d < 0
        ? `${-d} ${-d === 1 ? "día" : "días"} antes del vencimiento`
        : d === 0
          ? "El día que vence"
          : `${d} ${d === 1 ? "día" : "días"} después del vencimiento`,
    alerts: "Avisarme por correo cuando un cliente abre una factura, inicia un pago, paga o se rechaza un pago",
    alertsHint: (email) =>
      email ? `Los avisos llegan a ${email}.` : "Agrega el correo de tu negocio arriba para recibir avisos.",
    pickOne: "Elige al menos un momento para enviar recordatorios.",
    saved: "Recordatorios guardados.",
  },
  alert: {
    openInvoice: "Abrir la factura",
    viewedSubject: (num, customer) => `${customer} abrió la factura #${num}`,
    viewedBody: (num, customer, amount) => `${customer} acaba de abrir la factura #${num} (${amount} por cobrar).`,
    startedSubject: (num, customer) => `${customer} empezó a pagar la factura #${num}`,
    startedBody: (num, customer, amount) =>
      `${customer} inició una transferencia bancaria de ${amount} para la factura #${num}. Las transferencias tardan unos 4 días hábiles. Te avisaremos cuando llegue el dinero.`,
    paidSubject: (num, customer) => `Dinero recibido: factura #${num} de ${customer}`,
    paidBody: (num, customer, amount) => `Llegó el pago de ${amount} de ${customer} para la factura #${num}.`,
    failedSubject: (num, customer) => `Pago rechazado: factura #${num} de ${customer}`,
    failedBody: (num, customer, amount) =>
      `La transferencia bancaria de ${amount} de ${customer} para la factura #${num} no se completó, así que no se pagó nada. Puede intentarlo de nuevo con el mismo enlace de pago.`,
  },
};
