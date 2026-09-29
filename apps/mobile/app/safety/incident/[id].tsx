import type { IncidentView } from "@academorix/api";
import { useAdvanceRtp, useIncident, useSignOffIncident } from "@academorix/api/react";
import { INCIDENT_KIND_LABELS } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button, FieldError, TextArea, TextField, useToast } from "heroui-native";
import { Brain, ChevronsRight, CircleCheck, MessageCircleWarning } from "lucide-react-native";
import { useState } from "react";
import { Alert, Text, View } from "react-native";

import { Callout } from "@/components/safety/callout";
import { INCIDENT_STATUS, errorText } from "@/components/safety/labels";
import { RtpProgress } from "@/components/safety/rtp-progress";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { Eyebrow, Title } from "@/components/ui/typography";
import { dayLabel, shortDate, time } from "@/lib/format";
import { useSignedIn } from "@/lib/session";

/** One incident: what happened, first aid, outcome, return-to-play — sign-off for guardians, RTP advance for coaches. */
export default function IncidentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useIncident(id);
  return (
    <>
      <Stack.Screen options={{ title: "Incident" }} />
      <QueryState query={q}>
        {(i) => (
          <Screen onRefresh={() => q.refetch()}>
            <View className="gap-2">
              <View className="flex-row flex-wrap gap-2">
                <Pill label={INCIDENT_KIND_LABELS[i.kind]} tone="accent" />
                <Pill
                  label={INCIDENT_STATUS[i.status].label}
                  tone={INCIDENT_STATUS[i.status].tone}
                />
              </View>
              <Title>{i.athleteName}</Title>
              <Text className="font-body text-sm text-muted">
                {dayLabel(i.occurredAt)} {time(i.occurredAt)} · {i.location}
                {i.eventTitle ? ` · ${i.eventTitle}` : ""}
              </Text>
            </View>

            {i.suspectedConcussion ? (
              <Callout tone="warning" icon={Brain} title="Suspected concussion">
                No contact sport until the return-to-play protocol is complete.
              </Callout>
            ) : null}

            <Card className="gap-4">
              <Field label="What happened" value={i.description} />
              {i.bodyPart ? <Field label="Body part" value={i.bodyPart} /> : null}
              <Field label="First aid" value={i.firstAidGiven} />
              <Field label="Outcome" value={i.outcome} />
              <Text className="font-body text-xs text-muted">
                Reported by {i.reportedByName} · {shortDate(i.reportedAt)} {time(i.reportedAt)}
              </Text>
            </Card>

            {i.rtp ? (
              <Section title="Return to play">
                <RtpProgress rtp={i.rtp} />
                <AdvanceRtp incident={i} />
              </Section>
            ) : null}

            {i.signOff ? (
              <Callout
                tone={i.signOff.agreed ? "success" : "warning"}
                icon={i.signOff.agreed ? CircleCheck : MessageCircleWarning}
                title={
                  i.signOff.agreed
                    ? `Signed off by ${i.signOff.byName}`
                    : `${i.signOff.byName} queried this report`
                }
              >
                {`${shortDate(i.signOff.at)} ${time(i.signOff.at)}${i.signOff.comment ? ` · “${i.signOff.comment}”` : ""}`}
              </Callout>
            ) : null}

            {i.canSignOff ? <SignOff incident={i} /> : null}
          </Screen>
        )}
      </QueryState>
    </>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View className="gap-1">
      <Eyebrow>{label}</Eyebrow>
      <Text className="font-body text-base text-foreground">{value}</Text>
    </View>
  );
}

function SignOff({ incident: i }: { incident: IncidentView }) {
  const sign = useSignOffIncident();
  const { toast } = useToast();
  const [querying, setQuerying] = useState(false);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const first = i.athleteName.split(" ")[0];

  const submit = (agreed: boolean) => {
    setError(null);
    if (!agreed && comment.trim().length < 5) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError("Tell the academy what's not right (a few words at least)");
      return;
    }
    sign.mutate(
      { incidentId: i.id, agreed, comment: agreed ? null : comment.trim() },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({
            variant: "success",
            label: agreed ? "Report signed off" : "Sent to the academy",
            description: agreed ? undefined : "They'll follow up with you.",
          });
        },
        onError: (e) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          setError(errorText(e));
        },
      },
    );
  };

  const confirmAgree = () =>
    Alert.alert(
      "Sign off this report?",
      `You agree this is an accurate account of what happened to ${first}.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Sign off", onPress: () => submit(true) },
      ],
    );

  return (
    <Section title="Your sign-off">
      <Text className="px-1 font-body text-sm text-muted">
        Read the report and confirm it matches what {first} told you. If something's off, say what —
        the academy will follow up.
      </Text>
      {querying ? (
        <View className="gap-3">
          <TextField isRequired isInvalid={!!error}>
            <TextArea
              value={comment}
              onChangeText={setComment}
              placeholder="What's not right?"
              accessibilityLabel="What's not right?"
              numberOfLines={4}
              autoFocus
              className="font-body"
            />
            {error ? <FieldError>{error}</FieldError> : null}
          </TextField>
          <View className="flex-row gap-2">
            <Button className="flex-1" variant="secondary" onPress={() => setQuerying(false)}>
              <Button.Label className="font-body-semibold">Back</Button.Label>
            </Button>
            <Button
              className="flex-1"
              variant="danger"
              isDisabled={sign.isPending}
              onPress={() => submit(false)}
            >
              <Button.Label className="font-body-semibold">Send</Button.Label>
            </Button>
          </View>
        </View>
      ) : (
        <View className="gap-2">
          <Button
            size="lg"
            isDisabled={sign.isPending}
            onPress={confirmAgree}
            accessibilityLabel="Sign off, I agree with this report"
          >
            {sign.isPending ? (
              <ButtonSpinner />
            ) : (
              <Icon as={CircleCheck} size={18} color="accent-foreground" />
            )}
            <Button.Label className="font-body-semibold">Sign off</Button.Label>
          </Button>
          <Button variant="secondary" onPress={() => setQuerying(true)}>
            <Button.Label className="font-body-semibold">Something's not right</Button.Label>
          </Button>
          {error ? <Text className="px-1 font-body text-sm text-danger">{error}</Text> : null}
        </View>
      )}
    </Section>
  );
}

function AdvanceRtp({ incident: i }: { incident: IncidentView }) {
  const { persona } = useSignedIn();
  const advance = useAdvanceRtp();
  const { toast } = useToast();
  // Presentation only: guardians follow the protocol; staff record progress (the server re-checks).
  if (persona !== "coach" || !i.rtp || i.rtp.status.cleared) return null;
  const s = i.rtp.status;
  const go = () =>
    Alert.alert(
      "Advance to the next stage?",
      "Only if the athlete has been symptom-free at this stage.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Advance",
          onPress: () =>
            advance.mutate(
              { incidentId: i.id },
              {
                onSuccess: () => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  toast.show({ variant: "success", label: "Stage recorded" });
                },
                onError: (e) => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                  toast.show({
                    variant: "danger",
                    label: "Can't advance yet",
                    description: errorText(e),
                  });
                },
              },
            ),
        },
      ],
    );
  return (
    <Button
      variant="secondary"
      isDisabled={advance.isPending || !s.canAdvance}
      onPress={go}
      accessibilityLabel={
        s.canAdvance
          ? "Advance to the next return-to-play stage"
          : `Can't advance: ${s.blockedReason ?? ""}`
      }
    >
      <Icon as={ChevronsRight} mirror size={16} />
      <Button.Label className="font-body-semibold">Advance stage</Button.Label>
    </Button>
  );
}
