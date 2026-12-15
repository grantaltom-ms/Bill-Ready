import { expect, test, type Page } from "@playwright/test";
import { MESSAGES } from "../../src/i18n/messages";

/**
 * Sign in with an email and password, beside the texted code and the email link. Covers how a
 * contractor really uses it: an email-link account sets a password in Settings, then signs out and
 * back in several times, mistypes the password, asks for a reset link, and a new contractor makes
 * an account with a password. Nothing is emailed in test mode.
 */

test.describe.configure({ mode: "serial" });

const E = MESSAGES.en;
const S = MESSAGES.es;
const EMAIL = "tester@example.com"; // the sample account's sign-in email in test mode
const PASSWORD = "Primer&Paint-2026";

test.beforeAll(async ({ request }) => {
  await request.post("/api/test/reset");
});

const alertOn = (page: Page) => page.locator('p[role="alert"]');

async function submit(page: Page, name: string) {
  const btn = page.getByRole("button", { name, exact: true });
  await expect(btn).toHaveAttribute("data-hydrated", "true");
  await btn.click();
}

async function signInWithPassword(page: Page, email: string, password: string) {
  await page.goto("/login?method=password");
  await expect(page.getByText(E.auth.introPassword)).toBeVisible();
  await page.getByLabel(E.auth.email, { exact: true }).fill(email);
  await page.getByLabel(E.auth.password.label, { exact: true }).fill(password);
  await submit(page, E.auth.password.signIn);
}

test("an email-link contractor sets a password in Settings", async ({ page }) => {
  await page.goto("/login?method=email");
  await page.getByLabel(E.auth.email, { exact: true }).fill(EMAIL);
  await submit(page, E.auth.sendLink);
  await expect(page).toHaveURL(/\/onboarding/);
  await page.getByLabel("Business name").fill("Cascade Carpentry");
  await submit(page, "Continue");
  await expect(page).toHaveURL(/\/dashboard/);

  await page.goto("/settings");
  const section = page.getByTestId("sign-in-password");
  await submit(page, E.auth.methods.setPassword);
  const box = section.getByLabel(E.auth.password.newLabel, { exact: true });
  await expect(box).toHaveAttribute("type", "password");
  await box.fill(PASSWORD);
  await submit(page, E.auth.methods.savePassword);
  await expect(section.getByRole("status")).toHaveText(E.auth.methods.passwordSaved);
});

test("the sign-in page offers the password beside the text code and the email link", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByText(E.auth.intro)).toBeVisible();
  await submit(page, E.auth.usePassword);
  await expect(page.getByText(E.auth.introPassword)).toBeVisible();
  await expect(page.getByLabel(E.auth.password.label, { exact: true })).toHaveAttribute("type", "password");
  // The other two ways stay one tap away.
  await expect(page.getByRole("button", { name: E.auth.usePhone, exact: true })).toBeVisible();
  await submit(page, E.auth.useEmail);
  await expect(page.getByText(E.auth.introEmail)).toBeVisible();
  await expect(page.getByLabel(E.auth.password.label, { exact: true })).toHaveCount(0);
});

test("a wrong password is refused, and the email stays filled in", async ({ page }) => {
  await signInWithPassword(page, EMAIL, "not-my-password");
  await expect(alertOn(page)).toHaveText(E.auth.password.errors.wrong);
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByLabel(E.auth.email, { exact: true })).toHaveValue(EMAIL);
  await expect(page.getByLabel(E.auth.password.label, { exact: true })).toHaveValue("");

  // An address with no account gets the same answer (we never say which accounts exist).
  await signInWithPassword(page, "nobody@example.com", PASSWORD);
  await expect(alertOn(page)).toHaveText(E.auth.password.errors.wrong);
});

test("signs in with email and password, several times in a row", async ({ page }) => {
  for (let i = 0; i < 3; i++) {
    // Capital letters in the email don't matter.
    await signInWithPassword(page, i === 1 ? "Tester@Example.com" : EMAIL, PASSWORD);
    await expect(page).toHaveURL(/\/dashboard/);
    await page.goto("/settings");
    await page.getByRole("button", { name: E.settings.signOut }).click();
    await expect(page).toHaveURL(/\/login/);
  }
});

test("forgot password sends a reset link, which opens Settings ready for a new password", async ({ page }) => {
  await page.goto("/login?method=password");
  // The reset button works with only the email filled in.
  await page.getByLabel(E.auth.email, { exact: true }).fill(EMAIL);
  await submit(page, E.auth.password.forgot);
  await expect(page.getByRole("status")).toHaveText(E.auth.password.resetSent);

  // Without an email it asks for one.
  await page.getByLabel(E.auth.email, { exact: true }).fill("");
  await submit(page, E.auth.password.forgot);
  await expect(alertOn(page)).toHaveText(E.auth.password.errors.invalid_email);

  // Where the reset link lands after signing them in.
  await page.goto("/settings?password=new");
  const section = page.getByTestId("sign-in-password");
  await expect(section).toContainText(E.auth.methods.newPasswordPrompt);
  const next = "Primer&Paint-2027";
  await section.getByLabel(E.auth.password.newLabel, { exact: true }).fill(next);
  await submit(page, E.auth.methods.savePassword);
  await expect(section.getByRole("status")).toHaveText(E.auth.methods.passwordSaved);

  // The old password stops working; the new one works.
  await signInWithPassword(page, EMAIL, PASSWORD);
  await expect(alertOn(page)).toHaveText(E.auth.password.errors.wrong);
  await signInWithPassword(page, EMAIL, next);
  await expect(page).toHaveURL(/\/dashboard/);
});

test("a new contractor creates an account with a password", async ({ page }) => {
  await page.goto("/login?method=password");
  await submit(page, E.auth.password.toSignup);
  await expect(page.getByText(E.auth.password.createIntro)).toBeVisible();
  await page.getByLabel(E.auth.email, { exact: true }).fill("maria@sound-tile.com");
  const box = page.getByLabel(E.auth.password.newLabel, { exact: true });
  await expect(box).toHaveAttribute("autocomplete", "new-password");
  await box.fill("Tile-and-Grout-9");
  await submit(page, E.auth.password.create);
  await expect(page.getByRole("status")).toHaveText(E.auth.password.checkEmail);
  // Back on the sign-in form with the email kept; once confirmed, the password works.
  await expect(page.getByLabel(E.auth.email, { exact: true })).toHaveValue("maria@sound-tile.com");
  await page.getByLabel(E.auth.password.label, { exact: true }).fill("Tile-and-Grout-9");
  await submit(page, E.auth.password.signIn);
  await expect(page).toHaveURL(/\/dashboard/);

  // Changing their mind goes back to the plain sign-in form.
  await page.goto("/login?method=password");
  await submit(page, E.auth.password.toSignup);
  await submit(page, E.auth.password.toSignin);
  await expect(page.getByRole("button", { name: E.auth.password.signIn, exact: true })).toBeVisible();
});

test("the password form is in Spanish for Spanish speakers", async ({ page, context }) => {
  await context.addCookies([{ name: "br_locale", value: "es", url: "http://localhost:3100" }]);
  await page.goto("/login?method=password");
  await expect(page.getByText(S.auth.introPassword)).toBeVisible();
  await page.getByLabel(S.auth.email, { exact: true }).fill(EMAIL);
  await page.getByLabel(S.auth.password.label, { exact: true }).fill("equivocada");
  await submit(page, S.auth.password.signIn);
  await expect(alertOn(page)).toHaveText(S.auth.password.errors.wrong);
});
