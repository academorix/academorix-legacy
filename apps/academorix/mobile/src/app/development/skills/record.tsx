import type { SkillAttemptView } from "@academorix/api";
import { useFlag, useRecordSkillAttempt, useSkillChallenge } from "@academorix/api/react";
import { SKILL_CLIP_MAX_SECONDS, type Id } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import {
  skillFlagLabel,
  skillKindLabel,
  skillStatusLabel,
  skillStatusTone,
  skillValueText,
} from "@/src/components/skills/labels";
import { PermissionPrimerModal, primerStatus } from "@/src/components/onboarding/permission-primer";
import { pickSkillClip, type SkillClip } from "@/src/components/skills/pick-clip";
import { toastFailure } from "@/src/components/commerce/feedback";
import {
  FamilyConsentChildNotice,
  useFamilyConsentLocked,
} from "@/src/components/family-consent/child-consent-notice";
import { AiThinking } from "@/src/components/ui/ai-thinking";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { CountUp } from "@/src/components/ui/count-up";
import { MessageScreen } from "@/src/components/ui/message-screen";
import { Icon } from "@/src/components/ui/icon";
import { GlassTag, MediaStage } from "@/src/components/ui/media-stage";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { ProcessedInNotice } from "@/src/components/video/processed-in-notice";
import { SampleResultNotice } from "@/src/components/video/sample-result-notice";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { DataNum } from "@/src/components/ui/typography";
import * as Haptics from "@/src/functions/haptics.function";
import { formatNumber } from "@/src/functions/format.function";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { programmeOf } from "@/src/functions/programme.function";
import { useToast } from "@/src/functions/toast.function";
import { uploadsUnavailableText } from "@/src/functions/uploads-unavailable.function";

/**
 * Record a skills challenge attempt (AI scope wave 2; behind `video.skillsChallenges`): film up to
 * 60 seconds with the phone's camera (or pick a clip), upload it privately, and the video worker
 * counts or times it from body points and the ball — never a face. The raw clip is deleted after
 * the academy's retention (30 days at most); the result stays on the child's progress. The server
 * checks the child is the person's own and has a skills challenges consent (and, for a child, the
 * family's first-use consent); while one is missing the buttons are off and the screen says which
 * one, with the way to give it. The film step shows a
 * camera guide on a stage in the challenge's programme (sound is removed, up to 60 seconds); a
 * counted result draws a tick and counts up once.
 */
export default function RecordSkillAttempt() {
  const { t } = useI18n();
  const tn = useTn();
  const { challengeId, athleteId } = useLocalSearchParams<{
    challengeId: string;
    athleteId: string;
  }>();
  const on = useFlag("video.skillsChallenges") === true;
  const q = useSkillChallenge(challengeId as Id<"skillChallenge">, on);
  const record = useRecordSkillAttempt();
  const { toast } = useToast();
  const online = useIsOnline();
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<SkillAttemptView | null>(null);
  const [primer, setPrimer] = useState(false);
  // The server's answer: is the family consent what keeps this child off? (AGENTS rule 5)
  const familyLocked = useFamilyConsentLocked(athleteId);

  if (!on)
    return (
      <MessageScreen
        headerTitle={t("mobile.skills.title")}
        illustration="onboarding"
        title={t("mobile.skills.off.title")}
        description={t("mobile.skills.off.body")}
      />
    );

  const send = async (clip: SkillClip) => {
    setProgress(0);
    try {
      const done = await record.mutateAsync({
        challengeId: challengeId as Id<"skillChallenge">,
        athleteId: athleteId as Id<"athlete">,
        file: clip.file,
        durationS: clip.durationS,
        onProgress: setProgress,
      });
      setResult(done);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      // No scanner here (ACA-2192): the clip is the point, so say it can't be sent yet, in the
      // member's language (ACA-2224), not the generic "carry on without one".
      const unavailable = uploadsUnavailableText(t, e, t("mobile.skills.uploadsUnavailable"));
      if (unavailable) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        toast.show({ variant: "warning", label: unavailable });
      } else toastFailure(toast, t("mobile.skills.uploadFailed"), e);
    } finally {
      setProgress(null);
    }
  };

  const pick = async (source: "camera" | "library") => {
    const r = await pickSkillClip(source);
    if (r.ok) return send(r.clip);
    if (r.reason === "cancelled") return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    toast.show({
      variant: "danger",
      label:
        r.reason === "too_long"
          ? t("mobile.skills.tooLong", { seconds: SKILL_CLIP_MAX_SECONDS })
          : r.reason === "denied"
            ? t("mobile.skills.cameraDenied")
            : t("mobile.skills.cameraUnavailable"),
    });
  };

  // First use of the camera: the primer before the OS prompt (spec 057 V.34).
  const film = () =>
    void primerStatus("camera").then((p) =>
      p === "undetermined" || p === "denied" ? setPrimer(true) : pick("camera"),
    );

  return (
    <QueryState query={q} title={t("mobile.queryState.title.challenge")}>
      {(d) => {
        const c = d.challenge;
        const who = d.recorders.find((r) => r.athleteId === athleteId);
        const label = skillKindLabel(t, c.sportKey, c.kind);
        return (
          <Screen>
            <Stack.Screen options={{ title: t("mobile.skills.recordTitle") }} />
            <PermissionPrimerModal
              kind="camera"
              visible={primer}
              onClose={() => setPrimer(false)}
              onGranted={() => void pick("camera")}
            />
            <ToneGlow testID="skills.record.glow" programme={c.sportKey} />
            <Rise index={0} className="gap-1">
              <Text
                accessibilityRole="header"
                className="font-heading-semibold text-xl text-foreground"
              >
                {label}
              </Text>
              {who ? (
                <Text className="font-body text-sm text-muted">
                  {t("mobile.skills.recordingFor", { name: memberText(who.firstName) })}
                </Text>
              ) : null}
            </Rise>

            {result ? (
              <ResultCard x={result} unit={c.unit} programme={c.sportKey} />
            ) : progress !== null ? (
              <Card className="gap-3">
                <AiThinking label={t("mobile.skills.uploading")} />
                <Text className="font-body text-sm text-muted">
                  {formatNumber(progress, { style: "percent", maximumFractionDigits: 0 })}
                </Text>
              </Card>
            ) : (
              <>
                <Rise index={1}>
                  <MediaStage
                    testID="skills.stage"
                    ratio="16:9"
                    rounded
                    scrim
                    programme={programmeOf(c.sportKey)}
                    label={t("mobile.skills.film.stageLabel")}
                    topStart={<GlassTag label={label} />}
                    topEnd={<GlassTag label={t("mobile.skills.film.soundOff")} />}
                    bottomStart={
                      <GlassTag
                        label={t("mobile.skills.tip4", { seconds: SKILL_CLIP_MAX_SECONDS })}
                      />
                    }
                  />
                </Rise>
                <Section title={t("mobile.skills.tipsTitle")} pictogram="report">
                  <Card className="gap-2">
                    {(["tip1", "tip2", "tip3", "tip4"] as const).map((k) => (
                      <Text key={k} className="font-body text-sm text-foreground">
                        {t(`mobile.skills.${k}`, { seconds: SKILL_CLIP_MAX_SECONDS })}
                      </Text>
                    ))}
                  </Card>
                </Section>
                <Button
                  size="lg"
                  testID="skills.camera"
                  isDisabled={record.isPending || !who?.consented || !online}
                  onPress={film}
                  accessibilityLabel={t("mobile.skills.film")}
                >
                  {record.isPending ? <ButtonSpinner /> : null}
                  <Button.Label className="font-body-semibold">
                    {t("mobile.skills.film")}
                  </Button.Label>
                </Button>
                <Button
                  variant="secondary"
                  testID="skills.library"
                  className="min-h-11"
                  isDisabled={record.isPending || !who?.consented || !online}
                  onPress={() => void pick("library")}
                  accessibilityLabel={t("mobile.skills.pickClip")}
                >
                  <Button.Label>{t("mobile.skills.pickClip")}</Button.Label>
                </Button>
                {who && !who.consented ? (
                  familyLocked ? (
                    <FamilyConsentChildNotice
                      athleteId={who.athleteId}
                      testID="skills.record.familyConsent"
                    />
                  ) : (
                    <View className="gap-2" testID="skills.record.needsConsent">
                      <Text
                        accessibilityLiveRegion="polite"
                        className="text-center font-body text-xs text-muted"
                      >
                        {t("mobile.skills.needsConsent", { name: memberText(who.firstName) })}
                      </Text>
                      <Button
                        variant="secondary"
                        testID="skills.record.openConsent"
                        className="min-h-11"
                        accessibilityLabel={t("mobile.skills.openConsent")}
                        onPress={() =>
                          router.push({
                            pathname: "/safety/consents/[athleteId]",
                            params: { athleteId: who.athleteId },
                          })
                        }
                      >
                        <Button.Label>{t("mobile.skills.openConsent")}</Button.Label>
                      </Button>
                    </View>
                  )
                ) : null}
                {!online ? (
                  <Text
                    testID="skills.record.offline"
                    accessibilityLiveRegion="polite"
                    className="text-center font-body text-xs text-muted"
                  >
                    {t("mobile.offline.needsConnection")}
                  </Text>
                ) : null}
              </>
            )}

            <View className="flex-row items-start gap-2 px-1" testID="skills.privacy">
              <Icon as={ShieldCheck} size={14} color="muted" />
              <Text className="flex-1 font-body text-xs text-muted">
                {tn("mobile.skills.privacyNote")}
              </Text>
            </View>
            {result ? (
              <Button
                variant="secondary"
                testID="skills.done"
                className="min-h-11"
                onPress={() => router.back()}
                accessibilityLabel={t("mobile.skills.done")}
              >
                <Button.Label>{t("mobile.skills.done")}</Button.Label>
              </Button>
            ) : null}
          </Screen>
        );
      }}
    </QueryState>
  );
}

function ResultCard({
  x,
  unit,
  programme,
}: {
  x: SkillAttemptView;
  unit: "count" | "s";
  programme: string;
}) {
  const { t } = useI18n();
  const scored = x.status === "scored";
  return (
    <Rise index={1}>
      <StripeRow
        testID="skills.result"
        programme={programmeOf(programme)}
        title={t("mobile.skills.resultTitle")}
        leading={
          scored ? <SuccessTick size={24} label={skillStatusLabel(t, x.status)} /> : undefined
        }
      >
        {/* The server marks a score the demo engine made, and says where it was scored. */}
        <SampleResultNotice sample={x.sample} />
        <ProcessedInNotice processedIn={x.processedIn} />
        {/* A whole count counts up once; a time keeps its unit and its decimals. */}
        {unit === "count" && x.value !== null ? (
          <CountUp
            value={x.value}
            className="text-5xl leading-[52px]"
            testID="skills.result.value"
          />
        ) : (
          <DataNum className="text-4xl" testID="skills.result.value">
            {skillValueText(t, unit, x.value)}
          </DataNum>
        )}
        <View className="flex-row flex-wrap items-center gap-2">
          <Pill label={skillStatusLabel(t, x.status)} tone={skillStatusTone(x.status)} />
        </View>
        {x.status === "needs_review" ? (
          <Text className="font-body text-sm text-foreground">
            {x.flags.length
              ? t("mobile.skills.coachChecks", {
                  why: x.flags.map((f) => skillFlagLabel(t, f)).join(" · "),
                })
              : t("mobile.skills.coachChecksLow")}
          </Text>
        ) : null}
      </StripeRow>
    </Rise>
  );
}
