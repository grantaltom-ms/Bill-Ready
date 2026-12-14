export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { isTestMode } from "@/lib/db";
import { setTestRate } from "@/lib/tax/wa-rates";

/**
 * Test-mode only: pretend Washington DOR changed one location's rate, so e2e tests can
 * check that an invoice is re-priced before it's sent. 404 outside test mode.
 * Body: { code: "1725", rate: 0.103 } — rate null puts it back.
 */
export async function POST(req: Request) {
  if (!isTestMode || process.env.BILLREADY_TEST_MODE !== "1") return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { code?: unknown; rate?: unknown } | null;
  if (!body || typeof body.code !== "string" || !(body.rate === null || typeof body.rate === "number")) {
    return NextResponse.json({ error: "Send { code, rate }" }, { status: 400 });
  }
  setTestRate(body.code, body.rate as number | null);
  return NextResponse.json({ ok: true });
}
