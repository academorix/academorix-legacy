import { turnIsOpen, type Turn } from "@academorix/api";
import { Button, Spinner } from "heroui-native";
import { RotateCcw, Share2, ThumbsDown, ThumbsUp } from "lucide-react-native";
import { Share, Text, View } from "react-native";

import { FAILURE_KEY } from "@/components/ai/ai-result";
import { AiMark } from "@/components/ui/ai-mark";
import { Icon } from "@/components/ui/icon";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";

import { AnswerBlocks } from "./answer-blocks";
import { AnswerText } from "./answer-text";
import { ApprovalCard } from "./approval-card";
import { AskCard, type AskAnswer } from "./ask-card";
import type { BlockRoute } from "./blocks-model";
import { StepProgress } from "./step-progress";

/*
 * One question and its answer in the assistant sheet (docs/standards/ui.md "Assistant
 * answers"): the question, what the person answered or approved along the way, how the agent
 * worked, the open question or approval card, the checked text and blocks, and the controls —
 * Regenerate (the last answer), thumbs up / down (an answer with a draft), Share or copy.
 */
export function ChatTurn({
  turn,
  last,
  busy,
  onAnswer,
  onPress,
  onRerun,
  onRate,
  onOpen,
}: {
  turn: Turn;
  last: boolean;
  /** Another turn is running or a conversation is opening. */
  busy: boolean;
  onAnswer: (answer: AskAnswer, label: string) => void;
  onPress: (press: "approve" | "deny") => void;
  onRerun: () => void;
  onRate: (verdict: "useful" | "wrong") => void;
  onOpen: (route: BlockRoute) => void;
}) {
  const { t } = useI18n();
  const running = turnIsOpen(turn);
  const waiting = turn.status === "streaming" && !turn.text && !(turn.steps ?? []).length;
  const answered = turn.status === "done" && !turn.promptRefused;
  return (
    <View className="gap-3">
      <View className="self-end rounded-md bg-surface-secondary px-3 py-2">
        <Text selectable className="font-body-semibold text-base text-foreground">
          {turn.prompt}
        </Text>
      </View>
      {turn.web ? (
        <Text className="self-end font-body text-xs text-muted">{t("mobile.ai.web.asked")}</Text>
      ) : null}

      {turn.promptRefused ? (
        <Text className="font-body text-sm text-muted">{t("mobile.ai.threads.refused")}</Text>
      ) : null}

      {(turn.trail ?? []).map((e, i) => (
        <Text key={i} className="font-body text-sm text-muted">
          {e.kind === "ask"
            ? e.answer
              ? t("mobile.ai.ask.answered", { answer: e.answer })
              : t("mobile.ai.ask.skipped", { question: e.question })
            : e.approved
              ? t("mobile.ai.approval.approved", { title: e.title })
              : t("mobile.ai.approval.declined", { title: e.title })}
        </Text>
      ))}

      <StepProgress
        steps={turn.steps ?? []}
        running={running}
        startedAt={turn.startedAt ?? null}
        workedMs={turn.workedMs ?? null}
      />

      {waiting ? (
        <View accessibilityLiveRegion="polite" className="flex-row items-center gap-2 py-1">
          <Spinner size="sm" />
          <Text className="font-body text-sm text-muted">{t("mobile.ai.steps.working")}</Text>
        </View>
      ) : null}

      {turn.ask ? <AskCard key={turn.ask.askId} ask={turn.ask} onAnswer={onAnswer} /> : null}
      {turn.approval ? (
        <ApprovalCard key={turn.approval.token} approval={turn.approval} onPress={onPress} />
      ) : null}

      {turn.text && turn.status !== "failed" ? (
        <View className="gap-2">
          <View className="flex-row items-center gap-1.5">
            <AiMark size={14} />
            <Text className="font-body-semibold text-xs text-muted">
              {t("mobile.ai.answer.label")}
            </Text>
          </View>
          <AnswerText text={turn.text} />
        </View>
      ) : null}

      {turn.blocks && turn.blocks.length > 0 && !running ? (
        <AnswerBlocks blocks={turn.blocks} onOpen={onOpen} />
      ) : null}

      {turn.status === "cancelled" ? (
        <Text accessibilityLiveRegion="polite" className="font-body text-sm text-muted">
          {turn.notKept ? t("mobile.ai.threads.notKept") : t("mobile.ai.stopped")}
        </Text>
      ) : null}
      {turn.status === "failed" ? (
        <Text accessibilityLiveRegion="polite" className="font-body text-sm text-foreground">
          {turn.notKept
            ? t("mobile.ai.threads.notKept")
            : turn.failure === "generic" && turn.message
              ? turn.message
              : t(FAILURE_KEY[turn.failure ?? "generic"])}
        </Text>
      ) : null}

      {!running ? (
        <View className="flex-row flex-wrap items-center gap-1">
          {last && !turn.promptRefused && (turn.status !== "done" || turn.agent) ? (
            <Button
              size="sm"
              variant="ghost"
              isDisabled={busy}
              accessibilityLabel={
                turn.status === "done" ? t("mobile.ai.regenerate") : t("mobile.ai.retry")
              }
              onPress={() => {
                void Haptics.selectionAsync();
                onRerun();
              }}
            >
              <Icon as={RotateCcw} size={14} />
              <Button.Label className="font-body-semibold">
                {turn.status === "done" ? t("mobile.ai.regenerate") : t("mobile.ai.retry")}
              </Button.Label>
            </Button>
          ) : null}
          {answered && turn.draftId ? (
            <>
              <Button
                isIconOnly
                size="sm"
                variant={turn.feedback === "useful" ? "secondary" : "ghost"}
                accessibilityLabel={t("mobile.ai.feedback.up")}
                accessibilityState={{ selected: turn.feedback === "useful" }}
                onPress={() => onRate("useful")}
              >
                <Icon
                  as={ThumbsUp}
                  size={16}
                  color={turn.feedback === "useful" ? "foreground" : "muted"}
                  strokeWidth={turn.feedback === "useful" ? 2.5 : 1.75}
                />
              </Button>
              <Button
                isIconOnly
                size="sm"
                variant={turn.feedback === "wrong" ? "secondary" : "ghost"}
                accessibilityLabel={t("mobile.ai.feedback.down")}
                accessibilityState={{ selected: turn.feedback === "wrong" }}
                onPress={() => onRate("wrong")}
              >
                <Icon
                  as={ThumbsDown}
                  size={16}
                  color={turn.feedback === "wrong" ? "foreground" : "muted"}
                  strokeWidth={turn.feedback === "wrong" ? 2.5 : 1.75}
                />
              </Button>
            </>
          ) : null}
          {answered && turn.text ? (
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              accessibilityLabel={t("mobile.ai.share")}
              onPress={() => {
                void Haptics.selectionAsync();
                void Share.share({ message: turn.text });
              }}
            >
              <Icon as={Share2} size={16} color="muted" />
            </Button>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
