import type { FamilySafetyChild } from "@academorix/api";
import { useFamilySafety } from "@academorix/api/react";
import { AUTONOMY_LABELS, SESSION_STAGE_LABELS } from "@academorix/domain";
import { Stack, router } from "expo-router";
import {
  Activity,
  ClipboardList,
  Eye,
  HeartPulse,
  KeyRound,
  Megaphone,
  ToggleRight,
} from "lucide-react-native";
import { Text, View } from "react-native";

import { Callout } from "@/components/safety/callout";
import { moduleOn } from "@/lib/config";
import { LinkRow, RowGroup } from "@/components/safety/link-row";
import { Avatar } from "@/components/ui/avatar";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { Heading } from "@/components/ui/typography";
import { splitName } from "@/components/safety/labels";
import { time } from "@/lib/format";

/** Guardian safety hub: per child — live tracker, pickup codes, incidents, consents, medical, access log. */
export default function SafetyHub() {
  const q = useFamilySafety();
  return (
    <>
      <Stack.Screen options={{ title: "Safety" }} />
      <QueryState query={q}>
        {(d) => (
          <Screen onRefresh={() => q.refetch()}>
            {d.openAlerts > 0 ? (
              <Callout
                tone="danger"
                role="alert"
                icon={Megaphone}
                title={
                  d.openAlerts === 1
                    ? "1 emergency alert needs your answer"
                    : `${d.openAlerts} emergency alerts need your answer`
                }
                onPress={() => router.push("/safety/alerts")}
                accessibilityHint="Opens the alert so you can tell the academy you're safe"
              >
                Tap to tell the academy you're safe or need help.
              </Callout>
            ) : null}

            {d.children.map((c) => (
              <ChildSafety key={c.athleteId} child={c} />
            ))}

            <Section title="Academy alerts">
              <RowGroup>
                <LinkRow
                  first
                  icon={Megaphone}
                  title="Emergency alerts"
                  detail={d.openAlerts ? `${d.openAlerts} open` : "No open alerts"}
                  onPress={() => router.push("/safety/alerts")}
                />
              </RowGroup>
            </Section>
          </Screen>
        )}
      </QueryState>
    </>
  );
}

function trackerLine(c: FamilySafetyChild): string {
  const t = c.tracker;
  if (!t.session) return "No session today";
  if (t.pickedUpBy) return `Picked up by ${t.pickedUpBy}`;
  if (!t.stage) return `${t.session.title} · starts ${time(t.session.startsAt)}`;
  return `${t.session.title} · ${SESSION_STAGE_LABELS[t.stage]}`;
}

function ChildSafety({ child: c }: { child: FamilySafetyChild }) {
  const { firstName, lastName } = splitName(c.name);
  const autonomy = AUTONOMY_LABELS[c.autonomy.level];
  const params = { athleteId: c.athleteId };
  return (
    <View className="gap-3">
      <View className="flex-row items-center gap-3 px-1">
        <Avatar
          firstName={firstName}
          lastName={lastName}
          photoUrl={c.photoUrl}
          seed={c.athleteId}
        />
        <View className="flex-1 gap-1">
          <Heading className="text-lg">{c.name}</Heading>
          <View className="flex-row flex-wrap gap-1.5">
            <Pill label={autonomy.label} tone="accent" />
            {!c.inTeamPhotos ? <Pill label="Blurred in team photos" tone="info" /> : null}
          </View>
        </View>
      </View>
      <Text className="px-1 font-body text-xs text-muted">
        Age {c.age} · {autonomy.description}
      </Text>
      <RowGroup>
        <LinkRow
          first
          icon={Activity}
          title="Live tracker"
          detail={trackerLine(c)}
          onPress={() => router.push({ pathname: "/safety/tracker/[athleteId]", params })}
        />
        <LinkRow
          icon={KeyRound}
          title="Pickup people & codes"
          detail={
            c.liveCodes
              ? `${c.liveCodes} live code${c.liveCodes === 1 ? "" : "s"}`
              : "No live codes"
          }
          trailing={c.liveCodes ? <Pill label={`${c.liveCodes} live`} tone="success" /> : null}
          onPress={() => router.push({ pathname: "/safety/pickup/[athleteId]", params })}
        />
        {moduleOn("incidents") ? (
          <LinkRow
            icon={ClipboardList}
            title="Incidents"
            detail={
              c.incidentsAwaitingSignOff
                ? `${c.incidentsAwaitingSignOff} awaiting your sign-off`
                : "Nothing awaiting sign-off"
            }
            trailing={c.incidentsAwaitingSignOff ? <Pill label="Sign off" tone="warning" /> : null}
            onPress={() =>
              router.push({ pathname: "/safety/incidents", params: { athleteId: c.athleteId } })
            }
          />
        ) : null}
        {moduleOn("consents") ? (
          <LinkRow
            icon={ToggleRight}
            title="Consents"
            detail={
              c.inTeamPhotos
                ? "Photos, video, medical sharing and more"
                : "Photo consent off — blurred in team media"
            }
            onPress={() => router.push({ pathname: "/safety/consents/[athleteId]", params })}
          />
        ) : null}
        {moduleOn("medicalRecords") ? (
          <LinkRow
            icon={HeartPulse}
            title="Medical card"
            detail="Allergies, conditions, medication, emergency contacts"
            onPress={() => router.push({ pathname: "/safety/medical/[athleteId]", params })}
          />
        ) : null}
        {moduleOn("accessLog") ? (
          <LinkRow
            icon={Eye}
            title="Who viewed my child's data"
            detail="Every view of profile, medical card and documents"
            onPress={() => router.push({ pathname: "/safety/access/[athleteId]", params })}
          />
        ) : null}
      </RowGroup>
    </View>
  );
}
