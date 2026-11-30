import type { AdminStructure, StructureBranch } from "@academorix/api";
import { sport } from "@academorix/domain";
import { ChevronDown, MapPin, Person, TriangleExclamation } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { clsx } from "clsx";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { useT } from "@/components/i18n/i18n";

/*
 * StructureTree — the org chart: Academy → Organisation → Region → Branch → Teams, one level
 * per row of nodes joined by connector lines, with counts on every node. Read-only; a branch
 * links to its page and a team to its drawer. Teams open under their branch on demand.
 */

const plural = (n: number, one: string, other: string) => (n === 1 ? one : other);

function Node({
  kind,
  title,
  meta,
  href,
  warn,
  children,
}: {
  kind: string;
  title: string;
  meta?: ReactNode;
  href?: string;
  warn?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="inline-flex min-w-48 max-w-72 flex-col gap-1 rounded-surface border border-separator bg-surface px-3 py-2">
      <Chip className="self-start" size="sm" variant="soft">
        <Chip.Label>{kind}</Chip.Label>
      </Chip>
      {href ? (
        <Link className="truncate font-semibold underline-offset-4 hover:underline" to={href}>
          {title}
        </Link>
      ) : (
        <span className="truncate font-semibold">{title}</span>
      )}
      {meta ? <span className="type-data type-small text-muted">{meta}</span> : null}
      {warn ? <TriangleExclamation aria-hidden className="size-3.5 text-warning" /> : null}
      {children}
    </div>
  );
}

/** A level of the chart: children hang off a connector line on the start side. */
function Level({ children, label }: { children: ReactNode; label: string }) {
  return (
    <ul
      aria-label={label}
      className="ms-4 space-y-3 border-s border-separator ps-6 pt-3"
      role="group"
    >
      {children}
    </ul>
  );
}

function BranchNode({
  node,
  terms,
}: {
  node: StructureBranch;
  terms: AdminStructure["terminology"];
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const b = node.branch;
  const noCoach = node.teams.filter((tm) => !tm.headCoach).length;
  const id = `chart-teams-${b.scopeId}`;
  return (
    <li aria-expanded={node.teams.length ? open : undefined} role="treeitem">
      <Node
        href={`/academy/organizations/branches/${b.scopeId}`}
        kind={terms.branch}
        meta={t("console.structure.chart.counts", {
          teams: node.teamCount,
          teamLabel: plural(node.teamCount, terms.team, terms.teams).toLowerCase(),
          athletes: node.athleteCount,
          athleteLabel: plural(node.athleteCount, terms.athlete, terms.athletes).toLowerCase(),
        })}
        title={b.name}
        warn={noCoach > 0}
      >
        {node.teams.length ? (
          <button
            aria-controls={id}
            aria-expanded={open}
            aria-label={t(
              open ? "console.structure.view.hideTeams" : "console.structure.view.showTeams",
              { teams: terms.teams.toLowerCase(), branch: b.name },
            )}
            className="type-small flex items-center gap-1 self-start rounded-control text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus"
            type="button"
            onClick={() => setOpen((o) => !o)}
          >
            <ChevronDown
              aria-hidden
              className={clsx("size-3.5 transition-transform", !open && "-rotate-90")}
            />
            {terms.teams}
          </button>
        ) : (
          <span className="type-small text-muted">{t("console.structure.chart.noTeams")}</span>
        )}
      </Node>
      {open ? (
        <ul className="ms-4 mt-2 space-y-1 border-s border-separator ps-6" id={id} role="group">
          {node.teams.map((tm) => (
            <li key={tm.team.id} className="flex flex-wrap items-center gap-x-2" role="treeitem">
              <Person aria-hidden className="size-3.5 text-muted" />
              <Link
                className="type-small font-medium underline-offset-4 hover:underline"
                to={`/teams?open=${tm.team.id}`}
              >
                {tm.team.name}
              </Link>
              <span className="type-small text-muted">
                {sport(tm.team.sportKey).name} · {tm.athleteCount}/{tm.team.capacity} ·{" "}
                {tm.headCoach ?? t("console.structure.view.noHeadCoach")}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** Read-only org chart of the academy structure. */
export function StructureTree({ structure }: { structure: AdminStructure }) {
  const t = useT();
  const terms = structure.terminology;

  if (structure.organizations.length === 0) {
    return (
      <EmptyState
        illustration="onboarding"
        title={t("console.structure.view.noneYet", { branches: terms.branches.toLowerCase() })}
        why={t("console.structure.view.addToPlace", {
          branch: terms.branch.toLowerCase(),
          org: structure.tenant.name,
        })}
      />
    );
  }

  return (
    <div className="overflow-x-auto pb-2">
      <ul aria-label={t("console.structure.tree.ariaLabel")} role="tree">
        <li role="treeitem">
          <Node kind={t("console.structure.chart.academy")} title={structure.tenant.name} />
          <Level label={terms.organization}>
            {structure.organizations.map((org) => {
              // Regions that have a branch here, in the order they first appear.
              const byRegion = Map.groupBy(org.branches, (b) => b.region.id);
              return (
                <li key={org.organization.scopeId} role="treeitem">
                  <Node
                    kind={terms.organization}
                    meta={t("console.structure.chart.counts", {
                      teams: org.teamCount,
                      teamLabel: plural(org.teamCount, terms.team, terms.teams).toLowerCase(),
                      athletes: org.athleteCount,
                      athleteLabel: plural(
                        org.athleteCount,
                        terms.athlete,
                        terms.athletes,
                      ).toLowerCase(),
                    })}
                    title={org.organization.name}
                  />
                  <Level label={t("console.structure.chart.region")}>
                    {[...byRegion.values()].map((branches) => {
                      const r = branches[0]!.region;
                      return (
                        <li key={r.id} role="treeitem">
                          <Node
                            kind={t("console.structure.chart.region")}
                            meta={
                              <span className="inline-flex items-center gap-1">
                                <MapPin aria-hidden className="size-3" />
                                {r.currency} · {r.timezone}
                              </span>
                            }
                            title={r.name}
                          />
                          <Level label={terms.branches}>
                            {branches.map((b) => (
                              <BranchNode key={b.branch.scopeId} node={b} terms={terms} />
                            ))}
                          </Level>
                        </li>
                      );
                    })}
                  </Level>
                </li>
              );
            })}
          </Level>
        </li>
      </ul>
    </div>
  );
}
