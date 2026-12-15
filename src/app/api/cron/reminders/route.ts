export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { getStore } from "@/lib/db";
import { isTestMode } from "@/lib/mode";
import { runReminders } from "@/lib/reminder-job";
import { todaySeattle } from "@/lib/reminders";

export const runtime = "nodejs";

/**
 * Vercel Cron calls this once a day (vercel.json) with "Authorization: Bearer $CRON_SECRET".
 * Without CRON_SECRET set, nothing runs (so no one can trigger reminders from outside).
 * Test mode only: no secret needed, and ?today=YYYY-MM-DD stands in for the date.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const authorized = isTestMode || (secret && request.headers.get("authorization") === `Bearer ${secret}`);
  if (!authorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const asked = new URL(request.url).searchParams.get("today");
  const today = isTestMode && asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : todaySeattle();
  const run = await runReminders(getStore(), today);
  if (run.failed.length) console.error("Some reminders failed", run.failed);
  return NextResponse.json({ today: run.today, sent: run.sent.length, failed: run.failed.length, skipped: run.skipped });
}
