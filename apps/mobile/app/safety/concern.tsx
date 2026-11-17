import type { ConcernReceipt as ReceiptView } from "@academorix/api";
import { useFileUpload, useRaiseConcern, useSessionSafety } from "@academorix/api/react";
import {
  CONCERN_CATEGORIES,
  type ConcernCategory,
  type ConcernSeverity,
  type Id,
} from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { useLocalSearchParams } from "expo-router";
import { FieldError, Label, Radio, RadioGroup, TextArea, TextField } from "heroui-native";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { ChoiceChip } from "@/components/commerce/choice-chip";
import { ConcernReceipt } from "@/components/safety/concern-receipt";
import { StepFooter } from "@/components/safety/incident-step-footer";
import { StepHeader } from "@/components/safety/incident-step-header";
import { KnownAthlete } from "@/components/safety/known-athlete";
import { CONCERN_SEVERITIES, CONCERN_SEVERITY, errorText } from "@/components/safety/labels";
import { PhotoField } from "@/components/shared/photo-field";
import { Eyebrow, Title } from "@/components/ui/typography";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { optionsQueryState } from "@/components/ui/searchable-state";
import { discardLocal, isLocalUri } from "@/lib/media";
import { verticalScrollProps } from "@/lib/scroll";
import { uploadSourceFromUri } from "@/lib/upload-source";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";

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
  const params = useLocalSearchParams<{ eventId?: Id<"event">; athleteId?: Id<"athlete"> }>();
  const eventId = params.eventId || null;
  const session = useSessionSafety(eventId);
  const raise = useRaiseConcern();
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
    if (atStep(step)) {
      setShownStep(step);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    setShownStep(null);
    void Haptics.selectionAsync();
    setStep((step + 1) as Step);
  };
  const back = () => {
    setShownStep(null);
    setStep((step - 1) as Step);
  };

  const submit = async () => {
    setServerError(null);
    if (issue || !athleteId || !category) {
      setShownStep(issue?.step ?? 1);
      setStep(issue?.step ?? 1);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    setShownStep(3);
    try {
      let fileId = photo;
      if (isLocalUri(fileId)) {
        setUploading(true);
        try {
          fileId = (await upload.upload(await uploadSourceFromUri(fileId, "concern-photo"))).id;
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
    }
  };

  const error = shown ? (
    <TextField isInvalid>
      <FieldError testID="concern.error">{shown}</FieldError>
    </TextField>
  ) : null;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1"
    >
      <ScrollView
        {...verticalScrollProps()}
        testID="concern.root"
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        keyboardShouldPersistTaps="handled"
      >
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
                    className={`min-h-14 justify-start px-4 py-3 ${i ? "border-t border-border" : ""} ${on ? "bg-surface-secondary" : ""}`}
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
            <TextField isRequired>
              <Label>{t("mobile.safety.concern.whatSee")}</Label>
              <TextArea
                testID="concern.summary"
                value={summary}
                onChangeText={setSummary}
                placeholder={t("mobile.safety.concern.placeholder")}
                numberOfLines={5}
                accessibilityLabel={t("mobile.safety.concern.whatSee")}
                className="font-body"
              />
            </TextField>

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
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
