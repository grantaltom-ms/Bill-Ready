"use client";

import { useRef, useState } from "react";
import { readPastInvoiceAction } from "@/app/setup-actions";
import type { PastInvoiceReading } from "@/lib/invoice-import/reader";
import { shrinkImage } from "@/lib/shrink-image";
import { useT } from "@/i18n/client";

export const MAX_INVOICES_PER_PICK = 10;

/**
 * Pick several past invoices (photos or PDFs). Each is read one at a time so a phone upload
 * stays small; what was read goes back to the page, and nothing is saved here.
 */
export function PastInvoiceUpload({
  onRead,
  label,
  readCount,
}: {
  onRead: (readings: PastInvoiceReading[]) => void;
  label?: string;
  /** How many invoices have been read so far, to show beside the button. */
  readCount: number;
}) {
  const t = useT();
  const tu = t.setup.upload;
  const inputRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ at: number; of: number } | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [note, setNote] = useState<string | null>(null);

  async function onPick(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (inputRef.current) inputRef.current.value = "";
    if (files.length === 0) return;
    const picked = files.slice(0, MAX_INVOICES_PER_PICK);
    setNote(files.length > picked.length ? tu.firstOnly(picked.length) : null);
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
        else failed.push(tu.problem(file.name, res.error));
      } catch {
        failed.push(tu.problem(file.name, tu.uploadFailed));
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
        {progress ? tu.reading(progress.at, progress.of) : readCount > 0 ? tu.addMore : (label ?? tu.label)}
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
          {tu.read(readCount)}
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
