import { expect, test, type Page } from "@playwright/test";

/**
 * Before an invoice goes out, the contractor says what city the work was done in, and the
 * invoice's sales tax becomes Washington DOR's rate for that place. In test mode the DOR
 * table is a small fixed copy (Seattle 10.35%, Renton 10.2%, Tacoma 10.3%, unincorporated
 * King County 10.1%, two Bothell areas 10.4% / 10.6%), so nothing here touches the network.
 */

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ request }) => {
  await request.post("/api/test/reset");
});

test.afterAll(async ({ request }) => {
  await request.post("/api/test/tax-rate", { data: { code: "1725", rate: null } });
});

async function submit(page: Page, name: string) {
  const btn = page.getByRole("button", { name, exact: true });
  await expect(btn).toHaveAttribute("data-hydrated", "true");
  await btn.click();
}

async function signIn(page: Page) {
  await page.goto("/login?method=email");
  await page.getByLabel("Email", { exact: true }).fill("sam@cascaderemodel.com");
  await submit(page, "Email me a sign-in link");
  const businessName = page.getByLabel("Business name");
  await expect(businessName.or(page.getByRole("navigation", { name: "Main" }))).toBeVisible();
  if (await businessName.isVisible()) {
    await businessName.fill("Cascade Remodel");
    await page.getByLabel("Phone").fill("206-555-0177");
    await submit(page, "Continue");
    await expect(page).toHaveURL(/\/dashboard/);
  }
}

let customerId = "";

/** A draft with one $100 taxable line (the form's typed rate is whatever Settings says). */
async function newInvoice(page: Page, desc = "Faucet") {
  await page.goto(`/invoices/new?customer=${customerId}`);
  await expect(page.getByLabel("Customer", { exact: true })).toHaveValue(customerId);
  await page.getByLabel("Line 1 description").fill(desc);
  await page.getByLabel("Line 1 quantity").fill("1");
  await page.getByLabel("Line 1 rate").fill("100");
  await page.locator('input[name="line_taxable"]').first().check();
  await submit(page, "Save invoice");
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
  return page.url().split("/").pop()!;
}

async function answerCity(page: Page, city: string) {
  const card = page.getByTestId("job-city");
  await card.getByLabel("City").fill(city);
  await submit(page, "Save city");
}

async function change(page: Page) {
  await page.getByTestId("job-city").getByRole("button", { name: "Change" }).click();
}

test("set up a business and a customer", async ({ page }) => {
  await signIn(page);
  await page.goto("/customers/new");
  await page.getByLabel("Name", { exact: true }).fill("Priya Shah");
  await page.getByLabel("Email", { exact: true }).fill("priya@example.com");
  await submit(page, "Save customer");
  await expect(page).toHaveURL(/\/customers\/[0-9a-f-]+$/);
  customerId = page.url().split("/").pop()!;
});

test("a draft can't go out until the city is answered, and the city sets the tax", async ({ page }) => {
  await signIn(page);
  await newInvoice(page);
  const card = page.getByTestId("job-city");
  await expect(card).toContainText("Where was the work done?");
  await expect(page.getByRole("button", { name: "Email invoice" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Mark as sent" })).toBeDisabled();

  await answerCity(page, "renton, wa");
  await expect(card.getByTestId("job-city-answer")).toContainText("Renton · 10.2% sales tax");
  await expect(card.getByTestId("job-city-answer")).toContainText("location 1725");
  await expect(page.getByTestId("balance-due")).toHaveText("$110.20");
  await expect(page.getByText("Tax (10.20%, Renton)")).toBeVisible();
  await expect(page.getByRole("button", { name: "Email invoice" })).toBeEnabled();

  // a name shared by two tax areas asks which one
  await change(page);
  await answerCity(page, "Bothell");
  await expect(card.getByRole("alert")).toContainText("more than one tax area called Bothell");
  await card.getByTestId("job-city-options").getByRole("button", { name: "Bothell (location 3115) · 10.6%" }).click();
  await expect(card.getByTestId("job-city-answer")).toContainText("Bothell (location 3115) · 10.6% sales tax");
  await expect(page.getByTestId("balance-due")).toHaveText("$110.60");

  // a place not in Washington's list: type the rate yourself
  await change(page);
  await answerCity(page, "Portland");
  await expect(card.getByRole("alert")).toContainText("couldn't find Portland");
  await card.getByLabel("Tax rate for this city (%)").fill("9");
  await submit(page, "Save city");
  await expect(card.getByTestId("job-city-answer")).toContainText("Portland · 9% sales tax");
  await expect(card.getByTestId("job-city-answer")).toContainText("Rate entered by you");
  await expect(page.getByTestId("balance-due")).toHaveText("$109.00");

  // unincorporated areas go by the county
  await change(page);
  await answerCity(page, "King County");
  await expect(card.getByTestId("job-city-answer")).toContainText("Unincorporated King County · 10.1% sales tax");
  await expect(page.getByTestId("balance-due")).toHaveText("$110.10");

  await page.getByRole("button", { name: "Email invoice" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Sent to" })).toContainText("Sent to priya@example.com");
  await expect(page.locator(".pill").first()).toHaveText("sent");
  await expect(page.getByTestId("job-city")).toHaveCount(0); // tax is locked once it's out
  await expect(page.getByText("Tax (10.10%, Unincorporated King County)")).toBeVisible();
});

test("the pay page doesn't take payment for a draft whose city isn't answered", async ({ page }) => {
  await signIn(page);
  await newInvoice(page, "Unfinished job");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy pay link" }).click();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  const customer = await page.context().newPage();
  await customer.goto(url);
  await expect(customer.getByTestId("pay-not-ready")).toContainText("isn't finished yet");
  await expect(customer.getByRole("button", { name: /^Pay / })).toHaveCount(0);
  await customer.close();
});

test("if Washington's rate changed since the city was answered, sending stops and re-prices first", async ({ page }) => {
  await signIn(page);
  await newInvoice(page, "Water heater");
  await answerCity(page, "Renton");
  await expect(page.getByTestId("balance-due")).toHaveText("$110.20");

  const r = await page.request.post("/api/test/tax-rate", { data: { code: "1725", rate: 0.103 } });
  expect(r.ok()).toBe(true);

  await page.getByRole("button", { name: "Email invoice" }).click();
  const warning = page.getByRole("alert").filter({ hasText: "Washington's sales tax rate" });
  await expect(warning).toContainText("Washington's sales tax rate for Renton is now 10.3% (it was 10.2%)");
  await expect(warning).toContainText("$110.30");
  await expect(page.getByTestId("balance-due")).toHaveText("$110.30");
  await expect(page.locator(".pill").first()).toHaveText("draft");

  // second press: the rate matches now, so it goes
  await page.getByRole("button", { name: "Email invoice" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Sent to" })).toContainText("Sent to priya@example.com");
  await expect(page.locator(".pill").first()).toHaveText("sent");
  await page.request.post("/api/test/tax-rate", { data: { code: "1725", rate: null } });
});

test("changing the looked-up rate by hand keeps the city and marks the rate as yours", async ({ page }) => {
  await signIn(page);
  const id = await newInvoice(page, "Vanity");
  await answerCity(page, "Tacoma");
  await expect(page.getByTestId("job-city-answer")).toContainText("Tacoma · 10.3% sales tax");
  await page.goto(`/invoices/${id}/edit`);
  await expect(page.locator("#tax_rate")).toHaveValue("10.3");
  await page.locator("#tax_rate").fill("9.5");
  await submit(page, "Save changes");
  await expect(page.getByTestId("job-city-answer")).toContainText("Tacoma · 9.5% sales tax");
  await expect(page.getByTestId("job-city-answer")).toContainText("Rate entered by you");
  // the re-check before sending leaves a rate you typed alone
  await page.getByRole("button", { name: "Mark as sent" }).click();
  await expect(page.locator(".pill").first()).toHaveText("sent");
  await expect(page.getByTestId("balance-due")).toHaveText("$109.50");
});

test("repeated use: several invoices in different cities each get their own rate", async ({ page }) => {
  await signIn(page);
  const jobs = [
    { city: "Seattle", total: "$110.35" },
    { city: "Tacoma", total: "$110.30" },
    { city: "Renton", total: "$110.20" },
    { city: "Seattle", total: "$110.35" },
    { city: "King County", total: "$110.10" },
  ];
  const ids: string[] = [];
  for (const [i, job] of jobs.entries()) {
    ids.push(await newInvoice(page, `Job ${i + 1}`));
    await answerCity(page, job.city);
    await expect(page.getByTestId("balance-due")).toHaveText(job.total);
    await page.getByRole("button", { name: "Mark as sent" }).click();
    await expect(page.locator(".pill").first()).toHaveText("sent");
  }
  // each one kept its own answer
  for (const [i, job] of jobs.entries()) {
    await page.goto(`/invoices/${ids[i]}`);
    await expect(page.getByTestId("balance-due")).toHaveText(job.total);
  }
});
