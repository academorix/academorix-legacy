import type { IncidentView } from "@academorix/api";
import { useAdvanceRtp, useIncident, useSignOffIncident } from "@academorix/api/react";
import * as Haptics from "@/lib/haptics";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button, FieldError, TextArea, TextField } from "heroui-native";
import { Brain, ChevronsRight, CircleCheck, MessageCircleWarning } from "lucide-react-native";
import { useState } from "react";
import { Alert, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { Callout } from "@/components/safety/callout";
import { INCIDENT_KIND_KEYS } from "@/components/safety/domain-labels";
import { IncidentPhotos } from "@/components/safety/incident-photos";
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
import { useI18n } from "@/lib/i18n";

/** One incident: what happened, first aid, outcome, return-to-play — sign-off for guardians, RTP advance for coaches. */
export default function IncidentScreen() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useIncident(id);
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.safety.incident.title") }} />
      <QueryState query={q}>
        {(i) => (
          <Screen onRefresh={() => q.refetch()}>
            <View className="gap-2">
              <View className="flex-row flex-wrap gap-2">
                <Pill label={t(INCIDENT_KIND_KEYS[i.kind])} tone="accent" />
                <Pill
                  label={t(INCIDENT_STATUS[i.status].labelKey)}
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
              <Callout
                tone="warning"
                icon={Brain}
                title={t("mobile.safety.incident.concussionTitle")}
              >
                {t("mobile.safety.incident.concussionBody")}
              </Callout>
            ) : null}

            <Card className="gap-4">
              <Field label={t("mobile.safety.incident.whatHappened")} value={i.description} />
              {i.bodyPart ? (
                <Field label={t("mobile.safety.incident.bodyPart")} value={i.bodyPart} />
              ) : null}
              <Field label={t("mobile.safety.incident.firstAid")} value={i.firstAidGiven} />
              <Field label={t("mobile.safety.incident.outcome")} value={i.outcome} />
              {i.attachmentFileIds.length ? (
                <View className="gap-1">
                  <Eyebrow>{t("mobile.safety.incident.photos")}</Eyebrow>
                  <IncidentPhotos incidentId={i.id} fileIds={i.attachmentFileIds} />
                </View>
              ) : null}
              <Text className="font-body text-xs text-muted">
                {t("mobile.safety.incident.reportedBy", {
                  name: i.reportedByName,
                  date: shortDate(i.reportedAt),
                  time: time(i.reportedAt),
                })}
              </Text>
            </Card>

            {i.rtp ? (
              <Section title={t("mobile.safety.incident.returnToPlay")}>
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
                    ? t("mobile.safety.incident.signedOffBy", { name: i.signOff.byName })
                    : t("mobile.safety.incident.queriedBy", { name: i.signOff.byName })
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
  const { t } = useI18n();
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
      setError(t("mobile.safety.incident.notRightError"));
      return;
    }
    sign.mutate(
      { incidentId: i.id, agreed, comment: agreed ? null : comment.trim() },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({
            variant: "success",
            label: agreed
              ? t("mobile.safety.incident.signedToast")
              : t("mobile.safety.incident.sentToast"),
            description: agreed ? undefined : t("mobile.safety.incident.followUp"),
          });
        },
        onError: (e) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          setError(errorText(t, e));
        },
      },
    );
  };

  const confirmAgree = () =>
    Alert.alert(
      t("mobile.safety.incident.confirmTitle"),
      t("mobile.safety.incident.confirmBody", { first: first ?? "" }),
      [
        { text: t("mobile.safety.common.cancel"), style: "cancel" },
        { text: t("mobile.safety.common.signOff"), onPress: () => submit(true) },
      ],
    );

  return (
    <Section title={t("mobile.safety.incident.yourSignOff")}>
      <Text className="px-1 font-body text-sm text-muted">
        {t("mobile.safety.incident.signOffIntro", { first: first ?? "" })}
      </Text>
      {querying ? (
        <View className="gap-3">
          <TextField isRequired isInvalid={!!error}>
            <TextArea
              value={comment}
              onChangeText={setComment}
              placeholder={t("mobile.safety.incident.notRight")}
              accessibilityLabel={t("mobile.safety.incident.notRight")}
              numberOfLines={4}
              autoFocus
              className="font-body"
            />
            {error ? <FieldError>{error}</FieldError> : null}
          </TextField>
          <View className="flex-row gap-2">
            <Button className="flex-1" variant="secondary" onPress={() => setQuerying(false)}>
              <Button.Label className="font-body-semibold">
                {t("mobile.safety.common.back")}
              </Button.Label>
            </Button>
            <Button
              className="flex-1"
              variant="danger"
              isDisabled={sign.isPending}
              onPress={() => submit(false)}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.safety.common.send")}
              </Button.Label>
            </Button>
          </View>
        </View>
      ) : (
        <View className="gap-2">
          <Button
            size="lg"
            isDisabled={sign.isPending}
            onPress={confirmAgree}
            accessibilityLabel={t("mobile.safety.incident.signOffLabel")}
          >
            {sign.isPending ? (
              <ButtonSpinner />
            ) : (
              <Icon as={CircleCheck} size={18} color="accent-foreground" />
            )}
            <Button.Label className="font-body-semibold">
              {t("mobile.safety.common.signOff")}
            </Button.Label>
          </Button>
          <Button variant="secondary" onPress={() => setQuerying(true)}>
            <Button.Label className="font-body-semibold">
              {t("mobile.safety.incident.notRightButton")}
            </Button.Label>
          </Button>
          {error ? <Text className="px-1 font-body text-sm text-danger">{error}</Text> : null}
        </View>
      )}
    </Section>
  );
}

function AdvanceRtp({ incident: i }: { incident: IncidentView }) {
  const { t } = useI18n();
  const { persona } = useSignedIn();
  const advance = useAdvanceRtp();
  const { toast } = useToast();
  // Presentation only: guardians follow the protocol; staff record progress (the server re-checks).
  if (persona !== "coach" || !i.rtp || i.rtp.status.cleared) return null;
  const s = i.rtp.status;
  const go = () =>
    Alert.alert(t("mobile.safety.incident.advanceTitle"), t("mobile.safety.incident.advanceBody"), [
      { text: t("mobile.safety.common.cancel"), style: "cancel" },
      {
        text: t("mobile.safety.incident.advance"),
        onPress: () =>
          advance.mutate(
            { incidentId: i.id },
            {
              onSuccess: () => {
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                toast.show({
                  variant: "success",
                  label: t("mobile.safety.incident.stageRecorded"),
                });
              },
              onError: (e) => {
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                toast.show({
                  variant: "danger",
                  label: t("mobile.safety.incident.cantAdvance"),
                  description: errorText(t, e),
                });
              },
            },
          ),
      },
    ]);
  return (
    <Button
      variant="secondary"
      isDisabled={advance.isPending || !s.canAdvance}
      onPress={go}
      accessibilityLabel={
        s.canAdvance
          ? t("mobile.safety.incident.advanceLabel")
          : t("mobile.safety.incident.cantAdvanceLabel", { reason: s.blockedReason ?? "" })
      }
    >
      <Icon as={ChevronsRight} mirror size={16} />
      <Button.Label className="font-body-semibold">
        {t("mobile.safety.incident.advanceStage")}
      </Button.Label>
    </Button>
  );
}
