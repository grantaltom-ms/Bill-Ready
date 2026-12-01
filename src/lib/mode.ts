/**
 * Which data the app runs on. No imports, so it is safe to use anywhere (proxy included).
 *
 * - Test mode (BILLREADY_TEST_MODE=1): in-memory store, mock Stripe, captured email. Used by e2e.
 * - Demo mode (BILLREADY_DEMO=1): the same in-memory store, preloaded with sample jobs, plus a
 *   banner. Meant for preview links. Nothing reaches the real database, Stripe or email.
 *
 * Neither ever runs on the live site: both are refused when Vercel says this is production.
 */
const onProduction = process.env.VERCEL_ENV === "production";

export const isDemoMode = process.env.BILLREADY_DEMO === "1" && !onProduction;
export const isTestMode = (process.env.BILLREADY_TEST_MODE === "1" && !onProduction) || isDemoMode;
