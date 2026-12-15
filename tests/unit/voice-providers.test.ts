import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Run the real provider code (not test mode), with fetch mocked so nothing paid is called.
vi.mock("@/lib/db", () => ({ isTestMode: false }));

import {
  WHISPER_HINTS,
  draftFromTranscript,
  draftPrompt,
  transcribeAudio,
  transcriptionForm,
} from "@/lib/voice/providers";

const audio = () => new Blob([new Uint8Array(2000)], { type: "audio/webm" });

type Call = { url: string; init: RequestInit };
let calls: Call[];

function mockFetch(reply: (url: string) => unknown) {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(reply(url)), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
}

beforeEach(() => {
  vi.stubEnv("OPENAI_API_KEY", "test-openai");
  vi.stubEnv("ANTHROPIC_API_KEY", "test-anthropic");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("transcriptionForm", () => {
  it("tells Whisper to listen for Spanish, with a Spanish hint, for a Spanish contractor", () => {
    const f = transcriptionForm(audio(), "invoice.webm", "es");
    expect(f.get("language")).toBe("es");
    expect(f.get("prompt")).toBe(WHISPER_HINTS.es);
    expect(String(f.get("prompt"))).toContain("más impuesto");
    expect(f.get("model")).toBe("whisper-1");
  });
  it("keeps English for an English contractor", () => {
    const f = transcriptionForm(audio(), "invoice.webm", "en");
    expect(f.get("language")).toBe("en");
    expect(f.get("prompt")).toBe(WHISPER_HINTS.en);
  });
});

describe("transcribeAudio", () => {
  it("sends the contractor's language to Whisper, call after call", async () => {
    mockFetch(() => ({ text: "Dos horas de mano de obra a 85 dólares." }));
    for (const locale of ["es", "en", "es"] as const) {
      await transcribeAudio(audio(), "invoice.webm", locale);
    }
    expect(calls.map((c) => (c.init.body as FormData).get("language"))).toEqual(["es", "en", "es"]);
    expect(calls.every((c) => c.url === "https://api.openai.com/v1/audio/transcriptions")).toBe(true);
  });
  it("defaults to English when no language is given", async () => {
    mockFetch(() => ({ text: "Two hours of labor." }));
    expect(await transcribeAudio(audio(), "invoice.webm")).toBe("Two hours of labor.");
    expect((calls[0].init.body as FormData).get("language")).toBe("en");
  });
});

describe("draftPrompt", () => {
  const transcript = "Factura para José Peña. Dos horas de mano de obra a 85, más impuesto.";
  it("asks Claude to keep Spanish words, read Spanish numbers and spot Spanish tax words", () => {
    const p = draftPrompt(transcript, "2026-12-15", ["José Peña"], "es");
    expect(p).toContain("The contractor spoke Spanish");
    expect(p).toContain("don't translate");
    expect(p).toContain("ochenta y cinco");
    expect(p).toContain("Más impuesto");
    expect(p).toContain("Known customers: José Peña.");
    // The transcript stays last, fenced off as data.
    expect(p.trim().endsWith(`<transcript>\n${transcript}\n</transcript>`)).toBe(true);
  });
  it("adds nothing about Spanish for English", () => {
    const p = draftPrompt("Two hours of labor at 85.", "2026-12-15", [], "en");
    expect(p).not.toContain("Spanish");
    expect(p).toContain("Known customers: none yet.");
  });
});

describe("draftFromTranscript", () => {
  it("sends the Spanish instructions to Claude and returns the tool call's draft", async () => {
    const draft = {
      customer_name: "José Peña",
      notes: "",
      lines: [{ description: "Mano de obra", quantity: 2, rate: 85, taxable: false }],
    };
    mockFetch(() => ({ content: [{ type: "tool_use", input: draft }] }));
    const out = await draftFromTranscript("Dos horas de mano de obra a 85.", "2026-12-15", ["José Peña"], "es");
    expect(out).toEqual(draft);
    expect(calls[0].url).toBe("https://api.anthropic.com/v1/messages");
    const body = JSON.parse(String(calls[0].init.body)) as { messages: { content: string }[] };
    expect(body.messages[0].content).toContain("The contractor spoke Spanish");
  });
});
