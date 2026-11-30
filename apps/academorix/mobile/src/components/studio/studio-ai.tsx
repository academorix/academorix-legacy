import { aiFailureOf, assistantLocale, type StudioAiProposal } from "@academorix/api";
import { useProposeStudioBoardChanges } from "@academorix/api/react";
import type { BoardContent, StudioAiOp } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { Button } from "heroui-native";
import { Send, X } from "lucide-react-native";
import { useRef, useState } from "react";
import { Text, View } from "react-native";

import { AiResult, type AiRunState } from "@/src/components/ai/ai-result";
import { AiMark } from "@/src/components/ui/ai-mark";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Card } from "@/src/components/ui/section";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";
import { FormField } from "@/src/components/ui/form-field";

/*
 * Studio AI on mobile (plan §77, the console's StudioAiBar): AI Proposal → Preview → Apply /
 * Reject. The coach describes a change; the server answers with typed ops validated against this
 * board plus a preview, which the screen draws in place of the board (read-only) until the coach
 * decides. Apply hands the ops back (one undoable edit, saved like any other); Reject discards.
 * Nothing is saved from here. An instruction the assistant suggested (item 13) only fills the
 * field; the coach sends it.
 */
export function StudioAiPanel({
  content,
  initialInstruction,
  fromAssistant = false,
  onPreview,
  onApply,
  onClose,
}: {
  /** The board on screen (unsaved edits included). */
  content: BoardContent;
  /**
   * What the field starts with (item 13): the assistant's hand-off, or a link's `ai` param while
   * ai.studio.agent is on (studio-handoff.ts). It is never sent on its own: the coach reads it
   * and presses Send.
   */
  initialInstruction?: string;
  /** Only an instruction the assistant handed over in the app says it came from the assistant. */
  fromAssistant?: boolean;
  /** Show this board instead of the real one (null = stop previewing). */
  onPreview: (preview: BoardContent | null) => void;
  onApply: (ops: readonly StudioAiOp[]) => void;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const propose = useProposeStudioBoardChanges();
  const online = useIsOnline();
  const suggested = initialInstruction?.trim().slice(0, 500) ?? "";
  const [draft, setDraft] = useState(suggested);
  const [state, setState] = useState<AiRunState>({ status: "idle" });
  const [proposal, setProposal] = useState<StudioAiProposal | null>(null);
  const last = useRef("");

  const discard = () => {
    setProposal(null);
    onPreview(null);
  };
  const ask = (instruction: string) => {
    if (!instruction || propose.isPending || !online) return;
    last.current = instruction;
    discard();
    setState({ status: "running" });
    propose.mutate(
      { content, instruction, locale: assistantLocale(locale) },
      {
        onSuccess: (p) => {
          setState({ status: "idle" });
          setProposal(p);
          onPreview(p.ops.length ? p.preview : null);
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        },
        onError: (e) => {
          setState({ status: "failed", failure: aiFailureOf(e) });
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        },
      },
    );
  };
  const apply = () => {
    if (!proposal) return;
    onApply(proposal.ops);
    discard();
    setDraft("");
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    toast.show({ variant: "success", label: t("mobile.studio.ai.applied") });
  };

  return (
    <Card className="gap-3">
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-row items-center gap-1.5">
          <AiMark size={16} />
          <Text accessibilityRole="header" className="font-heading text-base text-foreground">
            {t("mobile.studio.ai.title")}
          </Text>
        </View>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          className="size-11"
          accessibilityLabel={t("mobile.studio.ai.close")}
          onPress={() => {
            discard();
            onClose();
          }}
        >
          <Icon as={X} size={16} />
        </Button>
      </View>

      <AiResult state={state} onRetry={() => ask(last.current)} />

      {proposal ? (
        <View accessibilityLiveRegion="polite" className="gap-2">
          <View className="self-start">
            <Pill label={t("mobile.studio.ai.label")} icon={null} />
          </View>
          {proposal.ops.length ? (
            <>
              <Text className="font-body text-sm text-foreground">
                {proposal.summary || t("mobile.studio.ai.noSummary")}
              </Text>
              <Text className="font-body text-xs text-muted">
                {t("mobile.studio.ai.changes", { n: proposal.ops.length })}
                {proposal.skipped
                  ? ` · ${t("mobile.studio.ai.skipped", { n: proposal.skipped })}`
                  : ""}
              </Text>
              <View className="flex-row gap-2">
                <Button size="sm" className="min-h-11" onPress={apply}>
                  <Button.Label className="font-body-semibold">
                    {t("mobile.studio.ai.apply")}
                  </Button.Label>
                </Button>
                <Button size="sm" variant="secondary" className="min-h-11" onPress={discard}>
                  <Button.Label className="font-body-semibold">
                    {t("mobile.studio.ai.reject")}
                  </Button.Label>
                </Button>
              </View>
            </>
          ) : (
            <Empty
              compact
              pictogram="session"
              testID="studio.ai.empty"
              title={t("mobile.studio.ai.empty")}
            />
          )}
        </View>
      ) : null}

      {fromAssistant && suggested && !proposal && draft === suggested ? (
        <Text className="font-body text-xs text-muted">{t("mobile.studio.ai.fromAssistant")}</Text>
      ) : null}

      <View className="flex-row items-end gap-2">
        <FormField
          label={t("mobile.studio.ai.input")}
          hideLabel
          className="flex-1"
          value={draft}
          onChangeText={setDraft}
          placeholder={t("mobile.studio.ai.placeholder")}
          inputClassName="font-body"
          inputProps={{
            maxLength: 500,
            returnKeyType: "send",
            onSubmitEditing: () => ask(draft.trim()),
          }}
        />
        <Button
          isIconOnly
          variant={proposal?.ops.length ? "secondary" : "primary"}
          className="size-11"
          accessibilityLabel={t("mobile.studio.ai.send")}
          isDisabled={!draft.trim() || propose.isPending || !online}
          onPress={() => ask(draft.trim())}
        >
          <Icon as={Send} mirror size={18} />
        </Button>
      </View>
      {!online ? (
        <Text testID="studio.ai.offline" className="font-body text-sm text-muted">
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
    </Card>
  );
}
