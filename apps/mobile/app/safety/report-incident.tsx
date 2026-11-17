import type { IncidentView } from "@academorix/api";
import { useFileUpload, useReportIncident, useSessionSafety } from "@academorix/api/react";
import {
  INCIDENT_KIND_LABELS,
  validateIncidentDraft,
  type Id,
  type IncidentDraft,
  type IncidentKind,
} from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { useLocalSearchParams } from "expo-router";
import { Description, FieldError, Input, Label, Switch, TextArea, TextField } from "heroui-native";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { ChoiceChip } from "@/components/commerce/choice-chip";
import { KnownAthlete } from "@/components/safety/known-athlete";
import { errorText } from "@/components/safety/labels";
import { PhotoField } from "@/components/shared/photo-field";
import { IncidentReview } from "@/components/safety/incident-review";
import { IncidentSent } from "@/components/safety/incident-sent";
import { StepFooter } from "@/components/safety/incident-step-footer";
import { StepHeader } from "@/components/safety/incident-step-header";
import { Eyebrow, Title } from "@/components/ui/typography";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { optionsQueryState } from "@/components/ui/searchable-state";
import { discardLocal, isLocalUri } from "@/lib/media";
import { verticalScrollProps } from "@/lib/scroll";
import { uploadSourceFromUri } from "@/lib/upload-source";
import { useI18n } from "@/lib/i18n";
import { validationMessage } from "@/lib/validation-messages";
import type { AcademorixMessageKey } from "@/lib/message";

const KINDS = Object.keys(INCIDENT_KIND_LABELS) as IncidentKind[];
const KIND_KEY: Record<IncidentKind, AcademorixMessageKey> = {
  injury: "mobile.safety.kind.incident.injury",
  illness: "mobile.safety.kind.incident.illness",
  behaviour: "mobile.safety.kind.incident.behaviour",
  near_miss: "mobile.safety.kind.incident.nearMiss",
  other: "mobile.safety.kind.incident.other",
};

const STEPS = 4;
type Step = 1 | 2 | 3 | 4;

const hhmm = (d: Date) =>
  `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** "HH:MM" today → ISO, or null when it doesn't parse. */
function todayAt(v: string): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  const d = new Date();
  d.setHours(h, min, 0, 0);
  return d.toISOString();
}

/**
 * Coach incident report, in four calm steps (who and what, when and where, what happened, check and
 * send). A native formSheet; validated with `validateIncidentDraft` before sending, and a problem
 * found at the end takes the coach back to the step it belongs to. No motion beyond the sending
 * spinner and the success tick.
 */
export default function ReportIncidentSheet() {
  const { t } = useI18n();
  const params = useLocalSearchParams<{ eventId?: Id<"event">; athleteId?: Id<"athlete"> }>();
  const eventId = params.eventId || null;
  const session = useSessionSafety(eventId);
  const report = useReportIncident();
  const upload = useFileUpload({ purpose: "incident_attachment" });
  const [uploading, setUploading] = useState(false);
  // One photo per report from the phone (the server takes up to 5): local until sent.
  const [photo, setPhoto] = useState<string | null>(null);
  const pending = report.isPending || uploading;
  const { toast } = useToast();

  const [step, setStep] = useState<Step>(1);
  const [athleteId, setAthleteId] = useState<Id<"athlete"> | null>(params.athleteId || null);
  const [kind, setKind] = useState<IncidentKind>("injury");
  const [at, setAt] = useState(hhmm(new Date()));
  const [location, setLocation] = useState(session.data?.session.venue ?? "");
  const [bodyPart, setBodyPart] = useState("");
  const [description, setDescription] = useState("");
  const [firstAid, setFirstAid] = useState("");
  const [concussion, setConcussion] = useState(false);
  const [outcome, setOutcome] = useState("");
  const [shownStep, setShownStep] = useState<Step | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [done, setDone] = useState<IncidentView | null>(null);

  if (done) return <IncidentSent incident={done} />;

  const roster = session.data?.roster.filter((r) => !r.declined) ?? [];
  const occurredAt = todayAt(at);
  const draft: IncidentDraft | null = athleteId
    ? {
        athleteId,
        eventId,
        kind,
        occurredAt: occurredAt ?? "invalid",
        location: location.trim() || session.data?.session.venue || "",
        bodyPart: bodyPart.trim() || null,
        description: description.trim(),
        firstAidGiven: firstAid.trim(),
        suspectedConcussion: concussion,
        outcome: outcome.trim(),
      }
    : null;

  // The first problem and the step it belongs to (the domain's sentences name their own field).
  const issue = ((): { step: 1 | 2 | 3; message: string } | null => {
    if (!draft) return { step: 1, message: t("mobile.safety.report.chooseAthlete") };
    if (!draft.location) return { step: 2, message: t("mobile.safety.report.whereHappened") };
    const sentence = validateIncidentDraft(draft, new Date());
    if (sentence) {
      const onStep3 =
        sentence.startsWith("Describe") || sentence.startsWith("Record the first aid");
      return {
        step: onStep3 ? 3 : 2,
        message: validationMessage(t, sentence) ?? t("mobile.validation.generic"),
      };
    }
    if (!draft.outcome) return { step: 3, message: t("mobile.safety.report.outcomeNeeded") };
    return null;
  })();
  const atStep = (s: Step) => (issue && issue.step === s ? issue.message : null);
  const shown = shownStep === step ? (atStep(step) ?? (step === 4 ? serverError : null)) : null;

  const next = () => {
    const blocked = atStep(step);
    if (blocked) {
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
    if (issue || !draft) {
      // Take the coach to the step the problem belongs to.
      setShownStep(issue?.step ?? 1);
      setStep(issue?.step ?? 1);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    setShownStep(4);
    try {
      let fileId = photo;
      if (isLocalUri(fileId)) {
        setUploading(true);
        try {
          fileId = (await upload.upload(await uploadSourceFromUri(fileId, "incident-photo"))).id;
          // A retry after a failed send reuses the upload.
          discardLocal(photo);
          setPhoto(fileId);
        } finally {
          setUploading(false);
        }
      }
      const view = await report.mutateAsync({
        ...draft,
        ...(fileId ? { attachmentFileIds: [fileId] } : {}),
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({
        variant: "success",
        label: t("mobile.safety.report.toastTitle"),
        description: t("mobile.safety.report.toastBody"),
      });
      setDone(view);
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setServerError(errorText(t, e));
    }
  };

  const error = shown ? (
    <TextField isInvalid>
      <FieldError testID="incidentReport.error">{shown}</FieldError>
    </TextField>
  ) : null;

  const athleteName = roster.find((r) => r.athleteId === athleteId)?.name;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1"
    >
      <ScrollView
        {...verticalScrollProps()}
        testID="incidentReport.root"
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        keyboardShouldPersistTaps="handled"
      >
        <View className="gap-1">
          <Title>{t("mobile.safety.report.title")}</Title>
          {session.data ? (
            <Text className="font-body text-sm text-muted">{session.data.session.title}</Text>
          ) : null}
        </View>

        {step === 1 ? (
          <>
            <StepHeader
              testID="incidentReport.step.1"
              step={1}
              total={STEPS}
              title={t("mobile.safety.report.step.who")}
            />
            {eventId ? (
              // The session roster can be long: the searchable picker, not a wrap of chips (M4).
              <View testID="incidentReport.athlete">
                <SearchableSelect
                  isRequired
                  {...optionsQueryState(session)}
                  label={t("mobile.safety.athlete")}
                  options={roster.map((r) => ({ value: r.athleteId, label: r.name }))}
                  value={athleteId}
                  onChange={(id) => {
                    if (id) setAthleteId(id as Id<"athlete">);
                  }}
                />
              </View>
            ) : (
              <View className="gap-2">
                <Eyebrow className="px-1">{t("mobile.safety.athlete")}</Eyebrow>
                <AthleteName athleteId={athleteId} />
              </View>
            )}

            <View className="gap-2">
              <Eyebrow className="px-1">{t("mobile.safety.report.whatHappened")}</Eyebrow>
              <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
                {KINDS.map((k) => (
                  <ChoiceChip
                    key={k}
                    testID={`incidentReport.kind.${k}`}
                    label={t(KIND_KEY[k])}
                    selected={kind === k}
                    onPress={() => {
                      setKind(k);
                      if (k !== "injury") setConcussion(false);
                    }}
                  />
                ))}
              </View>
            </View>
            {error}
            <StepFooter
              testIDPrefix="incidentReport"
              onNext={next}
              nextLabel={t("mobile.safety.step.next")}
            />
          </>
        ) : null}

        {step === 2 ? (
          <>
            <StepHeader
              testID="incidentReport.step.2"
              step={2}
              total={STEPS}
              title={t("mobile.safety.report.step.when")}
            />
            <View className="flex-row gap-3">
              <TextField className="w-28" isRequired>
                <Label>{t("mobile.safety.report.time")}</Label>
                <Input
                  testID="incidentReport.time"
                  value={at}
                  onChangeText={setAt}
                  placeholder={t("mobile.safety.report.timePlaceholder")}
                  keyboardType="numbers-and-punctuation"
                  maxLength={5}
                />
              </TextField>
              <TextField className="flex-1" isRequired>
                <Label>{t("mobile.safety.report.where")}</Label>
                <Input
                  testID="incidentReport.where"
                  value={location}
                  onChangeText={setLocation}
                  placeholder={t("mobile.safety.report.wherePlaceholder")}
                />
              </TextField>
            </View>

            {kind === "injury" ? (
              <TextField isRequired>
                <Label>{t("mobile.safety.report.bodyPart")}</Label>
                <Input
                  testID="incidentReport.bodyPart"
                  value={bodyPart}
                  onChangeText={setBodyPart}
                  placeholder={t("mobile.safety.report.bodyPartPlaceholder")}
                />
              </TextField>
            ) : null}

            {kind === "injury" ? (
              <View className="flex-row items-center justify-between gap-3 rounded-md border border-border bg-surface p-3">
                <View className="flex-1">
                  <Text className="font-body-semibold text-sm text-foreground">
                    {t("mobile.safety.report.concussion")}
                  </Text>
                  <Text className="font-body text-xs text-muted">
                    {t("mobile.safety.report.concussionHint")}
                  </Text>
                </View>
                <Switch
                  testID="incidentReport.concussion"
                  isSelected={concussion}
                  onSelectedChange={(v) => {
                    void Haptics.selectionAsync();
                    setConcussion(v);
                  }}
                  accessibilityLabel={t("mobile.safety.report.concussion")}
                />
              </View>
            ) : null}
            {error}
            <StepFooter
              testIDPrefix="incidentReport"
              onBack={back}
              onNext={next}
              nextLabel={t("mobile.safety.step.next")}
            />
          </>
        ) : null}

        {step === 3 ? (
          <>
            <StepHeader
              testID="incidentReport.step.3"
              step={3}
              total={STEPS}
              title={t("mobile.safety.report.step.what")}
            />
            <TextField isRequired>
              <Label>{t("mobile.safety.report.description")}</Label>
              <TextArea
                testID="incidentReport.description"
                value={description}
                onChangeText={setDescription}
                placeholder={t("mobile.safety.report.descriptionPlaceholder")}
                numberOfLines={4}
                accessibilityLabel={t("mobile.safety.report.description")}
                className="font-body"
              />
            </TextField>

            <TextField isRequired>
              <Label>{t("mobile.safety.report.firstAid")}</Label>
              <Input
                testID="incidentReport.firstAid"
                value={firstAid}
                onChangeText={setFirstAid}
                placeholder={t("mobile.safety.report.firstAidPlaceholder")}
              />
            </TextField>

            <TextField isRequired>
              <Label>{t("mobile.safety.report.outcome")}</Label>
              <Input
                testID="incidentReport.outcome"
                value={outcome}
                onChangeText={setOutcome}
                placeholder={t("mobile.safety.report.outcomePlaceholder")}
              />
              <Description>{t("mobile.safety.report.outcomeHint")}</Description>
            </TextField>
            {error}
            <StepFooter
              testIDPrefix="incidentReport"
              onBack={back}
              onNext={next}
              nextLabel={t("mobile.safety.step.next")}
            />
          </>
        ) : null}

        {step === 4 ? (
          <>
            <StepHeader
              testID="incidentReport.step.4"
              step={4}
              total={STEPS}
              title={t("mobile.safety.report.step.send")}
              hint={t("mobile.safety.report.subtitle")}
            />
            <View testID="incidentReport.photo">
              <PhotoField
                purpose="document"
                label={t("mobile.safety.report.photo")}
                value={photo}
                onChange={setPhoto}
                hint={t("mobile.safety.report.photoHint")}
              />
            </View>
            <IncidentReview
              testID="incidentReport.review"
              rows={[
                {
                  key: "athlete",
                  label: t("mobile.safety.athlete"),
                  value: athleteName ?? (athleteId ? <KnownAthlete athleteId={athleteId} /> : "-"),
                },
                {
                  key: "kind",
                  label: t("mobile.safety.report.whatHappened"),
                  value: t(KIND_KEY[kind]),
                },
                {
                  key: "when",
                  label: t("mobile.safety.report.time"),
                  value: `${at} · ${location.trim() || session.data?.session.venue || ""}`,
                },
                ...(kind === "injury" && bodyPart.trim()
                  ? [
                      {
                        key: "body",
                        label: t("mobile.safety.report.bodyPart"),
                        value: bodyPart.trim(),
                      },
                    ]
                  : []),
                ...(concussion
                  ? [
                      {
                        key: "concussion",
                        label: t("mobile.safety.report.concussion"),
                        value: t("mobile.safety.report.concussionHint"),
                      },
                    ]
                  : []),
                {
                  key: "description",
                  label: t("mobile.safety.report.description"),
                  value: description.trim(),
                },
                {
                  key: "firstAid",
                  label: t("mobile.safety.report.firstAid"),
                  value: firstAid.trim(),
                },
                { key: "outcome", label: t("mobile.safety.report.outcome"), value: outcome.trim() },
              ]}
            />
            {error}
            <StepFooter
              testIDPrefix="incidentReport"
              onBack={back}
              onNext={() => void submit()}
              nextLabel={
                pending ? t("mobile.safety.report.sending") : t("mobile.safety.report.send")
              }
              nextA11yLabel={t("mobile.safety.report.sendA11y")}
              pending={pending}
            />
          </>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function AthleteName({ athleteId }: { athleteId: Id<"athlete"> | null }) {
  const { t } = useI18n();
  if (!athleteId)
    return (
      <Text className="px-1 font-body text-muted">{t("mobile.safety.report.openFromSession")}</Text>
    );
  return <KnownAthlete athleteId={athleteId} />;
}
