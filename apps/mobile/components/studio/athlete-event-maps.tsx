import { useAthleteEventMap } from "@academorix/api/react";
import { sport, type Id } from "@academorix/domain";
import { Text, View } from "react-native";

import { Card, Section } from "@/components/ui/section";
import { DataNum } from "@/components/ui/typography";
import { useT } from "@/lib/i18n";

import { EventMapView } from "./event-map-view";

/*
 * The athlete's shot & event maps in their progress (ACA-315, row 12.24 "maps in insights"):
 * read-only dots + % by zone, one map per sport that has tagged events. The server answers the
 * athlete's coaches, console staff, the athlete and their guardians only. A supplementary
 * section: nothing shows while it loads, when it fails, or when nothing was tagged yet.
 */
export function AthleteEventMaps({ athleteId, name }: { athleteId: Id<"athlete">; name: string }) {
  const t = useT();
  const q = useAthleteEventMap(athleteId);
  const maps = (q.data ?? []).filter(
    (v) => v.events.some((e) => !e.voided) && sport(v.sportKey).studio.eventMap,
  );
  if (!maps.length) return null;
  return (
    <Section title={t("mobile.development.eventMaps")} pictogram="report">
      {maps.map((v) => {
        const config = sport(v.sportKey).studio.eventMap!;
        const events = v.events.filter((e) => !e.voided);
        const kind0 = config.kinds[0]!;
        return (
          <Card key={v.sportKey} className="gap-3">
            <EventMapView
              config={config}
              events={events}
              pending={null}
              label={t("console.studio.eventMap.mapLabel", {
                team: name,
                count: String(events.length),
              })}
            />
            <Text className="font-body text-xs text-muted">
              {t("console.studio.eventMap.legend", {
                success: kind0.results.success,
                fail: kind0.results.fail,
              })}
            </Text>
            <View className="gap-2">
              {v.zones
                .filter((z) => z.attempts > 0)
                .map((z) => (
                  <View key={z.zone} className="flex-row items-center justify-between gap-3">
                    <Text className="flex-1 font-body text-sm text-foreground">
                      {config.zones.find((x) => x.key === z.zone)?.label ?? z.zone}
                    </Text>
                    <DataNum className="text-sm">
                      {`${z.successes}/${z.attempts}${z.pct === null ? "" : ` · ${z.pct}%`}`}
                    </DataNum>
                  </View>
                ))}
            </View>
          </Card>
        );
      })}
    </Section>
  );
}
