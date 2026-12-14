"use client";

import { useRef, useState } from "react";
import { readPastInvoiceAction } from "@/app/setup-actions";
import type { PastInvoiceReading } from "@/lib/invoice-import/reader";
import { shrinkImage } from "@/lib/shrink-image";

export const MAX_INVOICES_PER_PICK = 10;

/**
 * Pick several past invoices (photos or PDFs). Each is read one at a time so a phone upload
 * stays small; what was read goes back to the page, and nothing is saved here.
 */
export function PastInvoiceUpload({
  onRead,
  label = "Upload old invoices",
  readCount,
}: {
  onRead: (readings: PastInvoiceReading[]) => void;
  label?: string;
  /** How many invoices have been read so far, to show beside the button. */
  readCount: number;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ at: number; of: number } | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [note, setNote] = useState<string | null>(null);

  async function onPick(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (inputRef.current) inputRef.current.value = "";
    if (files.length === 0) return;
    const picked = files.slice(0, MAX_INVOICES_PER_PICK);
    setNote(files.length > picked.length ? `Read the first ${picked.length}. Pick the rest in another batch.` : null);
    setProblems([]);
    const readings: PastInvoiceReading[] = [];
    const failed: string[] = [];
    for (let i = 0; i < picked.length; i++) {
      setProgress({ at: i + 1, of: picked.length });
      const file = picked[i];
      try {
        const fd = new FormData();
        fd.set("invoice", await shrinkImage(file));
        const res = await readPastInvoiceAction(fd);
        if (res.ok) readings.push(res.reading);
        else failed.push(`${file.name}: ${res.error}`);
      } catch {
        failed.push(`${file.name}: couldn't upload. Check your connection and try again.`);
      }
    }
    setProgress(null);
    setProblems(failed);
    if (readings.length) onRead(readings);
  }

  const busy = progress !== null;
  return (
    <div className="space-y-2" data-testid="past-invoice-upload">
      <label className={`btn-secondary w-full ${busy ? "pointer-events-none opacity-60" : "cursor-pointer"}`}>
        {progress ? `Reading invoice ${progress.at} of ${progress.of}…` : readCount > 0 ? "Add more invoices" : label}
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="image/*,application/pdf"
          className="hidden"
          style={{ display: "none" }}
          data-testid="past-invoice-input"
          disabled={busy}
          onChange={(e) => onPick(e.currentTarget.files)}
        />
      </label>
      {readCount > 0 && !busy && (
        <p className="text-sm text-muted" data-testid="invoices-read">
          Read {readCount} {readCount === 1 ? "invoice" : "invoices"}. The files aren&apos;t kept.
        </p>
      )}
      {note && <p className="text-sm text-muted">{note}</p>}
      {problems.length > 0 && (
        <div role="alert" className="callout callout-error text-sm">
          {problems.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      )}
    </div>
  );
}
