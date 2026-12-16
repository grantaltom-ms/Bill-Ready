import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { MESSAGES } from "../../src/i18n/messages";

/**
 * Sign in with a code texted to your phone (email link stays as the backup). A pretend texting
 * service stands in for Twilio, so nothing is sent and nothing costs money. Covers the way
 * contractors really use it: add a number in Settings, sign in several times in a row, mistype a
 * code, wait too long, ask for a new code, and type a number no account uses yet.
 */

test.describe.configure({ mode: "serial" });

const E = MESSAGES.en;
const MINE = "+12065550177";
const TYPED = "(206) 555-0177";

test.beforeAll(async ({ request }) => {
  await request.post("/api/test/reset");
});

// Each test starts an hour later on the texting service's clock, so the per-hour cap on codes
// (checked in the unit tests) doesn't carry over from one test to the next.
test.beforeEach(async ({ request }) => {
  await request.post("/api/test/phone", { data: { advance: 3601 } });
});

/** Our error message (Next.js keeps its own empty role="alert" route announcer on every page). */
const alertOn = (page: Page) => page.locator('p[role="alert"]');

async function submit(page: Page, name: string) {
  const btn = page.getByRole("button", { name, exact: true });
  await expect(btn).toHaveAttribute("data-hydrated", "true");
  await btn.click();
}

/** The newest code the pretend texting service sent to `to`. */
async function latestCode(request: APIRequestContext, to: string): Promise<string> {
  const res = await request.get("/api/test/phone");
  const { texts } = (await res.json()) as { texts: { to: string; code: string; body: string }[] };
  const mine = texts.filter((t) => t.to === to);
  expect(mine.length, `a text to ${to}`).toBeGreaterThan(0);
  const last = mine.at(-1)!;
  expect(last.body).toContain(last.code);
  return last.code;
}

async function textCount(request: APIRequestContext, to: string) {
  const { texts } = (await (await request.get("/api/test/phone")).json()) as { texts: { to: string }[] };
  return texts.filter((t) => t.to === to).length;
}

/** Let the texting service's clock run on (the one-minute wait between codes, or code expiry). */
async function advance(request: APIRequestContext, seconds: number) {
  expect((await request.post("/api/test/phone", { data: { advance: seconds } })).ok()).toBe(true);
}

async function askForCode(page: Page, typed: string) {
  await page.goto("/login");
  await page.getByLabel(E.auth.phone.label, { exact: true }).fill(typed);
  await submit(page, E.auth.phone.sendCode);
}

async function enterCode(page: Page, code: string, t = E) {
  await page.getByLabel(t.auth.phone.codeLabel, { exact: true }).fill(code);
  await submit(page, t.auth.phone.signIn);
}

const wrongCode = (code: string) => (code === "000000" ? "111111" : "000000");

test("a contractor who signs in by email adds their mobile number in Settings", async ({ page, request }) => {
  await page.goto("/login?method=email");
  await page.getByLabel(E.auth.email, { exact: true }).fill("dana@pugetpaint.com");
  await submit(page, E.auth.sendLink);
  await expect(page).toHaveURL(/\/onboarding/);
  await page.getByLabel("Business name").fill("Puget Painting");
  await page.getByLabel("Phone").fill("206-555-0100");
  await submit(page, "Continue");
  await expect(page).toHaveURL(/\/dashboard/);

  await page.goto("/settings");
  const section = page.getByTestId("settings-sign-in");
  await expect(section.getByTestId("sign-in-phone")).toContainText(E.auth.methods.none);
  await expect(section.getByTestId("sign-in-email")).not.toContainText(E.auth.methods.none);
  await submit(page, E.auth.methods.addPhone);
  await section.getByLabel(E.auth.phone.label, { exact: true }).fill("206.555.0177");
  await submit(page, E.auth.methods.sendCode);
  await expect(section).toContainText(E.auth.phone.codeSentTo("(•••) •••-0177"));

  // A typo first, then the right code.
  const code = await latestCode(request, MINE);
  await section.getByLabel(E.auth.phone.codeLabel, { exact: true }).fill(wrongCode(code));
  await submit(page, E.auth.methods.confirm);
  await expect(section.locator('p[role="alert"]')).toHaveText(E.auth.phone.errors.bad_code);
  await section.getByLabel(E.auth.phone.codeLabel, { exact: true }).fill(code);
  await submit(page, E.auth.methods.confirm);
  await expect(section.getByRole("status")).toHaveText(E.auth.methods.phoneSaved);
  await expect(section.getByTestId("sign-in-phone")).toContainText(TYPED);

  // After a reload it's still there, and the button now offers to change it.
  await page.reload();
  await expect(page.getByTestId("sign-in-phone")).toContainText(TYPED);
  await expect(page.getByRole("button", { name: E.auth.methods.changePhone })).toBeVisible();
});

test("the sign-in page asks for a phone number first and keeps the email link as a backup", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByText(E.auth.intro)).toBeVisible();
  await expect(page.getByLabel(E.auth.phone.label, { exact: true })).toBeVisible();
  await expect(page.getByLabel(E.auth.email, { exact: true })).toHaveCount(0);

  await submit(page, E.auth.useEmail);
  await expect(page.getByLabel(E.auth.email, { exact: true })).toBeVisible();
  await expect(page.getByText(E.auth.introEmail)).toBeVisible();
  await submit(page, E.auth.usePhone);
  await expect(page.getByLabel(E.auth.phone.label, { exact: true })).toBeVisible();

  // Something that isn't a phone number gets a plain explanation, and no text goes out.
  await page.getByLabel(E.auth.phone.label, { exact: true }).fill("dana@pugetpaint.com");
  await submit(page, E.auth.phone.sendCode);
  await expect(alertOn(page)).toHaveText(E.auth.phone.errors.invalid_phone);
});

test("signs in with a texted code, several times in a row", async ({ page, request }) => {
  for (let i = 0; i < 3; i++) {
    if (i > 0) await advance(request, 61); // the one-minute wait between codes
    await askForCode(page, i === 1 ? "+1 206 555 0177" : TYPED);
    await expect(page.getByText(E.auth.phone.codeSentTo("(•••) •••-0177"))).toBeVisible();
    // The "new code" button waits a minute so people don't burn through texts.
    await expect(page.getByRole("button", { name: /New code in \d+s/ })).toBeDisabled();
    await enterCode(page, await latestCode(request, MINE));
    await expect(page).toHaveURL(/\/dashboard/);
  }
  // Codes pasted with a space work too.
  await advance(request, 61);
  await askForCode(page, TYPED);
  const code = await latestCode(request, MINE);
  await enterCode(page, `${code.slice(0, 3)} ${code.slice(3)}`);
  await expect(page).toHaveURL(/\/dashboard/);
});

test("a used code, a mistyped code and an old code don't work; a new code does", async ({ page, request }) => {
  await page.clock.install();
  await advance(request, 61);
  await askForCode(page, TYPED);
  const first = await latestCode(request, MINE);

  await enterCode(page, wrongCode(first));
  await expect(alertOn(page)).toHaveText(E.auth.phone.errors.bad_code);
  await expect(page).toHaveURL(/\/login/);

  // A minute later the button turns on; the new code replaces the old one.
  await advance(request, 61);
  await page.clock.fastForward(61_000);
  await submit(page, E.auth.phone.resend);
  await expect(page.getByRole("status")).toHaveText(E.auth.phone.newCodeSent);
  const second = await latestCode(request, MINE);
  if (second !== first) {
    await enterCode(page, first);
    await expect(alertOn(page)).toHaveText(E.auth.phone.errors.bad_code);
  }
  await enterCode(page, second);
  await expect(page).toHaveURL(/\/dashboard/);

  // Once used, it's spent, even right after a fresh code goes out.
  await advance(request, 61);
  await askForCode(page, TYPED);
  const third = await latestCode(request, MINE);
  if (third !== second) {
    await enterCode(page, second);
    await expect(alertOn(page)).toHaveText(E.auth.phone.errors.bad_code);
  }

  // Starting over within the minute sends no second text; it goes back to the code already sent.
  const before = await textCount(request, MINE);
  await submit(page, E.auth.phone.otherNumber);
  await page.getByLabel(E.auth.phone.label, { exact: true }).fill(TYPED);
  await submit(page, E.auth.phone.sendCode);
  await expect(alertOn(page)).toContainText("Wait");
  await expect(page.getByLabel(E.auth.phone.codeLabel, { exact: true })).toBeVisible();
  expect(await textCount(request, MINE)).toBe(before);
  await enterCode(page, third);
  await expect(page).toHaveURL(/\/dashboard/);
});

test("a code stops working after 10 minutes", async ({ page, request }) => {
  await advance(request, 61);
  await askForCode(page, TYPED);
  const code = await latestCode(request, MINE);
  await advance(request, 10 * 60 + 1);
  await enterCode(page, code);
  await expect(alertOn(page)).toHaveText(E.auth.phone.errors.bad_code);
});

test("too many wrong codes locks that code", async ({ page, request }) => {
  await advance(request, 61);
  await askForCode(page, TYPED);
  const code = await latestCode(request, MINE);
  const box = page.getByLabel(E.auth.phone.codeLabel, { exact: true });
  // The error from the try before is still on screen, so wait for each answer (the form clears the
  // code box when it comes back) before typing the next code; otherwise two tries can overlap.
  for (let i = 0; i < 4; i++) {
    await enterCode(page, wrongCode(code));
    await expect(box).toHaveValue("");
    await expect(alertOn(page)).toHaveText(E.auth.phone.errors.bad_code);
  }
  await enterCode(page, wrongCode(code));
  await expect(box).toHaveValue("");
  await expect(alertOn(page)).toHaveText(E.auth.phone.errors.too_many_tries);
  await enterCode(page, code);
  await expect(alertOn(page)).toHaveText(E.auth.phone.errors.bad_code);
});

test("a number no account uses yet doesn't make a second account by accident", async ({ page, request }) => {
  const other = "+14255550199";
  await askForCode(page, "425-555-0199");
  await expect(page.getByText(E.auth.phone.noAccountTitle)).toBeVisible();
  expect(await textCount(request, other)).toBe(0);

  // "I already have an account" goes to the email link.
  await page.getByRole("button", { name: E.auth.phone.haveAccount }).click();
  await expect(page.getByLabel(E.auth.email, { exact: true })).toBeVisible();

  // Or they can choose to start a new account with this number.
  await askForCode(page, "425-555-0199");
  await submit(page, E.auth.phone.createAccount);
  await expect(page.getByText(E.auth.phone.codeSentTo("(•••) •••-0199"))).toBeVisible();
  await enterCode(page, await latestCode(request, other));
  await expect(page).not.toHaveURL(/\/login/);
});

test("the text sign-in screens are in Spanish when Spanish is picked", async ({ page, request }) => {
  const S = MESSAGES.es;
  await page.goto("/login");
  await expect(page.getByRole("button", { name: E.auth.phone.sendCode })).toHaveAttribute("data-hydrated", "true");
  await page.getByRole("button", { name: "Español" }).click();
  await expect(page.getByLabel(S.auth.phone.label, { exact: true })).toBeVisible();
  await expect(page.getByText(S.auth.intro)).toBeVisible();
  await advance(request, 61);
  await page.getByLabel(S.auth.phone.label, { exact: true }).fill(TYPED);
  await submit(page, S.auth.phone.sendCode);
  await expect(page.getByText(S.auth.phone.codeSentTo("(•••) •••-0177"))).toBeVisible();
  const code = await latestCode(request, MINE);
  await enterCode(page, wrongCode(code), S);
  await expect(alertOn(page)).toHaveText(S.auth.phone.errors.bad_code);
  await enterCode(page, code, S);
  await expect(page).toHaveURL(/\/dashboard/);
});
