import { NextResponse } from "next/server";
import { getStore } from "@/lib/db";
import { todayISO } from "@/lib/money";
import { normalizeDraft } from "@/lib/voice/draft";
import { MAX_AUDIO_BYTES, draftFromTranscript, transcribeAudio } from "@/lib/voice/providers";
import { toLocale } from "@/i18n/config";
import { getT } from "@/i18n/server";

export const dynamic = "force-dynamic";

/** Recording in, draft invoice out. Nothing is saved here; the contractor reviews first. */
export async function POST(request: Request) {
  const store = getStore();
  // Messages follow the language on screen; listening follows the language saved on the account.
  const t = await getT();
  const m = t.invoices.voice;
  const user = await store.currentUser();
  if (!user) return NextResponse.json({ error: m.signInAgain }, { status: 401 });
  const contractor = await store.contractorForUser(user.id);
  if (!contractor) return NextResponse.json({ error: m.setupFirst }, { status: 403 });
  // The account's language, so a new phone or a leftover cookie can't make it listen for the wrong one.
  const locale = toLocale(contractor.locale);

  const form = await request.formData().catch(() => null);
  const audio = form?.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0) {
    return NextResponse.json({ error: m.noRecording }, { status: 400 });
  }
  if (audio.size > MAX_AUDIO_BYTES) {
    return NextResponse.json({ error: m.tooLong }, { status: 413 });
  }

  try {
    const ext = audio.type.includes("mp4") ? "m4a" : audio.type.includes("ogg") ? "ogg" : "webm";
    const transcript = await transcribeAudio(audio, `invoice.${ext}`, locale);
    if (!transcript.trim()) {
      return NextResponse.json({ error: m.noWords }, { status: 422 });
    }
    const customers = await store.listCustomers(contractor.id);
    const raw = await draftFromTranscript(transcript, todayISO(), customers.map((c) => c.display_name), locale);
    const draft = normalizeDraft(raw, customers, t);
    return NextResponse.json({ transcript, draft });
  } catch (err) {
    // Log the reason, never the transcript or customer names.
    console.error("[voice] drafting failed:", err instanceof Error ? err.message : "unknown error");
    return NextResponse.json({ error: m.failed }, { status: 502 });
  }
}
