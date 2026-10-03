import type { IncidentView } from "@academorix/api";
import { useAthlete, useReportIncident, useSessionSafety } from "@academorix/api/react";
import {
  INCIDENT_KIND_LABELS,
  validateIncidentDraft,
  type Id,
  type IncidentDraft,
  type IncidentKind,
} from "@academorix/domain";
import * as Haptics from "expo-haptics";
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
  useToast,
} from "heroui-native";
import { CircleCheck } from "lucide-react-native";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { FilterChip } from "@/components/coach/filter-chip";
import { errorText } from "@/components/safety/labels";
import { RtpProgress } from "@/components/safety/rtp-progress";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { Eyebrow, Title } from "@/components/ui/typography";
import { verticalScrollProps } from "@/lib/scroll";

const KINDS = Object.keys(INCIDENT_KIND_LABELS) as IncidentKind[];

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
  const params = useLocalSearchParams<{ eventId?: Id<"event">; athleteId?: Id<"athlete"> }>();
  const eventId = params.eventId || null;
  const session = useSessionSafety(eventId);
  const report = useReportIncident();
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
    ? "Choose the athlete"
    : !draft.location
      ? "Where did it happen?"
      : !draft.outcome
        ? "Record the outcome (e.g. carried on, collected early, hospital)"
        : validateIncidentDraft(draft, new Date());
  const shown = submitted ? (problem ?? serverError) : null;

  const submit = async () => {
    setSubmitted(true);
    setServerError(null);
    if (problem || !draft) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    try {
      const view = await report.mutateAsync(draft);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({
        variant: "success",
        label: "Incident reported",
        description: "Guardians are asked to sign off.",
      });
      setDone(view);
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setServerError(errorText(e));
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
          <Title>Report an incident</Title>
          <Text className="font-body text-sm text-muted">
            {session.data
              ? session.data.session.title
              : "Guardians receive this report to sign off."}
          </Text>
        </View>

        <View className="gap-2">
          <Eyebrow className="px-1">Athlete</Eyebrow>
          {eventId ? (
            <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
              {roster.map((r) => (
                <FilterChip
                  key={r.athleteId}
                  label={r.name}
                  selected={athleteId === r.athleteId}
                  onPress={() => setAthleteId(r.athleteId)}
                />
              ))}
            </View>
          ) : (
            <AthleteName athleteId={athleteId} />
          )}
        </View>

        <View className="gap-2">
          <Eyebrow className="px-1">What happened</Eyebrow>
          <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
            {KINDS.map((k) => (
              <FilterChip
                key={k}
                label={INCIDENT_KIND_LABELS[k]}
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
            <Label>Time</Label>
            <Input
              value={at}
              onChangeText={setAt}
              placeholder="HH:MM"
              keyboardType="numbers-and-punctuation"
              maxLength={5}
            />
          </TextField>
          <TextField className="flex-1" isRequired>
            <Label>Where</Label>
            <Input
              value={location}
              onChangeText={setLocation}
              placeholder="e.g. Pitch 2, near the goal"
            />
          </TextField>
        </View>

        {kind === "injury" ? (
          <TextField isRequired>
            <Label>Body part</Label>
            <Input value={bodyPart} onChangeText={setBodyPart} placeholder="e.g. Left ankle" />
          </TextField>
        ) : null}

        <TextField isRequired>
          <Label>Description</Label>
          <TextArea
            value={description}
            onChangeText={setDescription}
            placeholder="What happened, in order. Facts only."
            numberOfLines={4}
            accessibilityLabel="Description"
            className="font-body"
          />
        </TextField>

        <TextField isRequired>
          <Label>First aid given</Label>
          <Input
            value={firstAid}
            onChangeText={setFirstAid}
            placeholder='e.g. Ice pack, 10 minutes — or "none"'
          />
        </TextField>

        {kind === "injury" ? (
          <View className="flex-row items-center justify-between gap-3 rounded-md border border-border bg-surface p-3">
            <View className="flex-1">
              <Text className="font-body-semibold text-sm text-foreground">
                Suspected concussion
              </Text>
              <Text className="font-body text-xs text-muted">
                Starts the return-to-play protocol. No more play today.
              </Text>
            </View>
            <Switch
              isSelected={concussion}
              onSelectedChange={(v) => {
                void Haptics.selectionAsync();
                setConcussion(v);
              }}
              accessibilityLabel="Suspected concussion"
            />
          </View>
        ) : null}

        <TextField isRequired>
          <Label>Outcome</Label>
          <Input
            value={outcome}
            onChangeText={setOutcome}
            placeholder="e.g. Sat out, collected by mum at 17:30"
          />
          <Description>Carried on, collected early, sent to hospital…</Description>
        </TextField>

        {shown ? (
          <TextField isInvalid>
            <FieldError>{shown}</FieldError>
          </TextField>
        ) : null}

        <Button
          size="lg"
          isDisabled={report.isPending}
          onPress={() => void submit()}
          accessibilityLabel="Send incident report"
        >
          {report.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {report.isPending ? "Sending…" : "Send report"}
          </Button.Label>
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Done({ incident: i }: { incident: IncidentView }) {
  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-5 px-5 pb-10 pt-8">
      <View accessible accessibilityRole="alert" className="items-center gap-2">
        <Icon as={CircleCheck} size={48} color="success" />
        <Title className="text-center">Report sent</Title>
        <Text className="text-center font-body text-sm text-muted">
          {i.athleteName}'s guardians have been asked to read and sign it off.
        </Text>
      </View>
      {i.rtp ? (
        <View className="gap-2">
          <Text className="font-body-semibold text-base text-foreground">
            Return-to-play started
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
        <Button.Label className="font-body-semibold">Open incident</Button.Label>
      </Button>
      <Button variant="secondary" onPress={() => router.back()}>
        <Button.Label className="font-body-semibold">Done</Button.Label>
      </Button>
    </ScrollView>
  );
}

function AthleteName({ athleteId }: { athleteId: Id<"athlete"> | null }) {
  if (!athleteId)
    return (
      <Text className="px-1 font-body text-muted">
        Open this from a session to choose the athlete.
      </Text>
    );
  return <KnownAthlete athleteId={athleteId} />;
}

function KnownAthlete({ athleteId }: { athleteId: Id<"athlete"> }) {
  const q = useAthlete(athleteId);
  return (
    <Text className="px-1 font-body-semibold text-base text-foreground">
      {q.data ? `${q.data.athlete.firstName} ${q.data.athlete.lastName}` : "…"}
    </Text>
  );
}
