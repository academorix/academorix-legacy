import { useT } from "@/lib/i18n";
import type { AdminStructure, StructureBranch, StructureOrganization } from "@academorix/api";
import { sport } from "@academorix/domain";
import { ChevronDown, MapPin, Plus } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { clsx } from "clsx";
import { useState } from "react";
import { useNavigate } from "react-router";

import { KpiStrip, MetricKpi } from "./analytics";
import { SportTag } from "./programme";
import { useStructure } from "./refine";
import { ViewOnlyNote } from "./structure-kit";
import { PageShell, usePersistentFlag, ViewSwitcher } from "./layout";
import { LazyVenueMap, type VenuePin } from "./map";
import { EmptyNote, ErrorNote, Panel, RowsSkeleton } from "./ui";

const LEVEL: Record<string, string> = {
  foundation: "Foundation",
  development: "Development",
  advanced: "Advanced",
  elite: "Elite",
};
const bps = (n: number) => `${(n / 100).toLocaleString("en", { maximumFractionDigits: 2 })}%`;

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
            detail: `${b.branch.city} · ${b.teamCount} teams · ${b.athleteCount} athletes`,
          },
        ]
      : [],
  );
  // List ↔ map, remembered per browser; the toggle only exists once a branch has a location.
  const [asMap, setAsMap] = usePersistentFlag("academorix.console.structure.map");
  const showMap = asMap && pins.length > 0;

  return (
    <PageShell
      variant="list"
      help="structure"
      actions={
        <>
          {pins.length ? (
            <ViewSwitcher
              ariaLabel="Show branches as"
              options={[
                { id: "list", label: "List" },
                { id: "map", label: "Map", icon: MapPin },
              ]}
              value={showMap ? "map" : "list"}
              onChange={(v) => setAsMap(v === "map")}
            />
          ) : null}
          {data?.canManage ? (
            <Button onPress={() => void navigate("/academy/organizations/branches/new")}>
              <Plus aria-hidden className="size-4" />
              Add {t?.branch.toLowerCase() ?? "branch"}
            </Button>
          ) : data ? (
            <ViewOnlyNote />
          ) : null}
        </>
      }
      description={
        data ? (
          <span className="type-data">
            {data.organizations.length} organizations · {allBranches.length}{" "}
            {t?.branches.toLowerCase()} · {data.regions.length} regions
          </span>
        ) : (
          "Organizations, branches and teams"
        )
      }
      title="Structure"
    >
      <div className="space-y-6">
        {q.isError ? (
          <Panel title="Structure">
            <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
          </Panel>
        ) : !data ? (
          <Panel title="Structure">
            <RowsSkeleton label={tr("console.common.loading.structure")} rows={8} />
          </Panel>
        ) : showMap ? (
          <div className="h-[min(70vh,640px)] overflow-hidden rounded-xl border border-separator">
            <LazyVenueMap ariaLabel={`${t!.branches} on the map`} pins={pins} onSelect={open} />
          </div>
        ) : (
          <>
            <section aria-labelledby="regions-h" className="space-y-3">
              <h2 className="type-label text-muted" id="regions-h">
                Regions — the currency and tax each {t!.branch.toLowerCase()} bills under
              </h2>
              <KpiStrip label="Regions">
                {data.regions.map((r) => (
                  <MetricKpi
                    key={r.id}
                    detail={`VAT ${bps(r.taxBps)} · ${r.countries.join(", ")} · ${r.timezone}`}
                    display={r.currency}
                    label={`${r.name} · ${r.branchCount} ${r.branchCount === 1 ? t!.branch.toLowerCase() : t!.branches.toLowerCase()}`}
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
  const o = org.organization;
  return (
    <Panel
      action={
        o.isDefault ? (
          <Chip size="sm" variant="soft">
            <Chip.Label>Default</Chip.Label>
          </Chip>
        ) : null
      }
      bodyClassName="px-0 pb-0"
      description={
        <span className="type-data">
          {org.activeSeason ? `Season ${org.activeSeason.name}` : "No active season"} ·{" "}
          {org.branchCount}{" "}
          {org.branchCount === 1 ? terms.branch.toLowerCase() : terms.branches.toLowerCase()} ·{" "}
          {org.teamCount} {terms.teams.toLowerCase()} · {org.athleteCount}{" "}
          {terms.athletes.toLowerCase()}
        </span>
      }
      title={o.name}
    >
      {org.branches.length === 0 ? (
        <EmptyNote illustration="onboarding" title={`No ${terms.branches.toLowerCase()} yet`}>
          Add a {terms.branch.toLowerCase()} to place teams under {o.name}.
        </EmptyNote>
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
  const [expanded, setExpanded] = useState(true);
  const b = node.branch;
  const listId = `teams-${b.scopeId}`;
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          aria-controls={listId}
          aria-expanded={expanded}
          aria-label={`${expanded ? "Hide" : "Show"} ${terms.teams.toLowerCase()} at ${b.name}`}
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
            {node.teamCount}{" "}
            {node.teamCount === 1 ? terms.team.toLowerCase() : terms.teams.toLowerCase()} this
            season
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
                  {sport(tm.team.sportKey).name} · {tm.team.ageGroup} · {LEVEL[tm.team.level]}
                </span>
                <span className="type-data type-small text-muted">
                  {tm.athleteCount}/{tm.team.capacity}
                </span>
                <span className="type-small text-muted">{tm.headCoach ?? "No head coach"}</span>
                <span className="type-small text-muted">{tm.seasonName}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="type-small mt-2 ms-11 text-muted" id={listId}>
            No {terms.teams.toLowerCase()} in the active or upcoming season.
          </p>
        )
      ) : null}
    </li>
  );
}
