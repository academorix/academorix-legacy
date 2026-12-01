import type { IncidentView } from "@academorix/api";
import { useFileUpload, useReportIncident, useSessionSafety } from "@academorix/api/react";
import type { Id, IncidentKind } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { useOfferedIncidentKinds } from "@/src/functions/use-offered-incident-kinds";
import { ChoiceChip } from "@/src/components/commerce/choice-chip";
import { useNow } from "@/src/components/coach/use-now";
import {
  buildIncidentDraft,
  firstIncidentIssue,
  hhmm,
  type IncidentIssue,
} from "@/src/components/safety/incident-report-model";
import { KnownAthlete } from "@/src/components/safety/known-athlete";
import { errorText } from "@/src/functions/error-text.function";
import { PhotoField } from "@/src/components/shared/photo-field";
import { IncidentReview } from "@/src/components/safety/incident-review";
import { IncidentSent } from "@/src/components/safety/incident-sent";
import { StepFooter } from "@/src/components/safety/incident-step-footer";
import { StepHeader } from "@/src/components/safety/incident-step-header";
import {
  createSubmitGate,
  nextStep,
  previousStep,
  stepForSubmitIssue,
} from "@/src/components/safety/step-flow-model";
import { FormScreen } from "@/src/components/ui/form-screen";
import { Eyebrow, Title } from "@/src/components/ui/typography";
import { SearchableSelect } from "@/src/components/ui/searchable-select";
import { optionsQueryState } from "@/src/components/ui/searchable-state";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { attemptKey, type AttemptKey } from "@/src/functions/idempotency.function";
import { useStaffTaskDone } from "@/src/functions/staff-task.function";
import { discardLocal, isLocalUri } from "@/src/functions/media.function";
import { uploadSourceFromUri } from "@/src/functions/upload-source.function";
import { optionalUpload } from "@/src/functions/uploads-unavailable.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { validationMessage } from "@/src/functions/validation-messages.function";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { FormError, FormField } from "@/src/components/ui/form-field";

const KIND_KEY: Record<IncidentKind, AcademorixMessageKey> = {
  injury: "mobile.safety.kind.incident.injury",
  illness: "mobile.safety.kind.incident.illness",
  behaviour: "mobile.safety.kind.incident.behaviour",
  near_miss: "mobile.safety.kind.incident.nearMiss",
  other: "mobile.safety.kind.incident.other",
};

const STEPS = 4;
type Step = 1 | 2 | 3 | 4;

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
  // ACA-2708: the kinds the academy has not switched off (injury, illness, other always).
  const kinds = useOfferedIncidentKinds();
  const taskDone = useStaffTaskDone();
  const [openedAt] = useState(() => Date.now());
  const online = useIsOnline();
  const upload = useFileUpload({ purpose: "incident_attachment" });
  const [uploading, setUploading] = useState(false);
  // One photo per report from the phone (the server takes up to 5): local until sent.
  const [photo, setPhoto] = useState<string | null>(null);
  const pending = report.isPending || uploading;
  const { toast } = useToast();

  const [step, setStep] = useState<Step>(1);
  const [athleteId, setAthleteId] = useState<Id<"athlete"> | null>(params.athleteId || null);
  const [kind, setKind] = useState<IncidentKind>("injury");
  const [at, setAt] = useState(() => hhmm(new Date()));
  const [location, setLocation] = useState(session.data?.session.venue ?? "");
  const [bodyPart, setBodyPart] = useState("");
  const [description, setDescription] = useState("");
  const [firstAid, setFirstAid] = useState("");
  const [concussion, setConcussion] = useState(false);
  const [outcome, setOutcome] = useState("");
  const [shownStep, setShownStep] = useState<Step | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [done, setDone] = useState<IncidentView | null>(null);
  // One send at a time, from the first press until it answers (see step-flow-model.ts).
  const gate = useRef(createSubmitGate()).current;
  // A retry of the same report after a lost answer carries the same key, so the server files it once;
  // an edited report is a new report with a new key.
  const sendKey = useRef<AttemptKey | null>(null);

  // The clock the draft is checked against ("not in the future"): kept fresh while the sheet is
  // open, and read again at the moment of Next / Send, so a time typed this minute is never
  // judged by an older one.
  const now = useNow(15_000);

  if (done) return <IncidentSent incident={done} />;

  const roster = session.data?.roster.filter((r) => !r.declined) ?? [];
  const evaluate = (clock: Date) => {
    const built = buildIncidentDraft(
      {
        athleteId,
        eventId,
        kind,
        at,
        location,
        venue: session.data?.session.venue,
        // What is sent about a child is what the coach saw (X6): the body part and the concussion flag
        // belong to an injury only, so another kind never sends them, whatever was typed before.
        bodyPart: kind === "injury" ? bodyPart : "",
        description,
        firstAid,
        concussion: kind === "injury" && concussion,
        outcome,
      },
      clock,
    );
    return { draft: built, issue: issueMessage(firstIncidentIssue(built, clock)) };
  };
  // The first problem and the step it belongs to, as a message.
  const issueMessage = (
    found: IncidentIssue | null,
  ): { step: 1 | 2 | 3; message: string } | null => {
    if (!found) return null;
    switch (found.reason) {
      case "chooseAthlete":
        return { step: 1, message: t("mobile.safety.report.chooseAthlete") };
      case "where":
        return { step: 2, message: t("mobile.safety.report.whereHappened") };
      case "sentence":
        return {
          step: found.step,
          message: validationMessage(t, found.sentence) ?? t("mobile.validation.generic"),
        };
      case "outcome":
        return { step: 3, message: t("mobile.safety.report.outcomeNeeded") };
    }
  };
  const { issue } = evaluate(now);
  const atStep = (s: Step, found = issue) => (found && found.step === s ? found.message : null);
  const shown = shownStep === step ? (atStep(step) ?? (step === 4 ? serverError : null)) : null;

  const next = () => {
    // Only the step changes: what was typed stays in this screen's state.
    const moved = nextStep(step, 4, evaluate(new Date()).issue?.step ?? null);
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
    const { draft, issue: found } = evaluate(new Date());
    if (found || !draft) {
      // Take the coach to the step the problem belongs to.
      const target = stepForSubmitIssue(found?.step) as Step;
      setShownStep(target);
      setStep(target);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    if (!gate.begin()) return;
    setShownStep(4);
    try {
      let fileId = photo;
      if (isLocalUri(fileId)) {
        setUploading(true);
        try {
          const local = fileId;
          // No scanner here (ACA-2192): the report still goes, without the photo; say why.
          fileId =
            (
              await optionalUpload(
                async () => upload.upload(await uploadSourceFromUri(local, "incident-photo")),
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
      const body = { ...draft, ...(fileId ? { attachmentFileIds: [fileId] } : {}) };
      const sig = JSON.stringify(body);
      sendKey.current = attemptKey(sendKey.current, sig);
      const view = await report.mutateAsync({ ...body, idempotencyKey: sendKey.current.key });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({
        variant: "success",
        label: t("mobile.safety.report.toastTitle"),
        description: t("mobile.safety.report.toastBody"),
      });
      taskDone("incident_reported", openedAt);
      setDone(view);
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setServerError(errorText(t, e));
    } finally {
      gate.end();
    }
  };

  const error = shown ? <FormError testID="incidentReport.error">{shown}</FormError> : null;

  const athleteName = roster.find((r) => r.athleteId === athleteId)?.name;

  return (
    <FormScreen testID="incidentReport.root">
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
              {kinds.map((k) => (
                <ChoiceChip
                  key={k}
                  testID={`incidentReport.kind.${k}`}
                  label={t(KIND_KEY[k])}
                  selected={kind === k}
                  onPress={() => {
                    setKind(k);
                    // Injury-only answers are cleared when the kind changes away from an injury (X6).
                    if (k !== "injury") {
                      setConcussion(false);
                      setBodyPart("");
                    }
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
            <FormField
              label={t("mobile.safety.report.time")}
              className="w-28"
              required
              testID="incidentReport.time"
              value={at}
              onChangeText={setAt}
              placeholder={t("mobile.safety.report.timePlaceholder")}
              inputProps={{ keyboardType: "numbers-and-punctuation", maxLength: 5 }}
            />
            <FormField
              label={t("mobile.safety.report.where")}
              className="flex-1"
              required
              testID="incidentReport.where"
              value={location}
              onChangeText={setLocation}
              placeholder={t("mobile.safety.report.wherePlaceholder")}
            />
          </View>

          {kind === "injury" ? (
            <FormField
              label={t("mobile.safety.report.bodyPart")}
              required
              testID="incidentReport.bodyPart"
              value={bodyPart}
              onChangeText={setBodyPart}
              placeholder={t("mobile.safety.report.bodyPartPlaceholder")}
            />
          ) : null}

          {kind === "injury" ? (
            <SwitchRow
              variant="plain"
              className="rounded-md border border-border bg-surface p-3"
              titleClassName="font-body-semibold text-sm text-foreground"
              title={t("mobile.safety.report.concussion")}
              description={t("mobile.safety.report.concussionHint")}
              switchTestID="incidentReport.concussion"
              selected={concussion}
              onSelectedChange={(v) => {
                void Haptics.selectionAsync();
                setConcussion(v);
              }}
              accessibilityLabel={t("mobile.safety.report.concussion")}
            />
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
          <FormField
            label={t("mobile.safety.report.description")}
            required
            multiline
            rows={4}
            testID="incidentReport.description"
            value={description}
            onChangeText={setDescription}
            placeholder={t("mobile.safety.report.descriptionPlaceholder")}
            accessibilityLabel={t("mobile.safety.report.description")}
            inputClassName="font-body"
          />

          <FormField
            label={t("mobile.safety.report.firstAid")}
            required
            testID="incidentReport.firstAid"
            value={firstAid}
            onChangeText={setFirstAid}
            placeholder={t("mobile.safety.report.firstAidPlaceholder")}
          />

          <FormField
            label={t("mobile.safety.report.outcome")}
            required
            description={t("mobile.safety.report.outcomeHint")}
            testID="incidentReport.outcome"
            value={outcome}
            onChangeText={setOutcome}
            placeholder={t("mobile.safety.report.outcomePlaceholder")}
          />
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
          {!online ? (
            <Text testID="incidentReport.offline" className="px-1 font-body text-sm text-muted">
              {t("mobile.offline.protectiveTry")}
            </Text>
          ) : null}
          <StepFooter
            testIDPrefix="incidentReport"
            onBack={back}
            onNext={() => void submit()}
            nextLabel={pending ? t("mobile.safety.report.sending") : t("mobile.safety.report.send")}
            nextA11yLabel={t("mobile.safety.report.sendA11y")}
            pending={pending}
          />
        </>
      ) : null}
    </FormScreen>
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
