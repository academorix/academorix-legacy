import type { MedicalProfileView } from "@academorix/api";
import { useMedicalProfile, useRecordClearance } from "@academorix/api/react";
import {
  defaultExpiry,
  validateClearance,
  type ClearanceDraft,
  type ClearanceKind,
  type ClearanceOutcome,
  type Id,
} from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Lock } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { CLEARANCE_WORD, INJURY_WORD, STATUS_TONE } from "@/src/components/care/medical-labels";
import { FilterChip } from "@/src/components/coach/filter-chip";
import { toastFailure } from "@/src/components/commerce/feedback";
import { splitName } from "@/src/components/safety/labels";
import { MedicalReadReasonPrompt } from "@/src/components/safety/medical-read-reason";
import { needsReadReason, takeReadReason } from "@/src/components/safety/medical-read-reason-model";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { SearchableSelect } from "@/src/components/ui/searchable-select";
import { Card, Section } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { useStaffTaskDone } from "@/src/functions/staff-task.function";
import { useToast } from "@/src/functions/toast.function";
import { validationMessage } from "@/src/functions/validation-messages.function";
import { FormError, FormField } from "@/src/components/ui/form-field";

const KINDS: readonly [ClearanceKind, AcademorixMessageKey][] = [
  ["pre_participation", "mobile.medical.kind.preParticipation"],
  ["return_to_play", "mobile.medical.kind.returnToPlay"],
];
const OUTCOMES: readonly [ClearanceOutcome, AcademorixMessageKey][] = [
  ["cleared", "mobile.medical.outcome.cleared"],
  ["cleared_with_restrictions", "mobile.medical.outcome.clearedWithRestrictions"],
  ["not_cleared", "mobile.medical.outcome.notCleared"],
];

/** The device's local calendar day, `YYYY-MM-DD`. */
const localToday = () => new Date().toLocaleDateString("en-CA");

/*
 * Record a clearance (spec 054 Requirement 12.2, medical back office). The profile read is audited
 * (`record.viewed`) and never cached (`gcTime: 0` in `useMedicalProfile`). Only `canManageClearances`
 * from the server shows the form; anyone else sees status words, never a diagnosis. Never offline.
 */
export default function RecordClearanceScreen() {
  const { t } = useI18n();
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  // ACA-3500: the reason picked on the profile comes along inside the app (`takeReadReason`), never
  // from the URL (a link's `?reason=` is ignored); asked here only if the server wants one.
  const [reasonKind, setReasonKind] = useState(() => takeReadReason(athleteId));
  const q = useMedicalProfile(athleteId, reasonKind ? { reasonKind } : {});
  return (
    <>
      <Stack.Screen
        options={{
          title: t("mobile.staff.clearance.title"),
          presentation: "formSheet",
          sheetAllowedDetents: [0.9, 1],
          sheetGrabberVisible: true,
        }}
      />
      <Screen onRefresh={() => q.refetch()}>
        {needsReadReason(q.error) ? (
          <MedicalReadReasonPrompt onOpen={setReasonKind} onCancel={() => router.back()} />
        ) : (
          <QueryState query={q} title={t("mobile.queryState.title.clearance")}>
            {(p) => (
              <>
                <View className="flex-row items-center gap-3">
                  <Face kind="athlete" size="lg" {...splitName(p.athleteName)} seed={p.athleteId} />
                  <View className="min-w-0 flex-1 gap-2">
                    <Text
                      accessibilityRole="header"
                      className="font-heading-semibold text-xl text-foreground"
                    >
                      {p.athleteName}
                    </Text>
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
                  <ClearanceForm p={p} />
                ) : (
                  <View className="flex-row items-start gap-2 rounded-md border border-border bg-surface p-3">
                    <Icon as={Lock} size={16} color="muted" />
                    <Text className="flex-1 font-body text-sm text-foreground">
                      {t("mobile.staff.clearance.medicalOnly")}
                    </Text>
                  </View>
                )}
              </>
            )}
          </QueryState>
        )}
      </Screen>
    </>
  );
}

function ClearanceForm({ p }: { p: MedicalProfileView }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const online = useIsOnline();
  const record = useRecordClearance();
  const taskDone = useStaffTaskDone();
  const [openedAt] = useState(() => Date.now());
  const openInjuries = p.injuries.filter((i) => i.status === "open");
  const [kind, setKind] = useState<ClearanceKind>(
    openInjuries.length ? "return_to_play" : "pre_participation",
  );
  const [outcome, setOutcome] = useState<ClearanceOutcome>("cleared");
  const [restrictions, setRestrictions] = useState("");
  const [issuedOn, setIssuedOn] = useState(localToday);
  const [reference, setReference] = useState("");
  const [injuryId, setInjuryId] = useState(openInjuries[0]?.id ?? null);
  const [submitted, setSubmitted] = useState(false);

  const draft: ClearanceDraft = {
    kind,
    outcome,
    restrictions: outcome === "cleared" ? null : restrictions.trim() || null,
    issuedOn: issuedOn.trim(),
    expiresOn: defaultExpiry(kind, issuedOn.trim()),
    reference: reference.trim() || null,
    injuryId: kind === "return_to_play" ? injuryId : null,
  };
  const problem = validationMessage(t, validateClearance(draft, localToday(), openInjuries));

  const submit = async () => {
    setSubmitted(true);
    if (problem) return;
    try {
      await record.mutateAsync({ athleteId: p.athleteId, ...draft });
      taskDone("clearance_recorded", openedAt);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: t("mobile.staff.clearance.saved") });
      router.back();
    } catch (e) {
      toastFailure(toast, t("mobile.feedback.wentWrong"), e);
    }
  };

  return (
    <View className="gap-4">
      <Section title={t("mobile.staff.clearance.kind")}>
        <View className="flex-row flex-wrap gap-2">
          {KINDS.map(([k, key]) => (
            <FilterChip key={k} label={t(key)} selected={kind === k} onPress={() => setKind(k)} />
          ))}
        </View>
      </Section>
      {kind === "return_to_play" ? (
        openInjuries.length ? (
          // A searchable picker, not a wrap of chips (M4). Labels are the medical-staff wording
          // this screen already showed; only staff with canManageClearances reach the form.
          <SearchableSelect
            isRequired
            label={t("mobile.staff.clearance.injury")}
            options={openInjuries.map((i) => ({ value: i.id, label: i.label }))}
            value={injuryId}
            onChange={(id) => {
              if (id) setInjuryId(id as NonNullable<typeof injuryId>);
            }}
          />
        ) : (
          <Section title={t("mobile.staff.clearance.injury")}>
            <Text className="px-1 font-body text-sm text-muted">
              {t("mobile.staff.clearance.noOpenInjury")}
            </Text>
          </Section>
        )
      ) : null}
      <Section title={t("mobile.staff.clearance.outcome")}>
        <View className="flex-row flex-wrap gap-2">
          {OUTCOMES.map(([o, key]) => (
            <FilterChip
              key={o}
              label={t(key)}
              selected={outcome === o}
              onPress={() => setOutcome(o)}
            />
          ))}
        </View>
      </Section>
      <Card className="gap-3">
        {outcome !== "cleared" ? (
          <FormField
            label={t("mobile.staff.clearance.restrictions")}
            required={outcome === "cleared_with_restrictions"}
            value={restrictions}
            onChangeText={setRestrictions}
            placeholder={t("mobile.staff.clearance.restrictionsHint")}
            inputProps={{ maxLength: 200 }}
          />
        ) : null}
        <FormField
          label={t("mobile.staff.clearance.issuedOn")}
          required
          ltr
          value={issuedOn}
          onChangeText={setIssuedOn}
          placeholder={t("mobile.staff.clearance.datePlaceholder")}
        />
        <FormField
          label={t("mobile.staff.clearance.reference")}
          ltr
          value={reference}
          onChangeText={setReference}
        />
      </Card>
      {submitted && problem ? <FormError>{problem}</FormError> : null}
      {!online ? (
        <Text className="px-1 font-body text-sm text-muted">
          {t("mobile.staff.decide.offline")}
        </Text>
      ) : null}
      <Button
        isDisabled={!online || record.isPending}
        accessibilityLabel={t("mobile.staff.clearance.save")}
        onPress={() => void submit()}
        testID="clearance-save"
      >
        <Button.Label>{t("mobile.staff.clearance.save")}</Button.Label>
      </Button>
    </View>
  );
}
