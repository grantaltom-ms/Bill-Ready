import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { SetupWalkthrough } from "@/components/setup-walkthrough";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const user = await requireUser();
  if (await getStore().contractorForUser(user.id)) redirect("/dashboard");
  return (
    <main className="flex flex-1 flex-col px-6 py-10">
      <SetupWalkthrough />
    </main>
  );
}
