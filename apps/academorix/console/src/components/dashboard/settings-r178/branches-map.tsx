import type { StructureBranch } from "@academorix/api";
import { LocationArrow, MapPin } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, useState } from "react";

import { useT } from "@/components/i18n/i18n";

import { LazyVenueMap, type VenuePin } from "../map";
import { splitPlaced } from "./model";

/*
 * Branches on a map, as a work surface: the map fills the space, one docked list sits beside it and
 * pushes the map (it never floats over it). Pins come only from the branch's own coordinates; a
 * branch without them is listed under "Not on the map", never placed by guess. Choosing a pin or a
 * row selects it on both; "Open" goes to the branch. Hover on a row lights its pin.
 */
export function BranchesMap({
  branches,
  branchLabel,
  onOpen,
}: {
  branches: readonly StructureBranch[];
  /** The tenant's word for the plural ("Branches", "Clubs"). */
  branchLabel: string;
  onOpen: (scopeId: string) => void;
}) {
  const t = useT();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const { placed, unplaced } = useMemo(
    () => splitPlaced(branches.map((b) => ({ ...b, location: b.branch.location }))),
    [branches],
  );
  const pins: VenuePin[] = placed.map((b) => ({
    id: b.branch.scopeId,
    name: b.branch.name,
    location: b.branch.location!,
    kind: "branch",
    detail: `${b.branch.city} · ${t("console.regions.regions.teamCount", { count: b.teamCount })} · ${t("console.seasonDetail.athletesCount", { count: b.athleteCount })}`,
  }));

  return (
    <div className="grid h-[min(75vh,720px)] min-h-96 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-h-72 overflow-hidden rounded-surface border border-separator">
        <LazyVenueMap
          surface
          ariaLabel={t("console.structure.view.onTheMap", { branches: branchLabel })}
          hoveredId={hoveredId}
          pins={pins}
          selectedId={selectedId}
          onHover={setHoveredId}
          onSelect={setSelectedId}
        />
      </div>
      <aside
        aria-label={t("console.settings.r178.branches.panel")}
        className="flex min-h-0 flex-col overflow-y-auto rounded-surface border border-separator bg-surface"
      >
        <h2 className="type-label border-b border-separator px-3 py-2 text-muted">
          {t("console.settings.r178.branches.onMap", { count: placed.length })}
        </h2>
        <ul>
          {placed.map((b) => {
            const id = b.branch.scopeId;
            const on = id === selectedId;
            return (
              <li key={id} className="border-b border-separator last:border-0">
                <button
                  aria-pressed={on}
                  className={clsx(
                    "group flex w-full items-start gap-2 px-3 py-2 text-start outline-none hover:bg-surface-row-hover focus-visible:ring-2 focus-visible:ring-focus",
                    on && "bg-accent-soft",
                  )}
                  type="button"
                  onBlur={() => setHoveredId(null)}
                  onClick={() => setSelectedId(on ? null : id)}
                  onFocus={() => setHoveredId(id)}
                  onMouseEnter={() => setHoveredId(id)}
                  onMouseLeave={() => setHoveredId(null)}
                >
                  <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium group-aria-pressed:font-semibold">
                      {b.branch.name}
                    </span>
                    <span className="type-small block truncate text-muted">
                      {[b.branch.address, b.branch.city].filter(Boolean).join(", ")}
                    </span>
                  </span>
                </button>
                {on ? (
                  <div className="flex items-center justify-between gap-2 px-3 pb-3">
                    <span className="type-small text-muted">
                      {t("console.regions.regions.teamCount", { count: b.teamCount })} ·{" "}
                      {t("console.seasonDetail.athletesCount", { count: b.athleteCount })}
                    </span>
                    <Button size="sm" variant="secondary" onPress={() => onOpen(id)}>
                      <LocationArrow aria-hidden className="size-4" />
                      {t("console.settings.r178.branches.open", { name: b.branch.name })}
                    </Button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
        {unplaced.length > 0 ? (
          <>
            <h2 className="type-label border-y border-separator px-3 py-2 text-muted">
              {t("console.settings.r178.branches.notOnMap", { count: unplaced.length })}
            </h2>
            <p className="type-small px-3 py-2 text-muted">
              {t("console.settings.r178.branches.notOnMapHint")}
            </p>
            <ul>
              {unplaced.map((b) => (
                <li key={b.branch.scopeId} className="border-b border-separator last:border-0">
                  <button
                    className="flex w-full items-start gap-2 px-3 py-2 text-start outline-none hover:bg-surface-row-hover focus-visible:ring-2 focus-visible:ring-focus"
                    type="button"
                    onClick={() => onOpen(b.branch.scopeId)}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{b.branch.name}</span>
                      <span className="type-small block truncate text-muted">
                        {[b.branch.address, b.branch.city].filter(Boolean).join(", ") ||
                          t("console.settings.r178.branches.noAddress")}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </aside>
    </div>
  );
}
