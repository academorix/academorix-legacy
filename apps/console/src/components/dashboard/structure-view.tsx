import { EmptyState } from "@/components/platform/empty-state";
import { formatBps } from "@/components/dashboard/format";
import { useT } from "@/lib/i18n";
import type { AdminStructure, StructureBranch, StructureOrganization } from "@academorix/api";
import { sport } from "@academorix/domain";
import { ChevronDown, Circle, MapPin, Plus } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { clsx } from "clsx";
import { useState } from "react";
import { useNavigate } from "react-router";

import { KpiStrip, MetricKpi } from "./analytics";
import { SportTag } from "./programme";
import { useStructure } from "./refine";
import { LEVEL_KEY } from "./labels";
import { ViewOnlyNote } from "./structure-kit";
import { StructureTree } from "./structure-tree";
import { PageShell, usePersistentFlag, ViewSwitcher } from "./layout";
import { LazyVenueMap, type VenuePin } from "./map";
import { ErrorNote, Panel, RowsSkeleton } from "./ui";

const bps = formatBps;

/**
 * Organizations → branches → teams. Branch detail, edit and the stepped "New branch"
 * are child routes rendered over this page (routes/structure.tsx).
 */
export function StructureView() {
  const tr = useT();
  const q = useStructure();
  const navigate = useNavigate();
  const data = q.data;
  const t = data?.terminology;

  const allBranches = data?.organizations.flatMap((o) => o.branches) ?? [];
  const open = (scopeId: string) => void navigate(`/academy/organizations/branches/${scopeId}`);
  const pins: VenuePin[] = allBranches.flatMap((b) =>
    b.branch.location
      ? [
          {
            id: b.branch.scopeId,
            name: b.branch.name,
            location: b.branch.location,
            kind: "branch" as const,
            detail: `${b.branch.city} · ${tr("console.regions.regions.teamCount", { count: b.teamCount })} · ${tr("console.seasonDetail.athletesCount", { count: b.athleteCount })}`,
          },
        ]
      : [],
  );
  // List ↔ map ↔ tree, remembered per browser; the toggle only exists once a branch has a location.
  const [asMap, setAsMap] = usePersistentFlag("academorix.console.structure.map");
  const [asTreeList, setAsTreeList] = usePersistentFlag("academorix.console.structure.tree", false);
  const showMap = asMap && pins.length > 0;
  const showTree = asTreeList && data;

  return (
    <PageShell
      variant="list"
      help="structure"
      actions={
        <>
          {data && (
            <ViewSwitcher
              ariaLabel={tr("console.structure.showAs")}
              options={[
                { id: "list", label: tr("console.structure.view.list") },
                { id: "tree", label: tr("console.structure.view.tree"), icon: Circle },
              ]}
              value={showTree ? "tree" : "list"}
              onChange={(v) => setAsTreeList(v === "tree")}
            />
          )}
          {pins.length && !showTree ? (
            <ViewSwitcher
              ariaLabel={tr("console.structure.showBranchesAs")}
              options={[
                { id: "list", label: tr("console.enrollment.board.viewList") },
                { id: "map", label: tr("console.rest.facilities.view.map"), icon: MapPin },
              ]}
              value={showMap ? "map" : "list"}
              onChange={(v) => setAsMap(v === "map")}
            />
          ) : null}
          {data?.canManage ? (
            <Button onPress={() => void navigate("/academy/organizations/branches/new")}>
              <Plus aria-hidden className="size-4" />
              {tr("console.structure.view.addX", {
                branch: t?.branch.toLowerCase() ?? tr("console.analytics.branches.branch"),
              })}
            </Button>
          ) : data ? (
            <ViewOnlyNote />
          ) : null}
        </>
      }
      description={
        data ? (
          <span className="type-data">
            {tr("console.structure.view.summary", {
              orgs: data.organizations.length,
              branches: allBranches.length,
              branchLabel: t?.branches.toLowerCase() ?? "",
              regions: data.regions.length,
            })}
          </span>
        ) : (
          tr("console.structure.view.subtitle")
        )
      }
      title={tr("console.onb.step.structure")}
    >
      <div className="space-y-6">
        {q.isError ? (
          <Panel title={tr("console.onb.step.structure")}>
            <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
          </Panel>
        ) : !data ? (
          <Panel title={tr("console.onb.step.structure")}>
            <RowsSkeleton label={tr("console.common.loading.structure")} rows={8} />
          </Panel>
        ) : showTree ? (
          <Panel title={tr("console.structure.tree.title")}>
            <StructureTree structure={data} />
          </Panel>
        ) : showMap ? (
          <div className="h-[min(70vh,640px)] overflow-hidden rounded-xl border border-separator">
            <LazyVenueMap
              ariaLabel={tr("console.structure.view.onTheMap", { branches: t!.branches })}
              pins={pins}
              onSelect={open}
            />
          </div>
        ) : (
          <>
            <section aria-labelledby="regions-h" className="space-y-3">
              <h2 className="type-label text-muted" id="regions-h">
                {tr("console.structure.view.regionsHeading", { branch: t!.branch.toLowerCase() })}
              </h2>
              <KpiStrip label={tr("scope.region.other")}>
                {data.regions.map((r) => (
                  <MetricKpi
                    key={r.id}
                    detail={tr("console.structure.view.regionDetail", {
                      rate: bps(r.taxBps),
                      countries: r.countries.join(", "),
                      timezone: r.timezone,
                    })}
                    display={r.currency}
                    label={tr("console.structure.view.regionLabel", {
                      region: r.name,
                      count: r.branchCount,
                      unit:
                        r.branchCount === 1 ? t!.branch.toLowerCase() : t!.branches.toLowerCase(),
                    })}
                    value={null}
                  />
                ))}
              </KpiStrip>
            </section>

            {data.organizations.map((o) => (
              <OrganizationPanel
                key={o.organization.scopeId}
                org={o}
                terms={data.terminology}
                onOpen={open}
              />
            ))}
          </>
        )}
      </div>
    </PageShell>
  );
}

function OrganizationPanel({
  org,
  terms,
  onOpen,
}: {
  org: StructureOrganization;
  terms: AdminStructure["terminology"];
  onOpen: (id: string) => void;
}) {
  const t = useT();
  const o = org.organization;
  return (
    <Panel
      action={
        o.isDefault ? (
          <Chip size="sm" variant="soft">
            <Chip.Label>{t("settings.fw.scope.default")}</Chip.Label>
          </Chip>
        ) : null
      }
      bodyClassName="px-0 pb-0"
      description={
        <span className="type-data">
          {org.activeSeason
            ? t("console.structure.view.seasonName", { name: org.activeSeason.name })
            : t("console.structure.view.noActiveSeason")}{" "}
          ·{" "}
          {t("console.structure.view.orgCounts", {
            branches: org.branchCount,
            branchLabel:
              org.branchCount === 1 ? terms.branch.toLowerCase() : terms.branches.toLowerCase(),
            teams: org.teamCount,
            teamLabel: terms.teams.toLowerCase(),
            athletes: org.athleteCount,
            athleteLabel: terms.athletes.toLowerCase(),
          })}
        </span>
      }
      title={o.name}
    >
      {org.branches.length === 0 ? (
        <EmptyState
          illustration="onboarding"
          title={t("console.structure.view.noneYet", { branches: terms.branches.toLowerCase() })}
          why={t("console.structure.view.addToPlace", {
            branch: terms.branch.toLowerCase(),
            org: o.name,
          })}
        />
      ) : (
        <ul className="divide-y divide-separator border-t border-separator">
          {org.branches.map((b) => (
            <BranchRow key={b.branch.scopeId} node={b} terms={terms} onOpen={onOpen} />
          ))}
        </ul>
      )}
    </Panel>
  );
}

function BranchRow({
  node,
  terms,
  onOpen,
}: {
  node: StructureBranch;
  terms: AdminStructure["terminology"];
  onOpen: (id: string) => void;
}) {
  const t = useT();
  const [expanded, setExpanded] = useState(true);
  const b = node.branch;
  const listId = `teams-${b.scopeId}`;
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          aria-controls={listId}
          aria-expanded={expanded}
          aria-label={t(
            expanded ? "console.structure.view.hideTeams" : "console.structure.view.showTeams",
            { teams: terms.teams.toLowerCase(), branch: b.name },
          )}
          className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus"
          type="button"
          onClick={() => setExpanded((e) => !e)}
        >
          <ChevronDown
            aria-hidden
            className={clsx("size-4 transition-transform", !expanded && "-rotate-90")}
          />
        </button>
        <button
          className="min-w-0 flex-1 text-start focus-visible:outline-2 focus-visible:outline-focus"
          type="button"
          onClick={() => onOpen(b.scopeId)}
        >
          <span className="block font-semibold underline-offset-4 hover:underline">{b.name}</span>
          <span className="type-small flex items-center gap-1 text-muted">
            <MapPin aria-hidden className="size-3.5" />
            {b.city} · {node.region.name} ({node.region.currency})
          </span>
        </button>
        <span className="flex flex-wrap gap-1.5">
          {b.sports.map((s) => (
            <SportTag key={s} sportKey={s} />
          ))}
        </span>
        <span className="type-data w-40 text-end text-sm">
          <span className="font-semibold">{node.athleteCount}</span>
          <span className="text-muted">
            {b.capacity !== null ? ` / ${b.capacity}` : ""} {terms.athletes.toLowerCase()}
          </span>
          <span className="block text-muted">
            {t("console.structure.view.teamsThisSeason", {
              count: node.teamCount,
              unit: node.teamCount === 1 ? terms.team.toLowerCase() : terms.teams.toLowerCase(),
            })}
          </span>
        </span>
      </div>
      {expanded ? (
        node.teams.length ? (
          <ul className="mt-2 ms-11 space-y-1 border-s border-separator ps-4" id={listId}>
            {node.teams.map((tm) => (
              <li key={tm.team.id} className="flex flex-wrap items-baseline gap-x-3 text-sm">
                <span className="font-medium">{tm.team.name}</span>
                <span className="type-small text-muted">
                  {sport(tm.team.sportKey).name} · {tm.team.ageGroup} ·{" "}
                  {t(LEVEL_KEY[tm.team.level])}
                </span>
                <span className="type-data type-small text-muted">
                  {tm.athleteCount}/{tm.team.capacity}
                </span>
                <span className="type-small text-muted">
                  {tm.headCoach ?? t("console.structure.view.noHeadCoach")}
                </span>
                <span className="type-small text-muted">{tm.seasonName}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="type-small mt-2 ms-11 text-muted" id={listId}>
            {t("console.structure.view.noTeamsInSeason", { teams: terms.teams.toLowerCase() })}
          </p>
        )
      ) : null}
    </li>
  );
}
