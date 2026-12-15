import { cookies, headers } from "next/headers";
import type { Store } from "@/lib/db";
import { isTestMode } from "@/lib/mode";
import { recordActivity } from "@/lib/activity";
import type { Contractor, InvoiceWithDetails } from "@/lib/types";

/** Link checkers that mail systems run on every link (they aren't the customer opening it). */
const LINK_SCANNER = /bot|crawl|spider|slurp|preview|scanner|safelinks|proofpoint|mimecast|barracuda|facebookexternalhit|whatsapp|curl|wget|python-requests/i;

/**
 * The customer opened the invoice's pay page: remember when, and the first time, add it to the
 * invoice's activity and alert the contractor. Not counted when the contractor themselves opens
 * the link (signed in to this business), for drafts or void invoices, or for link scanners.
 * Never throws: a pay page must load even if this can't be saved.
 */
export async function noteCustomerView(
  store: Store,
  inv: InvoiceWithDetails & { contractor: Contractor },
  /** Tests pass the request details directly; the pay page reads them from the request. */
  request?: { userAgent: string; ownerPreview: boolean },
): Promise<void> {
  try {
    if (inv.status === "draft" || inv.status === "void") return;
    const ua = request ? request.userAgent : ((await headers()).get("user-agent") ?? "");
    if (!ua || LINK_SCANNER.test(ua)) return;
    if (request ? request.ownerPreview : await isOwnerViewing(store, inv.contractor_id)) return;
    const first = await store.markViewedAdmin(inv.id);
    if (first) await recordActivity(store, inv, "viewed");
  } catch (err) {
    console.error("Could not record invoice view", inv.id, err);
  }
}

async function isOwnerViewing(store: Store, contractorId: string): Promise<boolean> {
  if (isTestMode) {
    // The in-memory store has one signed-in user for every browser, so tests say "this is the
    // contractor" with a cookie instead.
    return (await cookies()).get("br_owner_preview")?.value === "1";
  }
  const user = await store.currentUser();
  if (!user) return false;
  const mine = await store.contractorForUser(user.id);
  return mine?.id === contractorId;
}
