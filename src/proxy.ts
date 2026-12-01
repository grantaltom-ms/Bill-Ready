import { type NextRequest, NextResponse } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { isTestMode } from "@/lib/mode";

export async function proxy(request: NextRequest) {
  // Test and demo mode: no Supabase, everyone is "signed in" as the sample user.
  if (isTestMode) return NextResponse.next({ request });
  return updateSession(request);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
