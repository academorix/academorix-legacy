import type { IncidentView } from "@academorix/api";
import {
  useFileUpload,
  useReportIncident,
  useSafetyAthleteName,
  useSessionSafety,
} from "@academorix/api/react";
import {
  INCIDENT_KIND_LABELS,
  validateIncidentDraft,
  type Id,
  type IncidentDraft,
  type IncidentKind,
} from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router, useLocalSearchParams } from "expo-router";
import {
  Button,
  Description,
  FieldError,
  Input,
  Label,
  Switch,
  TextArea,
  TextField,
} from "heroui-native";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { Illustration } from "@/components/brand/illustration";
import { FilterChip } from "@/components/coach/filter-chip";
import { errorText } from "@/components/safety/labels";
import { PhotoField } from "@/components/shared/photo-field";
import { RtpProgress } from "@/components/safety/rtp-progress";
import { ButtonSpinner } from "@/components/ui/button-spinner";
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

/** Coach incident report. A native formSheet; validated with `validateIncidentDraft` before sending. */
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

  const [athleteId, setAthleteId] = useState<Id<"athlete"> | null>(params.athleteId || null);
  const [kind, setKind] = useState<IncidentKind>("injury");
  const [at, setAt] = useState(hhmm(new Date()));
  const [location, setLocation] = useState(session.data?.session.venue ?? "");
  const [bodyPart, setBodyPart] = useState("");
  const [description, setDescription] = useState("");
  const [firstAid, setFirstAid] = useState("");
  const [concussion, setConcussion] = useState(false);
  const [outcome, setOutcome] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [done, setDone] = useState<IncidentView | null>(null);

  if (done) return <Done incident={done} />;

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
  const problem = !draft
    ? t("mobile.safety.report.chooseAthlete")
    : !draft.location
      ? t("mobile.safety.report.whereHappened")
      : !draft.outcome
        ? t("mobile.safety.report.outcomeNeeded")
        : validationMessage(t, validateIncidentDraft(draft, new Date()));
  const shown = submitted ? (problem ?? serverError) : null;

  const submit = async () => {
    setSubmitted(true);
    setServerError(null);
    if (problem || !draft) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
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

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1"
    >
      <ScrollView
        {...verticalScrollProps()}
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        keyboardShouldPersistTaps="handled"
      >
        <View className="gap-1">
          <Title>{t("mobile.safety.report.title")}</Title>
          <Text className="font-body text-sm text-muted">
            {session.data ? session.data.session.title : t("mobile.safety.report.subtitle")}
          </Text>
        </View>

        {eventId ? (
          // The session roster can be long: the searchable picker, not a wrap of chips (M4).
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
              <FilterChip
                key={k}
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

        <View className="flex-row gap-3">
          <TextField className="w-28" isRequired>
            <Label>{t("mobile.safety.report.time")}</Label>
            <Input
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
              value={bodyPart}
              onChangeText={setBodyPart}
              placeholder={t("mobile.safety.report.bodyPartPlaceholder")}
            />
          </TextField>
        ) : null}

        <TextField isRequired>
          <Label>{t("mobile.safety.report.description")}</Label>
          <TextArea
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
            value={firstAid}
            onChangeText={setFirstAid}
            placeholder={t("mobile.safety.report.firstAidPlaceholder")}
          />
        </TextField>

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
              isSelected={concussion}
              onSelectedChange={(v) => {
                void Haptics.selectionAsync();
                setConcussion(v);
              }}
              accessibilityLabel={t("mobile.safety.report.concussion")}
            />
          </View>
        ) : null}

        <TextField isRequired>
          <Label>{t("mobile.safety.report.outcome")}</Label>
          <Input
            value={outcome}
            onChangeText={setOutcome}
            placeholder={t("mobile.safety.report.outcomePlaceholder")}
          />
          <Description>{t("mobile.safety.report.outcomeHint")}</Description>
        </TextField>

        <PhotoField
          purpose="document"
          label={t("mobile.safety.report.photo")}
          value={photo}
          onChange={setPhoto}
          hint={t("mobile.safety.report.photoHint")}
        />

        {shown ? (
          <TextField isInvalid>
            <FieldError>{shown}</FieldError>
          </TextField>
        ) : null}

        <Button
          size="lg"
          isDisabled={pending}
          onPress={() => void submit()}
          accessibilityLabel={t("mobile.safety.report.sendA11y")}
        >
          {pending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {pending ? t("mobile.safety.report.sending") : t("mobile.safety.report.send")}
          </Button.Label>
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Done({ incident: i }: { incident: IncidentView }) {
  const { t } = useI18n();
  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-5 px-5 pb-10 pt-8">
      <View accessible accessibilityRole="alert" className="items-center gap-2">
        <Illustration name="attendance" width={160} />
        <Title className="text-center">{t("mobile.safety.report.sentTitle")}</Title>
        <Text className="text-center font-body text-sm text-muted">
          {t("mobile.safety.report.sentBody", { name: i.athleteName })}
        </Text>
      </View>
      {i.rtp ? (
        <View className="gap-2">
          <Text className="font-body-semibold text-base text-foreground">
            {t("mobile.safety.report.rtpStarted")}
          </Text>
          <RtpProgress rtp={i.rtp} />
        </View>
      ) : null}
      <Button
        size="lg"
        onPress={() => {
          router.back();
          router.push({ pathname: "/safety/incident/[id]", params: { id: i.id } });
        }}
      >
        <Button.Label className="font-body-semibold">{t("mobile.safety.report.open")}</Button.Label>
      </Button>
      <Button variant="secondary" onPress={() => router.back()}>
        <Button.Label className="font-body-semibold">{t("mobile.safety.done")}</Button.Label>
      </Button>
    </ScrollView>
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

/**
 * The child this report is about, when the screen was opened for one child (not from a session):
 * the safety read (first name, last initial), which works while the academy is suspended.
 */
function KnownAthlete({ athleteId }: { athleteId: Id<"athlete"> }) {
  const q = useSafetyAthleteName(athleteId);
  return (
    <Text className="px-1 font-body-semibold text-base text-foreground">
      {q.data ? `${q.data.firstName} ${q.data.lastInitial}${q.data.lastInitial ? "." : ""}` : "…"}
    </Text>
  );
}
