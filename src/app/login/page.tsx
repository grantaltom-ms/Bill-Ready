import { loginErrorMessage } from "@/lib/auth-messages";
import { LanguageChoice } from "@/components/language-choice";
import { getT } from "@/i18n/server";
import { LoginForm } from "./login-form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; method?: string; next?: string }>;
}) {
  const { error, method, next } = await searchParams;
  const t = await getT();
  // A failed email link lands here with ?error=…, so show the email form and its message.
  const start = error ? "email" : method === "email" || method === "password" ? method : "phone";
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
  return (
    <main className="flex flex-1 flex-col justify-center px-6 py-12">
      <div className="mx-auto w-full max-w-sm">
        <h1 className="text-2xl font-medium">{t.auth.title}</h1>
        <LoginForm initialError={loginErrorMessage(error, t)} method={start} next={safeNext} />
        <div className="mt-8 space-y-2">
          <p className="text-sm text-muted">{t.common.language.label}</p>
          <LanguageChoice />
        </div>
      </div>
    </main>
  );
}
