import { EmptyState } from "@/components/platform/empty-state";
import { formatBps } from "@/components/dashboard/format";
import { sportName, useT, words } from "@/lib/i18n";
import type { AdminStructure, StructureBranch, StructureOrganization } from "@academorix/api";
import { ChevronDown, Circle, MapPin, Plus, TriangleExclamation } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { clsx } from "clsx";
import { Fragment, useState } from "react";
import { Link, useNavigate } from "react-router";

import { SummaryTable } from "@/components/platform/summary-table";

import { SportTag } from "./programme";
import { useStructure } from "./refine";
import { LEVEL_KEY } from "./labels";
import { CapacityBar, ViewOnlyNote } from "./structure-kit";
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
  const t = data ? words(data.terminology) : undefined;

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
          <StructureList data={data} onOpen={open} />
        )}
      </div>
    </PageShell>
  );
}

type Terms = AdminStructure["terminology"];

const plural = (n: number, one: string, other: string) => (n === 1 ? one : other);

/** Branches grouped by organisation as tables with expandable team rows; regions in a side rail. */
function StructureList({ data, onOpen }: { data: AdminStructure; onOpen: (id: string) => void }) {
  const t = useT();
  const terms = words(data.terminology);
  const noCoach = data.organizations
    .flatMap((o) => o.branches)
    .flatMap((b) => b.teams)
    .filter((tm) => !tm.headCoach).length;
  return (
    <div className="space-y-4">
      {noCoach > 0 ? (
        <div
          className="flex flex-wrap items-center gap-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-2"
          role="status"
        >
          <TriangleExclamation aria-hidden className="size-4 text-warning" />
          <span className="type-small flex-1">
            {t("console.structure.warn.noHeadCoach", { count: noCoach })}
          </span>
          <Link
            className="type-small font-medium text-link underline-offset-4 hover:underline"
            to="/teams"
          >
            {t("console.structure.assign")}
          </Link>
        </div>
      ) : null}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="min-w-0 space-y-6">
          {data.organizations.map((o) => (
            <OrganizationSection
              key={o.organization.scopeId}
              org={o}
              terms={terms}
              onOpen={onOpen}
            />
          ))}
        </div>
        <aside aria-labelledby="regions-h" className="space-y-2">
          <h2 className="type-label text-muted" id="regions-h">
            {t("console.structure.rail.regions")}
          </h2>
          <ul className="space-y-2">
            {data.regions.map((r) => (
              <li key={r.id} className="rounded-lg border border-separator bg-surface p-3">
                <p className="flex items-center justify-between gap-2 font-medium">
                  {r.name}
                  <span className="type-small text-muted">
                    {r.branchCount}{" "}
                    {plural(r.branchCount, terms.branch, terms.branches).toLowerCase()}
                  </span>
                </p>
                <p className="type-data type-small text-muted">
                  {t("console.structure.rail.region", {
                    currency: r.currency,
                    rate: bps(r.taxBps),
                    timezone: r.timezone,
                  })}
                </p>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}

function OrganizationSection({
  org,
  terms,
  onOpen,
}: {
  org: StructureOrganization;
  terms: Terms;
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
            : t("console.structure.view.noActiveSeason")}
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
        <BranchTable branches={org.branches} caption={o.name} terms={terms} onOpen={onOpen} />
      )}
    </Panel>
  );
}

const SPORTS_SHOWN = 2;

function BranchTable({
  branches,
  caption,
  terms,
  onOpen,
}: {
  branches: readonly StructureBranch[];
  caption: string;
  terms: Terms;
  onOpen: (id: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (id: string) =>
    setOpen((p) => {
      const n = new Set(p);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  const th = "type-small px-3 py-2 text-start font-medium text-muted";
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] border-t border-separator text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th className={clsx(th, "w-10")} scope="col">
              <span className="sr-only">{terms.teams}</span>
            </th>
            <th className={th} scope="col">
              {terms.branch}
            </th>
            <th className={th} scope="col">
              {t("console.structure.col.region")}
            </th>
            <th className={th} scope="col">
              {t("console.structure.col.sports")}
            </th>
            <th className={clsx(th, "text-end")} scope="col">
              {terms.teams}
            </th>
            <th className={clsx(th, "text-end")} scope="col">
              {terms.athletes}
            </th>
            <th className={clsx(th, "text-end")} scope="col">
              {t("console.structure.col.coaches")}
            </th>
            <th className={th} scope="col">
              {t("console.structure.col.capacity")}
            </th>
          </tr>
        </thead>
        <tbody>
          {branches.map((node) => {
            const b = node.branch;
            const isOpen = open.has(b.scopeId);
            const rowId = `teams-${b.scopeId}`;
            const coaches = new Set(
              node.teams.flatMap((tm) => (tm.headCoach ? [tm.headCoach] : [])),
            );
            return (
              <Fragment key={b.scopeId}>
                <tr className="border-t border-separator hover:bg-surface-secondary">
                  <td className="px-3 py-2">
                    <button
                      aria-controls={rowId}
                      aria-expanded={isOpen}
                      aria-label={t(
                        isOpen
                          ? "console.structure.view.hideTeams"
                          : "console.structure.view.showTeams",
                        { teams: terms.teams.toLowerCase(), branch: b.name },
                      )}
                      className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface-tertiary focus-visible:outline-2 focus-visible:outline-focus"
                      type="button"
                      onClick={() => toggle(b.scopeId)}
                    >
                      <ChevronDown
                        aria-hidden
                        className={clsx("size-4 transition-transform", !isOpen && "-rotate-90")}
                      />
                    </button>
                  </td>
                  <td className="px-3 py-2">
                    <button
                      className="text-start font-semibold underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-focus"
                      type="button"
                      onClick={() => onOpen(b.scopeId)}
                    >
                      {b.name}
                    </button>
                    <span className="type-small flex items-center gap-1 text-muted">
                      <MapPin aria-hidden className="size-3.5" />
                      {b.city}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    {node.region.name}
                    <span className="type-data type-small block text-muted">
                      {node.region.currency}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <span className="flex flex-wrap items-center gap-1.5">
                      {b.sports.slice(0, SPORTS_SHOWN).map((s) => (
                        <SportTag key={s} sportKey={s} />
                      ))}
                      {b.sports.length > SPORTS_SHOWN ? (
                        <Chip size="sm" variant="soft">
                          <Chip.Label>
                            {t("console.branch.sports.more", {
                              count: b.sports.length - SPORTS_SHOWN,
                            })}
                          </Chip.Label>
                        </Chip>
                      ) : null}
                    </span>
                  </td>
                  <td className="type-data px-3 py-2 text-end">{node.teamCount}</td>
                  <td className="type-data px-3 py-2 text-end">{node.athleteCount}</td>
                  <td className="type-data px-3 py-2 text-end">{coaches.size}</td>
                  <td className="w-40 px-3 py-2">
                    <CapacityBar current={node.athleteCount} max={b.capacity} />
                  </td>
                </tr>
                {isOpen ? (
                  <tr id={rowId}>
                    <td />
                    <td className="px-3 pb-3" colSpan={7}>
                      {node.teams.length ? (
                        <TeamsSubTable branch={node} terms={terms} />
                      ) : (
                        <p className="type-small text-muted">
                          {t("console.structure.view.noTeamsInSeason", {
                            teams: terms.teams.toLowerCase(),
                          })}
                        </p>
                      )}
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function TeamsSubTable({ branch, terms }: { branch: StructureBranch; terms: Terms }) {
  const t = useT();
  return (
    <SummaryTable
      caption={`${branch.branch.name} · ${terms.teams}`}
      getRowId={(tm) => tm.team.id}
      rows={branch.teams}
      columns={[
        {
          id: "team",
          header: t("console.structure.col.team"),
          cell: (tm) => (
            <Link
              className="font-medium text-link underline-offset-4 hover:underline"
              to={`/teams?open=${tm.team.id}`}
            >
              {tm.team.name}
            </Link>
          ),
        },
        {
          id: "sport",
          header: t("console.structure.col.sport"),
          cell: (tm) => sportName(tm.team.sportKey),
        },
        { id: "age", header: t("console.structure.col.ageGroup"), cell: (tm) => tm.team.ageGroup },
        {
          id: "level",
          header: t("console.structure.col.level"),
          cell: (tm) => t(LEVEL_KEY[tm.team.level]),
        },
        {
          id: "roster",
          header: t("console.structure.col.roster"),
          cell: (tm) => (
            <span className="flex items-center gap-2">
              <span className="type-data">
                {tm.athleteCount}/{tm.team.capacity}
              </span>
              <CapacityBar current={tm.athleteCount} max={tm.team.capacity} compact />
            </span>
          ),
        },
        {
          id: "coach",
          header: t("console.structure.col.headCoach"),
          cell: (tm) =>
            tm.headCoach ?? (
              <Link
                aria-label={t("console.structure.assignFor", { team: tm.team.name })}
                className="font-medium text-link underline-offset-4 hover:underline"
                to={`/teams?open=${tm.team.id}`}
              >
                {t("console.structure.assign")}
              </Link>
            ),
        },
        { id: "season", header: t("console.structure.col.season"), cell: (tm) => tm.seasonName },
      ]}
    />
  );
}
