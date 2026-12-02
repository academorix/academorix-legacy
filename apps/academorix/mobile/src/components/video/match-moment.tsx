import { aiNotForRole } from "@academorix/api";
import {
  useAssistantAvailability,
  useFlag,
  useMatchMoment,
  useOpenMomentInStudio,
} from "@academorix/api/react";
import { videoClock, type Id } from "@academorix/domain";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { useAssistant } from "@/src/components/ai/assistant";
import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { AiAction } from "@/src/components/ui/ai-action";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Card, Section } from "@/src/components/ui/section";
import { DataNum } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

/*
 * AI scope wave 2, video core (slice w2-studio-moment-ask), the coach's match screen on the phone:
 *
 * - "Open a moment in Coach Studio" (`video.studioMoment`): the raw video never comes to the
 *   phone, so the coach steps to a time (5 s at a time) or a shot, sees how many of ours and theirs
 *   were seen, and opens it as a new Coach Studio board for the team (with a success haptic). No
 *   model. The server decides who may and which names a token carries. A sample result (the
 *   server's `sample` mark; the screen shows the "Sample result" notice) previews but never opens:
 *   the button is off and one line says why (the server refuses it too).
 * - "Ask about this match" (`ai.video.ask`): an AI action that opens the assistant on this match.
 *   Shown only when the server's availability answer says so (`videoAsk`: the flag, the platform
 *   AI gate, the caller's grants and the server's region rule) and the caller's role may use AI.
 *   The region rule is the server's alone: a US academy needs nothing more; an academy in any
 *   other data region only while its own setting `ai.video.ask.outsideUs` is on (an owner or
 *   admin turns it on in Settings → AI after reading the words, ACA-1422); an unknown region is
 *   always refused (dpia-ai-agent-addendum §1a, row 12). This screen never reads a region or that
 *   setting, and names no region: when the answer is no, the action is simply not shown.
 */

const STEP_MS = 5000;

export function MatchMomentSection({
  matchId,
  durationS,
}: {
  matchId: Id<"videoMatch">;
  durationS: number | null;
}) {
  const on = useFlag("video.studioMoment") === true;
  if (!on || !durationS) return null;
  return <Moment durationS={durationS} matchId={matchId} />;
}

function Moment({ matchId, durationS }: { matchId: Id<"videoMatch">; durationS: number }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const [tMs, setTMs] = useState(0);
  const q = useMatchMoment(matchId, tMs);
  const open = useOpenMomentInStudio();
  const online = useIsOnline();
  const end = durationS * 1000;
  const go = (ms: number) => setTMs(Math.min(end, Math.max(0, Math.round(ms))));
  const time = videoClock(tMs);
  const d = q.data;
  const ours = d?.placements.filter((p) => p.kind === "player").length ?? 0;
  const theirs = d?.placements.filter((p) => p.kind === "opponent").length ?? 0;
  const ball = d?.placements.some((p) => p.kind === "ball") ?? false;

  const submit = async () => {
    try {
      const b = await open.mutateAsync({
        id: matchId,
        tMs,
        title: t("mobile.video.moment.boardTitle", { time }),
      });
      toastSuccess(toast, t("mobile.video.moment.opened"));
      router.push({ pathname: "/studio/board/[id]", params: { id: b.boardId } });
    } catch (e) {
      toastFailure(toast, t("mobile.video.moment.openFailed"), e);
    }
  };

  return (
    <Section title={t("mobile.video.moment.title")} pictogram="athlete">
      <Card className="gap-3">
        <Text className="font-body text-sm text-muted">{t("mobile.video.moment.help")}</Text>
        <View className="flex-row items-center justify-between gap-2">
          <Button
            testID="video.moment.back"
            accessibilityLabel={t("mobile.video.moment.back")}
            isIconOnly
            size="sm"
            variant="secondary"
            className="size-11"
            onPress={() => go(tMs - STEP_MS)}
          >
            <Icon as={ChevronLeft} mirror size={18} color="muted" />
          </Button>
          <DataNum accessibilityLiveRegion="polite" className="text-lg">
            {t("mobile.video.moment.at", { time })}
          </DataNum>
          <Button
            testID="video.moment.forward"
            accessibilityLabel={t("mobile.video.moment.forward")}
            isIconOnly
            size="sm"
            variant="secondary"
            className="size-11"
            onPress={() => go(tMs + STEP_MS)}
          >
            <Icon as={ChevronRight} mirror size={18} color="muted" />
          </Button>
        </View>
        {d?.keyMoments.length ? (
          <View className="gap-1">
            <Text className="font-body-medium text-xs text-muted">
              {t("mobile.video.moment.keyMoments")}
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {d.keyMoments.map((k) => (
                <Button
                  key={k.tMs}
                  testID={`video.moment.key.${k.tMs}`}
                  accessibilityLabel={t("mobile.video.moment.keyMoment", {
                    time: videoClock(k.tMs),
                  })}
                  size="sm"
                  variant="secondary"
                  className="min-h-11"
                  onPress={() => go(k.tMs)}
                >
                  <Button.Label>{videoClock(k.tMs)}</Button.Label>
                </Button>
              ))}
            </View>
          </View>
        ) : null}
        {d ? (
          <View className="flex-row flex-wrap gap-2">
            <Pill
              label={t("mobile.video.moment.ours", { count: ours })}
              tone="neutral"
              icon={null}
            />
            <Pill
              label={t("mobile.video.moment.theirs", { count: theirs })}
              tone="neutral"
              icon={null}
            />
            <Pill
              label={ball ? t("mobile.video.moment.ball") : t("mobile.video.moment.noBall")}
              tone="neutral"
              icon={null}
            />
            {d.leftOut ? (
              <Pill
                label={t("mobile.video.moment.leftOut", { count: d.leftOut })}
                tone="warning"
                icon={null}
              />
            ) : null}
          </View>
        ) : null}
        {q.isError ? (
          <Text className="font-body text-sm text-danger">
            {q.error instanceof Error ? q.error.message : t("mobile.video.moment.openFailed")}
          </Text>
        ) : null}
        <Button
          testID="video.moment.open"
          accessibilityLabel={t("mobile.video.moment.openA11y", { time })}
          isDisabled={!d || !d.surfaceId || d.sample || open.isPending || !online}
          variant="secondary"
          className="min-h-11"
          onPress={() => void submit()}
        >
          {open.isPending ? <ButtonSpinner /> : null}
          <Button.Label>{t("mobile.video.moment.open")}</Button.Label>
        </Button>
        {d?.sample ? (
          <Text
            testID="video.moment.sampleRefused"
            accessibilityLiveRegion="polite"
            className="font-body text-xs text-muted"
          >
            {t("mobile.video.moment.sampleRefused")}
          </Text>
        ) : null}
        {!online ? (
          <Text
            testID="video.moment.offline"
            accessibilityLiveRegion="polite"
            className="font-body text-xs text-muted"
          >
            {t("mobile.offline.needsConnection")}
          </Text>
        ) : null}
      </Card>
    </Section>
  );
}

/** "Ask about this match": opens the assistant on this match, when the server says it may. */
export function AskAboutMatch({ fixtureId, label }: { fixtureId: Id<"fixture">; label: string }) {
  const { t } = useI18n();
  const assistant = useAssistant();
  const availability = useAssistantAvailability(assistant.available);
  if (availability.data?.features?.videoAsk !== true || aiNotForRole(availability.data))
    return null;
  return (
    <AiAction
      action={t("mobile.video.ask.action")}
      testID="ask-about-match"
      onPress={() => assistant.open({ record: { kind: "fixture", id: fixtureId, label } })}
    />
  );
}
