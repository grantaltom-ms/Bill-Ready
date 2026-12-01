import type { Store } from "./store";
import { memoryStore } from "./memory";
import { supabaseStore } from "./supabase";

import { isTestMode } from "@/lib/mode";
export { isTestMode, isDemoMode } from "@/lib/mode";

export function getStore(): Store {
  return isTestMode ? memoryStore : supabaseStore;
}

export type { Store } from "./store";
