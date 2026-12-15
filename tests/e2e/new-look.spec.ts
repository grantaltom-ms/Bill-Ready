import { expect, test, type Page } from "@playwright/test";

/**
 * The "simple steps" look, end to end on a phone: the four-tab menu at the bottom, the Home screen
 * (money owed, big tiles, what needs attention), the invoice list sorted into groups with a
 * New invoice button that stays in reach, and one invoice with a Back button and its progress.
 * Taps around the tabs several times, the way people actually use it, so a menu that loses its
 * place after a few taps would show up here.
 */

test.describe.configure({ mode: "serial" });

const LATE_DUE = "2020-01-15";
const LATER_DUE = "2030-06-01";

test.beforeAll(async ({ request }) => {
  await request.post("/api/test/reset");
});

async function submit(page: Page, name: string) {
  const btn = page.getByRole("button", { name, exact: true });
  await expect(btn).toHaveAttribute("data-hydrated", "true");
  await btn.click();
}

const menu = (page: Page) => page.getByRole("navigation", { name: "Main" });

async function expectTab(page: Page, label: string) {
  await expect(menu(page).getByRole("link", { name: label })).toHaveAttribute("aria-current", "page");
  await expect(menu(page).locator('[aria-current="page"]')).toHaveCount(1);
}

async function signIn(page: Page) {
  await page.goto("/login?method=email");
  await page.getByLabel("Email", { exact: true }).fill("sam@cascadelook.com");
  await submit(page, "Email me a sign-in link");
  await expect(page).toHaveURL(/\/onboarding/);
  await page.getByLabel("Business name").fill("Cascade Look Builders");
  await page.getByLabel("Phone").fill("206-555-0142");
  await submit(page, "Continue");
  await expect(page).toHaveURL(/\/dashboard/);
}

async function addCustomer(page: Page, name: string, email: string) {
  await page.goto("/customers/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await submit(page, "Save customer");
  await expect(page).toHaveURL(/\/customers\/[0-9a-f-]+$/);
  return page.url().split("/").pop()!;
}

/** Fills and saves an invoice for $400 with no tax, then answers the job city. Leaves it a draft. */
async function draftInvoice(page: Page, customerId: string, desc: string, issue: string, due: string) {
  await page.goto(`/invoices/new?customer=${customerId}`);
  await expect(page.getByLabel("Customer", { exact: true })).toHaveValue(customerId);
  await page.getByLabel("Line 1 description").fill(desc);
  await page.getByLabel("Line 1 quantity").fill("1");
  await page.getByLabel("Line 1 rate").fill("400");
  await page.locator("#tax_rate").fill("0");
  await page.locator("#issue_date").fill(issue);
  await page.locator("#due_date").fill(due);
  await submit(page, "Save invoice");
  await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
  const card = page.getByTestId("job-city");
  await card.getByLabel("City").fill("Seattle");
  await submit(page, "Save city");
  await expect(card.getByTestId("job-city-answer")).toContainText("Seattle");
  return page.url().split("/").pop()!;
}

async function emailIt(page: Page, to: string) {
  await page.getByRole("button", { name: "Email invoice" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Sent to" })).toContainText(`Sent to ${to}`);
}

let lateId = "";
let lopez = "";
let harbor = "";

test("the menu, header and fonts on first sign-in", async ({ page }) => {
  await signIn(page);

  // Header: the business name and a settings button big enough to tap.
  await expect(page.locator("header")).toContainText("Cascade Look Builders");
  const gear = page.getByRole("link", { name: "Settings" });
  const box = (await gear.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);

  // Four labeled tabs at the bottom, Home picked, and New invoice no longer squeezed into the menu.
  const links = menu(page).getByRole("link");
  await expect(links).toHaveText(["Home", "Projects", "Invoices", "Customers"]);
  await expectTab(page, "Home");
  await expect(menu(page).getByRole("link", { name: "New invoice" })).toHaveCount(0);
  const tabFont = await links.first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(tabFont).toBeGreaterThanOrEqual(14);

  // Lexend for headings and money, Inter for everything else, 16px body text.
  const fonts = await page.evaluate(() => {
    const body = getComputedStyle(document.body);
    const money = document.querySelector('[data-testid="outstanding"]')!;
    return { body: body.fontFamily, size: parseFloat(body.fontSize), money: getComputedStyle(money).fontFamily };
  });
  expect(fonts.body).toMatch(/Inter/i);
  expect(fonts.money).toMatch(/Lexend/i);
  expect(fonts.size).toBeGreaterThanOrEqual(16);

  // Empty Home: nothing owed, the four tiles, and a hint to get started.
  await expect(page.getByTestId("outstanding")).toHaveText("$0.00");
  await expect(page.getByTestId("overdue")).toHaveCount(0);
  for (const tile of ["New invoice", "Add a cost", "Customers", "Projects"]) {
    await expect(page.locator("main").getByRole("link", { name: tile, exact: true })).toBeVisible();
  }
  await expect(page.locator("main")).toContainText("No invoices yet.");
});

test("the New invoice tile opens a new invoice", async ({ page }) => {
  lopez = await addCustomer(page, "Maria Lopez", "maria@example.com");
  harbor = await addCustomer(page, "Harbor View Apartments", "office@harborview.example.com");
  await page.goto("/dashboard");
  await page.locator("main").getByRole("link", { name: "New invoice", exact: true }).click();
  await expect(page).toHaveURL(/\/invoices\/new$/);
});

test("one invoice: Back button, big balance and the sent/opened/paid steps", async ({ page }) => {
  lateId = await draftInvoice(page, lopez, "Kitchen backsplash", "2020-01-01", LATE_DUE);
  await expect(page.locator(".pill").first()).toHaveText("draft");
  await expect(page.getByRole("link", { name: "Invoices", exact: true }).first()).toBeVisible();
  await emailIt(page, "maria@example.com");
  await expect(page.locator(".pill").first()).toHaveText("overdue");
  await expect(page.getByTestId("balance-due")).toHaveText("$400.00");
  await expect(page.getByTestId("step-sent")).toHaveAttribute("data-done", "true");
  await expect(page.getByTestId("step-paid")).toHaveAttribute("data-done", "false");
  const amountFont = await page.getByTestId("balance-due").evaluate((el) => getComputedStyle(el).fontFamily);
  expect(amountFont).toMatch(/Lexend/i);

  // The Back button (in the page, not the menu) goes to the invoice list.
  await page.locator("main").getByRole("link", { name: "Invoices", exact: true }).click();
  await expect(page).toHaveURL(/\/invoices$/);
  await expectTab(page, "Invoices");

  // One waiting to be paid and one not sent yet.
  await draftInvoice(page, harbor, "Hallway paint", "2026-01-05", LATER_DUE);
  await emailIt(page, "office@harborview.example.com");
  await draftInvoice(page, harbor, "Lobby trim", "2026-01-06", LATER_DUE);
});

test("the invoice list is sorted into groups, with New invoice always in reach", async ({ page }) => {
  await page.goto("/invoices");
  await expect(page.locator("main h2")).toHaveText(["Needs attention · 1", "Waiting to be paid · 1", "Not sent yet · 1"]);
  await expect(page.getByTestId("group-attention")).toContainText("Maria Lopez");
  await expect(page.getByTestId("group-waiting")).toContainText("Harbor View Apartments");
  await expect(page.getByTestId("group-notSent")).toContainText("$400.00");

  // The pinned button sits on screen, just above the menu, without covering it.
  const button = page.locator("main").getByRole("link", { name: "New invoice" });
  await expect(button).toBeInViewport();
  const b = (await button.boundingBox())!;
  const nav = (await menu(page).boundingBox())!;
  expect(b.y + b.height).toBeLessThanOrEqual(nav.y + 1);
  expect(b.height).toBeGreaterThanOrEqual(52);
  await button.click();
  await expect(page).toHaveURL(/\/invoices\/new$/);
});

test("Home shows what's owed and what needs attention", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByTestId("outstanding")).toHaveText("$800.00");
  await expect(page.getByTestId("overdue")).toHaveText("$400.00 of it is late");
  const late = page.getByTestId("attention-list").getByRole("link", { name: /Maria Lopez is \d+ days late/ });
  await expect(late).toContainText("$400.00");
  await late.click();
  await expect(page).toHaveURL(new RegExp(`/invoices/${lateId}$`));
});

test("tapping around the menu keeps its place, over and over", async ({ page }) => {
  await page.goto("/dashboard");
  for (let round = 0; round < 3; round++) {
    for (const [label, url] of [
      ["Invoices", /\/invoices$/],
      ["Customers", /\/customers$/],
      ["Projects", /\/projects$/],
      ["Home", /\/dashboard$/],
    ] as const) {
      await menu(page).getByRole("link", { name: label }).click();
      await expect(page).toHaveURL(url);
      await expectTab(page, label);
    }
  }
  // A screen inside a section keeps that section's tab picked.
  await page.goto(`/invoices/${lateId}`);
  await expectTab(page, "Invoices");
});

test("a paid invoice moves to the Paid group and leaves Home's list", async ({ page }) => {
  await page.goto(`/invoices/${lateId}`);
  await page.getByRole("button", { name: "Record payment" }).click();
  await submit(page, "Save payment");
  await expect(page.locator(".pill").first()).toHaveText("paid");

  await page.goto("/invoices");
  await expect(page.locator("main h2")).toHaveText(["Waiting to be paid · 1", "Not sent yet · 1", "Paid · 1"]);
  await expect(page.getByTestId("group-paid")).toContainText("Maria Lopez");

  await page.goto("/dashboard");
  await expect(page.getByTestId("outstanding")).toHaveText("$400.00");
  await expect(page.getByTestId("overdue")).toHaveCount(0);
  await expect(page.getByTestId("nothing-needed")).toBeVisible();
});
