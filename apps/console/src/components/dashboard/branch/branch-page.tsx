import { useT } from "@/lib/i18n";
import { MapPin, Pencil } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useNavigate, useParams, Outlet, Link } from "react-router";
import { useOne, type HttpError } from "@refinedev/core";

import { useAllowed } from "@/components/dashboard/athletes/use-allowed";

import { PageShell } from "@/components/dashboard/layout/page-shell";
import { PageTabs } from "@/components/dashboard/layout/page-tabs";
import { ErrorNote, DetailSkeleton } from "@/components/dashboard/ui";
import { SportTag } from "@/components/dashboard/programme";
import type { BranchRecord } from "@/components/dashboard/refine";
import { OverviewTab } from "./overview-tab";
import { FacilitiesTab } from "./facilities-tab";
import { StaffTab } from "./staff-tab";
import { MaintenanceTab } from "./maintenance-tab";
import { ActivityTab } from "./activity-tab";

/*
 * /academy/organizations/branches/:id — branch detail page (X.35) with six tabs:
 * Overview, Facilities, Teams, Staff, Maintenance, Activity. The edit drawer opens at
 * /academy/organizations/branches/:id/edit over this page.
 */

function useBranch(id: string | undefined) {
  const { query, result } = useOne<BranchRecord, HttpError>({
    resource: "branches",
    id: id ?? "",
    queryOptions: { enabled: Boolean(id) },
    errorNotification: false,
  });
  return { query, branch: result };
}

export function BranchPage() {
  const t = useT();
  const navigate = useNavigate();
  const { id } = useParams();
  const { query, branch: node } = useBranch(id);
  const canEdit = useAllowed("branches", "edit");

  if (query.isError)
    return (
      <PageShell variant="document" title={t("console.analytics.branches.branch")}>
        <ErrorNote error={query.error} onRetry={() => void query.refetch()} />
      </PageShell>
    );
  if (!node)
    return (
      <PageShell variant="document" title={t("console.analytics.branches.branch")}>
        <DetailSkeleton label={t("console.common.loading.branch")} rows={6} />
      </PageShell>
    );

  const b = node.branch;
  const r = node.region;
  const terminology = node.structure.terminology;

  return (
    <PageShell
      variant="document"
      title={b.name}
      description={
        <span className="text-muted">
          {node.organizationName} · <span className="font-mono text-xs">{node.path}</span>
        </span>
      }
      actions={
        canEdit ? (
          <Button onPress={() => void navigate("edit")}>
            <Pencil aria-hidden className="size-4" />
            {t("console.structure.editBranch", { branch: terminology.branch.toLowerCase() })}
          </Button>
        ) : null
      }
      eyebrow={
        <div className="flex flex-wrap items-center gap-2">
          <Chip size="sm" variant="soft">
            <MapPin aria-hidden className="size-3" />
            <Chip.Label>
              {b.city} · {r.name}
            </Chip.Label>
          </Chip>
          <Chip size="sm" variant="soft">
            <Chip.Label className="type-data">{r.currency}</Chip.Label>
          </Chip>
          {b.sports.map((s) => (
            <SportTag key={s} sportKey={s} />
          ))}
        </div>
      }
    >
      <PageTabs
        ariaLabel={t("console.branch.tabs.label")}
        tabs={[
          { id: "overview", label: t("console.branch.tabs.overview") },
          { id: "facilities", label: t("console.branch.tabs.facilities") },
          { id: "teams", label: terminology.teams },
          { id: "staff", label: t("console.branch.tabs.staff") },
          { id: "maintenance", label: t("console.branch.tabs.maintenance") },
          { id: "activity", label: t("console.branch.tabs.activity") },
        ]}
      >
        <PageTabs.Panel id="overview">
          <OverviewTab branch={node} />
        </PageTabs.Panel>
        <PageTabs.Panel id="facilities">
          <FacilitiesTab branchScopeId={b.scopeId} />
        </PageTabs.Panel>
        <PageTabs.Panel id="teams">
          <TeamsTab branch={node} />
        </PageTabs.Panel>
        <PageTabs.Panel id="staff">
          <StaffTab branchScopeId={b.scopeId} />
        </PageTabs.Panel>
        <PageTabs.Panel id="maintenance">
          <MaintenanceTab branchScopeId={b.scopeId} />
        </PageTabs.Panel>
        <PageTabs.Panel id="activity">
          <ActivityTab id={b.scopeId} />
        </PageTabs.Panel>
      </PageTabs>
      <Outlet />
    </PageShell>
  );
}

// Teams tab: links to each team
function TeamsTab({ branch }: { branch: BranchRecord }) {
  const t = useT();
  const terminology = branch.structure.terminology;

  if (branch.teams.length === 0) {
    return (
      <div className="py-8 text-center">
        <p className="type-small text-muted">
          {t("console.structure.noTeamsYet", { teams: terminology.teams.toLowerCase() })}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {branch.teams.map((tm) => (
        <Link
          key={tm.team.id}
          className="block rounded-lg border border-separator p-3 hover:bg-surface-secondary"
          to={`/teams?open=${tm.team.id}`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{tm.team.name}</p>
              <p className="type-small text-muted">
                <SportTag sportKey={tm.team.sportKey} /> · {tm.team.ageGroup}
              </p>
            </div>
            <div className="text-end type-small">
              <span className="type-data">
                {tm.athleteCount}/{tm.team.capacity}
              </span>
              <p className="text-muted">{terminology.athletes}</p>
            </div>
          </div>
        </Link>
      ))}
    </div>
  );
}
