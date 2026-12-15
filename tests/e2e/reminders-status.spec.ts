import { expect, test, type Browser, type Page } from "@playwright/test";

/**
 * Payment reminders and invoice status, end to end in test mode (mock Stripe, captured email):
 * the contractor turns reminders on, emails an invoice, the customer opens it (contractor gets an
 * alert, the invoice shows "opened"), the daily job runs day after day (each reminder once, never
 * twice), the customer starts a bank transfer (reminders pause), it clears (reminders stop for
 * good), and an invoice left out of reminders never gets one.
 *
 * The due date is far in the future so the job's "today" (passed as ?today=) is always after the
 * day the invoice went out, whatever day CI runs on.
 */

test.describe.configure({ mode: "serial" });

const DUE = "2030-06-01";
const OFFICE = "office@rainiertest.com";
const CUSTOMER = "lee@example.com";

test.beforeAll(async ({ request }) => {
  await request.post("/api/test/reset");
});

async function submit(page: Page, name: string, scope?: ReturnType<Page["locator"]>) {
  const btn = (scope ?? page).getByRole("button", { name, exact: true });
  await expect(btn).toHaveAttribute("data-hydrated", "true");
  await btn.click();
}

type Email = { to: string; subject: string; kind: "invoice" | "reminder" | "alert" };
async function emails(page: Page): Promise<Email[]> {
  return (await (await page.request.get("/api/test/reset")).json()).emails;
}

async function runJob(page: Page, today: string): Promise<number> {
  const r = await page.request.get(`/api/cron/reminders?today=${today}`);
  expect(r.ok()).toBe(true);
  return (await r.json()).sent;
}

async function signIn(page: Page) {
  await page.goto("/login?method=email");
  await page.getByLabel("Email", { exact: true }).fill("pat@rainiertest.com");
  await submit(page, "Email me a sign-in link");
  await expect(page).toHaveURL(/\/onboarding/);
  await page.getByLabel("Business name").fill("Rainier Test Builders");
  await page.getByLabel("Phone").fill("206-555-0199");
  await submit(page, "Continue");
  await expect(page).toHaveURL(/\/dashboard/);
}

async function newSentInvoice(page: Page, customerId: string, desc: string) {
  await page.goto(`/invoices/new?customer=${customerId}`);
  await expect(page.getByLabel("Customer", { exact: true })).toHaveValue(customerId);
  await page.getByLabel("Line 1 description").fill(desc);
  await page.getByLabel("Line 1 quantity").fill("1");
  await page.getByLabel("Line 1 rate").fill("400");
  await page.locator("#tax_rate").fill("0");
  await page.locator("#due_date").fill(DUE);
  await submit(page, "Save invoice");
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
  const id = page.url().split("/").pop()!;
  const card = page.getByTestId("job-city");
  await card.getByLabel("City").fill("Seattle");
  await submit(page, "Save city");
  await expect(card.getByTestId("job-city-answer")).toContainText("Seattle");
  await page.getByRole("button", { name: "Email invoice" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Sent to" })).toContainText(`Sent to ${CUSTOMER}`);
  return id;
}

async function payUrl(page: Page): Promise<string> {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy pay link" }).click();
  return page.evaluate(() => navigator.clipboard.readText());
}

/** The customer, on their own phone: a separate browser with no Bill Ready sign-in. */
async function customerOpens(browser: Browser, url: string) {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.goto(url);
  await expect(p.getByTestId("pay-amount")).toHaveText("$400.00");
  return p;
}

let invoiceId = "";
let leftOutId = "";
let url = "";

test("contractor turns on reminders and emails an invoice", async ({ page }) => {
  await signIn(page);

  await page.goto("/settings");
  await page.getByRole("button", { name: "Connect Stripe" }).click();
  await expect(page.getByTestId("stripe-status")).toContainText("Stripe connected");

  const business = page.locator("section").filter({ has: page.getByRole("heading", { name: "Business details" }) });
  await business.getByLabel("Email", { exact: true }).fill(OFFICE);
  await submit(page, "Save", business);
  await expect(business.getByRole("status")).toBeVisible();

  const reminders = page.getByTestId("reminder-settings");
  await expect(reminders).toContainText(`Alerts go to ${OFFICE}.`);
  await reminders.getByLabel("Send automatic payment reminders").check();
  // The usual schedule is already ticked: on the due date, then 3, 7 and 14 days late.
  await expect(reminders.getByLabel("On the due date")).toBeChecked();
  await expect(reminders.getByLabel("14 days after it's due")).toBeChecked();
  await expect(reminders.getByLabel("3 days before it's due")).not.toBeChecked();
  await submit(page, "Save", reminders);
  await expect(reminders.getByRole("status")).toContainText("Reminder settings saved.");
  await page.reload();
  await expect(page.getByTestId("reminder-settings").getByLabel("Send automatic payment reminders")).toBeChecked();

  // A customer with an email address, and an invoice due on DUE.
  await page.goto("/customers/new");
  await page.getByLabel("Name", { exact: true }).fill("Lee Homeowner");
  await page.getByLabel("Email", { exact: true }).fill(CUSTOMER);
  await page.getByLabel("Service address").fill("100 Pine St, Seattle, WA 98101");
  await submit(page, "Save customer");
  await expect(page).toHaveURL(/\/customers\/[0-9a-f-]+$/);
  const customerId = page.url().split("/").pop()!;

  invoiceId = await newSentInvoice(page, customerId, "Deck repair");
  await expect(page.getByTestId("step-sent")).toHaveAttribute("data-done", "true");
  await expect(page.getByTestId("step-opened")).toHaveAttribute("data-done", "false");
  await expect(page.getByTestId("reminder-note")).toContainText("Next reminder email:");
  await expect(page.getByTestId("activity-list").locator('[data-kind="sent"]')).toHaveCount(1);
  url = await payUrl(page);

  // A second invoice to the same customer, left out of reminders.
  leftOutId = await newSentInvoice(page, customerId, "Gutter cleaning");
  await page.getByRole("button", { name: "Leave out of reminders" }).click();
  await expect(page.getByTestId("reminder-note")).toContainText("left out of automatic reminders");
  await expect(page.getByRole("button", { name: "Include in reminders" })).toBeVisible();

  const sent = await emails(page);
  expect(sent.filter((e) => e.kind === "invoice")).toHaveLength(2);
  expect(sent.filter((e) => e.kind !== "invoice")).toHaveLength(0);
});

test("the contractor's own look doesn't count; the customer opening it does, with an alert", async ({ page, browser }) => {
  // The contractor checks their own link: not an "opened".
  await page.context().addCookies([{ name: "br_owner_preview", value: "1", url: url }]);
  await page.goto(url);
  await expect(page.getByTestId("pay-amount")).toHaveText("$400.00");
  await page.goto(`/invoices/${invoiceId}`);
  await expect(page.getByTestId("opened-status")).toHaveCount(0);
  expect((await emails(page)).filter((e) => e.kind === "alert")).toHaveLength(0);

  // The customer opens it, twice: one "opened", one alert.
  const customer = await customerOpens(browser, url);
  await customer.reload();
  await customer.context().close();

  await page.goto(`/invoices/${invoiceId}`);
  await expect(page.getByTestId("opened-status")).toHaveText("opened");
  await expect(page.getByTestId("step-opened")).toHaveAttribute("data-done", "true");
  await expect(page.getByTestId("activity-list").locator('[data-kind="viewed"]')).toHaveCount(1);
  const alerts = (await emails(page)).filter((e) => e.kind === "alert");
  expect(alerts).toEqual([{ to: OFFICE, subject: "Lee Homeowner opened invoice #1001", kind: "alert" }]);

  // The invoice list shows it too.
  await page.goto("/invoices");
  await expect(page.getByTestId("opened-status").first()).toBeVisible();
});

test("the daily job sends each reminder once, on schedule, even when it runs twice", async ({ page }) => {
  expect(await runJob(page, "2030-05-31")).toBe(0); // not due yet
  expect(await runJob(page, DUE)).toBe(1); // due today
  expect(await runJob(page, DUE)).toBe(0); // same day again: nothing
  expect(await runJob(page, "2030-06-02")).toBe(0);
  expect(await runJob(page, "2030-06-04")).toBe(1); // 3 days late
  expect(await runJob(page, "2030-06-04")).toBe(0);

  const reminders = (await emails(page)).filter((e) => e.kind === "reminder");
  expect(reminders).toEqual([
    { to: CUSTOMER, subject: "Reminder: invoice #1001 from Rainier Test Builders is due today", kind: "reminder" },
    { to: CUSTOMER, subject: "Reminder: invoice #1001 from Rainier Test Builders was due 06/01/2030", kind: "reminder" },
  ]);

  await page.goto(`/invoices/${invoiceId}`);
  await expect(page.getByTestId("activity-list").locator('[data-kind="reminder"]')).toHaveCount(2);
  await expect(page.getByTestId("activity-list")).toContainText("Reminder emailed (3 days past due)");
});

test("a bank transfer pauses reminders, and once it clears they stop for good", async ({ page, browser }) => {
  const customer = await customerOpens(browser, url);
  await customer.getByRole("button", { name: "Pay $400.00 by bank transfer" }).click();
  await expect(customer.getByTestId("mock-checkout")).toBeVisible();
  await customer.getByRole("button", { name: "Pay $400.00", exact: true }).click();
  await expect(customer.getByTestId("transfer-pending")).toBeVisible({ timeout: 15_000 });
  await customer.context().close();

  await page.goto(`/invoices/${invoiceId}`);
  await expect(page.getByTestId("step-started")).toHaveAttribute("data-done", "true");
  await expect(page.getByTestId("reminder-note")).toContainText("No reminders while a bank transfer is on its way.");
  expect(await runJob(page, "2030-06-08")).toBe(0); // 7-day step: skipped while the money is on its way

  // Days later, Stripe says the money arrived.
  const r = await page.request.post("/api/stripe/webhook", {
    data: {
      id: "evt_reminders_cleared",
      type: "checkout.session.async_payment_succeeded",
      data: {
        object: {
          id: "cs_reminders",
          payment_status: "paid",
          payment_method_types: ["us_bank_account"],
          amount_total: 40000,
          payment_intent: "pi_reminders_cleared",
          metadata: { invoice_id: invoiceId },
        },
      },
    },
  });
  expect((await r.json()).handled).toBe(true);

  await page.goto(`/invoices/${invoiceId}`);
  await expect(page.locator(".pill").first()).toHaveText("paid");
  await expect(page.getByTestId("step-paid")).toHaveAttribute("data-done", "true");
  await expect(page.getByTestId("invoice-reminders")).toHaveCount(0);
  const kinds = await page.getByTestId("activity-list").locator("li").evaluateAll((els) =>
    els.map((e) => e.getAttribute("data-kind")),
  );
  expect(kinds).toEqual(["payment_received", "payment_started", "reminder", "reminder", "viewed", "sent"]);

  // Weeks of daily runs after it's paid: no more reminders, to either invoice.
  for (const day of ["2030-06-15", "2030-06-16", "2030-07-01"]) expect(await runJob(page, day)).toBe(0);
  const all = await emails(page);
  expect(all.filter((e) => e.kind === "reminder")).toHaveLength(2);
  expect(all.filter((e) => e.kind === "alert").map((e) => e.subject)).toEqual([
    "Lee Homeowner opened invoice #1001",
    "Lee Homeowner started paying invoice #1001",
    "Money arrived: invoice #1001 from Lee Homeowner",
  ]);
  expect(all.filter((e) => e.kind === "alert").every((e) => e.to === OFFICE)).toBe(true);
});

test("the invoice left out of reminders gets one once it's put back in", async ({ page }) => {
  await page.goto(`/invoices/${leftOutId}`);
  await page.getByRole("button", { name: "Include in reminders" }).click();
  await expect(page.getByRole("button", { name: "Leave out of reminders" })).toBeVisible();
  // Only the latest step that has come due goes out, not all the missed ones.
  expect(await runJob(page, "2030-07-01")).toBe(1);
  expect(await runJob(page, "2030-07-02")).toBe(0);
  const latest = (await emails(page)).filter((e) => e.kind === "reminder").at(-1)!;
  expect(latest.subject).toBe("Reminder: invoice #1002 from Rainier Test Builders was due 06/01/2030");
});
