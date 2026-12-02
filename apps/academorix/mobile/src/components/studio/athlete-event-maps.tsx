import type { MapEventView } from "@academorix/api";
import { useAthlete, useAthleteEventMap } from "@academorix/api/react";
import {
  cardShareDecision,
  publicShareName,
  shareSportName,
  sport,
  type EventMapConfig,
  type Id,
  type SportKey,
} from "@academorix/domain";
import { isolate } from "@academorix/i18n";
import { Text, View } from "react-native";

import { Wordmark } from "@/src/components/brand/wordmark";
import { ShareSheet } from "@/src/components/share/share-sheet";
import { useShareLocale } from "@/src/components/share/use-share-sheet";
import { Card, Section } from "@/src/components/ui/section";
import { DataNum, Eyebrow } from "@/src/components/ui/typography";
import { useT } from "@/src/components/i18n/i18n";
import { useSignedIn } from "@/src/components/session/session";
import { shareGate, shortPublicName } from "@/src/functions/share.function";

import { EventMapView } from "./event-map-view";

/*
 * The athlete's shot & event maps in their progress (ACA-315, row 12.24 "maps in insights"):
 * read-only dots + % by zone, one map per sport that has tagged events. The server answers the
 * athlete's coaches, console staff, the athlete and their guardians only. A supplementary
 * section: nothing shows while it loads, when it fails, or when nothing was tagged yet.
 *
 * The family share card (row 12.24): a picture of the map with the public name ("Omar K."),
 * the sport and % by zone — no team, venue or session — under the player card's consent rule
 * (a minor's needs guardian photo consent; a minor can't share their own). No public link:
 * performance data never gets a page of its own.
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
            <MapShare
              athleteId={athleteId}
              sportKey={v.sportKey as SportKey}
              config={config}
              events={events}
              zones={v.zones}
            />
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

type Zone = { zone: string; attempts: number; successes: number; pct: number | null };

function MapShare({
  athleteId,
  sportKey,
  config,
  events,
  zones,
}: {
  athleteId: Id<"athlete">;
  sportKey: SportKey;
  config: EventMapConfig;
  events: readonly MapEventView[];
  zones: readonly Zone[];
}) {
  const t = useT();
  const locale = useShareLocale();
  const { me } = useSignedIn();
  const athlete = useAthlete(athleteId);
  const d = athlete.data;
  if (!d) return null;
  const decision = cardShareDecision({ age: d.age, guardianConsent: d.consents.photo.granted });
  const self = me.athleteId === athleteId;
  const gate = shareGate({ decision, viewerIsSubject: self });
  const short = shortPublicName({ minor: decision.minor, viewerIsSubject: self });
  const name = publicShareName(d.athlete.firstName, d.athlete.lastName, short);
  const sportName = shareSportName(sportKey, locale);
  return (
    <ShareSheet
      gate={gate.kind === "allowed" ? { ...gate, link: false } : gate}
      label={t("mobile.share.button.map")}
      publicName={name}
      text={t("mobile.share.text.map", { name: isolate(name), sport: sportName })}
      title={t("mobile.share.title.map", { sport: sportName })}
      picture={
        <View className="gap-3 overflow-hidden rounded-lg border border-border bg-surface p-5">
          <View className="h-1.5 w-16 rounded-full bg-accent" />
          <View className="gap-0.5">
            <Eyebrow>{sportName}</Eyebrow>
            <Text className="font-heading-semibold text-lg text-foreground">{name}</Text>
          </View>
          <EventMapView
            config={config}
            events={events}
            pending={null}
            label={t("mobile.share.title.map", { sport: sportName })}
          />
          {zones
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
          <View className="flex-row items-center justify-between">
            <Text className="font-body text-xs text-muted">{t("mobile.share.madeWith")}</Text>
            <Wordmark height={20} />
          </View>
        </View>
      }
    />
  );
}
