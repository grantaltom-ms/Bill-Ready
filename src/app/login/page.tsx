import { loginErrorMessage } from "@/lib/auth-messages";
import { LanguageChoice } from "@/components/language-choice";
import { getT } from "@/i18n/server";
import { LoginForm } from "./login-form";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const t = await getT();
  return (
    <main className="flex flex-1 flex-col justify-center px-6 py-12">
      <div className="mx-auto w-full max-w-sm">
        <h1 className="text-2xl font-medium">{t.auth.title}</h1>
        <p className="mt-1 text-sm text-muted">{t.auth.intro}</p>
        <LoginForm initialError={loginErrorMessage(error, t)} />
        <div className="mt-8 space-y-2">
          <p className="text-sm text-muted">{t.common.language.label}</p>
          <LanguageChoice />
        </div>
      </div>
    </main>
  );
}
