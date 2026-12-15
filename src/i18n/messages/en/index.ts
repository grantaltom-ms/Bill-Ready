import { activity } from "./activity";
import { auth } from "./auth";
import { common } from "./common";
import { customers } from "./customers";
import { dashboard } from "./dashboard";
import { errors } from "./errors";
import { invoices } from "./invoices";
import { projects } from "./projects";
import { settings } from "./settings";
import { setup } from "./setup";

/**
 * Every word a contractor sees, in English. One file per area; the Spanish files in ../es must
 * have exactly the same keys (TypeScript checks this). Wording that depends on a number or a
 * name is a small function, so each language can say it its own way (plurals, word order).
 */
export const en = { common, auth, setup, customers, projects, invoices, dashboard, settings, errors, activity };

export type Messages = typeof en;
