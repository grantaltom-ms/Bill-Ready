import { expect, test, type Browser, type Page } from "@playwright/test";
import { MESSAGES } from "../../src/i18n/messages";

/**
 * Voice notes follow the language saved on the contractor's account.
 *
 * Test mode never calls the paid speech or AI services: it returns a fixed transcript and draft
 * for the language the server asked for. So a Spanish draft here proves the server listened for
 * Spanish; what is actually sent to Whisper and Claude is checked in tests/unit/voice-providers.
 *
 * Spanish contractor: speak an invoice, get Spanish lines and the right customer (whose name has
 * accents the transcript leaves out), again and again, then on a second invoice. Then the same
 * account with an English browser cookie still gets Spanish. Then, after a reset, an account set
 * up in English keeps getting English.
 */

test.describe.configure({ mode: "serial" });

const S = MESSAGES.es;
const E = MESSAGES.en;
const BASE = "http://localhost:3100";

test.beforeAll(async ({ request }) => {
  await request.post("/api/test/reset");
});

async function submit(page: Page, name: string) {
  const btn = page.getByRole("button", { name, exact: true });
  await expect(btn).toHaveAttribute("data-hydrated", "true");
  await btn.click();
}

/** Sign in on a fresh phone with the microphone allowed; first time, set up the business. */
async function signIn(browser: Browser, email: string, setup?: { business: string; spanish: boolean }) {
  const context = await browser.newContext({ baseURL: BASE });
  await context.grantPermissions(["microphone"]);
  const page = await context.newPage();
  await page.goto("/login?method=email");
  await page.getByLabel(E.auth.email, { exact: true }).fill(email);
  await submit(page, E.auth.sendLink);
  if (setup) {
    await expect(page.getByTestId("setup-walkthrough")).toBeVisible();
    await expect(page.getByRole("button", { name: E.setup.continue })).toHaveAttribute("data-hydrated", "true");
    const t = setup.spanish ? S : E;
    if (setup.spanish) {
      await page.getByTestId("language-choice").getByRole("button", { name: "Español" }).click();
      await expect(page.getByRole("heading", { name: S.setup.title })).toBeVisible();
    }
    await page.getByLabel(t.setup.businessName).fill(setup.business);
    await submit(page, t.setup.continue);
  }
  await expect(page).toHaveURL(/\/dashboard/);
  return { context, page };
}

async function addCustomer(page: Page, t: typeof S | typeof E, name: string, email: string) {
  await page.goto("/customers/new");
  await page.getByLabel(t.customers.form.name, { exact: true }).fill(name);
  await page.getByLabel(t.customers.form.email, { exact: true }).fill(email);
  await page.getByLabel(t.customers.form.serviceAddress).fill("1520 Rainier Ave S, Seattle, WA 98144");
  await submit(page, t.customers.form.saveCustomer);
  await expect(page).toHaveURL(/\/customers\/[0-9a-f-]+$/);
  return page.url().split("/").pop()!;
}

/** Tap the mic, let the fake microphone run a moment, tap stop. `ui` is the language on screen. */
async function recordOnce(page: Page, ui: typeof S | typeof E) {
  const m = ui.invoices.voice;
  await expect(page.getByRole("button", { name: m.speak })).toBeEnabled();
  await page.getByRole("button", { name: m.speak }).click();
  await expect(page.getByRole("button", { name: m.stopRecording })).toBeVisible();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: m.stopRecording }).click();
  await expect(page.getByTestId("voice-draft")).toBeVisible();
  await expect(page.getByRole("button", { name: m.speak })).toBeEnabled();
}

/** The draft on screen: customer picked, two lines, second one taxed, no warnings. `ui` labels the form. */
async function expectDraft(
  page: Page,
  ui: typeof S | typeof E,
  customerId: string,
  lines: [string, string],
  transcriptBit: string,
) {
  const f = ui.invoices.form;
  const draft = page.getByTestId("voice-draft");
  await expect(draft).toContainText(f.voiceDrafted);
  await expect(draft.locator("details")).toContainText(transcriptBit);
  await expect(draft.locator("li")).toHaveCount(0); // no warnings: customer found, every line priced
  await expect(page.getByLabel(f.customer, { exact: true })).toHaveValue(customerId);
  await expect(page.getByTestId("line-item")).toHaveCount(2);
  await expect(page.getByLabel(f.lineDescription(1))).toHaveValue(lines[0]);
  await expect(page.getByLabel(f.lineQuantity(1))).toHaveValue("2");
  await expect(page.getByLabel(f.lineRate(1))).toHaveValue("85");
  await expect(page.getByLabel(f.lineDescription(2))).toHaveValue(lines[1]);
  await expect(page.getByLabel(f.lineRate(2))).toHaveValue("120");
  await expect(page.locator('input[name="line_taxable"]').nth(0)).not.toBeChecked();
  await expect(page.locator('input[name="line_taxable"]').nth(1)).toBeChecked();
}

const SPANISH_LINES: [string, string] = ["Mano de obra", "Triturador de basura"];
const ENGLISH_LINES: [string, string] = ["Labor", "Garbage disposal"];

let spanishCustomer = "";

test("a Spanish-speaking contractor dictates invoices in Spanish, again and again", async ({ browser }) => {
  const { context, page } = await signIn(browser, "mateo@pinturasmateo.example", { business: "Pinturas Mateo", spanish: true });
  // The customer is saved with accents; the transcript says "Jose Pena".
  spanishCustomer = await addCustomer(page, S, "José Peña", "jose.pena@example.com");

  await page.goto("/invoices/new");
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await recordOnce(page, S);
  await expectDraft(page, S, spanishCustomer, SPANISH_LINES, "Dos horas de mano de obra");

  // Twice more on the same invoice: each recording replaces the draft, never stacks lines.
  for (let i = 0; i < 2; i++) {
    await recordOnce(page, S);
    await expectDraft(page, S, spanishCustomer, SPANISH_LINES, "más impuesto");
  }
  await submit(page, S.invoices.form.saveInvoice);
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
  await expect(page.getByText("Triturador de basura").first()).toBeVisible();
  const first = page.url();

  // A second invoice from a fresh form works the same.
  await page.goto("/invoices/new");
  await recordOnce(page, S);
  await expectDraft(page, S, spanishCustomer, SPANISH_LINES, "Dos horas de mano de obra");
  await submit(page, S.invoices.form.saveInvoice);
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
  expect(page.url()).not.toBe(first);

  await page.goto("/invoices");
  await expect(page.getByRole("link", { name: /José Peña/ })).toHaveCount(2);
  await context.close();
});

test("the language saved on the account wins over an English browser", async ({ browser }) => {
  const { context, page } = await signIn(browser, "mateo@pinturasmateo.example");
  // Something (an old cookie, a shared phone) left this browser on English.
  await context.addCookies([{ name: "br_locale", value: "en", url: BASE }]);
  await page.goto("/invoices/new");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await recordOnce(page, E);
  // Screens follow the browser, but the voice note still listens for Spanish.
  await expect(page.getByTestId("voice-draft")).toContainText(E.invoices.form.voiceDrafted);
  await expect(page.getByTestId("voice-draft").locator("details")).toContainText("Dos horas de mano de obra");
  await expect(page.getByLabel(E.invoices.form.lineDescription(1))).toHaveValue(SPANISH_LINES[0]);
  await expect(page.getByLabel(E.invoices.form.customer, { exact: true })).toHaveValue(spanishCustomer);
  await context.close();
});

test("an English contractor gets English voice notes, again and again", async ({ browser, request }) => {
  // Test mode has one signed-in user, so start over with a fresh account set up in English.
  await request.post("/api/test/reset");
  const { context, page } = await signIn(browser, "pat@patshandyman.example", { business: "Pat's Handyman", spanish: false });
  const customerId = await addCustomer(page, E, "Voice Test Customer", "voice@example.com");

  for (let i = 0; i < 2; i++) {
    await page.goto("/invoices/new");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await recordOnce(page, E);
    await expectDraft(page, E, customerId, ENGLISH_LINES, "Two hours of labor");
    await recordOnce(page, E);
    await expectDraft(page, E, customerId, ENGLISH_LINES, "plus tax");
    await submit(page, E.invoices.form.saveInvoice);
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
  }
  await context.close();
});
