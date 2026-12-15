import { expect, test, type Page } from "@playwright/test";

/**
 * Core flow: sign in → set up business → add customer → build invoice → email it →
 * customer pays by bank transfer via (mock) Stripe Checkout → pending → Stripe says it cleared →
 * paid → QuickBooks CSV export. Bank transfers only: cards aren't offered.
 * Then repeat with several more invoices, a partial check payment, and an edit, because
 * the bugs that matter show up on the fifth invoice, not the first.
 */

const BUSINESS = "Henderson Plumbing LLC";

/** Wait until React has attached the server action, then click. */
async function submit(page: Page, name: string) {
  const btn = page.getByRole("button", { name });
  await expect(btn).toHaveAttribute("data-hydrated", "true");
  await btn.click();
}

test.beforeAll(async ({ request }) => {
  await request.post("/api/test/reset");
});

async function addCustomer(page: Page, name: string, email: string) {
  await page.goto("/customers/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Service address").fill("3201 Hillside Ave, Seattle, WA 98144");
  await submit(page, "Save customer");
  await expect(page).toHaveURL(/\/customers\/[0-9a-f-]+$/);
  return page.url().split("/").pop()!;
}

async function createInvoice(
  page: Page,
  customerId: string,
  lines: { desc: string; qty: string; rate: string; taxable?: boolean }[],
  taxPct = "10.35",
) {
  await page.goto(`/invoices/new?customer=${customerId}`);
  await expect(page.getByLabel("Customer", { exact: true })).toHaveValue(customerId);
  for (let i = 0; i < lines.length; i++) {
    if (i > 0) await page.getByRole("button", { name: "+ Add line" }).click();
    const n = i + 1;
    await page.getByLabel(`Line ${n} description`).fill(lines[i].desc);
    await page.getByLabel(`Line ${n} quantity`).fill(lines[i].qty);
    await page.getByLabel(`Line ${n} rate`).fill(lines[i].rate);
    if (lines[i].taxable) await page.locator('input[name="line_taxable"]').nth(i).check();
  }
  await page.locator("#tax_rate").fill(taxPct);
  await submit(page, "Save invoice");
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
  return page.url().split("/").pop()!;
}

/** The question every draft must answer before it goes out: what city was the work done in? */
async function answerCity(page: Page, city: string) {
  const card = page.getByTestId("job-city");
  await card.getByLabel("City").fill(city);
  await submit(page, "Save city");
  await expect(card.getByTestId("job-city-answer")).toContainText(city);
}

async function payLink(page: Page): Promise<string> {
  // The pay link is what gets emailed; grab it via the copy button's fallback-free path:
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy pay link" }).click();
  await expect(page.getByRole("status")).toContainText("Payment link copied");
  return page.evaluate(() => navigator.clipboard.readText());
}

/**
 * Stripe's word, days later, that a bank transfer cleared or failed. Posted to the real webhook
 * the way Stripe does (test mode trusts the body instead of checking the signature).
 */
let settleCount = 0;
async function settleTransfer(page: Page, invoiceId: string, cents: number, outcome: "succeeded" | "failed") {
  settleCount += 1;
  const body = {
    id: `evt_settle_${settleCount}`,
    type: `checkout.session.async_payment_${outcome}`,
    data: {
      object: {
        id: `cs_settle_${settleCount}`,
        payment_status: outcome === "succeeded" ? "paid" : "unpaid",
        payment_method_types: ["us_bank_account"],
        amount_total: cents,
        payment_intent: `pi_mock_settle_${settleCount}`,
        metadata: { invoice_id: invoiceId },
      },
    },
  };
  const r = await page.request.post("/api/stripe/webhook", { data: body });
  expect(r.ok()).toBe(true);
  expect((await r.json()).handled).toBe(true);
}

/** The customer starts a bank transfer on the pay page (mock Stripe), which leaves it pending. */
async function startTransfer(customerPage: Page, amount: string) {
  await expect(customerPage.getByText(/by card/i)).toHaveCount(0);
  await customerPage.getByRole("button", { name: `Pay ${amount} by bank transfer` }).click();
  await expect(customerPage.getByTestId("mock-checkout")).toBeVisible();
  await customerPage.getByRole("button", { name: `Pay ${amount}`, exact: true }).click();
  await expect(customerPage.getByTestId("transfer-pending")).toContainText(`bank transfer of ${amount} is on its way`, {
    timeout: 15_000,
  });
  // No second "Pay" button while one transfer is on its way.
  await expect(customerPage.getByRole("button", { name: /by bank transfer/ })).toHaveCount(0);
}

test.describe.configure({ mode: "serial" });

test("contractor signs in, invoices a customer, gets paid, exports to QuickBooks", async ({ page }) => {
  // --- sign in (test mode skips the magic link)
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("bob@hendersonplumbing.com");
  await submit(page, "Email me a sign-in link");

  // --- onboarding
  await expect(page).toHaveURL(/\/onboarding/);
  await page.getByLabel("Business name").fill(BUSINESS);
  await page.getByLabel("Phone").fill("206-555-0100");
  await submit(page, "Continue");
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByRole("banner")).toContainText(BUSINESS);

  // --- empty state nudges toward a customer
  await page.goto("/invoices/new");
  await expect(page.getByRole("link", { name: "Add your first customer" })).toBeVisible();

  // --- connect Stripe (mocked: returns straight to settings as onboarded)
  await page.goto("/settings");
  await expect(page.getByTestId("stripe-status")).toContainText("Connect a Stripe account");
  await page.getByRole("button", { name: "Connect Stripe" }).click();
  await expect(page).toHaveURL(/\/settings\?stripe=onboarded/);
  await expect(page.getByTestId("stripe-status")).toContainText("Stripe connected");

  // --- customer
  const customerId = await addCustomer(page, "Milestone Properties — Galer Crest", "ap@rentmilestone.com");

  // --- invoice: labor (not taxed) + part (taxed at 10.35%)
  const invoiceId = await createInvoice(page, customerId, [
    { desc: "Replaced garbage disposal, unit 3B — labor", qty: "2", rate: "85" },
    { desc: "InSinkErator Badger 5 disposal", qty: "1", rate: "140", taxable: true },
  ]);
  await expect(page.getByRole("heading", { name: "Invoice #1001" })).toBeVisible();
  await expect(page.getByTestId("balance-due")).toHaveText("$324.49"); // 310 + 140*0.1035
  await expect(page.getByText("draft")).toBeVisible();

  // --- it can't go out until the contractor says where the work was done
  await expect(page.getByRole("button", { name: "Email invoice" })).toBeDisabled();
  await expect(page.getByTestId("needs-city")).toBeVisible();
  await answerCity(page, "Seattle");
  await expect(page.getByTestId("job-city-answer")).toContainText("10.35% sales tax");
  await expect(page.getByTestId("balance-due")).toHaveText("$324.49");

  // --- email it (captured in test mode) → status flips to sent
  await page.getByRole("button", { name: "Email invoice" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Sent to" })).toContainText("Sent to ap@rentmilestone.com");
  await expect(page.locator(".pill")).toHaveText("sent");
  const { emails } = await (await page.request.get("/api/test/reset")).json();
  expect(emails).toEqual([{ to: "ap@rentmilestone.com", subject: `Invoice #1001 from ${BUSINESS} — $324.49`, kind: "invoice" }]);

  // --- PDF renders
  const pdf = await page.request.get(`/api/invoices/${invoiceId}/pdf`);
  expect(pdf.ok()).toBe(true);
  expect(pdf.headers()["content-type"]).toContain("application/pdf");
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");

  // --- customer opens the pay page (no login) and starts a bank transfer (no card option)
  const url = await payLink(page);
  expect(url).toMatch(/\/pay\/[0-9a-f]{36}$/);
  const customerPage = await page.context().newPage();
  await customerPage.goto(url);
  await expect(customerPage.getByTestId("pay-amount")).toHaveText("$324.49");
  await startTransfer(customerPage, "$324.49");

  // --- contractor sees it pending, not paid
  await page.goto(`/invoices/${invoiceId}`);
  await expect(page.locator(".pill").first()).toHaveText("sent");
  await expect(page.getByTestId("bank-status")).toHaveText("transfer pending");
  await expect(page.getByTestId("bank-transfer-note")).toContainText("started a bank transfer of $324.49");
  await expect(page.getByTestId("balance-due")).toHaveText("$324.49");

  // --- days later Stripe says it cleared
  await settleTransfer(page, invoiceId, 32449, "succeeded");
  await customerPage.reload();
  await expect(customerPage.getByTestId("paid-banner")).toContainText("Paid");
  await expect(customerPage.getByTestId("transfer-pending")).toHaveCount(0);
  await customerPage.close();

  // --- contractor sees it paid
  await page.goto(`/invoices/${invoiceId}`);
  await expect(page.locator(".pill").first()).toHaveText("paid");
  await expect(page.getByTestId("bank-status")).toHaveCount(0);
  await expect(page.getByText("Paid online by bank transfer")).toBeVisible();
  await page.goto("/dashboard");
  await expect(page.getByText("Paid this month").locator("..")).toContainText("$324.49");
  await expect(page.getByText("Outstanding").locator("..")).toContainText("$0.00");

  // --- QuickBooks exports
  const inv = await page.request.get("/api/export?type=invoices");
  expect(inv.headers()["content-disposition"]).toContain("billready-invoices-");
  const csv = await inv.text();
  expect(csv.split("\r\n")[0]).toBe(
    "Invoice No,Customer,Invoice Date,Due Date,Item(Product/Service),ItemDescription,ItemQuantity,ItemRate,ItemAmount,Taxable,Memo",
  );
  expect(csv).toContain("1001,Milestone Properties — Galer Crest,");
  expect(csv).toContain("InSinkErator Badger 5 disposal,1,140,140.00,Y");
  const pay = await (await page.request.get("/api/export?type=payments")).text();
  expect(pay).toContain("1001,Milestone Properties — Galer Crest,");
  expect(pay).toContain(",324.49,ach,pi_mock_settle_");
  const cust = await (await page.request.get("/api/export?type=customers")).text();
  expect(cust).toContain("Milestone Properties — Galer Crest,,ap@rentmilestone.com");
});

test("repeated use: five more invoices, partial check payment, edit, void, numbering stays sane", async ({ page }) => {
  const customerId = await addCustomer(page, "Jane Homeowner", "jane@example.com");
  const ids: string[] = [];
  for (let i = 0; i < 5; i++) {
    ids.push(await createInvoice(page, customerId, [{ desc: `Service call ${i + 1}`, qty: "1", rate: `${100 + i * 50}` }], "0"));
    await expect(page.getByRole("heading", { name: `Invoice #${1002 + i}` })).toBeVisible();
  }

  // partial payment by check leaves a balance and keeps status "sent"
  await page.goto(`/invoices/${ids[0]}`);
  await expect(page.getByRole("button", { name: "Mark as sent" })).toBeDisabled();
  await answerCity(page, "Seattle");
  await page.getByRole("button", { name: "Mark as sent" }).click();
  await expect(page.locator(".pill").first()).toHaveText("sent");
  await page.getByRole("button", { name: "Record payment" }).click();
  await page.getByLabel("Amount", { exact: true }).fill("40");
  await page.getByLabel("Note (check #, etc.)").fill("Check #4471");
  await submit(page, "Save payment");
  await expect(page.getByRole("status")).toContainText("Payment recorded");
  await expect(page.getByTestId("balance-due")).toHaveText("$60.00");
  await expect(page.locator(".pill").first()).toHaveText("sent");

  // second check settles it
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByLabel("Amount", { exact: true })).toHaveValue("60.00");
  await submit(page, "Save payment");
  await expect(page.locator(".pill").first()).toHaveText("paid");

  // editing a draft recomputes totals
  await page.goto(`/invoices/${ids[1]}/edit`);
  await page.getByLabel("Line 1 rate").fill("999");
  await page.getByRole("button", { name: "+ Add line" }).click();
  await page.getByLabel("Line 2 description").fill("Trip charge");
  await page.getByLabel("Line 2 rate").fill("45");
  await submit(page, "Save changes");
  await expect(page.getByTestId("balance-due")).toHaveText("$1,044.00");

  // void: no longer payable
  await page.goto(`/invoices/${ids[2]}`);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Void invoice" }).click();
  await expect(page.locator(".pill").first()).toHaveText("void");
  await expect(page.getByRole("button", { name: "Email invoice" })).toHaveCount(0);

  // the list shows everything, newest first, and the export skips drafts + voids
  await page.goto("/invoices");
  const rows = page.getByRole("main").getByRole("listitem");
  await expect(rows).toHaveCount(6); // 1 from the first test + 5 here
  await expect(rows.first()).toContainText("#1006");
  const csv = await (await page.request.get("/api/export?type=invoices")).text();
  expect(csv).toContain("1002,Jane Homeowner");
  expect(csv).not.toContain("1004,Jane Homeowner"); // voided
  expect(csv).not.toContain("1005,Jane Homeowner"); // still draft

  // a stale/duplicate webhook replay must not double-pay
  const replay = { id: "evt_replay_1", type: "checkout.session.completed", data: { object: { id: "cs_r", payment_status: "paid", amount_total: 4000, payment_intent: "pi_replay", metadata: { invoice_id: ids[0] } } } };
  const r1 = await (await page.request.post("/api/stripe/webhook", { data: replay })).json();
  const r2 = await (await page.request.post("/api/stripe/webhook", { data: replay })).json();
  expect(r1.handled).toBe(true);
  expect(r2.note).toBe("duplicate event");
  await page.goto(`/invoices/${ids[0]}`);
  // one check for $40 + one online $40, not three (the activity list repeats them, so look at payments)
  await expect(page.getByTestId("payments").getByText("$40.00")).toHaveCount(2);
});

test("bank transfers across several invoices: pending, failed then retried, cleared", async ({ page }) => {
  const customerId = await addCustomer(page, "Rainier Rentals", "office@example.com");
  const invoices: { id: string; url: string; amount: string; cents: number }[] = [];
  for (const [i, rate] of ["250", "480", "1200"].entries()) {
    const id = await createInvoice(page, customerId, [{ desc: `Bank job ${i + 1}`, qty: "1", rate }], "0");
    await answerCity(page, "Seattle");
    await page.getByRole("button", { name: "Mark as sent" }).click();
    await expect(page.locator(".pill").first()).toHaveText("sent");
    const amount = `$${Number(rate).toLocaleString("en-US")}.00`;
    invoices.push({ id, url: await payLink(page), amount, cents: Number(rate) * 100 });
  }
  const customerPage = await page.context().newPage();

  // Each customer payment starts as pending, on its own invoice only.
  for (const inv of invoices) {
    await customerPage.goto(inv.url);
    await startTransfer(customerPage, inv.amount);
  }
  await page.goto("/invoices");
  const rows = page.getByRole("main").getByRole("listitem").filter({ hasText: "Rainier Rentals" });
  await expect(rows).toHaveCount(3);
  for (let i = 0; i < 3; i++) await expect(rows.nth(i).getByTestId("bank-status")).toHaveText("transfer pending");

  // The second one bounces: nothing is paid, both sides see it failed, and the customer tries again.
  const [first, second, third] = invoices;
  await settleTransfer(page, second.id, second.cents, "failed");
  await page.goto(`/invoices/${second.id}`);
  await expect(page.locator(".pill").first()).toHaveText("sent");
  await expect(page.getByTestId("bank-status")).toHaveText("transfer failed");
  await expect(page.getByTestId("bank-transfer-note")).toContainText("didn't go through");
  await expect(page.getByTestId("balance-due")).toHaveText(second.amount);
  await customerPage.goto(second.url);
  await expect(customerPage.getByTestId("transfer-failed")).toContainText("didn't go through");
  await startTransfer(customerPage, second.amount);
  await expect(customerPage.getByTestId("transfer-failed")).toHaveCount(0);

  // All three clear, out of order, each paid once.
  await settleTransfer(page, third.id, third.cents, "succeeded");
  await settleTransfer(page, second.id, second.cents, "succeeded");
  await settleTransfer(page, first.id, first.cents, "succeeded");
  for (const inv of invoices) {
    await page.goto(`/invoices/${inv.id}`);
    await expect(page.locator(".pill").first()).toHaveText("paid");
    await expect(page.getByTestId("bank-status")).toHaveCount(0);
    await expect(page.getByText("Paid online by bank transfer")).toHaveCount(1);
    await customerPage.goto(inv.url);
    await expect(customerPage.getByTestId("paid-banner")).toContainText("Paid");
    await expect(customerPage.getByRole("button", { name: /by bank transfer/ })).toHaveCount(0);
  }
  await customerPage.close();

  const csv = await (await page.request.get("/api/export?type=payments")).text();
  expect(csv.match(/Rainier Rentals,[^\r\n]*,ach,pi_mock_settle_/g)).toHaveLength(3);
});

test("a failed sign-in link explains what to do", async ({ page }) => {
  await page.goto("/login?error=link");
  await expect(page.getByText("didn't work")).toContainText("same device");
});

test("a stranger can't see the pay page or PDF without the token", async ({ page }) => {
  const r = await page.request.get("/pay/not-a-real-token");
  expect(r.status()).toBe(404);
  const pdf = await page.request.get("/api/invoices/00000000-0000-0000-0000-000000000000/pdf?token=bogus");
  expect(pdf.status()).toBe(404);
});

async function recordOnce(page: Page) {
  await page.getByRole("button", { name: /Speak the invoice|Stop recording/ }).click();
  await expect(page.getByRole("button", { name: "Stop recording" })).toBeVisible();
  await page.waitForTimeout(1500); // let the recorder capture a second or two of audio
  await page.getByRole("button", { name: "Stop recording" }).click();
}

test("speak an invoice, review the drafted lines, then save it", async ({ page, context }) => {
  // Chromium's fake microphone records a tone; test mode returns the fixed transcript.
  await context.grantPermissions(["microphone"]);
  const customerId = await addCustomer(page, "Voice Test Customer", "voice@example.com");

  await page.goto(`/invoices/new?customer=${customerId}`);
  await recordOnce(page);
  await expect(page.getByTestId("voice-draft")).toContainText("Drafted from your voice");
  await expect(page.getByLabel("Customer", { exact: true })).toHaveValue(customerId);
  await expect(page.getByLabel("Line 1 description")).toHaveValue("Labor");
  await expect(page.getByLabel("Line 1 quantity")).toHaveValue("2");
  await expect(page.getByLabel("Line 1 rate")).toHaveValue("85");
  await expect(page.getByLabel("Line 2 description")).toHaveValue("Garbage disposal");
  await expect(page.getByLabel("Line 2 rate")).toHaveValue("120");
  await expect(page.locator('input[name="line_taxable"]').nth(1)).toBeChecked();

  // A second recording replaces the draft instead of stacking lines on top of it.
  await recordOnce(page);
  await expect(page.getByTestId("line-item")).toHaveCount(2);
  await expect(page.getByLabel("Line 1 description")).toHaveValue("Labor");

  await submit(page, "Save invoice");
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
  await expect(page.getByText("Garbage disposal").first()).toBeVisible();
});

test("a failed voice draft shows the reason and leaves the typed form usable", async ({ page, context }) => {
  await context.grantPermissions(["microphone"]);
  const customerId = await addCustomer(page, "Voice Test Customer", "voice@example.com");
  await page.route("**/api/voice/invoice", (route) =>
    route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "Voice drafting didn't work this time. Try again, or type the invoice." }) }),
  );

  await page.goto(`/invoices/new?customer=${customerId}`);
  await recordOnce(page);
  await expect(page.getByText("Voice drafting didn't work")).toBeVisible();
  await expect(page.getByTestId("voice-draft")).toHaveCount(0);

  await page.getByLabel("Line 1 description").fill("Typed item");
  await page.getByLabel("Line 1 rate").fill("50");
  await submit(page, "Save invoice");
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
  await expect(page.getByText("Typed item").first()).toBeVisible();
});
