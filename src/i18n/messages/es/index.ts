import type { Messages } from "../en";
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

/** Every word a contractor sees, in US Latin American Spanish (informal "tú"). Same keys as ../en. */
export const es: Messages = { common, auth, setup, customers, projects, invoices, dashboard, settings, errors, activity };
