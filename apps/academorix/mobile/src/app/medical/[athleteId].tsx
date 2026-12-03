import type { MedicalProfileView } from "@academorix/api";
import { useFileDownloadUrl, useMedicalProfile } from "@academorix/api/react";
import type { ClearanceKind, ClearanceOutcome, Id, InjuryEntryKind } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Lock, ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { Linking, Text, View } from "react-native";

import { splitName } from "@/src/components/safety/labels";
import { MedicalCardView } from "@/src/components/safety/medical-card-view";
import { medicalCardFromProfile } from "@/src/components/safety/medical-profile-model";
import {
  MedicalReadLogged,
  MedicalReadReasonPrompt,
} from "@/src/components/safety/medical-read-reason";
import {
  needsReadReason,
  readReasonParam,
} from "@/src/components/safety/medical-read-reason-model";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { CLEARANCE_WORD, INJURY_WORD, STATUS_TONE } from "@/src/components/care/medical-labels";
import { Pill } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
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
 * the picked reason; a `reason` route parameter (from a screen that already asked) is sent as is.
 */
export default function MedicalProfileScreen() {
  const { t } = useI18n();
  const { athleteId, eventId, reason } = useLocalSearchParams<{
    athleteId: Id<"athlete">;
    eventId?: Id<"event">;
    reason?: string;
  }>();
  const [reasonCode, setReasonCode] = useState(() => readReasonParam(reason));
  const q = useMedicalProfile(athleteId, {
    ...(eventId ? { eventId } : {}),
    ...(reasonCode ? { reasonCode } : {}),
  });
  return (
    <>
      <Stack.Screen options={{ title: q.data?.athleteName ?? "" }} />
      <Screen onRefresh={() => q.refetch()}>
        {needsReadReason(q.error) ? (
          <MedicalReadReasonPrompt onOpen={setReasonCode} onCancel={() => router.back()} />
        ) : (
          <QueryState query={q} title={t("mobile.queryState.title.medical")}>
            {(p) => <Profile p={p} />}
          </QueryState>
        )}
      </Screen>
    </>
  );
}

function Profile({ p }: { p: MedicalProfileView }) {
  const { t } = useI18n();
  // Stamped with the moment this view opened (the card shows its date only).
  const [readAt] = useState(() => new Date().toISOString());
  const card = medicalCardFromProfile(p, readAt);
  return (
    <>
      <View className="flex-row items-center gap-3">
        <Face kind="athlete" size="lg" {...splitName(p.athleteName)} seed={p.athleteId} />
        <View className="min-w-0 flex-1 gap-2">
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
        </View>
      </View>
      {p.canManageClearances ? (
        <Button
          variant="secondary"
          accessibilityLabel={t("mobile.staff.clearance.title")}
          onPress={() =>
            router.push(
              p.readReason
                ? `/staff/clearance/${p.athleteId}?reason=${p.readReason}`
                : `/staff/clearance/${p.athleteId}`,
            )
          }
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
        <View className="flex-row items-start gap-2 rounded-md border border-border bg-surface p-3">
          <Icon as={ShieldCheck} size={16} color="muted" />
          <Text className="flex-1 font-body text-sm text-foreground">
            {t("mobile.medical.emergencyWindow", { time: time(p.access.window.closesAt) })}
          </Text>
        </View>
      ) : null}
      {p.access.scope === "status" ? (
        <View className="flex-row items-start gap-2 rounded-md border border-border bg-surface p-3">
          <Icon as={Lock} size={16} color="muted" />
          <Text className="flex-1 font-body text-sm text-foreground">{p.access.reason}</Text>
        </View>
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
        <MedicalCardView card={card} heldBack={p.cardScope === "emergency"} updatedKnown={false} />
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
              {e.fileId ? <InjuryMediaButton fileId={e.fileId} /> : null}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Opens a scan / photo through a short-lived signed URL. Only medical staff ever receive media
 * entries (server-filtered), and the URL is signed only for `medical.profile.read`.
 */
function InjuryMediaButton({
  fileId,
}: {
  fileId: MedicalProfileView["injuryEntries"][number]["fileId"];
}) {
  const { t } = useI18n();
  const u = useFileDownloadUrl(fileId);
  if (!u.data) return null;
  const url = u.data.url;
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
