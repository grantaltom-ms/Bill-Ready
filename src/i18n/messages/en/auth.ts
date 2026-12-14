/** Sign-in page and sign-in errors. */
export const auth = {
  title: "Sign in to Bill Ready",
  intro: "No password. We'll email you a sign-in link. New here? Same button creates your account.",
  email: "Email",
  emailPlaceholder: "you@company.com",
  sendLink: "Email me a sign-in link",
  sending: "Sending…",
  errors: {
    rateLimit:
      "Too many sign-in emails were sent recently. Wait a few minutes, then try again — or use the most recent link already in your inbox.",
    badEmail: "That email address doesn't look right.",
    linkFailed:
      "That sign-in link didn't work. It may have expired, been used already, or been opened in a different browser than the one you requested it from. Request a new link and open it on this same device.",
    signInFailed: "Sign-in didn't complete. Request a new link and try again.",
  },
};
