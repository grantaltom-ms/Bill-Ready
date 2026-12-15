import { describe, expect, it } from "vitest";
import { billedAmount, expenseLabel, expenseToLine, isBillable, markupAmount, pricingLabel, projectTotals } from "@/lib/expenses";
import { computeTotals } from "@/lib/money";
import type { Expense } from "@/lib/types";
import { MESSAGES } from "@/i18n/messages";

let n = 0;
function cost(p: Partial<Expense>): Expense {
  n++;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    contractor_id: "c",
    project_id: "p",
    expense_date: "2026-11-30",
    vendor: null,
    description: `Cost ${n}`,
    amount: 100,
    billable: true,
    markup_pct: 0,
    taxable: false,
    source: "manual",
    source_ref: null,
    receipt_path: null,
    invoice_id: null,
    created_at: "2026-11-30T00:00:00Z",
    updated_at: "2026-11-30T00:00:00Z",
    ...p,
  };
}

describe("billedAmount", () => {
  it("passes through at cost with no markup", () => {
    expect(billedAmount({ amount: 412.37, markup_pct: 0 })).toBe(412.37);
  });
  it("adds the markup and rounds to cents", () => {
    expect(billedAmount({ amount: 100, markup_pct: 15 })).toBe(115);
    expect(billedAmount({ amount: 33.33, markup_pct: 12.5 })).toBe(37.5);
    expect(billedAmount({ amount: 19.99, markup_pct: 10 })).toBe(21.99);
    expect(markupAmount({ amount: 19.99, markup_pct: 10 })).toBe(2);
  });
});

describe("expenseToLine", () => {
  it("makes one line at the marked-up price, keeping the tax choice and a link back", () => {
    const e = cost({ description: "Tile", vendor: "Home Depot", amount: 200, markup_pct: 20, taxable: true });
    expect(expenseToLine(e)).toEqual({ description: "Tile (Home Depot)", quantity: 1, rate: 240, taxable: true, expense_id: e.id });
    expect(expenseLabel({ description: "Dump fee", vendor: null })).toBe("Dump fee");
  });
});

describe("pricingLabel and isBillable", () => {
  it("describes each choice", () => {
    const en = MESSAGES.en;
    expect(pricingLabel(cost({}), en)).toBe("At cost");
    expect(pricingLabel(cost({ markup_pct: 15, taxable: true }), en)).toBe("+15% markup · taxable");
    expect(pricingLabel(cost({ billable: false }), en)).toBe("Not billed");
  });
  it("speaks Spanish when the contractor picked it", () => {
    const es = MESSAGES.es;
    expect(pricingLabel(cost({}), es)).toBe("Al costo");
    expect(pricingLabel(cost({ markup_pct: 12.5, taxable: true }), es)).toBe("+12.5% de margen · con impuesto");
    expect(pricingLabel(cost({ billable: false }), es)).toBe("No se cobra");
  });
  it("only unbilled, billable costs can be billed", () => {
    expect(isBillable(cost({}))).toBe(true);
    expect(isBillable(cost({ invoice_id: "inv" }))).toBe(false);
    expect(isBillable(cost({ billable: false }))).toBe(false);
  });
});

describe("projectTotals", () => {
  it("splits spent, billed and still-to-bill", () => {
    const t = projectTotals([
      cost({ amount: 100 }),
      cost({ amount: 200, markup_pct: 15 }),
      cost({ amount: 50, billable: false }),
      cost({ amount: 80, invoice_id: "inv-1" }),
    ]);
    expect(t).toEqual({ cost: 430, billableCost: 380, billedCost: 80, unbilledCost: 300, unbilledCharge: 330, unbilledCount: 2 });
  });

  it("stays exact to the cent over many small costs", () => {
    const many = Array.from({ length: 300 }, () => cost({ amount: 0.1, markup_pct: 10 }));
    const t = projectTotals(many);
    expect(t.cost).toBe(30);
    expect(t.unbilledCharge).toBe(33); // 0.11 each
    expect(t.unbilledCount).toBe(300);
  });
});

describe("costs flowing into invoice totals", () => {
  it("taxes only the costs marked taxable", () => {
    const lines = [cost({ amount: 100, markup_pct: 15, taxable: true }), cost({ amount: 50 })].map(expenseToLine);
    const totals = computeTotals({ lines, taxRate: 0.1 });
    expect(totals.subtotal).toBe(165);
    expect(totals.tax_amount).toBe(11.5);
    expect(totals.total).toBe(176.5);
  });
});
