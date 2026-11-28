import type {
  BuildingProviderKey,
  BuildingReading,
  BuildingSystem,
  BuildingSystemState,
} from "@academorix/api";
import { useSetVenueBuildingProviders, useVenueBuilding } from "@academorix/api/react";
import { Chip, Skeleton } from "@heroui/react";

import { formatNumber, formatTime } from "@/components/dashboard/datetime";
import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { SelectField } from "../../pickers";

/*
 * The Building tab of the live Venue page (V13, ACA-1226; CTO decision 26 Nov 2026): lights, gates, air conditioning and
 * pool through the providers chosen for the venue. FIRST RELEASE: STATUS ONLY, there is no control here; commands come
 * later, behind a confirmation and the audit. A manager (the server's `canManage`) picks each system's provider. The
 * simulated provider's readings always carry the "Simulated" chip, so no one mistakes them for a meter. Places and
 * readings only: no person on this tab.
 */

type T = ReturnType<typeof useT>;

const STATE_COLOR: Record<BuildingSystemState["state"], "success" | "danger" | "default"> = {
  connected: "success",
  unreachable: "danger",
  not_connected: "default",
};

const one = (x: number | undefined) =>
  x == null ? "–" : formatNumber(x, { maximumFractionDigits: 1, minimumFractionDigits: 0 });

/** A reading as words and numbers; never colour alone. */
export function readingText(system: BuildingSystem, r: BuildingReading | null, t: T): string {
  const unknown = t("console.venue.building.unknown");
  if (!r) return unknown;
  switch (system) {
    case "lights":
      if (r.on == null) return unknown;
      return r.on
        ? t("console.venue.building.lights.on", { level: one(r.levelPct) })
        : t("console.venue.building.lights.off");
    case "gates":
      return r.gate ? t(`console.venue.building.gate.${r.gate}`) : unknown;
    case "ac":
      return r.mode
        ? t("console.venue.building.ac.reading", {
            mode: t(`console.venue.building.ac.mode.${r.mode}`),
            setPoint: one(r.setPointC),
            room: one(r.roomC),
          })
        : unknown;
    case "pool":
      if (r.waterC == null) return unknown;
      return [
        t("console.venue.building.pool.reading", {
          water: one(r.waterC),
          ph: one(r.ph),
          chlorine: one(r.chlorinePpm),
        }),
        r.pumpOn == null
          ? null
          : r.pumpOn
            ? t("console.venue.building.pool.pumpOn")
            : t("console.venue.building.pool.pumpOff"),
      ]
        .filter(Boolean)
        .join(" · ");
  }
}

export interface BuildingPanelProps {
  venueId: Parameters<typeof useVenueBuilding>[0];
  /** "now" or the moment the slider shows. */
  at: string;
  /** The space chosen on the plan, to mark its row. */
  selectedSpaceId: string | null;
}

export function BuildingPanel({ venueId, at, selectedSpaceId }: BuildingPanelProps) {
  const t = useT();
  const q = useVenueBuilding(venueId, at);
  const save = useSetVenueBuildingProviders();
  const data = q.data && q.data.venueId === venueId ? q.data : undefined;

  if (!data) {
    if (q.isError)
      return (
        <p className="pt-4 type-small text-danger" role="alert">
          {t("console.venue.building.error")}
        </p>
      );
    return (
      <div aria-busy className="flex flex-col gap-3 pt-4">
        <Skeleton className="h-20 rounded-lg" />
        <Skeleton className="h-20 rounded-lg" />
      </div>
    );
  }

  const choose = (system: BuildingSystem, id: string | null) => {
    const patch: Partial<Record<BuildingSystem, BuildingProviderKey | null>> = {};
    patch[system] = id ? (id as BuildingProviderKey) : null;
    save.mutate(
      { venueId: data.venueId, ...patch },
      {
        onSuccess: () => notify.success(t("console.venue.building.saved")),
        onError: (e) => notify.apiError(e),
      },
    );
  };

  return (
    <div className="flex flex-col gap-5 pt-2" data-testid="venue-building">
      <div className="flex flex-col gap-1">
        <h3 className="type-heading-sm">{t("console.venue.building.title")}</h3>
        <p className="type-small text-muted">{t("console.venue.building.readOnly")}</p>
        <p className="type-caption tabular-nums text-muted">
          {t("console.venue.building.readAt", { time: formatTime(data.at) })}
        </p>
      </div>
      {data.systems.map((s) => {
        const name = t(`console.venue.building.system.${s.system}`);
        return (
          <section key={s.system} aria-label={name} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="type-label">{name}</h4>
              <Chip color={STATE_COLOR[s.state]} size="sm" variant="soft">
                <Chip.Label>{t(`console.venue.building.state.${s.state}`)}</Chip.Label>
              </Chip>
              {s.simulated ? (
                <Chip color="warning" size="sm" variant="soft">
                  <Chip.Label>{t("console.venue.building.simulated")}</Chip.Label>
                </Chip>
              ) : null}
            </div>
            {s.simulated ? (
              <p className="type-caption text-muted">{t("console.venue.building.simulatedHint")}</p>
            ) : null}
            {s.state === "unreachable" ? (
              <p className="type-caption text-danger">
                {t("console.venue.building.unreachableHint")}
              </p>
            ) : null}
            {s.state === "not_connected" ? (
              <p className="type-caption text-muted">
                {t("console.venue.building.notConnectedHint")}
              </p>
            ) : null}
            {data.canManage ? (
              <SelectField
                className="w-full"
                isDisabled={save.isPending}
                label={t("console.venue.building.provider", { system: name })}
                options={[
                  { id: "", label: t("console.venue.building.provider.none") },
                  ...data.providers.map((k) => ({
                    id: k,
                    label: t(`console.venue.building.provider.${k}`),
                  })),
                ]}
                value={s.provider ?? ""}
                variant="secondary"
                onChange={(id) => {
                  if ((id || null) === s.provider) return;
                  choose(s.system, id);
                }}
              />
            ) : null}
            {s.state === "connected" && !s.points.length ? (
              <p className="type-caption text-muted">{t("console.venue.building.noPoints")}</p>
            ) : null}
            {s.state === "connected" && s.points.length ? (
              <ul className="flex flex-col divide-y divide-separator">
                {s.points.map((p) => {
                  const chosen = p.id === selectedSpaceId;
                  return (
                    <li
                      key={p.id}
                      aria-current={chosen ? "true" : undefined}
                      className={`flex flex-col gap-0.5 rounded-md px-2 py-2 ${chosen ? "bg-surface-secondary" : ""}`}
                    >
                      <span className="type-small">{p.name}</span>
                      <span className="type-caption tabular-nums text-muted">
                        {readingText(s.system, p.reading, t)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}
