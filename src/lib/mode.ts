/**
 * Which data the app runs on. No imports, so it is safe to use anywhere (proxy included).
 *
 * - Test mode (BILLREADY_TEST_MODE=1): in-memory store, mock Stripe, captured email. Used by e2e.
 * - Demo mode: the same in-memory store, preloaded with sample jobs, plus a banner. On by
 *   default for Vercel preview links (so a preview never touches the shared live database),
 *   or anywhere with BILLREADY_DEMO=1. A preview can opt out with BILLREADY_DEMO=0.
 *   Nothing reaches the real database, Stripe or email.
 *
 * Neither ever runs on the live site: both are refused when Vercel says this is production.
 */
const vercelEnv = process.env.VERCEL_ENV;
const onProduction = vercelEnv === "production";
const demoFlag = process.env.BILLREADY_DEMO;

export const isDemoMode = !onProduction && (demoFlag === "1" || (vercelEnv === "preview" && demoFlag !== "0"));
export const isTestMode = (process.env.BILLREADY_TEST_MODE === "1" && !onProduction) || isDemoMode;
