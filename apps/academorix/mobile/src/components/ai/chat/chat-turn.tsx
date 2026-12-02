import { useMyAiCredits } from "@academorix/api/react";
import { useMarkFallback } from "@academorix/i18n/native";
import {
  attachmentRefusalView,
  sentAttachmentsView,
  turnIsOpen,
  type AssistantGuide,
  type Turn,
} from "@academorix/api";
import { Button } from "heroui-native";
import {
  FileText,
  Image as ImageIcon,
  RotateCcw,
  Share2,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react-native";
import { Share, Text, View } from "react-native";

import { FAILURE_KEY } from "@/src/components/ai/ai-result";
import { AiMark } from "@/src/components/ui/ai-mark";
import { AiStatus } from "@/src/components/ui/ai-status";
import { AiPanel } from "@/src/components/ai/ai-panel";
import { SpeedBars } from "@/src/components/ui/speed-bars";
import { Icon } from "@/src/components/ui/icon";
import { Notice } from "@/src/components/ui/notice";
import { formatNumber } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";

import { AnswerBlocks } from "./answer-blocks";
import { AnswerText } from "./answer-text";
import { ApprovalCard } from "./approval-card";
import { AskCard, type AskAnswer } from "./ask-card";
import { attachmentLineText, mobileAttachmentFormat } from "./attachments-model";
import type { BlockRoute } from "./blocks-model";
import { StepProgress, useElapsed } from "./step-progress";
import { stoppedAnswer } from "./stopped-model";

/*
 * One question and its answer in the assistant sheet (apps/academorix/docs/src/internal/standards/ui.md "Assistant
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
  onEdit,
  onRerun,
  onRate,
  onOpen,
  onUndo,
  onGuide,
}: {
  /** Undo an undo-tier UI action Academorix AI ran (ADR 0037). */
  onUndo?: (uiId: string) => void;
  /** Play an AI guide block. */
  onGuide?: (guide: AssistantGuide) => void;
  turn: Turn;
  last: boolean;
  /** Another turn is running or a conversation is opening. */
  busy: boolean;
  onAnswer: (answer: AskAnswer, label: string) => void;
  onPress: (press: "approve" | "deny") => void;
  /** The approval card's Edit: deny the token, then open the owning flow (`edit.mobile`). */
  onEdit?: (to: string) => void;
  onRerun: () => void;
  onRate: (verdict: "useful" | "wrong") => void;
  onOpen: (route: BlockRoute) => void;
}) {
  const { t } = useI18n();
  // ACA-3020: a failure sentence in the approved English (a consent reason) is drawn marked.
  const mark = useMarkFallback();
  const running = turnIsOpen(turn);
  const myCredits = useMyAiCredits(turn.status === "failed" && turn.failure === "cap");
  // "Working · 6s": the status chip with the mark's bars sprinting while the turn runs and nothing
  // has been written yet (the steps accordion takes over once the agent reports a step).
  const elapsed = useElapsed(running ? (turn.startedAt ?? null) : null);
  const waiting = turn.status === "streaming" && !turn.text && !(turn.steps ?? []).length;
  const answered = turn.status === "done" && !turn.promptRefused;
  // ACA-1513: the files sent with the question, and the server's typed refusal of them.
  const fileFormat = mobileAttachmentFormat(t, formatNumber);
  const sent = sentAttachmentsView(turn, fileFormat);
  const refused = attachmentRefusalView(turn, fileFormat);
  // ACA-2616: stopped after some text (a provider error mid-answer): keep the text, say it stopped.
  const stopped = stoppedAnswer(turn, last);
  const answerText = turn.status === "failed" ? (stopped?.partial ?? "") : turn.text;
  const why = turn.notKept
    ? t("mobile.ai.threads.notKept")
    : turn.failure === "generic" && turn.message
      ? turn.message
      : mark(FAILURE_KEY[turn.failure ?? "generic"], t(FAILURE_KEY[turn.failure ?? "generic"]));
  const retryLabel = turn.status === "done" ? t("mobile.ai.regenerate") : t("mobile.ai.retry");
  const retryButton = (
    <Button
      size="sm"
      variant={stopped ? "secondary" : "ghost"}
      className={stopped ? "min-h-11 self-start" : "min-h-11"}
      isDisabled={busy}
      testID="ai-regenerate"
      accessibilityLabel={retryLabel}
      onPress={() => {
        void Haptics.selectionAsync();
        onRerun();
      }}
    >
      <Icon as={RotateCcw} size={14} />
      <Button.Label className="font-body-semibold">{retryLabel}</Button.Label>
    </Button>
  );
  return (
    <View className="gap-3">
      <View className="max-w-[88%] self-end rounded-2xl rounded-ee-md bg-surface-secondary px-3.5 py-2.5">
        <Text selectable className="font-body-semibold text-base text-foreground">
          {memberText(turn.prompt)}
        </Text>
      </View>
      {sent ? (
        // Name and size, no preview; the names live in memory only.
        <View testID="ai-sent-files" className="max-w-[88%] items-end gap-1 self-end">
          <Text className="font-body text-xs text-muted">
            {t("ai.attach.sent", { count: sent.count })}
          </Text>
          {sent.items.map((a, i) => (
            <View
              key={i}
              className="flex-row items-center gap-2 rounded-full border border-border px-3 py-1.5"
            >
              <Icon
                as={a.mime.startsWith("image/") ? ImageIcon : FileText}
                size={14}
                color="muted"
              />
              <Text numberOfLines={1} className="shrink font-body text-sm text-foreground">
                {a.name}
              </Text>
              <Text className="font-body text-xs text-muted">{a.size}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {turn.web ? (
        <Text className="self-end font-body text-xs text-muted">{t("mobile.ai.web.asked")}</Text>
      ) : null}

      {turn.promptRefused ? (
        <Text className="font-body text-sm text-muted">{t("mobile.ai.threads.refused")}</Text>
      ) : null}

      {(turn.trail ?? []).map((e, i) =>
        e.kind === "ui" ? (
          // ADR 0037: what Academorix AI did in the app for the person, with Undo for the undo tier.
          <View key={i} className="flex-row flex-wrap items-center gap-2">
            <AiMark size={12} />
            <Text className="font-body text-sm text-muted">
              {t("mobile.ai.ui.step", {
                what: e.args.record?.label
                  ? e.args.record.label
                  : e.args.route
                    ? t.dynamic(`assistant.ui.route.${e.args.route}`, e.args.route)
                    : t.dynamic(`console.assistant.ui.step.${e.action}`, e.action, { what: "" }),
              })}
              {e.status === "unavailable" || e.status === "declined" || e.status === "undone"
                ? ` (${t(`mobile.ai.ui.status.${e.status}`)})`
                : ""}
            </Text>
            {e.tier === "undo" && e.status === "done" && onUndo ? (
              <Button
                accessibilityLabel={t("mobile.ai.ui.undo")}
                testID="ai-ui-undo"
                size="sm"
                variant="ghost"
                className="min-h-11"
                onPress={() => onUndo(e.uiId)}
              >
                <Button.Label>{t("mobile.ai.ui.undo")}</Button.Label>
              </Button>
            ) : null}
          </View>
        ) : (
          <Text key={i} className="font-body text-sm text-muted">
            {e.kind === "ask"
              ? e.answer
                ? t("mobile.ai.ask.answered", { answer: memberText(e.answer) })
                : t("mobile.ai.ask.skipped", { question: memberText(e.question) })
              : e.approved
                ? t("mobile.ai.approval.approved", { title: e.title })
                : t("mobile.ai.approval.declined", { title: e.title })}
          </Text>
        ),
      )}

      <StepProgress
        steps={turn.steps ?? []}
        running={running}
        startedAt={turn.startedAt ?? null}
        workedMs={turn.workedMs ?? null}
      />

      {waiting ? (
        <View className="py-1">
          <AiStatus state="working" seconds={Math.floor((elapsed ?? 0) / 1000)} />
        </View>
      ) : null}

      {turn.ask ? <AskCard key={turn.ask.askId} ask={turn.ask} onAnswer={onAnswer} /> : null}
      {turn.approval ? (
        <ApprovalCard
          key={turn.approval.token}
          approval={turn.approval}
          onPress={onPress}
          {...(onEdit ? { onEdit } : {})}
        />
      ) : null}

      {answerText ? (
        <AiPanel testID="ai-answer">
          <View className="flex-row items-center gap-1.5">
            <AiMark size={14} />
            <Text className="font-body-semibold text-xs text-muted">
              {t("mobile.ai.answer.label")}
            </Text>
          </View>
          <AnswerText text={answerText} />
        </AiPanel>
      ) : null}

      {turn.blocks && turn.blocks.length > 0 && !running ? (
        <AnswerBlocks blocks={turn.blocks} onGuide={onGuide} onOpen={onOpen} />
      ) : null}

      {/* The server's ledger (ai.credits.tokenPriced on, ADR 0038), never the model's words. */}
      {turn.status === "done" && typeof turn.credits === "number" ? (
        <View className="gap-1.5">
          <Text className="font-body text-xs text-muted" testID="ai-turn-credits">
            {t("ai.draftLabel.credits", { count: turn.credits })}
            {typeof turn.remaining === "number" && typeof turn.allowance === "number"
              ? ` · ${t("mobile.ai.credits.left", {
                  remaining: formatNumber(turn.remaining),
                  allowance: formatNumber(turn.allowance),
                })}`
              : ""}
          </Text>
          {typeof turn.allowance === "number" &&
          turn.allowance > 0 &&
          typeof turn.remaining === "number" ? (
            <SpeedBars
              value={((turn.allowance - turn.remaining) / turn.allowance) * 100}
              height={4}
              showValue={false}
              label={t("mobile.ai.credits.usedBar")}
              testID="ai-turn-credits-bar"
            />
          ) : null}
        </View>
      ) : null}
      {turn.status === "done" && turn.nearCap ? (
        <Text accessibilityLiveRegion="polite" className="font-body text-sm text-foreground">
          {t("mobile.ai.credits.nearCap")}
        </Text>
      ) : null}

      {turn.status === "cancelled" ? (
        <Text accessibilityLiveRegion="polite" className="font-body text-sm text-muted">
          {turn.notKept ? t("mobile.ai.threads.notKept") : t("mobile.ai.stopped")}
        </Text>
      ) : null}
      {turn.status === "failed" && turn.failure === "cap" && !turn.notKept ? (
        // Paused at the credit limit (ADR 0038): the state chip with this month's credits.
        <AiStatus state="paused" credits={myCredits.data?.used ?? 0} />
      ) : null}
      {refused ? (
        // The server's typed refusal of the files, in our words, with no retry.
        <Notice tone="danger" title={t(refused.title)} testID="ai-attach-refused">
          {attachmentLineText(refused.body, t)}
        </Notice>
      ) : null}
      {stopped ? (
        // The answer stopped after some text: the text stays above, this says it stopped and why.
        <Notice
          tone="danger"
          title={t("mobile.ai.answerStopped")}
          testID="ai-answer-stopped"
          action={stopped.retry ? retryButton : undefined}
        >
          {why}
        </Notice>
      ) : turn.status === "failed" && !refused ? (
        <Text accessibilityLiveRegion="polite" className="font-body text-sm text-foreground">
          {why}
        </Text>
      ) : null}

      {!running ? (
        <View className="flex-row flex-wrap items-center gap-1">
          {last &&
          // A stopped answer carries Try again in its notice.
          !stopped &&
          !turn.promptRefused &&
          // No retry after a refusal of the files: the same files would be refused again.
          !refused &&
          // No retry after a budget stop: the same question would spend a credit and stop again.
          !(turn.status === "failed" && turn.failure === "budget") &&
          (turn.status !== "done" || turn.agent)
            ? retryButton
            : null}
          {answered && turn.draftId ? (
            <>
              <Button
                isIconOnly
                size="sm"
                className="size-11"
                variant={turn.feedback === "useful" ? "secondary" : "ghost"}
                testID="ai-feedback-up"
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
                className="size-11"
                variant={turn.feedback === "wrong" ? "secondary" : "ghost"}
                testID="ai-feedback-down"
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
              className="size-11"
              variant="ghost"
              testID="ai-share"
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
