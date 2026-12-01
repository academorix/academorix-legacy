import { useT } from "@/components/i18n/i18n";
import { Ellipsis, MapPin, Pencil } from "@gravity-ui/icons";
import { Button, Chip, Dropdown } from "@heroui/react";
import { KpiStrip, MetricKpi } from "@/components/dashboard/analytics";
import { useFacilities } from "@academorix/api/react";
import type { FacilityView } from "@academorix/api";
import type { FacilityBlock } from "@academorix/domain";
import { useNavigate, useParams, Outlet, Link } from "react-router";
import { useOne, type HttpError } from "@refinedev/core";

import { useAllowed } from "@/components/dashboard/athletes/use-allowed";
import { ShownOnWebsite } from "@/components/website/shown-on-website";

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
  const facilities = useFacilities(node?.branch.scopeId ?? "");

  if (query.isError)
    return (
      <PageShell variant="list" title={t("console.analytics.branches.branch")}>
        <ErrorNote error={query.error} onRetry={() => void query.refetch()} />
      </PageShell>
    );
  if (!node)
    return (
      <PageShell variant="list" title={t("console.analytics.branches.branch")}>
        <DetailSkeleton label={t("console.common.loading.branch")} rows={6} />
      </PageShell>
    );

  const b = node.branch;
  const r = node.region;
  const terminology = node.structure.terminology;

  const openMaintenance =
    facilities.data?.facilities
      .flatMap((f: FacilityView) =>
        (f.blocks ?? []).filter((x: FacilityBlock) => x.kind === "maintenance"),
      )
      .filter((x: FacilityBlock) => !x.end || new Date(x.end) > new Date()).length ?? 0;

  return (
    <PageShell
      variant="list"
      title={b.name}
      description={
        <span className="text-muted">
          {node.organizationName} · <span className="font-mono type-caption">{node.path}</span>
        </span>
      }
      actions={
        <>
          {canEdit ? (
            <Button onPress={() => void navigate("edit")}>
              <Pencil aria-hidden className="size-4" />
              {t("console.structure.editBranch", { branch: terminology.branch.toLowerCase() })}
            </Button>
          ) : null}
          <Dropdown>
            <Button
              isIconOnly
              aria-label={t("console.branch.more", { branch: terminology.branch.toLowerCase() })}
              variant="secondary"
            >
              <Ellipsis aria-hidden className="size-4" />
            </Button>
            <Dropdown.Popover className="min-w-[200px]" placement="bottom end">
              <Dropdown.Menu
                aria-label={t("console.branch.more", { branch: terminology.branch.toLowerCase() })}
                onAction={(k) => {
                  if (k === "activity") void navigate("?tab=activity");
                  else void navigator.clipboard?.writeText(node.path);
                }}
              >
                <Dropdown.Item id="activity" textValue={t("console.branch.tabs.activity")}>
                  {t("console.branch.tabs.activity")}
                </Dropdown.Item>
                <Dropdown.Item id="copy" textValue={t("console.branch.copyPath")}>
                  {t("console.branch.copyPath")}
                </Dropdown.Item>
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <Chip size="sm" variant="soft">
          <MapPin aria-hidden className="size-3" />
          <Chip.Label>
            {b.city} · {r.name}
          </Chip.Label>
        </Chip>
        <ShownOnWebsite id={b.scopeId} kind="branch" />
        <Chip size="sm" variant="soft">
          <Chip.Label className="type-data">{r.currency}</Chip.Label>
        </Chip>
      </div>
      <KpiStrip label={t("console.branch.kpis.label")}>
        <MetricKpi href="?tab=teams" label={terminology.teams} value={node.teamCount} />
        <MetricKpi href="?tab=overview" label={terminology.athletes} value={node.athleteCount} />
        <MetricKpi
          href="?tab=facilities"
          label={t("console.branch.kpis.facilities")}
          value={facilities.data ? facilities.data.facilities.length : undefined}
        />
        <MetricKpi
          href="?tab=maintenance"
          label={t("console.branch.kpis.maintenance")}
          tone={openMaintenance > 0 ? "warning" : undefined}
          value={facilities.data ? openMaintenance : undefined}
        />
      </KpiStrip>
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
          className="block rounded-control border border-separator p-3 hover:bg-surface-secondary"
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
