import { expect, test, type Page } from "@playwright/test";

/**
 * First-time setup from past invoices: sign in → upload several old invoices → business details
 * fill in → customers found, repeats folded together → untick one, fix one → Continue saves the
 * business and the kept customers. Then use the Customers page import again and again: people
 * already saved are skipped, new ones are added, nothing is ever duplicated.
 *
 * Invoice reading is mocked in test mode (no Claude call): each file name picks a sample invoice.
 */

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ request }) => {
  await request.post("/api/test/reset");
});

const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 test invoice") });
const jpg = (name: string) => ({ name, mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) });

async function submit(page: Page, name: string) {
  const btn = page.getByRole("button", { name, exact: true });
  await expect(btn).toHaveAttribute("data-hydrated", "true");
  await btn.click();
}

async function upload(page: Page, files: ReturnType<typeof pdf>[], expectRead: number) {
  await page.getByTestId("past-invoice-input").setInputFiles(files);
  await expect(page.getByTestId("invoices-read")).toContainText(`Read ${expectRead} invoice`);
}

const customer = (page: Page, name: string) => page.getByTestId("found-customer").filter({ hasText: name });

test("a new contractor sets up from old invoices", async ({ page }) => {
  await page.goto("/login?method=email");
  await page.getByLabel("Email", { exact: true }).fill("office@cascadetile.example");
  await submit(page, "Email me a sign-in link");
  const walkthrough = page.getByTestId("setup-walkthrough");
  await expect(walkthrough).toBeVisible();
  // Wait for hydration before using the file picker.
  await expect(page.getByRole("button", { name: "Continue" })).toHaveAttribute("data-hydrated", "true");

  // Three invoices at once: Maria twice (second one has no email), Brightwater once.
  await upload(page, [pdf("garcia.pdf"), jpg("garcia-again.jpg"), pdf("brightwater.pdf")], 3);

  // Business details filled in from the invoices, and marked as such.
  await expect(page.locator("#business_name")).toHaveValue("Cascade Tile & Stone LLC");
  await expect(page.locator("#email")).toHaveValue("office@cascadetile.example");
  await expect(page.locator("#phone")).toHaveValue("(206) 555-0177");
  await expect(page.locator("#address")).toHaveValue("4410 Rainier Ave S, Seattle, WA 98118");
  await expect(page.getByText("· from your invoices").first()).toBeVisible();

  await expect(page.getByTestId("found-customer")).toHaveCount(2);
  await expect(customer(page, "Maria Garcia")).toContainText("on 2 invoices");
  await expect(customer(page, "Dana Okafor")).toContainText("dana@brightwater.example");

  // A fourth invoice (a statement with two customers) in a second batch.
  await upload(page, [pdf("nguyen-statement.pdf")], 4);
  await expect(page.getByTestId("found-customer")).toHaveCount(3);
  await expect(customer(page, "Maria Garcia")).toContainText("on 3 invoices");

  // A typed edit to the business survives more uploads.
  await page.locator("#phone").fill("(206) 555-0199");
  await upload(page, [pdf("garcia.pdf")], 5);
  await expect(page.locator("#phone")).toHaveValue("(206) 555-0199");
  await expect(page.getByTestId("found-customer")).toHaveCount(3);

  // Untick Dana; give Tom a phone number.
  await page.getByLabel("Add Dana Okafor").uncheck();
  const tom = customer(page, "Tom Nguyen");
  await tom.locator("summary").click();
  await tom.getByLabel("Phone").fill("206-555-0150");
  await expect(page.getByTestId("found-kept")).toHaveText("2 customers will be added.");

  await submit(page, "Continue");
  await expect(page).toHaveURL(/\/customers\?added=2/);
  await expect(page.getByTestId("import-result")).toHaveText("Added 2 customers from your invoices.");
  const list = page.locator("main ul");
  await expect(list.getByRole("link")).toHaveCount(2);
  await expect(list).toContainText("Maria Garcia");
  await expect(list).toContainText("Tom Nguyen");
  await expect(list).not.toContainText("Dana Okafor");

  // Tom's edit was saved; Maria's details were merged from all her invoices.
  await list.getByRole("link", { name: /Tom Nguyen/ }).click();
  await expect(page.locator("main")).toContainText("206-555-0150");
  await page.goto("/customers");
  await list.getByRole("link", { name: /Maria Garcia/ }).click();
  await expect(page.locator("main")).toContainText("maria.garcia@example.com");
  await expect(page.locator("main")).toContainText("2207 E Union St");

  // The business was saved as checked.
  await page.goto("/settings");
  await expect(page.locator("#business_name")).toHaveValue("Cascade Tile & Stone LLC");
  await expect(page.locator("#phone")).toHaveValue("(206) 555-0199");

  // Setup is done, so the walkthrough doesn't show again.
  await page.goto("/onboarding");
  await expect(page).toHaveURL(/\/dashboard/);
});

test("importing again later skips anyone already added", async ({ page }) => {
  for (let round = 1; round <= 3; round++) {
    await page.goto("/customers");
    await page.getByRole("link", { name: "Import from old invoices" }).click();
    await expect(page).toHaveURL(/\/customers\/import/);
    await expect(page.getByTestId("past-invoice-input")).toBeAttached();
    await page.waitForLoadState("networkidle");

    await upload(page, [pdf("garcia.pdf"), pdf("brightwater.pdf"), pdf("nguyen-statement.pdf")], 3);
    await expect(page.getByTestId("found-customer")).toHaveCount(3);
    await expect(customer(page, "Maria Garcia")).toHaveAttribute("data-existing", "true");
    await expect(customer(page, "Tom Nguyen")).toHaveAttribute("data-existing", "true");
    await expect(page.getByLabel("Add Maria Garcia")).toBeDisabled();

    if (round === 1) {
      // Dana was left out at setup, so she's offered now.
      await expect(customer(page, "Dana Okafor")).not.toHaveAttribute("data-existing", "true");
      await submit(page, "Add 1 customer");
      await expect(page.getByTestId("import-result")).toHaveText("Added 1 customer from your invoices.");
    } else {
      // Everyone is already saved: nothing to add.
      await expect(customer(page, "Dana Okafor")).toHaveAttribute("data-existing", "true");
      await expect(page.getByTestId("found-kept")).toHaveText("No customers will be added.");
      await expect(page.getByRole("button", { name: /^Add \d/ })).toHaveCount(0);
    }
    await page.goto("/customers");
    await expect(page.locator("main ul").getByRole("link")).toHaveCount(3);
  }
});

test("a big batch is capped, and unreadable files are explained", async ({ page }) => {
  await page.goto("/customers/import");
  await page.waitForLoadState("networkidle");
  const twelve = Array.from({ length: 12 }, (_, i) => pdf(`garcia-${i + 1}.pdf`));
  await upload(page, twelve, 10);
  await expect(page.getByText("Read the first 10. Pick the rest in another batch.")).toBeVisible();
  await expect(page.getByTestId("found-customer")).toHaveCount(1);
  await expect(customer(page, "Maria Garcia")).toContainText("on 10 invoices");

  await page.getByTestId("past-invoice-input").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await expect(page.getByRole("alert").filter({ hasText: "notes.txt" })).toContainText("notes.txt: Invoices can be a photo (JPG or PNG) or a PDF");
  await expect(page.getByTestId("invoices-read")).toContainText("Read 10 invoices");

  // Still only three customers saved after all of that.
  await page.goto("/customers");
  await expect(page.locator("main ul").getByRole("link")).toHaveCount(3);
});
