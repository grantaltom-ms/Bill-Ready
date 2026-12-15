import type { Messages } from "@/i18n/messages";
import type { PhoneAuthError } from "./errors";

/** The contractor-language sentence for a texted-code problem. */
export function phoneErrorText(t: Messages, error: PhoneAuthError): string {
  const e = t.auth.phone.errors;
  return error.kind === "wait" ? e.wait(error.seconds) : e[error.kind];
}
