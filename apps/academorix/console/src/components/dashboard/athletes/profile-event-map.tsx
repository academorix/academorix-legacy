import type { Id } from "@academorix/domain";
import { useAthleteEventMap } from "@academorix/api/react";
import { useState } from "react";

import { Panel } from "@/components/dashboard/ui";
import { SummaryTable } from "@/components/platform/summary-table";
import { EventMapSvg } from "@/components/studio/event-map";
import { profileEventMaps } from "@/components/studio/event-map-model";
import { SelectInput } from "@/components/studio/studio-kit";
import { useT } from "@/components/i18n/i18n";

/*
 * The athlete's shot & event maps on their console profile (ACA-315): dots or a heat map and
 * % by zone, one map per sport that has a map and tagged events, drawn with the Studio's
 * EventMapSvg. The server decides who may read it (`athleteEventMap`): a refusal, a failure or
 * no tagged events shows nothing; access is never worked out here.
 */
export function ProfileEventMap({ athleteId, name }: { athleteId: Id<"athlete">; name: string }) {
  const t = useT();
  const q = useAthleteEventMap(athleteId);
  const [view, setView] = useState<"events" | "heat">("events");
  if (q.isError) return null;
  const maps = profileEventMaps(q.data ?? []);
  if (!maps.length) return null;
  return (
    <section aria-label={t("console.studio.eventMap.profileTitle")} className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h3 className="type-h4">{t("console.studio.eventMap.profileTitle")}</h3>
        <SelectInput<"events" | "heat">
          className="w-44"
          label={t("console.studio.eventMap.view")}
          options={[
            { id: "events", label: t("console.studio.eventMap.viewEvents") },
            { id: "heat", label: t("console.studio.eventMap.viewHeat") },
          ]}
          value={view}
          onChange={setView}
        />
      </div>
      {maps.map(({ view: v, config, events }) => {
        const kind0 = config.kinds[0]!;
        const zones = v.zones.filter((z) => z.attempts > 0);
        return (
          <div key={v.sportKey} className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Panel
              title={t("console.studio.eventMap.mapLabel", {
                team: name,
                count: String(events.length),
              })}
            >
              <EventMapSvg
                config={config}
                events={events}
                label={t("console.studio.eventMap.mapLabel", {
                  team: name,
                  count: String(events.length),
                })}
                pending={null}
                view={view}
              />
              <p className="type-small mt-2 text-muted">
                {view === "heat"
                  ? t("console.studio.eventMap.legendHeat")
                  : t("console.studio.eventMap.legend", {
                      success: kind0.results.success,
                      fail: kind0.results.fail,
                    })}
              </p>
            </Panel>
            <Panel title={t("console.studio.eventMap.zones")}>
              <SummaryTable
                caption={t("console.studio.eventMap.zones")}
                columns={[
                  {
                    id: "zone",
                    header: t("console.studio.eventMap.zone"),
                    cell: (z) => config.zones.find((x) => x.key === z.zone)?.label ?? z.zone,
                  },
                  {
                    id: "attempts",
                    header: t("console.studio.eventMap.attempts"),
                    align: "end",
                    cell: (z) => z.attempts,
                  },
                  {
                    id: "successes",
                    header: t("console.studio.eventMap.successes"),
                    align: "end",
                    cell: (z) => z.successes,
                  },
                  {
                    id: "pct",
                    header: t("console.studio.eventMap.pct"),
                    align: "end",
                    cell: (z) => (z.pct === null ? "—" : `${z.pct}%`),
                  },
                ]}
                getRowId={(z) => z.zone}
                rows={zones}
              />
            </Panel>
          </div>
        );
      })}
    </section>
  );
}
