import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryStore, resetMemoryStore } from "@/lib/db/memory";
import { seedDemo } from "@/lib/db/demo-seed";

describe("mode guard", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function load(env: Record<string, string>) {
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    vi.resetModules();
    return import("@/lib/mode");
  }

  it("turns demo on for a preview link by default", async () => {
    const m = await load({ BILLREADY_DEMO: "", VERCEL_ENV: "preview", BILLREADY_TEST_MODE: "" });
    expect(m.isDemoMode).toBe(true);
    expect(m.isTestMode).toBe(true);
  });

  it("lets a preview opt out of demo", async () => {
    const m = await load({ BILLREADY_DEMO: "0", VERCEL_ENV: "preview", BILLREADY_TEST_MODE: "" });
    expect(m.isDemoMode).toBe(false);
    expect(m.isTestMode).toBe(false);
  });

  it("turns demo on anywhere with the flag", async () => {
    const m = await load({ BILLREADY_DEMO: "1", VERCEL_ENV: "", BILLREADY_TEST_MODE: "" });
    expect(m.isDemoMode).toBe(true);
  });

  it("never runs demo or test mode in production", async () => {
    const m = await load({ BILLREADY_DEMO: "1", BILLREADY_TEST_MODE: "1", VERCEL_ENV: "production" });
    expect(m.isDemoMode).toBe(false);
    expect(m.isTestMode).toBe(false);
  });

  it("is off when nothing is set", async () => {
    const m = await load({ BILLREADY_DEMO: "", BILLREADY_TEST_MODE: "", VERCEL_ENV: "" });
    expect(m.isDemoMode).toBe(false);
    expect(m.isTestMode).toBe(false);
  });
});

describe("demo sample data", () => {
  beforeEach(() => resetMemoryStore());

  async function seeded() {
    const user = (await memoryStore.currentUser())!;
    await seedDemo(memoryStore, user.id);
    const c = (await memoryStore.contractorForUser(user.id))!;
    return { c, projects: await memoryStore.listProjects(c.id) };
  }

  it("creates two jobs, one sent invoice and costs waiting to bill", async () => {
    const { c, projects } = await seeded();
    expect(c.default_tax_rate).toBe(0.1);
    expect(projects.map((p) => p.name).sort()).toEqual(["Unit 12 bathroom refresh", "Whitfield kitchen remodel"]);
    const invoices = await memoryStore.listInvoices(c.id);
    expect(invoices).toHaveLength(1);
    expect(invoices[0].status).toBe("sent");

    const kitchen = projects.find((p) => p.name.startsWith("Whitfield"))!;
    // Plumbing 1600 + permit 385 still waiting, at cost; the dumpster is never billed.
    expect(kitchen.unbilled_charge).toBe(1985);
    const bath = projects.find((p) => p.name.startsWith("Unit 12"))!;
    // (680 + 410) with 20% markup.
    expect(bath.unbilled_charge).toBe(1308);
  });

  it("will not bill a sample cost twice", async () => {
    const { c, projects } = await seeded();
    const kitchen = projects.find((p) => p.name.startsWith("Whitfield"))!;
    const billed = (await memoryStore.listExpenses(c.id, kitchen.id)).find((e) => e.invoice_id)!;
    await expect(
      memoryStore.createInvoice(c.id, {
        customer_id: kitchen.customer_id,
        project_id: kitchen.id,
        issue_date: "2026-12-01",
        due_date: "2026-12-15",
        tax_rate: 0.1,
        notes: null,
        lines: [{ description: "again", quantity: 1, rate: 1, taxable: false, expense_id: billed.id }],
      }),
    ).rejects.toThrow(/already billed/);
  });
});
