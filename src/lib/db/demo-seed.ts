import type { Store } from "./store";
import { expenseToLine } from "@/lib/expenses";

/**
 * Sample business for demo previews: two customers, two jobs, a mix of costs
 * (marked up, at cost, taxable, not billed) and one sent invoice built from costs.
 * Only ever written to the in-memory store.
 */
export async function seedDemo(store: Store, userId: string) {
  const day = (offset: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return d.toISOString().slice(0, 10);
  };

  const c = await store.createContractor(userId, {
    business_name: "Northline Remodeling (demo)",
    email: "office@example.com",
    phone: "(206) 555-0142",
    address: "1200 Example Ave, Seattle, WA",
  });
  await store.updateContractor(c.id, { default_tax_rate: 0.1 });

  const dana = await store.createCustomer(c.id, {
    display_name: "Dana Whitfield",
    email: "dana@example.com",
    phone: "(206) 555-0187",
    service_address: "4410 Sample St, Seattle, WA",
  });
  const lakeview = await store.createCustomer(c.id, {
    display_name: "Lakeview Apartments",
    company: "Lakeview Apartments LLC",
    email: "manager@example.com",
    service_address: "800 Lakeview Blvd, Seattle, WA",
  });

  const kitchen = await store.createProject(c.id, {
    customer_id: dana.id,
    name: "Whitfield kitchen remodel",
    site_address: "4410 Sample St, Seattle, WA",
  });
  const add = (projectId: string, e: { date: number; vendor?: string; description: string; amount: number; markup?: number; taxable?: boolean; billable?: boolean }) =>
    store.createExpense(c.id, projectId, {
      expense_date: day(e.date),
      vendor: e.vendor ?? null,
      description: e.description,
      amount: e.amount,
      billable: e.billable ?? true,
      markup_pct: e.markup ?? 0,
      taxable: e.taxable ?? false,
    });

  const cabinets = await add(kitchen.id, { date: -12, vendor: "Home Depot", description: "Shaker cabinets", amount: 4200, markup: 15, taxable: true });
  const slab = await add(kitchen.id, { date: -10, vendor: "Pacific Stone", description: "Quartz countertop slab", amount: 2850, taxable: true });
  await add(kitchen.id, { date: -6, vendor: "Rainier Plumbing", description: "Plumbing subcontract", amount: 1600 });
  await add(kitchen.id, { date: -6, vendor: "City permit office", description: "Building permit", amount: 385 });
  await add(kitchen.id, { date: -14, vendor: "Waste Haulers", description: "Dumpster rental", amount: 450, billable: false });

  const bath = await store.createProject(c.id, {
    customer_id: lakeview.id,
    name: "Unit 12 bathroom refresh",
    site_address: "800 Lakeview Blvd, Unit 12, Seattle, WA",
  });
  await add(bath.id, { date: -3, vendor: "Lowe's", description: "Vanity and faucet", amount: 680, markup: 20, taxable: true });
  await add(bath.id, { date: -2, vendor: "Tile Shop", description: "Floor tile and grout", amount: 410, markup: 20, taxable: true });

  const inv = await store.createInvoice(c.id, {
    customer_id: dana.id,
    project_id: kitchen.id,
    issue_date: day(-5),
    due_date: day(9),
    tax_rate: 0.1,
    notes: "Thanks for choosing Northline. Payment by bank transfer.",
    lines: [expenseToLine(cabinets), expenseToLine(slab), { description: "Install labor", quantity: 24, rate: 85, taxable: false }],
  });
  await store.setInvoiceStatus(c.id, inv.id, "sent", { sent_at: new Date(Date.now() - 5 * 864e5).toISOString() });
}
