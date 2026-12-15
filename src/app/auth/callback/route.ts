import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, isLocale } from "@/i18n/config";

/** Supabase magic-link landing: exchange the code for a session cookie, then go to the app. */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next") ?? "/dashboard";
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
  if (code) {
    const sb = await supabaseServer();
    const { data, error } = await sb.auth.exchangeCodeForSession(code);
    if (!error) {
      const res = NextResponse.redirect(`${origin}${safeNext}`);
      // Show the app in the language this contractor picked, on this device too.
      try {
        const { data: row } = await sb.from("br_contractors").select("locale").eq("owner_user_id", data.user.id).maybeSingle();
        if (isLocale(row?.locale)) {
          res.cookies.set(LOCALE_COOKIE, row.locale, { path: "/", maxAge: LOCALE_COOKIE_MAX_AGE, sameSite: "lax" });
        }
      } catch {
        // Not worth failing sign-in over; the browser keeps whatever language it had.
      }
      return res;
    }
    console.error("[auth/callback] code exchange failed:", error.message);
  } else {
    console.error("[auth/callback] no code:", searchParams.get("error_description") ?? "missing code");
  }
  return NextResponse.redirect(`${origin}/login?error=link`);
}
