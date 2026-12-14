import Link from "next/link";
import { requireContractor } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { fmtMoney } from "@/lib/money";
import { getT } from "@/i18n/server";
import type { Messages } from "@/i18n/messages";

export default async function ProjectsPage() {
  const { contractor } = await requireContractor();
  const t = await getT();
  const projects = await getStore().listProjects(contractor.id);
  const active = projects.filter((p) => p.status === "active");
  const done = projects.filter((p) => p.status === "done");
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-medium">{t.projects.list.title}</h1>
        <Link href="/projects/new" className="btn-primary">
          {t.projects.list.newProject}
        </Link>
      </div>
      {projects.length === 0 ? (
        <p className="card text-sm text-muted">
          {t.projects.list.empty}
        </p>
      ) : (
        <>
          <ProjectList projects={active} t={t} />
          {done.length > 0 && (
            <details>
              <summary className="cursor-pointer text-sm text-muted">{t.projects.list.doneCount(done.length)}</summary>
              <div className="mt-2">
                <ProjectList projects={done} t={t} />
              </div>
            </details>
          )}
        </>
      )}
    </div>
  );
}

function ProjectList({ projects, t }: { projects: Awaited<ReturnType<ReturnType<typeof getStore>["listProjects"]>>; t: Messages }) {
  if (projects.length === 0) return null;
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-card">
      {projects.map((p) => (
        <li key={p.id}>
          <Link href={`/projects/${p.id}`} className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate font-medium">{p.name}</p>
              <p className="truncate text-xs text-muted">
                {p.customer.display_name} · {t.projects.list.spent(fmtMoney(p.cost_total))}
              </p>
            </div>
            {p.unbilled_count > 0 && (
              <span className="pill shrink-0 bg-amber/20 text-brick">
                {t.projects.list.toBill(fmtMoney(p.unbilled_charge))}
              </span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}
