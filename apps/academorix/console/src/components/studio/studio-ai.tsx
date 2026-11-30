import { assistantLocale, type StudioAiProposal } from "@academorix/api";
import { useProposeStudioBoardChanges } from "@academorix/api/react";
import type { BoardContent, StudioAiOp } from "@academorix/domain";
import { Xmark } from "@gravity-ui/icons";
import { PromptInput } from "@heroui-pro/react/prompt-input";
import { Button, Card, Chip } from "@heroui/react";
import { useState } from "react";

import { AI_FAILURE_KEY, aiFailureOf } from "@/components/dashboard/assistant/ai-errors";
import { notify } from "@/components/platform/notify";
import { useI18n, useT } from "@/components/i18n/i18n";
import { AiMark } from "@/components/platform/ai-mark";

/*
 * Studio AI (plan §77): AI Proposal → Preview → Apply / Reject. The coach describes a change;
 * the server answers with typed ops validated against this board and a preview, which the
 * editor draws in place of the board (read-only) until the coach decides. Apply hands the ops
 * back to the editor (one undoable edit, saved like any other); Reject discards the preview.
 * Nothing is saved from here. An instruction the assistant suggested (item 13) only fills the
 * box; the coach sends it.
 */

export function StudioAiBar({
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
   * What the box starts with (item 13): the assistant's hand-off, or a link's `?ai=` while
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
  const tr = useT();
  const { locale } = useI18n();
  const propose = useProposeStudioBoardChanges();
  const suggested = initialInstruction?.trim().slice(0, 500) ?? "";
  const [draft, setDraft] = useState(suggested);
  const [proposal, setProposal] = useState<StudioAiProposal | null>(null);

  const discard = () => {
    setProposal(null);
    onPreview(null);
  };
  const ask = () => {
    const instruction = draft.trim();
    if (!instruction || propose.isPending) return;
    discard();
    propose.mutate(
      { content, instruction, locale: assistantLocale(locale) },
      {
        onSuccess: (p) => {
          setProposal(p);
          onPreview(p.ops.length ? p.preview : null);
        },
        onError: (e) => notify.danger(tr(AI_FAILURE_KEY[aiFailureOf(e)])),
      },
    );
  };
  const apply = () => {
    if (!proposal) return;
    onApply(proposal.ops);
    discard();
    setDraft("");
    notify.success(tr("console.studio.ai.applied"));
  };

  return (
    <Card className="gap-2 p-3" aria-label={tr("console.studio.ai.title")}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="type-h3 flex items-center gap-1.5">
          <AiMark size={16} />
          {tr("console.studio.ai.title")}
        </h2>
        <Button
          isIconOnly
          aria-label={tr("console.studio.ai.close")}
          size="sm"
          variant="ghost"
          onPress={() => {
            discard();
            onClose();
          }}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
      </div>
      {proposal ? (
        <div className="flex flex-col gap-2" aria-live="polite">
          <Chip className="self-start" color="accent" size="sm" variant="soft">
            <Chip.Label>{tr("console.studio.ai.label")}</Chip.Label>
          </Chip>
          {proposal.ops.length ? (
            <>
              <p className="type-small">{proposal.summary || tr("console.studio.ai.noSummary")}</p>
              <p className="type-caption text-muted">
                {tr("console.studio.ai.changes", { n: proposal.ops.length })}
                {proposal.skipped
                  ? ` · ${tr("console.studio.ai.skipped", { n: proposal.skipped })}`
                  : ""}
              </p>
              <div className="flex gap-2">
                <Button size="sm" onPress={apply}>
                  {tr("console.studio.ai.apply")}
                </Button>
                <Button size="sm" variant="secondary" onPress={discard}>
                  {tr("console.studio.ai.reject")}
                </Button>
              </div>
            </>
          ) : (
            <p className="type-small text-muted">{tr("console.studio.ai.empty")}</p>
          )}
        </div>
      ) : null}
      {fromAssistant && suggested && !proposal && draft === suggested ? (
        <p className="type-small text-muted">{tr("console.studio.ai.fromAssistant")}</p>
      ) : null}
      <PromptInput
        className="w-full"
        size="sm"
        status={propose.isPending ? "streaming" : "ready"}
        value={draft}
        onSubmit={ask}
        onValueChange={setDraft}
      >
        <PromptInput.Shell>
          <PromptInput.Content>
            <PromptInput.TextArea
              aria-label={tr("console.studio.ai.input")}
              maxLength={500}
              placeholder={tr("console.studio.ai.placeholder")}
            />
          </PromptInput.Content>
          <PromptInput.Toolbar>
            <PromptInput.ToolbarEnd>
              <PromptInput.Send aria-label={tr("console.studio.ai.send")} />
            </PromptInput.ToolbarEnd>
          </PromptInput.Toolbar>
        </PromptInput.Shell>
      </PromptInput>
    </Card>
  );
}
