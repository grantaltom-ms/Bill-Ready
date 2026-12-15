/**
 * Every contractor screen has to work in English and Spanish:
 *  - the two message files have the same keys, and each Spanish entry is the same kind of thing
 *    (text or a function taking the same number of values) as its English one,
 *  - Spanish entries are actually translated (not left as a copy of the English),
 *  - no contractor screen still has words typed straight into it instead of coming from the
 *    message files (customer-facing pages stay English on purpose and are left out).
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { MESSAGES } from "@/i18n/messages";
import { fmtDate } from "@/lib/money";

type Tree = { [k: string]: unknown };

function leaves(obj: unknown, prefix = ""): Map<string, unknown> {
  const out = new Map<string, unknown>();
  if (obj && typeof obj === "object" && !Array.isArray(obj)) {
    for (const [k, v] of Object.entries(obj as Tree)) {
      for (const [p, leaf] of leaves(v, prefix ? `${prefix}.${k}` : k)) out.set(p, leaf);
    }
  } else {
    out.set(prefix, obj);
  }
  return out;
}

const en = leaves(MESSAGES.en);
const es = leaves(MESSAGES.es);

/** Entries that are rightly the same in both languages (names, brands, formats). */
const SAME_IN_BOTH = new Set([
  "common.appName",
  "setup.addressPlaceholder", // a US street address example
]);
const SAME_OK = /^(Bill Ready|Stripe|QuickBooks|PDF|CSV|ACH|Home Depot|Subtotal|Total|[^A-Za-z]*)$/;

describe("message files", () => {
  it("have the same keys in English and Spanish", () => {
    expect([...es.keys()].sort()).toEqual([...en.keys()].sort());
  });

  it("have the same kind of entry for each key", () => {
    for (const [k, v] of en) {
      const s = es.get(k);
      expect(typeof s, k).toBe(typeof v);
      if (typeof v === "function") expect((s as (...a: unknown[]) => unknown).length, k).toBe(v.length);
    }
  });

  it("are translated: Spanish text is not a copy of the English", () => {
    const untranslated: string[] = [];
    for (const [k, v] of en) {
      if (typeof v !== "string" || SAME_IN_BOTH.has(k) || SAME_OK.test(v)) continue;
      if (es.get(k) === v) untranslated.push(`${k}: ${v}`);
    }
    expect(untranslated).toEqual([]);
  });

  it("have no empty entries", () => {
    for (const [lang, map] of [["en", en], ["es", es]] as const) {
      for (const [k, v] of map) {
        if (typeof v === "string") expect(v.trim(), `${lang}.${k}`).not.toBe("");
      }
    }
  });
});

describe("dates", () => {
  it("keep MM/DD/YYYY in English and spell the month in Spanish", () => {
    expect(fmtDate("2026-12-14", "en")).toBe("12/14/2026");
    expect(fmtDate("2026-12-14", "es")).toBe("14 dic 2026");
    expect(fmtDate("2027-01-05", "es")).toBe("5 ene 2027");
  });
});

// ---------- untranslated text left in contractor screens

const ROOT = path.resolve(__dirname, "../..");

/** Customer-facing: the invoice email, the pay page and the PDF stay in English for now. */
const CUSTOMER_FACING = [
  "src/app/pay/",
  "src/lib/pdf.tsx",
  "src/components/mock-checkout.tsx",
];

const WATCHED_ATTRS = new Set(["placeholder", "aria-label", "title", "alt", "label", "pendingText"]);
const HAS_WORDS = /[A-Za-zÀ-ÿ]{2,}/;
/** The logo is the product's name, the same in every language. */
const BRAND = /^(Bill|Ready|Bill Ready)$/;

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...tsxFiles(p));
    else if (e.name.endsWith(".tsx")) out.push(p);
  }
  return out;
}

/** Text a JSX expression would put straight on screen: "x", cond ? "a" : "b", ok && "c", `d ${e}`. */
function literalText(node: ts.Expression): string[] {
  if (ts.isParenthesizedExpression(node)) return literalText(node.expression);
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
  if (ts.isTemplateExpression(node)) return [node.head.text, ...node.templateSpans.map((s) => s.literal.text)];
  if (ts.isConditionalExpression(node)) return [...literalText(node.whenTrue), ...literalText(node.whenFalse)];
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) return literalText(node.right);
    if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) {
      return [...literalText(node.left), ...literalText(node.right)];
    }
  }
  return [];
}

function untranslated(file: string): string[] {
  const src = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const where = (n: ts.Node) => `${path.relative(ROOT, file)}:${src.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
  const flag = (n: ts.Node, text: string) => {
    if (HAS_WORDS.test(text) && !BRAND.test(text.trim())) found.push(`${where(n)}  ${text.trim().slice(0, 60)}`);
  };
  const visit = (n: ts.Node) => {
    if (ts.isJsxText(n)) flag(n, n.text);
    if (ts.isJsxExpression(n) && n.expression && (ts.isJsxElement(n.parent) || ts.isJsxFragment(n.parent))) {
      for (const t of literalText(n.expression)) flag(n, t);
    }
    if (ts.isJsxAttribute(n) && WATCHED_ATTRS.has(n.name.getText(src)) && n.initializer) {
      const init = n.initializer;
      if (ts.isStringLiteral(init)) flag(n, init.text);
      else if (ts.isJsxExpression(init) && init.expression) for (const t of literalText(init.expression)) flag(n, t);
    }
    ts.forEachChild(n, visit);
  };
  visit(src);
  return found;
}

describe("contractor screens", () => {
  const files = tsxFiles(path.join(ROOT, "src")).filter(
    (f) => !CUSTOMER_FACING.some((c) => path.relative(ROOT, f).startsWith(c)),
  );

  it("are checked", () => {
    expect(files.length).toBeGreaterThan(30);
  });

  it("take all their words from the message files", () => {
    expect(files.flatMap(untranslated)).toEqual([]);
  });

  it("would catch words typed straight into a screen", () => {
    const tmp = path.join(ROOT, "tests/unit/.tmp-i18n-probe.tsx");
    fs.writeFileSync(
      tmp,
      `export function P({ ok }: { ok: boolean }) {
        return <div><p>Hello there</p><input placeholder="Your name" />{ok ? "Saved" : null}<b>{"%"}</b></div>;
      }`,
    );
    try {
      expect(untranslated(tmp).map((l) => l.split("  ")[1])).toEqual(["Hello there", "Your name", "Saved"]);
    } finally {
      fs.rmSync(tmp);
    }
  });
});
