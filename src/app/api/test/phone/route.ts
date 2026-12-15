export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { isTestMode } from "@/lib/db";
import { phoneOtpMock } from "@/lib/phone-auth/mock";

/** Test mode only (404 elsewhere, previews included): the pretend texting service behind sign-in codes. */
function allowed() {
  return isTestMode && process.env.BILLREADY_TEST_MODE === "1";
}

/** The texts that "went out", newest last. */
export async function GET() {
  if (!allowed()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ texts: phoneOtpMock().outbox });
}

/** Body: { advance: seconds } moves the texting service's clock (to expire codes or skip the wait). */
export async function POST(req: Request) {
  if (!allowed()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { advance?: unknown } | null;
  if (!body || typeof body.advance !== "number" || body.advance < 0) {
    return NextResponse.json({ error: "Send { advance: seconds }" }, { status: 400 });
  }
  phoneOtpMock().advance(body.advance);
  return NextResponse.json({ ok: true });
}
