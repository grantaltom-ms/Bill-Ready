import { requireContractor } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { isAccountOnboarded } from "@/lib/stripe";
import { signOut } from "@/app/actions";
import { ConnectStripe } from "@/components/connect-stripe";
import { SettingsForm } from "@/components/settings-form";
import { ReminderSettings } from "@/components/reminder-settings";
import { LanguageChoice } from "@/components/language-choice";
import { SignInMethods } from "@/components/sign-in-methods";
import { saveLanguageAction } from "@/app/language-actions";
import { getT } from "@/i18n/server";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ stripe?: string; password?: string }> }) {
  const { stripe: stripeParam, password: passwordParam } = await searchParams;
  const { user, contractor: found } = await requireContractor();
  let contractor = found;
  const t = await getT();

  // Coming back from Stripe onboarding: check status once so the UI is right immediately
  // (the account.updated webhook keeps it right afterwards).
  if (stripeParam && contractor.stripe_account_id && !contractor.stripe_onboarded) {
    const onboarded = await isAccountOnboarded(contractor.stripe_account_id).catch(() => false);
    if (onboarded) contractor = await getStore().updateContractor(contractor.id, { stripe_onboarded: true });
  }

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-medium">{t.settings.title}</h1>

      <section className="card space-y-3" data-testid="settings-language">
        <h2 className="font-medium">{t.common.language.label}</h2>
        <p className="text-sm text-muted">{t.common.language.settingsHint}</p>
        <LanguageChoice save={saveLanguageAction} />
      </section>

      <section className="card space-y-3">
        <h2 className="font-medium">{t.settings.onlinePayments}</h2>
        {contractor.stripe_onboarded ? (
          <p className="text-sm text-ok" data-testid="stripe-status">
            {t.settings.stripeConnected}
          </p>
        ) : (
          <>
            <p className="text-sm text-muted" data-testid="stripe-status">
              {t.settings.stripeConnect(contractor.platform_fee_bps / 100)}
            </p>
            <ConnectStripe label={contractor.stripe_account_id ? t.settings.finishStripe : t.settings.connectStripe} />
          </>
        )}
      </section>

      <section className="card">
        <h2 className="mb-3 font-medium">{t.settings.businessDetails}</h2>
        <SettingsForm contractor={contractor} />
      </section>

      <section className="card space-y-3" id="reminders">
        <h2 className="font-medium">{t.activity.settings.heading}</h2>
        <ReminderSettings contractor={contractor} />
      </section>

      <section className="card space-y-3" id="sign-in" data-testid="settings-sign-in">
        <h2 className="font-medium">{t.auth.methods.heading}</h2>
        <SignInMethods phone={user.phone} email={user.email} newPassword={passwordParam === "new"} />
      </section>

      <section className="card space-y-3">
        <h2 className="font-medium">{t.settings.quickbooks}</h2>
        <p className="text-sm text-muted">
          {t.settings.quickbooksBody}
        </p>
        <div className="grid grid-cols-3 gap-2">
          <a className="btn-secondary" href="/api/export?type=customers" download>
            {t.settings.exportCustomers}
          </a>
          <a className="btn-secondary" href="/api/export?type=invoices" download>
            {t.settings.exportInvoices}
          </a>
          <a className="btn-secondary" href="/api/export?type=payments" download>
            {t.settings.exportPayments}
          </a>
        </div>
      </section>

      <form action={signOut}>
        <button className="btn-ghost w-full text-muted">{t.settings.signOut}</button>
      </form>
    </div>
  );
}
