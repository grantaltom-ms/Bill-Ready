import Link from "next/link";
import { getT } from "@/i18n/server";

export default async function Home() {
  const t = await getT();
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
      <p className="eyebrow mb-3">{t.common.landing.eyebrow}</p>
      <h1 className="text-5xl font-medium">
        Bill <em>Ready</em>
      </h1>
      <p className="mt-3 max-w-sm text-muted">{t.common.landing.pitch}</p>
      <div className="mt-8 flex gap-3">
        <Link href="/login" className="btn-primary">
          {t.common.landing.signIn}
        </Link>
        <Link href="/login" className="btn-secondary">
          {t.common.landing.createAccount}
        </Link>
      </div>
    </main>
  );
}
