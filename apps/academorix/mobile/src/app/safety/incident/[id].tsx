import type { IncidentView } from "@academorix/api";
import { useAdvanceRtp, useIncident, useSignOffIncident } from "@academorix/api/react";
import * as Haptics from "@/src/functions/haptics.function";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Brain, ChevronsRight, CircleCheck, MessageCircleWarning } from "lucide-react-native";
import { useState } from "react";
import { Alert, Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { Callout } from "@/src/components/safety/callout";
import { IncidentHeader } from "@/src/components/safety/incident-header";
import { IncidentPhotos } from "@/src/components/safety/incident-photos";
import { toastFailure } from "@/src/components/commerce/feedback";
import { errorText } from "@/src/functions/error-text.function";
import { RtpProgress } from "@/src/components/safety/rtp-progress";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { Eyebrow } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { shortDate, time } from "@/src/functions/format.function";
import { memberText } from "@/src/functions/member-text.function";
import { useSignedIn } from "@/src/components/session/session";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { FormField } from "@/src/components/ui/form-field";

/** One incident: what happened, first aid, outcome, return-to-play — sign-off for guardians, RTP advance for coaches. */
export default function IncidentScreen() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useIncident(id);
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.safety.incident.title") }} />
      <QueryState query={q} title={t("mobile.queryState.title.incident")}>
        {(i) => (
          <Screen testID="incident.root" onRefresh={() => q.refetch()}>
            <IncidentHeader incident={i} />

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
                {`${shortDate(i.signOff.at)} ${time(i.signOff.at)}${i.signOff.comment ? ` · “${memberText(i.signOff.comment)}”` : ""}`}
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
      <Text className="font-body text-base text-foreground">{memberText(value)}</Text>
    </View>
  );
}

function SignOff({ incident: i }: { incident: IncidentView }) {
  const { t } = useI18n();
  const tn = useTn();
  const sign = useSignOffIncident();
  const online = useIsOnline();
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

  const offlineNote = !online ? (
    <Text testID="incident.offline" className="px-1 font-body text-sm text-muted">
      {t("mobile.offline.protectiveTry")}
    </Text>
  ) : null;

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
        {tn("mobile.safety.incident.signOffIntro", { first: first ?? "" })}
      </Text>
      {querying ? (
        <View className="gap-3">
          <FormField
            label={t("mobile.safety.incident.notRight")}
            hideLabel
            required
            multiline
            rows={4}
            error={error}
            testID="incident.query.comment"
            value={comment}
            onChangeText={setComment}
            placeholder={t("mobile.safety.incident.notRight")}
            inputClassName="font-body"
            inputProps={{ autoFocus: true }}
          />
          <View className="flex-row gap-2">
            <Button
              testID="incident.query.back"
              className="flex-1"
              variant="secondary"
              accessibilityLabel={t("mobile.safety.common.back")}
              onPress={() => setQuerying(false)}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.safety.common.back")}
              </Button.Label>
            </Button>
            <Button
              testID="incident.query.send"
              className="flex-1"
              isDisabled={sign.isPending}
              accessibilityLabel={t("mobile.safety.common.send")}
              onPress={() => submit(false)}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.safety.common.send")}
              </Button.Label>
            </Button>
          </View>
          {offlineNote}
        </View>
      ) : (
        <View className="gap-2">
          <Button
            testID="incident.signOff"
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
          <Button
            testID="incident.notRight"
            variant="secondary"
            accessibilityLabel={t("mobile.safety.incident.notRightButton")}
            onPress={() => setQuerying(true)}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.safety.incident.notRightButton")}
            </Button.Label>
          </Button>
          {offlineNote}
          {error ? (
            <Text accessibilityRole="alert" className="px-1 font-body text-sm text-danger">
              {error}
            </Text>
          ) : null}
        </View>
      )}
    </Section>
  );
}

function AdvanceRtp({ incident: i }: { incident: IncidentView }) {
  const { t } = useI18n();
  const { persona } = useSignedIn();
  const advance = useAdvanceRtp();
  const online = useIsOnline();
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
            // The stage confirmed from: a plan another coach moved meanwhile is refused, not skipped.
            { incidentId: i.id, fromStage: s.current },
            {
              onSuccess: () => {
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                toast.show({
                  variant: "success",
                  label: t("mobile.safety.incident.stageRecorded"),
                });
              },
              onError: (e) => toastFailure(toast, t("mobile.safety.incident.cantAdvance"), e),
            },
          ),
      },
    ]);
  return (
    <>
      <Button
        testID="incident.advanceRtp"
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
      {!online ? (
        <Text testID="incident.advanceOffline" className="px-1 font-body text-sm text-muted">
          {t("mobile.offline.protectiveTry")}
        </Text>
      ) : null}
    </>
  );
}
