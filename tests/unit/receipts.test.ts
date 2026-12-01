import { beforeEach, describe, expect, it } from "vitest";
import { allocateTax } from "@/lib/receipts/allocate";
import { SAMPLE_RECEIPT, toReading } from "@/lib/receipts/reader";
import { memoryStore, resetMemoryStore } from "@/lib/db/memory";

const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;

describe("allocateTax", () => {
  it("spreads tax in proportion and adds up to the cent", () => {
    const out = allocateTax(
      [
        { price: 41.2, taxed: true },
        { price: 18.97, taxed: true },
        { price: 16.48, taxed: true },
        { price: 1.89, taxed: true },
      ],
      8.05,
    );
    expect(sum(out)).toBe(86.59);
    expect(out[0]).toBeCloseTo(45.43, 2);
    expect(out[3]).toBeCloseTo(2.08, 2);
  });

  it("leaves untaxed items at their price", () => {
    const out = allocateTax(
      [
        { price: 10, taxed: true },
        { price: 5, taxed: false },
      ],
      1,
    );
    expect(out).toEqual([11, 5]);
  });

  it("spreads over everything when nothing is marked taxed", () => {
    const out = allocateTax(
      [
        { price: 10, taxed: false },
        { price: 10, taxed: false },
      ],
      1.01,
    );
    expect(sum(out)).toBe(21.01);
  });

  it("handles no tax and awkward splits", () => {
    expect(allocateTax([{ price: 3.33, taxed: true }], 0)).toEqual([3.33]);
    const out = allocateTax(
      [
        { price: 1, taxed: true },
        { price: 1, taxed: true },
        { price: 1, taxed: true },
      ],
      0.1,
    );
    expect(sum(out)).toBe(3.1);
  });
});

describe("toReading", () => {
  it("turns the sample into items with tax included", () => {
    const r = toReading(SAMPLE_RECEIPT, true);
    expect(r.vendor).toBe("Home Depot");
    expect(r.items.map((i) => i.description)).toContain("2x4 stud, 8 ft (x10)");
    expect(sum(r.items.map((i) => i.amount))).toBe(86.59);
    expect(r.sample).toBe(true);
  });

  it("rejects a reading with no items and cleans bad fields", () => {
    expect(() => toReading({ vendor: "X", items: [], tax: 0, total: 0 }, false)).toThrow();
    const r = toReading(
      { vendor: 42, date: "last tuesday", items: [{ description: "Tape", quantity: "two", line_total: "4.50", taxed: "yes" }], tax: "n/a", total: 4.5 },
      false,
    );
    expect(r.vendor).toBe("");
    expect(r.date).toBeNull();
    expect(r.items).toEqual([{ description: "Tape", amount: 4.5 }]);
  });
});

describe("costs from one receipt", () => {
  beforeEach(() => resetMemoryStore());

  async function setup() {
    const user = (await memoryStore.currentUser())!;
    const c = await memoryStore.createContractor(user.id, { business_name: "Test Co" });
    const cust = await memoryStore.createCustomer(c.id, { display_name: "Pat" });
    const p = await memoryStore.createProject(c.id, { customer_id: cust.id, name: "Deck" });
    const base = { expense_date: "2026-12-01", vendor: "Lumber Yard", billable: true, markup_pct: 0, taxable: false };
    const costs = await memoryStore.addReceiptCosts(
      c.id,
      p.id,
      [
        { ...base, description: "Boards", amount: 100 },
        { ...base, description: "Screws", amount: 20 },
      ],
      { bytes: new Uint8Array([1, 2, 3]), contentType: "image/jpeg", ext: "jpg" },
    );
    return { c, costs };
  }

  it("adds every kept item, all pointing at one stored receipt", async () => {
    const { c, costs } = await setup();
    expect(costs).toHaveLength(2);
    expect(costs[0].source).toBe("receipt_scan");
    expect(costs[0].receipt_path).toBe(costs[1].receipt_path);
    expect(await memoryStore.readReceipt(c.id, costs[0].receipt_path!)).not.toBeNull();
  });

  it("keeps the receipt until the last cost using it is gone", async () => {
    const { c, costs } = await setup();
    const path = costs[0].receipt_path!;
    await memoryStore.deleteExpense(c.id, costs[0].id);
    expect(await memoryStore.readReceipt(c.id, path)).not.toBeNull();
    await memoryStore.deleteExpense(c.id, costs[1].id);
    expect(await memoryStore.readReceipt(c.id, path)).toBeNull();
  });

  it("giving one cost its own receipt leaves the shared one for the others", async () => {
    const { c, costs } = await setup();
    const path = costs[0].receipt_path!;
    await memoryStore.saveReceipt(c.id, costs[0].id, { bytes: new Uint8Array([9]), contentType: "image/png", ext: "png" });
    expect(await memoryStore.readReceipt(c.id, path)).not.toBeNull();
  });
});

describe("Claude requests", () => {
  // Sonnet 5.5 answers a forced tool_choice ("tool" or "any") with a 400, so neither request may use one.
  it("receipt reading lets Claude choose the tool, with strict arguments", async () => {
    const { receiptRequestBody } = await import("@/lib/receipts/reader");
    const body = receiptRequestBody({ bytes: new Uint8Array([1, 2, 3]), contentType: "application/pdf" });
    expect(body.tool_choice).toEqual({ type: "auto" });
    expect(body.tools[0]).toMatchObject({ name: "record_receipt", strict: true, input_schema: { additionalProperties: false } });
    expect(body.messages[0].content[0]).toMatchObject({ type: "document" });
  });

  it("voice drafting lets Claude choose the tool, with strict arguments", async () => {
    const { draftRequestBody } = await import("@/lib/voice/providers");
    const body = draftRequestBody("notes");
    expect(body.tool_choice).toEqual({ type: "auto" });
    expect(body.tools[0]).toMatchObject({ name: "draft_invoice", strict: true, input_schema: { additionalProperties: false } });
  });
});
