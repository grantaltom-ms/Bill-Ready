import { expect, test, type Browser, type Page } from "@playwright/test";
import { MESSAGES } from "../../src/i18n/messages";

/**
 * A contractor picks Spanish during first-time setup and runs a whole job in Spanish:
 * setup → customer → project → several costs → bill them → invoice → where the work was done →
 * mark sent → record a payment. Every screen on the way is checked for English left behind.
 * Then sign out and back in on another phone (still Spanish, it's saved on the account),
 * switch back to English in Settings, and check English sticks too.
 */

test.describe.configure({ mode: "serial" });

const S = MESSAGES.es;
const E = MESSAGES.en;

test.beforeAll(async ({ request }) => {
  await request.post("/api/test/reset");
});

async function submit(page: Page, name: string) {
  const btn = page.getByRole("button", { name, exact: true });
  await expect(btn).toHaveAttribute("data-hydrated", "true");
  await btn.click();
}

/** English UI words that must not show on a Spanish screen (names, brands and the English button aside). */
const ENGLISH =
  /\b(Save|Saving|Saved|Invoices?|Customers?|Projects?|Settings|Add|Added|Adding|Costs?|Due|Paid|Draft|Sent|Delete|Edit|Cancel|Business|Phone|Name|Home|Back|Receipt|Amount|Notes?|New|Bill|Billed|Tax|Balance|Payments?|Record|Email|Sign|Language|the|your|you|and|with|from|for|this|is|are|Where|What|City|Done|Active|Status|Rate|Quantity|Qty|Taxable|Overdue|Outstanding|Recent|All|Continue|Upload|Step|Line|Date|Change|Mark|Void|Copy|Speak|Optional|Markup|Spent)\b/g;
const ALLOWED = /Bill Ready|Home Depot|English|Idioma · Language/g;

/** Every English word on the screen: visible text plus placeholders and labels read aloud. */
async function englishOn(page: Page): Promise<string[]> {
  const text: string = await page.evaluate(() => {
    const attrs = ["placeholder", "aria-label", "title", "alt"];
    const extra = [...document.querySelectorAll(attrs.map((a) => `[${a}]`).join(","))].map((el) =>
      attrs.map((a) => el.getAttribute(a) ?? "").join(" "),
    );
    return [document.body.innerText, ...extra].join("\n");
  });
  return [...new Set<string>(text.replace(ALLOWED, "").match(ENGLISH) ?? [])];
}

async function expectAllSpanish(page: Page, where: string) {
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  expect(await englishOn(page), `English words left on ${where}`).toEqual([]);
}

/** A Spanish date like "14 dic 2026". */
// No leading \b: in a row's text the amount runs straight into the date ("$22.5014 dic 2026").
const SPANISH_DATE = /\d{1,2} (ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic) \d{4}\b/;

/** A fresh phone: no cookies, so the login page starts in English. */
async function signInOnNewPhone(browser: Browser) {
  const context = await browser.newContext({ baseURL: "http://localhost:3100" });
  const page = await context.newPage();
  await page.goto("/login?method=email");
  await page.getByLabel(E.auth.email, { exact: true }).fill("lucia@construccionesrivera.example");
  await submit(page, E.auth.sendLink);
  await expect(page).toHaveURL(/\/dashboard/);
  return { context, page };
}

let customerId = "";
let projectId = "";
let invoiceId = "";

test("a contractor picks Spanish at setup and the screens they use are in Spanish", async ({ page }) => {
  await page.goto("/login?method=email");
  await page.getByLabel(E.auth.email, { exact: true }).fill("lucia@construccionesrivera.example");
  await submit(page, E.auth.sendLink);

  // First-time setup opens in English, with the language choice first.
  await expect(page.getByTestId("setup-walkthrough")).toBeVisible();
  await expect(page.getByRole("button", { name: E.setup.continue })).toHaveAttribute("data-hydrated", "true");
  const choice = page.getByTestId("language-choice");
  await expect(choice.getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "true");

  // Something typed before switching stays put.
  await page.getByLabel(E.setup.businessName).fill("Construcciones Rivera");
  await choice.getByRole("button", { name: "Español" }).click();
  await expect(choice.getByRole("button", { name: "Español" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: S.setup.title })).toBeVisible();
  await expect(page.getByLabel(S.setup.businessName)).toHaveValue("Construcciones Rivera");
  await page.getByLabel(S.setup.phone).fill("206-555-0188");
  await expectAllSpanish(page, "first-time setup");

  await submit(page, S.setup.continue);
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByRole("navigation", { name: S.common.nav.label })).toBeVisible();
  await expect(page.getByRole("link", { name: S.common.nav.settings })).toBeVisible();
  await expectAllSpanish(page, "the dashboard");

  // A customer.
  await page.goto("/customers/new");
  await page.getByLabel(S.customers.form.name, { exact: true }).fill("Lucía Fernández");
  await page.getByLabel(S.customers.form.email, { exact: true }).fill("lucia.fernandez@example.com");
  await page.getByLabel(S.customers.form.serviceAddress).fill("1520 Rainier Ave S, Seattle, WA 98144");
  await expectAllSpanish(page, "the new customer form");
  await submit(page, S.customers.form.saveCustomer);
  await expect(page).toHaveURL(/\/customers\/[0-9a-f-]+$/);
  customerId = page.url().split("/").pop()!;
  await expectAllSpanish(page, "a customer's page");
  await page.goto("/customers");
  await expectAllSpanish(page, "the customer list");

  // A project.
  await page.goto(`/projects/new?customer=${customerId}`);
  await expect(page.getByLabel(S.projects.form.customer)).toHaveValue(customerId);
  await page.getByLabel(S.projects.form.name).fill("Remodelación de cocina");
  await expectAllSpanish(page, "the new project form");
  await submit(page, S.projects.form.create);
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]+$/);
  projectId = page.url().split("/").pop()!;
  await expect(page.getByRole("heading", { name: "Remodelación de cocina" })).toBeVisible();
  await expectAllSpanish(page, "an empty project");
});

test("costs, billing and the invoice work in Spanish, cost after cost", async ({ page }) => {
  await page.context().addCookies([{ name: "br_locale", value: "es", url: "http://localhost:3100" }]);
  await page.goto(`/projects/${projectId}`);

  const costs = [
    { desc: "Azulejo y boquilla", vendor: "Ferretería Martínez", amount: "180", pricing: S.projects.pricing.withMarkup, markup: "10", taxable: true },
    { desc: "Gabinetes", vendor: "Maderas del Norte", amount: "1200", pricing: S.projects.pricing.atCost },
    { desc: "Comida del equipo", amount: "35", pricing: S.projects.pricing.dontBill },
    { desc: "Tornillería", vendor: "Ferretería Martínez", amount: "22.50", pricing: S.projects.pricing.atCost, taxable: true },
  ];
  const form = page.getByTestId("expense-form");
  for (const [i, c] of costs.entries()) {
    await expect(form).toHaveAttribute("data-ready", "true");
    await form.getByLabel(S.projects.cost.whatWasIt).fill(c.desc);
    if (c.vendor) await form.getByLabel(S.projects.cost.vendor).fill(c.vendor);
    await form.getByLabel(S.projects.cost.youPaid).fill(c.amount);
    await form.getByText(c.pricing, { exact: true }).click();
    if (c.markup) await form.getByLabel(S.projects.cost.markup).fill(c.markup);
    if (c.taxable) await form.getByLabel(S.projects.cost.taxThis).check();
    await submit(page, S.projects.cost.add);
    await expect(page.getByRole("status")).toContainText(S.errors.costAdded);
    await expect(page.getByTestId("expense-row")).toHaveCount(i + 1);
    await expect(form.getByLabel(S.projects.cost.whatWasIt)).toHaveValue("");
  }
  await expect(page.getByTestId("expense-row").first()).toContainText(SPANISH_DATE);
  await expect(page.getByTestId("expense-row").filter({ hasText: "Comida del equipo" })).toContainText(S.projects.pricing.notBilled);
  await expectAllSpanish(page, "a project with costs");

  // Bill the three billable costs.
  await page.getByRole("button", { name: S.projects.costList.billSelected }).click();
  await expect(page).toHaveURL(/\/invoices\/new\?project=/);
  await expect(page.getByTestId("costs-added")).toContainText(S.invoices.newPage.costsAdded(3, "Remodelación de cocina"));
  await expect(page.getByTestId("line-item")).toHaveCount(3);
  await page.locator("#tax_rate").fill("10");
  await expectAllSpanish(page, "the new invoice form");
  await submit(page, S.invoices.form.saveInvoice);
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
  invoiceId = page.url().split("/").pop()!;
  await expect(page.locator(".pill").first()).toHaveText(S.common.status.draft);
  await expectAllSpanish(page, "a draft invoice");

  // Where the work was done, then send it and take a check.
  await expect(page.getByRole("button", { name: S.invoices.actions.markSent })).toBeDisabled();
  const city = page.getByTestId("job-city");
  await city.getByLabel(S.invoices.jobCity.city).fill("Seattle");
  await submit(page, S.invoices.jobCity.saveCity);
  await expect(city.getByTestId("job-city-answer")).toContainText("Seattle");
  await expectAllSpanish(page, "an invoice with its city answered");
  await page.getByRole("button", { name: S.invoices.actions.markSent }).click();
  await expect(page.locator(".pill").first()).toHaveText(S.common.status.sent);
  await page.getByRole("button", { name: S.invoices.actions.recordPayment }).click();
  await page.getByLabel(S.invoices.actions.amount, { exact: true }).fill("500");
  await expectAllSpanish(page, "the payment form");
  await submit(page, S.invoices.actions.savePayment);
  await expect(page.getByRole("status")).toContainText(S.errors.paymentRecorded);
  await expect(page.locator(".pill").first()).toHaveText(S.common.status.sent);
  await expectAllSpanish(page, "an invoice with a payment");

  await page.goto("/invoices");
  await expect(page.locator("main")).toContainText(SPANISH_DATE);
  await expectAllSpanish(page, "the invoice list");
  await page.goto("/projects");
  await expectAllSpanish(page, "the project list");
  await page.goto("/dashboard");
  await expectAllSpanish(page, "the dashboard with an invoice");
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: S.settings.title })).toBeVisible();
  await expectAllSpanish(page, "Settings");
});

test("a form error comes back in Spanish", async ({ page }) => {
  await page.context().addCookies([{ name: "br_locale", value: "es", url: "http://localhost:3100" }]);
  await page.goto(`/projects/${projectId}`);
  const form = page.getByTestId("expense-form");
  await expect(form).toHaveAttribute("data-ready", "true");
  await form.getByLabel(S.projects.cost.whatWasIt).fill("Pintura");
  await form.getByLabel(S.projects.cost.youPaid).fill("80");
  await form.getByText(S.projects.pricing.withMarkup, { exact: true }).click();
  await form.getByLabel(S.projects.cost.markup).fill("0");
  await submit(page, S.projects.cost.add);
  await expect(page.locator(".callout-error")).toContainText(S.errors.enterMarkup);
});

test("Spanish follows the account to a new phone, and English comes back from Settings", async ({ page, browser }) => {
  // Signing in on another phone opens the app in the language saved on the account.
  const phone = await signInOnNewPhone(browser);
  await expect(phone.page.getByRole("navigation", { name: S.common.nav.label })).toBeVisible();
  await expectAllSpanish(phone.page, "the dashboard on a new phone");

  // Sign out: the sign-in page stays in Spanish on this phone.
  await phone.page.goto("/settings");
  await phone.page.getByRole("button", { name: S.settings.signOut }).click();
  await expect(phone.page).toHaveURL(/\/login/);
  await expect(phone.page.getByLabel(S.auth.phone.label, { exact: true })).toBeVisible();
  await expectAllSpanish(phone.page, "the sign-in page");
  await phone.context.close();

  // Back to English in Settings.
  await page.context().addCookies([{ name: "br_locale", value: "es", url: "http://localhost:3100" }]);
  await page.goto("/settings");
  const lang = page.getByTestId("settings-language");
  await expect(lang.getByRole("button", { name: "Español" })).toHaveAttribute("aria-pressed", "true");
  // Wait for the page to be interactive before tapping.
  // (Business details and reminder settings each have a Save; the first is enough to know.)
  await expect(page.getByRole("button", { name: S.common.save, exact: true }).first()).toHaveAttribute("data-hydrated", "true");
  await lang.getByRole("button", { name: "English" }).click();
  await expect(page.getByRole("heading", { name: E.settings.title })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.reload();
  await expect(page.getByRole("heading", { name: E.settings.title })).toBeVisible();
  // The check for English words really does find them on an English screen.
  expect((await englishOn(page)).length).toBeGreaterThan(5);

  await page.goto(`/invoices/${invoiceId}`);
  await expect(page.locator(".pill").first()).toHaveText(E.common.status.sent);
  await expect(page.getByRole("button", { name: E.invoices.actions.recordPayment })).toBeVisible();

  // And English is what the account opens in on another phone now.
  const phone2 = await signInOnNewPhone(browser);
  await expect(phone2.page.getByRole("navigation", { name: E.common.nav.label })).toBeVisible();
  await expect(phone2.page.locator("html")).toHaveAttribute("lang", "en");
  await phone2.context.close();
});
