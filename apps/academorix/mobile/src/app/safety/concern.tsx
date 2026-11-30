import type { ConcernReceipt as ReceiptView } from "@academorix/api";
import { useFileUpload, useRaiseConcern, useSessionSafety } from "@academorix/api/react";
import {
  CONCERN_CATEGORIES,
  type ConcernCategory,
  type ConcernSeverity,
  type Id,
} from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { useLocalSearchParams } from "expo-router";
import { Radio, RadioGroup } from "heroui-native";
import { useRef, useState } from "react";
import { Text, View } from "react-native";

import { ChoiceChip } from "@/src/components/commerce/choice-chip";
import { ConcernReceipt } from "@/src/components/safety/concern-receipt";
import { StepFooter } from "@/src/components/safety/incident-step-footer";
import { StepHeader } from "@/src/components/safety/incident-step-header";
import {
  createSubmitGate,
  nextStep,
  previousStep,
  stepForSubmitIssue,
} from "@/src/components/safety/step-flow-model";
import { KnownAthlete } from "@/src/components/safety/known-athlete";
import { CONCERN_SEVERITIES, CONCERN_SEVERITY } from "@/src/components/safety/labels";
import { errorText } from "@/src/functions/error-text.function";
import { PhotoField } from "@/src/components/shared/photo-field";
import { FormScreen } from "@/src/components/ui/form-screen";
import { Eyebrow, Title } from "@/src/components/ui/typography";
import { SearchableSelect } from "@/src/components/ui/searchable-select";
import { optionsQueryState } from "@/src/components/ui/searchable-state";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { discardLocal, isLocalUri } from "@/src/functions/media.function";
import { uploadSourceFromUri } from "@/src/functions/upload-source.function";
import { useToast } from "@/src/functions/toast.function";
import { optionalUpload } from "@/src/functions/uploads-unavailable.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { FormError, FormField } from "@/src/components/ui/form-field";

const STEPS = 3;
type Step = 1 | 2 | 3;

const CATEGORIES = Object.keys(CONCERN_CATEGORIES) as ConcernCategory[];

const CATEGORY_KEYS: Record<ConcernCategory, AcademorixMessageKey> = {
  welfare: "mobile.safety.concern.category.welfare",
  behaviour: "mobile.safety.concern.category.behaviour",
  injury_pattern: "mobile.safety.concern.category.injuryPattern",
  online: "mobile.safety.concern.category.online",
  disclosure: "mobile.safety.concern.category.disclosure",
  other: "mobile.safety.concern.category.other",
};

/**
 * "I'm concerned": a safeguarding concern routed to the Designated Safeguarding Lead, in three calm
 * steps (who and what, how urgent, what you saw). The person who raises it can never read the case
 * back: they get a receipt with a reference and nothing else. A native formSheet; no motion beyond
 * the sending spinner and the success tick on the receipt.
 */
export default function ConcernSheet() {
  const { t } = useI18n();
  const { toast } = useToast();
  const params = useLocalSearchParams<{ eventId?: Id<"event">; athleteId?: Id<"athlete"> }>();
  const eventId = params.eventId || null;
  const session = useSessionSafety(eventId);
  const raise = useRaiseConcern();
  const online = useIsOnline();
  const upload = useFileUpload({ purpose: "safeguarding_evidence" });
  const [uploading, setUploading] = useState(false);
  // One optional photo as evidence: sealed to the DSL once sent (the sender can't open it again).
  const [photo, setPhoto] = useState<string | null>(null);
  const pending = raise.isPending || uploading;
  const [step, setStep] = useState<Step>(1);
  const [athleteId, setAthleteId] = useState<Id<"athlete"> | null>(params.athleteId || null);
  const [category, setCategory] = useState<ConcernCategory | null>(null);
  const [severity, setSeverity] = useState<ConcernSeverity>("medium");
  const [summary, setSummary] = useState("");
  const [shownStep, setShownStep] = useState<Step | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ReceiptView | null>(null);
  // One send at a time, from the first press until it answers (see step-flow-model.ts).
  const gate = useRef(createSubmitGate()).current;

  if (receipt) return <ConcernReceipt receipt={receipt} />;

  // The first problem and the step it belongs to.
  const issue: { step: Step; message: string } | null = !athleteId
    ? { step: 1, message: t("mobile.safety.concern.chooseChild") }
    : !category
      ? { step: 1, message: t("mobile.safety.concern.chooseCategory") }
      : summary.trim().length < 10
        ? { step: 3, message: t("mobile.safety.concern.describe") }
        : null;
  const atStep = (s: Step) => (issue && issue.step === s ? issue.message : null);
  const shown = shownStep === step ? (atStep(step) ?? (step === 3 ? serverError : null)) : null;

  const next = () => {
    // Only the step changes: what was typed stays in this screen's state.
    const moved = nextStep(step, STEPS, issue?.step ?? null);
    if (moved.blocked) {
      setShownStep(step);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    setShownStep(null);
    void Haptics.selectionAsync();
    setStep(moved.step as Step);
  };
  const back = () => {
    setShownStep(null);
    setStep(previousStep(step) as Step);
  };

  const submit = async () => {
    setServerError(null);
    if (issue || !athleteId || !category) {
      const target = stepForSubmitIssue(issue?.step) as Step;
      setShownStep(target);
      setStep(target);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    if (!gate.begin()) return;
    setShownStep(3);
    try {
      let fileId = photo;
      if (isLocalUri(fileId)) {
        setUploading(true);
        try {
          const local = fileId;
          // No scanner here (ACA-2192): the concern still goes, without the photo; say why.
          fileId =
            (
              await optionalUpload(
                async () => upload.upload(await uploadSourceFromUri(local, "concern-photo")),
                () =>
                  toast.show({
                    variant: "warning",
                    label: t("error.code.files_scanning_unavailable"),
                  }),
              )
            )?.id ?? null;
          // A retry after a failed send reuses the upload.
          discardLocal(photo);
          setPhoto(fileId);
        } finally {
          setUploading(false);
        }
      }
      const r = await raise.mutateAsync({
        athleteId,
        category,
        severity,
        summary: summary.trim(),
        ...(fileId ? { evidenceFileIds: [fileId] } : {}),
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setReceipt(r);
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setServerError(errorText(t, e));
    } finally {
      gate.end();
    }
  };

  const error = shown ? <FormError testID="concern.error">{shown}</FormError> : null;

  return (
    <FormScreen testID="concern.root">
      <View className="gap-1">
        <Title>{t("mobile.safety.concern.title")}</Title>
        <Text className="font-body text-sm text-muted">{t("mobile.safety.concern.intro")}</Text>
      </View>

      {step === 1 ? (
        <>
          <StepHeader
            testID="concern.step.1"
            step={1}
            total={STEPS}
            title={t("mobile.safety.concern.step.who")}
          />
          {eventId ? (
            // The session roster can be long: the searchable picker, not a wrap of chips (M4).
            <View testID="concern.child">
              <SearchableSelect
                isRequired
                {...optionsQueryState(session)}
                label={t("mobile.safety.concern.about")}
                options={(session.data?.roster ?? []).map((r) => ({
                  value: r.athleteId,
                  label: r.name,
                }))}
                value={athleteId}
                onChange={(id) => {
                  if (id) setAthleteId(id as Id<"athlete">);
                }}
              />
            </View>
          ) : (
            <View className="gap-2">
              <Eyebrow className="px-1">{t("mobile.safety.concern.about")}</Eyebrow>
              {athleteId ? <KnownAthlete athleteId={athleteId} /> : null}
            </View>
          )}

          <View className="gap-2">
            <Eyebrow className="px-1">{t("mobile.safety.concern.whatAbout")}</Eyebrow>
            <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
              {CATEGORIES.map((c) => (
                <ChoiceChip
                  key={c}
                  testID={`concern.category.${c}`}
                  label={t(CATEGORY_KEYS[c])}
                  selected={category === c}
                  onPress={() => setCategory(c)}
                />
              ))}
            </View>
          </View>
          {error}
          <StepFooter
            testIDPrefix="concern"
            onNext={next}
            nextLabel={t("mobile.safety.step.next")}
          />
        </>
      ) : null}

      {step === 2 ? (
        <>
          <StepHeader
            testID="concern.step.2"
            step={2}
            total={STEPS}
            title={t("mobile.safety.concern.howUrgent")}
          />
          <RadioGroup
            testID="concern.severity"
            value={severity}
            onValueChange={(v) => {
              const nextSeverity = CONCERN_SEVERITIES.find((s) => s === v);
              if (!nextSeverity) return;
              void Haptics.selectionAsync();
              setSeverity(nextSeverity);
            }}
            className="gap-0 overflow-hidden rounded-lg border border-border bg-surface"
          >
            {CONCERN_SEVERITIES.map((s, i) => {
              const on = severity === s;
              return (
                <RadioGroup.Item
                  key={s}
                  testID={`concern.severity.${s}`}
                  value={s}
                  hitSlop={0}
                  accessibilityLabel={`${t(CONCERN_SEVERITY[s].labelKey)}: ${t(CONCERN_SEVERITY[s].hintKey)}`}
                  className={`min-h-14 justify-start px-4 py-3 ${i ? "border-t border-border" : ""} ${on ? "bg-accent-soft" : ""}`}
                >
                  <Radio />
                  <View className="flex-1">
                    <Text
                      className={`font-body-semibold text-base ${s === "immediate_risk" ? "text-danger" : "text-foreground"}`}
                    >
                      {t(CONCERN_SEVERITY[s].labelKey)}
                    </Text>
                    <Text className="font-body text-xs text-muted">
                      {t(CONCERN_SEVERITY[s].hintKey)}
                    </Text>
                  </View>
                </RadioGroup.Item>
              );
            })}
          </RadioGroup>
          {severity === "immediate_risk" ? (
            <Text
              testID="concern.immediateRisk"
              accessibilityRole="alert"
              className="px-1 font-body-semibold text-sm text-danger"
            >
              {t("mobile.safety.concern.immediateRisk")}
            </Text>
          ) : null}
          <StepFooter
            testIDPrefix="concern"
            onBack={back}
            onNext={next}
            nextLabel={t("mobile.safety.step.next")}
          />
        </>
      ) : null}

      {step === 3 ? (
        <>
          <StepHeader
            testID="concern.step.3"
            step={3}
            total={STEPS}
            title={t("mobile.safety.concern.whatSee")}
          />
          <FormField
            label={t("mobile.safety.concern.whatSee")}
            required
            multiline
            rows={5}
            testID="concern.summary"
            value={summary}
            onChangeText={setSummary}
            placeholder={t("mobile.safety.concern.placeholder")}
            accessibilityLabel={t("mobile.safety.concern.whatSee")}
            inputClassName="font-body"
          />

          <View testID="concern.photo">
            <PhotoField
              purpose="document"
              label={t("mobile.safety.concern.photo")}
              value={photo}
              onChange={setPhoto}
              hint={t("mobile.safety.concern.photoHint")}
            />
          </View>
          {error}
          {!online ? (
            <Text testID="concern.offline" className="px-1 font-body text-sm text-muted">
              {t("mobile.offline.protectiveTry")}
            </Text>
          ) : null}
          <StepFooter
            testIDPrefix="concern"
            onBack={back}
            onNext={() => void submit()}
            nextLabel={pending ? t("common.sending") : t("mobile.safety.concern.send")}
            nextA11yLabel={t("mobile.safety.concern.sendA11y")}
            pending={pending}
          />
        </>
      ) : null}
    </FormScreen>
  );
}
