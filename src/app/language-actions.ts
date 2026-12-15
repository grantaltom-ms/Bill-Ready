"use server";

import { revalidatePath } from "next/cache";
import { requireContractor } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { isLocale } from "@/i18n/config";
import { setLocaleCookie } from "@/i18n/server";

/** Settings: save the contractor's language on their account and in this browser. */
export async function saveLanguageAction(locale: string): Promise<{ ok: boolean }> {
  if (!isLocale(locale)) return { ok: false };
  const { contractor } = await requireContractor();
  await getStore().updateContractor(contractor.id, { locale });
  await setLocaleCookie(locale);
  revalidatePath("/", "layout");
  return { ok: true };
}
