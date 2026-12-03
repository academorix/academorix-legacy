import type { MedicalProfileView } from "@academorix/api";
import { useAthlete, useEvent, useMedicalProfile } from "@academorix/api/react";
import type { ClearanceKind, ClearanceOutcome, Id, InjuryEntryKind } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Lock, ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { Linking, Text, View } from "react-native";

import { splitName } from "@/src/components/safety/labels";
import { MedicalCardView } from "@/src/components/safety/medical-card-view";
import {
  medicalCardFromProfile,
  showsStatusChips,
} from "@/src/components/safety/medical-profile-model";
import { Callout } from "@/src/components/safety/callout";
import {
  MedicalReadLogged,
  MedicalReadReasonPrompt,
} from "@/src/components/safety/medical-read-reason";
import {
  handOverReadReason,
  needsReadReason,
  takeReadReason,
} from "@/src/components/safety/medical-read-reason-model";
import { Empty } from "@/src/components/ui/empty";
import { CLEARANCE_WORD, INJURY_WORD, STATUS_TONE } from "@/src/components/care/medical-labels";
import { Pill } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
import { Heading } from "@/src/components/ui/typography";
import { shortDate, time } from "@/src/functions/format.function";
import { transition, useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";

const KIND_LABEL: Record<ClearanceKind, AcademorixMessageKey> = {
  pre_participation: "mobile.medical.kind.preParticipation",
  return_to_play: "mobile.medical.kind.returnToPlay",
};

const ENTRY_LABEL: Record<InjuryEntryKind, AcademorixMessageKey> = {
  diagnosis: "mobile.medical.entry.diagnosis",
  treatment: "mobile.medical.entry.treatment",
  media: "mobile.medical.entry.media",
  restriction: "mobile.medical.entry.restriction",
  progress: "mobile.medical.entry.progress",
};

const OUTCOME_LABEL: Record<ClearanceOutcome, AcademorixMessageKey> = {
  cleared: "mobile.medical.outcome.cleared",
  cleared_with_restrictions: "mobile.medical.outcome.clearedWithRestrictions",
  not_cleared: "mobile.medical.outcome.notCleared",
};

/*
 * Medical profile (M11). Guardians see their child's whole profile; an on-duty coach sees
 * the emergency subset only while the session window is open (the banner says until when);
 * otherwise coaches see status words. Every open is an audited read — the family sees staff
 * reads in "Who viewed". Nothing here is cached.
 *
 * ACA-3500: when the server asks medical staff why they open someone else's child's profile
 * (`medical_read_reason_required`), the screen shows the reason prompt instead and reads again with
 * the picked reason. A reason picked on another screen of the app comes along IN THE APP only
 * (`takeReadReason`); a `?reason=` in a link is ignored, never pre-filled or logged.
 */
export default function MedicalProfileScreen() {
  const { t } = useI18n();
  const { athleteId, eventId } = useLocalSearchParams<{
    athleteId: Id<"athlete">;
    eventId?: Id<"event">;
  }>();
  const [reasonCode, setReasonCode] = useState(() => takeReadReason(athleteId));
  const q = useMedicalProfile(athleteId, {
    ...(eventId ? { eventId } : {}),
    ...(reasonCode ? { reasonCode } : {}),
  });
  return (
    <>
      {/* Board ShotMedicalCardPhone (ACA-3195): the child's name is the page's own title below. */}
      <Stack.Screen options={{ title: "" }} />
      <Screen onRefresh={() => q.refetch()}>
        {needsReadReason(q.error) ? (
          <MedicalReadReasonPrompt onOpen={setReasonCode} onCancel={() => router.back()} />
        ) : (
          <QueryState query={q} title={t("mobile.queryState.title.medical")}>
            {(p) => <Profile p={p} eventId={eventId} />}
          </QueryState>
        )}
      </Screen>
    </>
  );
}

function Profile({ p, eventId }: { p: MedicalProfileView; eventId?: Id<"event"> }) {
  const { t } = useI18n();
  // Stamped with the moment this view opened (the card shows its date only).
  const [readAt] = useState(() => new Date().toISOString());
  const card = medicalCardFromProfile(p, readAt);
  const name = splitName(p.athleteName);
  // The on-duty coach's card (board ShotMedicalCardPhone) carries no status chips only while the
  // child is available and the clearance is valid; an expired or unknown clearance always shows.
  const showStatus = showsStatusChips(p);
  // The child's age for the header line (board: "age 10"), from the athlete read the reader may
  // already make; it shows only once that read answers, and never from the medical read.
  const athlete = useAthlete(p.athleteId);
  const age = athlete.data ? t("mobile.medicalCard.age", { age: athlete.data.age }) : undefined;
  return (
    <>
      <View className="flex-row items-center gap-3">
        <Face kind="athlete" size="lg" {...name} seed={p.athleteId} />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="font-body text-sm text-muted">{t("mobile.header.medicalCard")}</Text>
          <Heading className="text-2xl">{p.athleteName}</Heading>
          {eventId ? (
            <SessionLine eventId={eventId} age={age} />
          ) : age ? (
            <Text className="font-body text-sm text-muted">{age}</Text>
          ) : null}
        </View>
      </View>
      {showStatus ? (
        <View className="flex-row flex-wrap gap-2">
          <Pill
            rowHeight
            label={t(INJURY_WORD[p.status.status])}
            tone={STATUS_TONE[p.status.status]}
          />
          <Pill
            rowHeight
            label={t(CLEARANCE_WORD[p.clearance].labelKey)}
            tone={CLEARANCE_WORD[p.clearance].tone}
          />
        </View>
      ) : null}
      {p.canManageClearances ? (
        <Button
          variant="secondary"
          accessibilityLabel={t("mobile.staff.clearance.title")}
          onPress={() => {
            // The reason this read logged goes along inside the app, never in the URL.
            if (p.readReason) handOverReadReason(p.athleteId, p.readReason);
            router.push(`/staff/clearance/${p.athleteId}`);
          }}
          testID="medical-record-clearance"
        >
          <Button.Label>{t("mobile.staff.clearance.title")}</Button.Label>
        </Button>
      ) : null}
      {p.status.note ? (
        <Text className="px-1 font-body text-sm text-foreground">{p.status.note}</Text>
      ) : null}

      {p.readReason ? <MedicalReadLogged reason={p.readReason} openedAt={readAt} /> : null}

      {p.access.scope === "emergency" && p.access.window ? (
        // The duty callout (board): until when, and that the family sees this read (the server
        // records every read and sends a non-guardian's to the family's access log).
        <Callout
          tone="success"
          icon={ShieldCheck}
          title={t("mobile.medicalCard.onDutyUntil", { time: time(p.access.window.closesAt) })}
        >
          {t("mobile.medicalCard.viewRecorded", { first: name.firstName })}
        </Callout>
      ) : null}
      {p.access.scope === "status" ? (
        <Callout tone="info" icon={Lock} title={p.access.reason} />
      ) : null}

      {p.profile?.emergencyPlan ? (
        <Section title={t("mobile.medical.emergencyPlan")}>
          <Card className="gap-2">
            <Text className="font-body-semibold text-base text-foreground">
              {p.profile.emergencyPlan.summary}
            </Text>
            {p.profile.emergencyPlan.steps.map((s, i) => (
              <Text key={i} className="font-body text-sm text-foreground">
                {i + 1}. {s}
              </Text>
            ))}
            {p.profile.emergencyPlan.hospital ? (
              <Text className="font-body text-sm text-muted">
                {t("mobile.medical.hospital", { name: p.profile.emergencyPlan.hospital })}
              </Text>
            ) : null}
          </Card>
        </Section>
      ) : null}

      {card ? (
        // The profile read is never cached on the phone (special category, `gcTime: 0`): the
        // footer says so (board), never "last updated".
        <MedicalCardView
          card={card}
          heldBack={p.cardScope === "emergency"}
          updatedKnown={false}
          notKept
        />
      ) : null}

      {p.profile && p.access.scope === "full" ? (
        <Section title={t("mobile.medical.immunisations")}>
          {p.profile.immunisations.length ? (
            <Card className="gap-2">
              {p.profile.immunisations.map((i, k) => (
                <View key={`${i.name}-${k}`} className="flex-row justify-between gap-2">
                  <Text className="font-body-semibold text-base text-foreground">{i.name}</Text>
                  <Text className="font-body text-sm text-muted">
                    {i.givenOn ? shortDate(i.givenOn) : t("mobile.medical.upToDate")}
                    {i.dueOn
                      ? ` · ${t("mobile.medical.nextDue", { date: shortDate(i.dueOn) })}`
                      : ""}
                  </Text>
                </View>
              ))}
            </Card>
          ) : (
            <Empty compact calm pictogram="athlete" title={t("mobile.medical.noneRecorded")} />
          )}
        </Section>
      ) : null}

      {p.clearances.length ? (
        <Section title={t("mobile.medical.clearances")}>
          <Card className="gap-3">
            {p.clearances.map((c) => (
              <View key={c.id} className="gap-0.5">
                <Text className="font-body-semibold text-base text-foreground">
                  {t(KIND_LABEL[c.kind])} · {t(OUTCOME_LABEL[c.outcome])}
                </Text>
                <Text className="font-body text-sm text-muted">
                  {c.expiresOn
                    ? transition(shortDate(c.issuedOn), shortDate(c.expiresOn))
                    : shortDate(c.issuedOn)}
                  {c.injuryLabel ? ` · ${c.injuryLabel}` : ""}
                  {c.restrictions ? ` · ${c.restrictions}` : ""}
                </Text>
              </View>
            ))}
          </Card>
        </Section>
      ) : null}

      {p.injuries.length ? (
        <Section title={t("mobile.medical.injuries")}>
          <Card className="gap-4">
            {p.injuries.map((i) => (
              <InjuryRow
                key={i.id}
                injury={i}
                entries={p.injuryEntries.filter((e) => e.injuryId === i.id)}
              />
            ))}
          </Card>
        </Section>
      ) : null}
    </>
  );
}

/**
 * The duty session under the child's name (board: "U10 Boys · age 10 · Pitch 1, 16:00"): the team
 * and the start from the event read the coach already holds, the child's age between them. While
 * the event loads, or if it cannot be read, only the age shows (or nothing).
 */
function SessionLine({ eventId, age }: { eventId: Id<"event">; age?: string | undefined }) {
  const q = useEvent(eventId);
  const parts = q.data
    ? [q.data.team.name, age, q.data.event.venue, time(q.data.event.startsAt)]
    : [age];
  const line = parts.filter(Boolean).join(" · ");
  if (!line) return null;
  return (
    <Text className="font-body text-sm text-muted" numberOfLines={2}>
      {line}
    </Text>
  );
}

/**
 * One injury and its recovery timeline (row 12.5), oldest first, exactly as the server filtered
 * it for this viewer: families and coaches get restrictions and recovery updates only.
 */
function InjuryRow({
  injury,
  entries,
}: {
  injury: MedicalProfileView["injuries"][number];
  entries: MedicalProfileView["injuryEntries"];
}) {
  const { t } = useI18n();
  return (
    <View className="gap-1">
      <Text className="font-body-semibold text-base text-foreground">{injury.label}</Text>
      <Text className="font-body text-sm text-muted">
        {shortDate(injury.occurredOn)} ·{" "}
        {injury.status === "open"
          ? t("mobile.medical.injuryOpen")
          : t("mobile.medical.injuryResolved", { date: shortDate(injury.resolvedOn ?? "") })}
      </Text>
      {entries.length ? (
        <View
          accessibilityLabel={t("mobile.medical.recoveryTimeline")}
          className="ms-2 gap-1 border-s border-border ps-3"
        >
          {entries.map((e) => (
            <View key={e.id} className="gap-1">
              <Text className="font-body text-sm text-foreground">
                <Text className="text-muted">
                  {shortDate(e.enteredOn)} · {t(ENTRY_LABEL[e.kind])}
                </Text>
                {e.body ? ` — ${e.body}` : ""}
              </Text>
              {e.mediaUrl ? <InjuryMediaButton url={e.mediaUrl} /> : null}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Opens a scan / photo through the short-lived link medical signed inside this profile read
 * (ACA-3992: only the clinical reader gets one; reason-gated and audited by the server).
 */
function InjuryMediaButton({ url }: { url: string }) {
  const { t } = useI18n();
  return (
    <Button
      accessibilityLabel={t("mobile.medical.viewMedia")}
      className="self-start"
      size="sm"
      variant="ghost"
      onPress={() => void Linking.openURL(url)}
    >
      <Button.Label>{t("mobile.medical.viewMedia")}</Button.Label>
    </Button>
  );
}
