import { expect, test, type Page } from "@playwright/test";

/**
 * Core flow for project costs: make a project → log costs at cost, with markup + tax, and
 * not billed → tick the ones to bill → they land on an invoice as editable lines with the
 * right totals → they show as billed and can't be billed twice → removing a line or voiding
 * the invoice frees them → bill again. Then keep going, because the bugs that matter show
 * up on the tenth cost, not the first.
 */

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ request }) => {
  await request.post("/api/test/reset");
});

async function submit(page: Page, name: string) {
  const btn = page.getByRole("button", { name, exact: true });
  await expect(btn).toHaveAttribute("data-hydrated", "true");
  await btn.click();
}

async function signIn(page: Page) {
  await page.goto("/login?method=email");
  await page.getByLabel("Email", { exact: true }).fill("kim@evergreenbuild.com");
  await submit(page, "Email me a sign-in link");
  // Test mode signs straight in; a new business lands on onboarding, a set-up one on the dashboard.
  // (The URL passes through /dashboard on the way to /onboarding, so wait for the page itself.)
  const businessName = page.getByLabel("Business name");
  await expect(businessName.or(page.getByRole("navigation", { name: "Main" }))).toBeVisible();
  if (await businessName.isVisible()) {
    await page.getByLabel("Business name").fill("Evergreen Build Co");
    await page.getByLabel("Phone").fill("206-555-0142");
    await submit(page, "Continue");
    await expect(page).toHaveURL(/\/dashboard/);
  }
}

async function addCustomer(page: Page, name: string) {
  await page.goto("/customers/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Email", { exact: true }).fill(`${name.split(" ")[0].toLowerCase()}@example.com`);
  await submit(page, "Save customer");
  await expect(page).toHaveURL(/\/customers\/[0-9a-f-]+$/);
  return page.url().split("/").pop()!;
}

async function newProject(page: Page, customerId: string, name: string) {
  await page.goto(`/projects/new?customer=${customerId}`);
  await expect(page.getByLabel("Customer")).toHaveValue(customerId);
  await page.getByLabel("Project name").fill(name);
  await submit(page, "Create project");
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]+$/);
  await expect(page.getByRole("heading", { name })).toBeVisible();
  return page.url().split("/").pop()!;
}

type Pricing = "At cost" | "With markup" | "Don't bill";
async function addCost(
  page: Page,
  c: { desc: string; vendor?: string; amount: string; pricing?: Pricing; markup?: string; taxable?: boolean; receipt?: boolean },
) {
  const form = page.getByTestId("expense-form");
  await expect(form).toHaveAttribute("data-ready", "true");
  const rowsBefore = await page.getByTestId("expense-row").count();
  await form.getByLabel("What was it?").fill(c.desc);
  if (c.vendor) await form.getByLabel("Where from").fill(c.vendor);
  await form.getByLabel("You paid").fill(c.amount);
  await form.getByText(c.pricing ?? "At cost", { exact: true }).click();
  if (c.markup) await form.getByLabel("Markup %").fill(c.markup);
  if (c.taxable) await form.getByLabel("Charge sales tax on this").check();
  if (c.receipt) {
    await form.getByLabel("Receipt photo (optional)").setInputFiles({
      name: "receipt.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
        "base64",
      ),
    });
  }
  await submit(page, "Add cost");
  await expect(page.getByRole("status")).toContainText("Cost added");
  await expect(page.getByTestId("expense-row")).toHaveCount(rowsBefore + 1);
  // the form clears for the next receipt
  await expect(form.getByLabel("What was it?")).toHaveValue("");
}

function row(page: Page, desc: string) {
  return page.getByTestId("expense-row").filter({ has: page.getByText(desc, { exact: true }) });
}

async function costId(page: Page, desc: string) {
  return row(page, desc).locator('input[name="expense_id"]').getAttribute("value");
}

/** On a phone the page must not be wider than the screen (no sideways scrolling or zoom-out). */
async function expectNoSideways(page: Page) {
  const w = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, screen: window.innerWidth }));
  expect(w.page, `page is ${w.page}px wide on a ${w.screen}px screen`).toBeLessThanOrEqual(w.screen);
}

let projectId = "";
let customerId = "";

test("log costs on a project, bill the chosen ones, and never bill one twice", async ({ page }) => {
  await signIn(page);
  customerId = await addCustomer(page, "Dana Whitfield");

  // --- empty states
  await page.goto("/projects");
  await expect(page.getByText("No projects yet")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Projects" })).toHaveAttribute("aria-current", "page");

  projectId = await newProject(page, customerId, "Unit 4 bathroom remodel");
  await expect(page.getByText("No costs yet")).toBeVisible();
  await expectNoSideways(page);

  // --- the preview shows what the customer will see before saving
  const form = page.getByTestId("expense-form");
  await expect(form).toHaveAttribute("data-ready", "true");
  await form.getByLabel("You paid").fill("200");
  await form.getByText("With markup", { exact: true }).click();
  await form.getByLabel("Markup %").fill("15");
  await expect(page.getByTestId("charge-preview")).toContainText("$230.00");
  await form.getByLabel("You paid").fill("");

  // --- four kinds of cost
  await addCost(page, { desc: "Tile and grout", vendor: "Home Depot", amount: "200", pricing: "With markup", markup: "15", taxable: true });
  await addCost(page, { desc: "Toilet", vendor: "Ferguson", amount: "$300.00" });
  await addCost(page, { desc: "Dumpster rental", amount: "150", pricing: "Don't bill" });
  await addCost(page, { desc: "Grab bars", amount: "80", receipt: true });

  await expect(row(page, "Tile and grout")).toContainText("+15% markup · taxable → $230.00");
  await expect(row(page, "Dumpster rental")).toContainText("Not billed");
  await expect(row(page, "Dumpster rental").locator('input[name="expense_id"]')).toHaveCount(0);
  await expect(page.getByTestId("to-bill")).toHaveText("$610.00");
  await expectNoSideways(page);

  // --- the receipt is stored and only reachable signed in
  const receiptHref = await row(page, "Grab bars").getByRole("link", { name: "Receipt" }).getAttribute("href");
  const receipt = await page.request.get(receiptHref!);
  expect(receipt.ok()).toBe(true);
  expect(receipt.headers()["content-type"]).toBe("image/png");
  // Test mode has one shared signed-in user, so "someone else's cost" is a made-up id here;
  // in the real app the route also needs the visitor's own login (and the bucket is private).
  expect((await page.request.get("/api/expenses/00000000-0000-4000-8000-000000000000/receipt")).status()).toBe(404);
  expect((await page.request.get("/api/expenses/not-a-cost/receipt")).status()).toBe(404);

  // --- the project list shows what's waiting to be billed
  await page.goto("/projects");
  await expect(page.getByRole("link", { name: /Unit 4 bathroom remodel/ })).toContainText("$610.00 to bill");
  await page.goto("/dashboard");
  await expect(page.getByTestId("unbilled-card")).toContainText("$610.00 in costs ready to bill");

  // --- tick two costs and bill them
  await page.goto(`/projects/${projectId}`);
  const tileId = await costId(page, "Tile and grout");
  await row(page, "Grab bars").getByRole("checkbox").uncheck();
  await expect(page.getByTestId("picked-charge")).toHaveText("$530.00");
  await page.getByRole("button", { name: "Bill selected costs" }).click();
  await expect(page).toHaveURL(/\/invoices\/new\?project=/);
  await expect(page.getByTestId("costs-added")).toContainText("Added 2 costs from Unit 4 bathroom remodel");
  await expect(page.getByLabel("Customer", { exact: true })).toHaveValue(customerId);
  await expect(page.getByLabel("Project (optional)")).toHaveValue(projectId);
  await expect(page.getByTestId("line-item")).toHaveCount(2);
  await expect(page.getByLabel("Line 1 description")).toHaveValue("Tile and grout (Home Depot)");
  await expect(page.getByLabel("Line 1 rate")).toHaveValue("230");
  await expect(page.getByLabel("Line 2 description")).toHaveValue("Toilet (Ferguson)");
  await expect(page.locator('input[name="line_taxable"]').nth(0)).toBeChecked();
  await expect(page.locator('input[name="line_taxable"]').nth(1)).not.toBeChecked();

  // A second tab opens the same costs before the first one saves.
  const tab2 = await page.context().newPage();
  await tab2.goto(page.url());
  await expect(tab2.getByTestId("line-item")).toHaveCount(2);

  // lines stay editable: reword one before saving
  await page.getByLabel("Line 2 description").fill("Toilet, Kohler Highline (Ferguson)");
  await page.locator("#tax_rate").fill("10");
  await expect(page.getByTestId("total")).toHaveText("$553.00"); // 230 + 300 + 23 tax on tile
  await submit(page, "Save invoice");
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
  const invoiceId = page.url().split("/").pop()!;
  await expect(page.getByTestId("balance-due")).toHaveText("$553.00");
  await expect(page.getByTestId("invoice-project")).toHaveText("Unit 4 bathroom remodel");
  const invoiceNumber = (await page.getByRole("heading", { name: /Invoice #\d+/ }).textContent())!.match(/#(\d+)/)![1];

  // The second tab tries to bill the same costs: refused, nothing saved.
  await tab2.locator("#tax_rate").fill("10");
  await submit(tab2, "Save invoice");
  await expect(tab2.locator(".callout-error")).toContainText(`already billed on invoice #${invoiceNumber}`);
  await expect(tab2).toHaveURL(/\/invoices\/new/);
  await tab2.close();

  // --- the project shows what's billed and what's left
  await page.goto(`/projects/${projectId}`);
  await expect(row(page, "Tile and grout").getByTestId("billed-pill")).toHaveText(`Billed on #${invoiceNumber}`);
  await expect(row(page, "Toilet").getByTestId("billed-pill")).toHaveText(`Billed on #${invoiceNumber}`);
  await expect(row(page, "Tile and grout").getByRole("button", { name: /Delete/ })).toHaveCount(0);
  await expect(page.getByTestId("to-bill")).toHaveText("$80.00");
  await expect(page.getByRole("link", { name: new RegExp(`#${invoiceNumber}`) }).last()).toBeVisible();

  // a link that names an already-billed cost adds nothing
  await page.goto(`/invoices/new?project=${projectId}&expenses=${tileId}`);
  await expect(page.getByText("1 cost was left off")).toBeVisible();
  await expect(page.getByTestId("line-from-cost")).toHaveCount(0);

  // --- removing a line from the invoice frees that cost
  await page.goto(`/invoices/${invoiceId}/edit`);
  await expect(page.getByTestId("line-from-cost")).toHaveCount(2);
  await page.getByRole("button", { name: "Remove line 2" }).click();
  await submit(page, "Save changes");
  await expect(page.getByTestId("balance-due")).toHaveText("$253.00");
  await page.goto(`/projects/${projectId}`);
  await expect(row(page, "Toilet")).toContainText("Not billed yet");
  await expect(page.getByTestId("to-bill")).toHaveText("$380.00");

  // --- add the rest to the same draft invoice
  await page.getByLabel("Put them on").selectOption({ label: `Draft invoice #${invoiceNumber}` });
  await page.getByRole("button", { name: "Bill selected costs" }).click();
  await expect(page).toHaveURL(new RegExp(`/invoices/${invoiceId}/edit\\?expenses=`));
  await expect(page.getByTestId("line-item")).toHaveCount(3);
  await submit(page, "Save changes");
  await expect(page.getByTestId("balance-due")).toHaveText("$633.00"); // 230 + 300 + 80 + 23
  await page.goto(`/projects/${projectId}`);
  await expect(page.getByTestId("to-bill")).toHaveText("$0.00");
  await expect(page.getByRole("button", { name: "Bill selected costs" })).toHaveCount(0);

  // --- voiding the invoice frees every cost on it
  await page.goto(`/invoices/${invoiceId}`);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Void invoice" }).click();
  await expect(page.locator(".pill").first()).toHaveText("void");
  await page.goto(`/projects/${projectId}`);
  await expect(page.getByTestId("billed-pill")).toHaveCount(0);
  await expect(page.getByTestId("to-bill")).toHaveText("$610.00");

  // --- and they bill again on a fresh invoice
  await page.getByRole("button", { name: "Bill selected costs" }).click();
  await expect(page.getByTestId("line-item")).toHaveCount(3);
  await page.locator("#tax_rate").fill("10");
  await submit(page, "Save invoice");
  await expect(page.getByTestId("balance-due")).toHaveText("$633.00");
});

test("repeated use: many costs, several invoices, edits and deletes stay consistent", async ({ page }) => {
  await signIn(page);
  await page.goto(`/projects/${projectId}`);

  // a second project for the same customer, from the customer page
  await page.goto(`/customers/${customerId}`);
  await page.getByRole("link", { name: "New project" }).click();
  await expect(page.getByLabel("Customer")).toHaveValue(customerId);
  await page.getByLabel("Project name").fill("Unit 7 kitchen");
  await submit(page, "Create project");
  await expect(page.getByRole("heading", { name: "Unit 7 kitchen" })).toBeVisible();
  const kitchenId = page.url().split("/").pop()!;

  // ten costs with cents and markups that round
  const costs = Array.from({ length: 10 }, (_, i) => ({ desc: `Lumber load ${i + 1}`, amount: (19.99 + i).toFixed(2), markup: "12.5" }));
  for (const c of costs) await addCost(page, { desc: c.desc, amount: c.amount, pricing: "With markup", markup: c.markup });
  const charge = (a: number) => Math.round(a * 1.125 * 100) / 100;
  const expected = costs.reduce((s, c) => s + charge(Number(c.amount)), 0);
  await expect(page.getByTestId("to-bill")).toHaveText(`$${expected.toFixed(2)}`);

  // edit one cost's price before billing
  await row(page, "Lumber load 10").getByRole("link", { name: "Edit" }).click();
  await expect(page).toHaveURL(/\/costs\/[0-9a-f-]+$/);
  await expect(page.getByTestId("expense-form")).toHaveAttribute("data-ready", "true");
  await page.getByLabel("You paid").fill("100");
  await submit(page, "Save cost");
  await expect(page).toHaveURL(new RegExp(`/projects/${kitchenId}$`));
  await expect(row(page, "Lumber load 10")).toContainText("$100.00");

  // delete one
  page.once("dialog", (d) => d.accept());
  await row(page, "Lumber load 9").getByRole("button", { name: "Delete Lumber load 9" }).click();
  await expect(row(page, "Lumber load 9")).toHaveCount(0);

  // bill in two batches: first five, then the rest
  const all = page.getByTestId("expense-row");
  await expect(all).toHaveCount(9);
  for (let i = 5; i <= 8; i++) await row(page, `Lumber load ${i}`).getByRole("checkbox").uncheck();
  await row(page, "Lumber load 10").getByRole("checkbox").uncheck();
  await page.getByRole("button", { name: "Bill selected costs" }).click();
  await expect(page.getByTestId("line-item")).toHaveCount(4);
  await submit(page, "Save invoice");
  const first = [1, 2, 3, 4].reduce((s, i) => s + charge(19.99 + i - 1), 0);
  await expect(page.getByTestId("balance-due")).toHaveText(`$${first.toFixed(2)}`);

  await page.goto(`/projects/${kitchenId}`);
  await page.getByRole("button", { name: "Bill selected costs" }).click();
  await expect(page.getByTestId("line-item")).toHaveCount(5);
  await submit(page, "Save invoice");
  const second = [5, 6, 7, 8].reduce((s, i) => s + charge(19.99 + i - 1), 0) + charge(100);
  await expect(page.getByTestId("balance-due")).toHaveText(`$${second.toFixed(2)}`);

  await page.goto(`/projects/${kitchenId}`);
  await expect(page.getByTestId("billed-pill")).toHaveCount(9);
  await expect(page.getByTestId("to-bill")).toHaveText("$0.00");

  // the first project wasn't touched by the second
  await page.goto("/projects");
  await expect(page.getByRole("link", { name: /Unit 4 bathroom remodel/ })).not.toContainText("to bill");
  await expect(page.getByRole("link", { name: /Unit 7 kitchen/ })).not.toContainText("to bill");

  // an invoice made by hand still works and can be tied to a project
  await page.goto(`/invoices/new?customer=${customerId}`);
  await page.getByLabel("Project (optional)").selectOption({ label: "Unit 7 kitchen" });
  await page.getByLabel("Line 1 description").fill("Labor, cabinet install");
  await page.getByLabel("Line 1 quantity").fill("6");
  await page.getByLabel("Line 1 rate").fill("95");
  await submit(page, "Save invoice");
  await expect(page.getByTestId("invoice-project")).toHaveText("Unit 7 kitchen");
  await page.goto(`/projects/${kitchenId}`);
  await expect(page.getByRole("link", { name: /\$570\.00/ })).toBeVisible();
});

test("scan a receipt: items come in with tax spread, untick what isn't for the job, repeat", async ({ page }) => {
  await signIn(page);
  const deckId = await newProject(page, customerId, "Unit 9 deck repair");
  const scan = page.getByTestId("receipt-scan");
  await expect(scan).toHaveAttribute("data-ready", "true");

  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  );
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

  // Test mode reads every receipt as the same sample: four items, $86.59 with tax.
  async function scanReceipt(file: { name: string; mimeType: string; buffer: Buffer }) {
    await page.getByTestId("receipt-scan-input").setInputFiles(file);
    await expect(page.getByTestId("scan-item")).toHaveCount(4);
    await expect(scan.getByLabel("Where from")).toHaveValue("Home Depot");
    await expect(page.getByTestId("scan-total")).toContainText("Adding 4 of 4 items: $86.59 of the $86.59 receipt");
    await expect(scan.getByLabel("Amount for 2x4 stud, 8 ft (x10)")).toHaveValue("45.43");
    // the candy bar isn't for the job
    await scan.getByLabel("Add Candy bar").uncheck();
    await expect(page.getByTestId("scan-total")).toContainText("Adding 3 of 4 items: $84.51");
  }

  // --- first receipt: a photo, billed at cost
  await scanReceipt({ name: "receipt.png", mimeType: "image/png", buffer: png });
  await scan.getByRole("button", { name: "Add 3 costs" }).click();
  await expect(scan.getByRole("status")).toContainText("Added 3 costs from the receipt");
  await expect(page.getByTestId("scan-item")).toHaveCount(0);
  await expect(page.getByTestId("expense-row")).toHaveCount(3);
  await expect(row(page, "Candy bar")).toHaveCount(0);
  await expect(row(page, "2x4 stud, 8 ft (x10)")).toContainText("$45.43");
  await expect(page.getByTestId("to-bill")).toHaveText("$84.51");

  // all three point at the one stored photo
  const hrefs = await page.getByTestId("expense-row").getByRole("link", { name: "Receipt" }).evaluateAll((as) =>
    as.map((a) => a.getAttribute("href")),
  );
  expect(hrefs).toHaveLength(3);
  for (const h of hrefs) {
    const res = await page.request.get(h!);
    expect(res.ok()).toBe(true);
    expect(res.headers()["content-type"]).toBe("image/png");
  }

  // deleting one of them keeps the photo for the other two
  page.once("dialog", (d) => d.accept());
  await row(page, "Drywall screws, 1 lb").getByRole("button", { name: "Delete Drywall screws, 1 lb" }).click();
  await expect(page.getByTestId("expense-row")).toHaveCount(2);
  expect((await page.request.get(hrefs[0]!)).ok()).toBe(true);
  await expect(page.getByTestId("to-bill")).toHaveText("$63.59");

  // --- second receipt: a PDF, with a markup, one amount fixed by hand, then cancelled once
  await scanReceipt({ name: "receipt.pdf", mimeType: "application/pdf", buffer: pdf });
  await scan.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByTestId("scan-item")).toHaveCount(0);
  await expect(page.getByTestId("expense-row")).toHaveCount(2);

  await scanReceipt({ name: "receipt.pdf", mimeType: "application/pdf", buffer: pdf });
  await scan.getByLabel("Amount for Joint compound, 4.5 gal").fill("20.00");
  await scan.getByText("With markup", { exact: true }).click();
  await scan.getByLabel("Markup %").fill("10");
  await scan.getByRole("button", { name: "Add 3 costs" }).click();
  await expect(scan.getByRole("status")).toContainText("Added 3 costs from the receipt");
  await expect(page.getByTestId("expense-row")).toHaveCount(5);
  // 63.59 + 49.97 + 23.01 + 22.00 (each line marked up 10% and rounded)
  await expect(page.getByTestId("to-bill")).toHaveText("$158.57");

  // --- a file that isn't a receipt is turned away, nothing added
  await page.getByTestId("receipt-scan-input").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hi") });
  await expect(scan.locator(".callout-error")).toBeVisible();
  await expect(page.getByTestId("expense-row")).toHaveCount(5);

  // --- scanned costs bill like any other
  await page.getByRole("button", { name: "Bill selected costs" }).click();
  await expect(page.getByTestId("line-item")).toHaveCount(5);
  await submit(page, "Save invoice");
  await expect(page.getByTestId("balance-due")).toHaveText("$158.57");
  await page.goto(`/projects/${deckId}`);
  await expect(page.getByTestId("to-bill")).toHaveText("$0.00");
  await expectNoSideways(page);
});
