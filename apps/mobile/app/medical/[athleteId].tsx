import type { MedicalProfileView } from "@academorix/api";
import { useMedicalProfile } from "@academorix/api/react";
import type { ClearanceKind, ClearanceOutcome, Id, MedicalCard } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Lock, ShieldCheck } from "lucide-react-native";
import { Text, View } from "react-native";

import { MedicalCardView } from "@/components/safety/medical-card-view";
import { Icon } from "@/components/ui/icon";
import { CLEARANCE_WORD, INJURY_WORD, STATUS_TONE } from "@/components/care/medical-labels";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { shortDate, time } from "@/lib/format";
import { transition, useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";

const KIND_LABEL: Record<ClearanceKind, AcademorixMessageKey> = {
  pre_participation: "mobile.medical.kind.preParticipation",
  return_to_play: "mobile.medical.kind.returnToPlay",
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
 */
export default function MedicalProfileScreen() {
  const { athleteId, eventId } = useLocalSearchParams<{
    athleteId: Id<"athlete">;
    eventId?: Id<"event">;
  }>();
  const q = useMedicalProfile(athleteId, eventId ? { eventId } : {});
  return (
    <>
      <Stack.Screen options={{ title: q.data?.athleteName ?? "" }} />
      <Screen onRefresh={() => q.refetch()}>
        <QueryState query={q}>{(p) => <Profile p={p} />}</QueryState>
      </Screen>
    </>
  );
}

function Profile({ p }: { p: MedicalProfileView }) {
  const { t } = useI18n();
  const card: MedicalCard | null = p.profile
    ? {
        ...p.profile.card,
        athleteId: p.athleteId,
        updatedAt: new Date().toISOString(),
        updatedBy: "usr_system",
      }
    : null;
  return (
    <>
      <View className="flex-row flex-wrap gap-2">
        <Pill label={t(INJURY_WORD[p.status.status])} tone={STATUS_TONE[p.status.status]} />
        <Pill
          label={t(CLEARANCE_WORD[p.clearance].labelKey)}
          tone={CLEARANCE_WORD[p.clearance].tone}
        />
      </View>
      {p.canManageClearances ? (
        <Button
          variant="secondary"
          accessibilityLabel={t("mobile.staff.clearance.title")}
          onPress={() => router.push(`/staff/clearance/${p.athleteId}`)}
          testID="medical-record-clearance"
        >
          <Button.Label>{t("mobile.staff.clearance.title")}</Button.Label>
        </Button>
      ) : null}
      {p.status.note ? (
        <Text className="px-1 font-body text-sm text-foreground">{p.status.note}</Text>
      ) : null}

      {p.access.scope === "emergency" && p.access.window ? (
        <View className="flex-row items-start gap-2 rounded-md bg-surface-secondary p-3">
          <Icon as={ShieldCheck} size={16} color="muted" />
          <Text className="flex-1 font-body text-sm text-foreground">
            {t("mobile.medical.emergencyWindow", { time: time(p.access.window.closesAt) })}
          </Text>
        </View>
      ) : null}
      {p.access.scope === "status" ? (
        <View className="flex-row items-start gap-2 rounded-md bg-surface-secondary p-3">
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

      {card ? <MedicalCardView card={card} /> : null}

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
            <Text className="px-1 font-body text-muted">{t("mobile.medical.noneRecorded")}</Text>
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
    </>
  );
}
