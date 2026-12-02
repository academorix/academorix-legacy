import { useOrganizationMap } from "@academorix/api/react";
import { isApiError } from "@academorix/api";
import { dataRegion } from "@academorix/domain";
import { CircleCheck, MapPin, TriangleExclamation } from "@gravity-ui/icons";
import { clsx } from "clsx";
import { useEffect, useMemo, useState } from "react";

import { DataRegionLabel } from "@/components/platform/data-region";
import { EmptyState } from "@/components/platform/empty-state";
import { Pressable } from "@/components/platform/pressable";
import { AttentionChip } from "@/components/platform/status";
import { useI18n } from "@/components/i18n/i18n";

import { LazyVenueMap, MapSurface, type VenuePin } from "../map";
import { ErrorNote, RowsSkeleton } from "../ui";
import { SettingsCard, SettingsPage } from "./kit";
import { academyOfPin, mapView, type MapAcademyRow } from "./organization-map-model";

/*
 * Organization → Map (R1-107, CTO brief 26 Nov; board OrgAcademiesMap): the academies in the
 * caller's organization reach on the shared map surface. Pins are places (each branch with a
 * stored location), never homes; each carries its academy's number and has the academy's name
 * written beside it, never colour alone. The list twin holds every academy, the ones without a
 * pin too ("Not on the map"). Choosing a row or a pin opens its details in the docked aside;
 * Escape clears the choice. The data is the server's (`GET /account/map` through
 * `useOrganizationMap`): nothing is geocoded and nobody's reach is worked out here.
 */

export function OrganizationMapPage() {
  const { t } = useI18n();
  const query = useOrganizationMap();
  const view = useMemo(() => (query.data ? mapView(query.data) : null), [query.data]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);

  const title = t("console.settings.organization.map.title");
  const description = t("console.settings.organization.map.description");

  const row = view?.rows.find((r) => r.tenantId === chosen) ?? null;

  useEffect(() => {
    if (!row) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) setChosen(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [row]);

  const pins = useMemo<VenuePin[]>(
    () =>
      (view?.pins ?? []).map((p) => ({
        id: p.id,
        name: p.academyName,
        location: p.location,
        kind: "branch",
        count: p.number,
        detail: p.city
          ? t("console.settings.organization.map.pinDetail", {
              branch: p.branchName,
              city: p.city,
            })
          : p.branchName,
      })),
    [view, t],
  );

  if (isApiError(query.error, "permission_denied"))
    return (
      <SettingsPage description={description} title={title}>
        <SettingsCard title={t("console.settings.organization.map.listTitle")}>
          <EmptyState
            pictogram="venue"
            title={t("console.settings.organization.map.membersOnlyTitle")}
            why={t("console.settings.organization.map.membersOnlyBody")}
          />
        </SettingsCard>
      </SettingsPage>
    );

  if (!view)
    return (
      <SettingsPage description={description} title={title}>
        {query.isError ? (
          <ErrorNote error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <RowsSkeleton label={t("console.settings.organization.map.loading")} rows={4} />
        )}
      </SettingsPage>
    );

  if (view.rows.length === 0)
    return (
      <SettingsPage description={description} title={title}>
        <SettingsCard title={t("console.settings.organization.map.listTitle")}>
          <EmptyState
            pictogram="venue"
            title={t("console.settings.organization.map.emptyTitle")}
            why={t("console.settings.organization.map.emptyBody")}
          />
        </SettingsCard>
      </SettingsPage>
    );

  // The pin lit on the map: the chosen academy's first place, else the one the list hovers.
  const hoveredPin = view.rows.find((r) => r.tenantId === hovered)?.firstPinId ?? null;

  const list = (
    <>
      <header className="border-b border-separator px-4 py-3">
        <h2 className="type-h3 truncate">{t("console.settings.organization.map.listTitle")}</h2>
        <p className="type-small text-muted">
          {t("console.settings.organization.map.academyCount", { count: view.rows.length })}
          {view.unpinned
            ? ` · ${t("console.settings.organization.map.unpinnedCount", { count: view.unpinned })}`
            : ""}
        </p>
      </header>
      <ul className="min-h-0 flex-1 divide-y divide-separator overflow-y-auto">
        {view.rows.map((r) => (
          <li key={r.tenantId}>
            <AcademyRowButton
              chosen={chosen === r.tenantId}
              hovered={hovered === r.tenantId}
              row={r}
              onChoose={() => setChosen(r.tenantId)}
              onHover={(on) => setHovered(on ? r.tenantId : null)}
            />
          </li>
        ))}
      </ul>
      <p className="type-small border-t border-separator px-4 py-3 text-muted">
        {t("console.settings.organization.map.listFoot")}
      </p>
    </>
  );

  const aside = row ? (
    <AcademyDetails row={row} />
  ) : (
    <div className="space-y-2 p-4">
      <h2 className="type-h3">{t("console.settings.organization.map.legend")}</h2>
      <ul className="type-small space-y-1.5 text-muted">
        <li>{t("console.settings.organization.map.legendPin")}</li>
        <li>{t("console.settings.organization.map.legendList")}</li>
        <li>{t("console.settings.organization.map.choose")}</li>
      </ul>
    </div>
  );

  return (
    <SettingsPage description={description} title={title}>
      <div
        className="h-[min(640px,75dvh)] min-h-[420px] overflow-hidden rounded-surface border border-separator bg-surface"
        data-slot="organization-map"
      >
        <MapSurface
          aside={aside}
          asideLabel={
            row
              ? t("console.settings.organization.map.detailsOf", { academy: row.name })
              : t("console.settings.organization.map.legend")
          }
          hasSelection={Boolean(row)}
          kind="organization"
          list={list}
          listLabel={t("console.settings.organization.map.listTitle")}
          toolbar={
            <span className="type-small truncate text-muted">
              {t("console.settings.organization.map.placesOnMap", { count: view.pins.length })}
            </span>
          }
        >
          <LazyVenueMap
            alwaysLabel
            surface
            ariaLabel={t("console.settings.organization.map.mapLabel", {
              organization: view.organizationName,
            })}
            hoveredId={hoveredPin}
            pins={pins}
            selectedId={row?.firstPinId ?? null}
            onHover={(id) => setHovered(academyOfPin(view, id))}
            onSelect={(id) => setChosen(academyOfPin(view, id))}
          />
        </MapSurface>
      </div>
    </SettingsPage>
  );
}

function AcademyRowButton({
  row,
  chosen,
  hovered,
  onChoose,
  onHover,
}: {
  row: MapAcademyRow;
  chosen: boolean;
  hovered: boolean;
  onChoose: () => void;
  onHover: (on: boolean) => void;
}) {
  const { t } = useI18n();
  return (
    <Pressable
      aria-pressed={chosen}
      className={clsx(
        "group flex w-full items-start gap-3 px-4 py-2.5 text-start data-[hovered=true]:bg-surface-row-hover",
        chosen ? "bg-accent-soft" : hovered && "bg-surface-row-hover",
      )}
      isSelected={chosen}
      onFocusChange={onHover}
      onHoverChange={onHover}
      onPress={onChoose}
    >
      <span
        aria-hidden
        className="type-caption mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-foreground font-semibold text-background tabular-nums"
      >
        {row.number}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate type-small font-medium! group-aria-pressed:font-semibold!">
          {row.name}
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-1.5">
          <AcademyRegionLabel id={row.dataRegion} />
          {row.pinned === 0 ? (
            <AttentionChip
              label={t("console.settings.organization.map.notOnMap")}
              status="warning"
            />
          ) : (
            <span className="type-small text-muted">
              {t("console.settings.organization.map.pinnedOf", {
                pinned: row.pinned,
                total: row.branches.length,
              })}
            </span>
          )}
        </span>
      </span>
    </Pressable>
  );
}

/**
 * The academy's region, the "Academy region" fact: its flag, then the country's full name, by the
 * one label every console screen draws (ACA-2872 r4: the combined region chip is gone). Nothing
 * for an id the registry does not know.
 *
 * @param props.id - The academy's data region id, as the server sent it.
 * @param props.className - Extra classes for the wrapper (spacing only).
 */
function AcademyRegionLabel({ id, className }: { id: string; className?: string }) {
  const region = dataRegion(id);
  if (!region) return null;
  return (
    <span className={clsx("type-small inline-flex", className)}>
      <DataRegionLabel region={region} />
    </span>
  );
}

function AcademyDetails({ row }: { row: MapAcademyRow }) {
  const { t } = useI18n();
  return (
    <div className="space-y-3 p-4">
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="type-caption mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-foreground font-semibold text-background tabular-nums"
        >
          {row.number}
        </span>
        <div className="min-w-0">
          <h2 className="type-h3 truncate">{row.name}</h2>
          <AcademyRegionLabel className="mt-1" id={row.dataRegion} />
        </div>
      </div>
      <section aria-labelledby="organization-map-places">
        <h3 className="type-small font-semibold" id="organization-map-places">
          {t("scope.branch.other")}
        </h3>
        {row.branches.length === 0 ? (
          <p className="type-small mt-1 text-muted">
            {t("console.settings.organization.map.noPlaces")}
          </p>
        ) : (
          <ul className="mt-1 divide-y divide-separator">
            {row.branches.map((b) => (
              <li key={b.scopeId} className="flex items-start gap-2 py-2">
                {b.pinned ? (
                  <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
                ) : (
                  <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="type-small block truncate font-medium">{b.name}</span>
                  <span className="type-small block truncate text-muted">
                    {[
                      b.city,
                      b.pinned
                        ? t("console.settings.organization.map.onMap")
                        : t("console.settings.organization.map.notOnMap"),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {row.pinned < row.branches.length || row.branches.length === 0 ? (
        <p className="type-small text-muted">{t("console.settings.organization.map.setPinHint")}</p>
      ) : (
        <p className="type-small flex items-center gap-1.5 text-muted">
          <CircleCheck aria-hidden className="size-4" />
          {t("console.settings.organization.map.allPinned")}
        </p>
      )}
    </div>
  );
}
