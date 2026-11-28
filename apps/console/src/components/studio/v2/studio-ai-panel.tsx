import { assistantLocale } from "@academorix/api";
import { useDraftStudioSession, useProposeStudioBoardChanges } from "@academorix/api/react";
import {
  changedByName,
  keepable,
  PLAN_PHASES,
  type BoardContent,
  type PlanPhase,
  type StudioDraft,
} from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { CircleCheck, TriangleExclamation } from "@gravity-ui/icons";
import { ChainOfThought } from "@heroui-pro/react/chain-of-thought";
import { PromptInput } from "@heroui-pro/react/prompt-input";
import { PromptSuggestion } from "@heroui-pro/react/prompt-suggestion";
import { Button, Card, Chip } from "@heroui/react";
import { useRef, useState } from "react";

import {
  AI_FAILURE_KEY,
  aiFailureOf,
  type AiFailure,
} from "@/components/dashboard/assistant/ai-errors";
import { Notice } from "@/components/platform/notice";
import { AiAction } from "@/components/platform/ai-action";
import { AiDraftLabel } from "@/components/platform/ai-draft-label";
import { AiMark } from "@/components/platform/ai-mark";
import { AiThinking } from "@/components/platform/ai-thinking";
import { notify } from "@/components/platform/notify";
import { useI18n, useT } from "@/lib/i18n";

import { phaseWord } from "../studio-words";
import { sessionDraftSteps, workedSeconds } from "./studio-v2-model";

const isPlanPhase = (v: string): v is PlanPhase => (PLAN_PHASES as readonly string[]).includes(v);

/** Starting points for "Ask" on a field board (AssistantStudio): one tap fills the box, never sends. */
const SUGGESTIONS: readonly AcademorixMessageKey[] = [
  "console.studio.ai.suggest.press",
  "console.studio.ai.suggest.width",
  "console.studio.ai.suggest.rondo",
];

/**
 * The AI tab's lasting states (AssistantStudio): out of credits (paused until they renew), off for
 * the academy, or not allowed for this person. Shown in the tab, not only as a toast, with who to ask.
 */
const STATE_OF: Partial<Record<AiFailure, "paused" | "off" | "denied">> = {
  budget: "paused",
  cap: "paused",
  off: "off",
  notConfigured: "off",
  denied: "denied",
};
import type { AiDrafts, DraftBlock } from "./use-ai-drafts";

/*
 * The AI tab of Coach Studio v2 (plan §7, §11, ADR 0039). Two ways in: "Draft a session"
 * (`ai.studio.sessionDraft`: warm-up, drills, game, cool-down from the team's goals and its last
 * sessions, a board draft per drill) and "Ask" (the existing proposal: one change on this board).
 * While it works: the thinking bars and the steps; after: "Worked for 6s", the drafts per drill
 * with Keep one / Keep all / Stop, a conflict mark when someone else changed a drafted element
 * ("Changed by Sara, check again" — Keep disabled), and the credits used so far. Keep runs the
 * editor's `keepAiDraft` (acceptProposal: one batch, source `ai`). Nothing is saved from here.
 */
export function StudioAiPanel({
  content,
  teamId,
  sessionDraftOn,
  ai,
  readOnly,
  initialInstruction,
  onPreview,
  onKeep,
  onKeepBlock,
}: {
  content: BoardContent;
  teamId: string | null;
  sessionDraftOn: boolean;
  ai: AiDrafts;
  readOnly: boolean;
  initialInstruction?: string;
  onPreview(board: BoardContent | null): void;
  /** Commit these drafts (one batch each, source `ai`); returns the ids that were kept. */
  onKeep(drafts: readonly StudioDraft[]): string[];
  /** Set / sequence boards: add this block to the builder (one batch, source `ai`). */
  onKeepBlock(block: DraftBlock): boolean;
}) {
  const t = useT();
  const { locale } = useI18n();
  const session = useDraftStudioSession();
  const propose = useProposeStudioBoardChanges();
  const [text, setText] = useState(initialInstruction?.trim().slice(0, 500) ?? "");
  const started = useRef(0);
  const [worked, setWorked] = useState<number | null>(null);
  const [blocked, setBlocked] = useState<"paused" | "off" | "denied" | null>(null);
  const [lastSession, setLastSession] = useState<{
    consented: number;
    withheld: number;
    blocks: number;
  } | null>(null);
  const field = content.mode === "field";
  const pending = session.isPending || propose.isPending;

  const begin = () => {
    started.current = Date.now();
    setWorked(null);
    setBlocked(null);
    ai.setWorking(true);
    onPreview(null);
  };
  const end = () => {
    ai.setWorking(false);
    setWorked(workedSeconds(started.current, Date.now()));
  };
  const fail = (e: unknown) => {
    end();
    const kind = aiFailureOf(e);
    const state = STATE_OF[kind] ?? null;
    setBlocked(state);
    if (!state) notify.danger(t(AI_FAILURE_KEY[kind]));
  };

  const draftSession = () => {
    if (!teamId || pending) return;
    begin();
    session.mutate(
      {
        teamId,
        content: field ? content : null,
        focus: text.trim() || null,
        locale: assistantLocale(locale),
      },
      {
        onSuccess: (r) => {
          end();
          ai.fromSessionDraft(r, content);
          setLastSession({ consented: r.consented, withheld: r.withheld, blocks: r.blocks.length });
        },
        onError: fail,
      },
    );
  };
  const ask = () => {
    const instruction = text.trim();
    if (!instruction || pending || !field) return;
    begin();
    propose.mutate(
      { content, instruction, locale: assistantLocale(locale) },
      {
        onSuccess: (p) => {
          end();
          ai.fromProposal(p, content);
          setText("");
        },
        onError: fail,
      },
    );
  };

  const keep = (ds: readonly StudioDraft[]) => {
    onPreview(null);
    const kept = onKeep(ds.filter(keepable));
    if (kept.length) {
      ai.markKept(kept);
      notify.success(t("console.studio.ai.kept", { count: kept.length }));
    }
    if (kept.length < ds.length) notify.danger(t("console.studio.ai.keepFailed"));
  };
  const stop = () => {
    onPreview(null);
    ai.stop();
  };

  const open = ai.drafts.filter((d) => d.status === "ready" || d.status === "changed");
  const keepAll = ai.drafts.filter(keepable);
  const blocks = ai.blocks.filter((b) => b.status === "ready");
  const steps = sessionDraftSteps(pending ? "working" : "done", lastSession);

  if (readOnly) return <p className="type-small text-muted">{t("console.studio.ai.readOnly")}</p>;
  // Set and sequence boards draft through the session draft only.
  if (!field && !(sessionDraftOn && teamId))
    return <p className="type-small text-muted">{t("console.studio.ai.v2.needsTeam")}</p>;

  return (
    <section
      aria-label={t("console.studio.ai.title")}
      className="flex flex-col gap-3"
      data-slot="studio-ai-panel"
    >
      <h2 className="type-h3 flex items-center gap-1.5">
        <AiMark size={16} />
        {t("console.studio.ai.title")}
      </h2>

      {blocked ? (
        <Notice
          kind={blocked === "paused" ? "warning" : "info"}
          title={t(`console.studio.ai.state.${blocked}`)}
        >
          {t(`console.studio.ai.state.${blocked}Body`)}
        </Notice>
      ) : null}

      {field && !text.trim() && !pending && !blocked ? (
        <PromptSuggestion aria-label={t("console.studio.ai.suggest.label")}>
          <PromptSuggestion.Items className="flex flex-wrap gap-1.5">
            {SUGGESTIONS.map((k) => (
              <PromptSuggestion.Item
                key={k}
                className="w-auto"
                showEndIcon={false}
                onPress={() => setText(t(k))}
              >
                <span className="inline-flex items-center gap-1.5">
                  <AiMark size={12} />
                  <span className="type-small">{t(k)}</span>
                </span>
              </PromptSuggestion.Item>
            ))}
          </PromptSuggestion.Items>
        </PromptSuggestion>
      ) : null}

      <PromptInput
        className="w-full"
        size="sm"
        status={pending ? "streaming" : "ready"}
        value={text}
        onSubmit={field ? ask : draftSession}
        onValueChange={setText}
      >
        <PromptInput.Shell>
          <PromptInput.Content>
            <PromptInput.TextArea
              aria-label={t("console.studio.ai.input")}
              maxLength={500}
              placeholder={t(
                field ? "console.studio.ai.placeholder" : "console.studio.ai.v2.focusPlaceholder",
              )}
            />
          </PromptInput.Content>
          <PromptInput.Toolbar>
            <PromptInput.ToolbarEnd>
              <PromptInput.Send aria-label={t("console.studio.ai.send")} />
            </PromptInput.ToolbarEnd>
          </PromptInput.Toolbar>
        </PromptInput.Shell>
      </PromptInput>

      {sessionDraftOn && teamId ? (
        <AiAction
          action={t("console.studio.ai.v2.draftSession")}
          isDisabled={pending}
          used={!!lastSession}
          working={session.isPending}
          onPress={draftSession}
        />
      ) : null}

      {pending || worked !== null ? (
        <div aria-live="polite" className="flex flex-col gap-1.5" data-slot="studio-ai-steps">
          {pending ? <AiThinking label={t("console.studio.ai.v2.thinking")} /> : null}
          {session.isPending || lastSession ? (
            <ChainOfThought aria-label={t("console.studio.ai.v2.stepsLabel")} isStreaming={pending}>
              <ChainOfThought.Trigger className="type-small text-muted">
                {pending
                  ? t("console.studio.ai.v2.thinking")
                  : t("console.studio.ai.v2.worked", { seconds: worked ?? 0 })}
              </ChainOfThought.Trigger>
              <ChainOfThought.Content>
                <ChainOfThought.Steps>
                  {steps.map((s) => (
                    <ChainOfThought.Step key={s.key} label={t(s.label, s.values)}>
                      <span className="type-caption flex items-center gap-1 text-muted">
                        {s.state === "done" ? (
                          <CircleCheck aria-hidden className="size-3.5 text-success" />
                        ) : (
                          <AiMark size={12} working />
                        )}
                        {s.state === "done"
                          ? t("console.studio.ai.v2.stepDone")
                          : t("console.studio.ai.v2.stepWorking")}
                      </span>
                    </ChainOfThought.Step>
                  ))}
                </ChainOfThought.Steps>
              </ChainOfThought.Content>
            </ChainOfThought>
          ) : !pending ? (
            <p className="type-small text-muted">
              {t("console.studio.ai.v2.worked", { seconds: worked ?? 0 })}
            </p>
          ) : null}
        </div>
      ) : null}

      {ai.objectives && (open.length || blocks.length) ? (
        <p className="type-small">
          <span className="font-semibold">{t("console.studio.ai.v2.objectives")}</span>{" "}
          {ai.objectives}
        </p>
      ) : null}

      {open.length ? (
        <ul aria-label={t("console.studio.ai.v2.drafts")} className="flex flex-col gap-2">
          {open.map((d) => (
            <DraftCard
              key={d.id}
              draft={d}
              preview={ai.blocks.find((b) => b.draftId === d.id)?.preview ?? null}
              onDiscard={() => ai.discard(d.id)}
              onKeep={() => keep([d])}
              onPreview={onPreview}
            />
          ))}
        </ul>
      ) : null}

      {!field && blocks.length ? (
        <ul aria-label={t("console.studio.ai.v2.drafts")} className="flex flex-col gap-2">
          {blocks.map((b) => (
            <li key={b.id}>
              <Card className="gap-1.5 p-2.5">
                <p className="type-small font-semibold">{b.title}</p>
                <p className="type-caption text-muted">
                  {isPlanPhase(b.phase) ? phaseWord(t, b.phase) : b.phase} ·{" "}
                  {t("console.studio.ai.v2.minutes", { n: b.durationMin })}
                </p>
                {b.notes ? <p className="type-small whitespace-pre-line">{b.notes}</p> : null}
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onPress={() => {
                      if (onKeepBlock(b)) ai.markBlockKept(b.id);
                      else notify.danger(t("console.studio.ai.keepFailed"));
                    }}
                  >
                    {t("console.studio.ai.v2.keep")}
                  </Button>
                  <Button size="sm" variant="ghost" onPress={() => ai.discard(b.id)}>
                    {t("console.studio.ai.v2.discard")}
                  </Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      ) : null}

      {open.length || blocks.length || pending ? (
        <div className="flex flex-wrap gap-2">
          {field && open.length ? (
            <Button isDisabled={!keepAll.length} size="sm" onPress={() => keep(keepAll)}>
              {t("console.studio.ai.v2.keepAll", { count: keepAll.length })}
            </Button>
          ) : null}
          <Button size="sm" variant="secondary" onPress={stop}>
            {t("console.studio.ai.v2.stop")}
          </Button>
        </div>
      ) : null}

      {ai.credits ? <AiDraftLabel credits={ai.credits} /> : null}
    </section>
  );
}

function DraftCard({
  draft,
  preview,
  onKeep,
  onDiscard,
  onPreview,
}: {
  draft: StudioDraft;
  preview: BoardContent | null;
  onKeep(): void;
  onDiscard(): void;
  onPreview(b: BoardContent | null): void;
}) {
  const t = useT();
  const changed = draft.status === "changed";
  return (
    <li>
      <Card
        className="gap-1.5 p-2.5"
        data-draft-status={draft.status}
        onMouseEnter={preview && !changed ? () => onPreview(preview) : undefined}
        onMouseLeave={preview ? () => onPreview(null) : undefined}
      >
        <div className="flex items-start justify-between gap-2">
          <p className="type-small font-semibold">
            {draft.title || t("console.studio.ai.noSummary")}
          </p>
          <Chip size="sm" variant="soft">
            <AiMark size={12} />
            <Chip.Label>{t("console.studio.ai.label")}</Chip.Label>
          </Chip>
        </div>
        {draft.summary && draft.summary !== draft.title ? (
          <p className="type-small text-muted">{draft.summary}</p>
        ) : null}
        <p className="type-caption text-muted">
          {t("console.studio.ai.changes", { n: draft.ops.length })}
        </p>
        {changed ? (
          <p
            className="type-small flex items-center gap-1 text-warning"
            data-slot="draft-conflict"
            role="status"
          >
            <TriangleExclamation aria-hidden className="size-3.5" />
            {t("console.studio.ai.v2.changedBy", {
              name: changedByName(draft, t("console.studio.ai.v2.someoneElse")),
            })}
          </p>
        ) : null}
        <div className="flex gap-2">
          <Button
            aria-label={t("console.studio.ai.v2.keepOne", { title: draft.title })}
            isDisabled={!keepable(draft)}
            size="sm"
            onPress={onKeep}
          >
            {t("console.studio.ai.v2.keep")}
          </Button>
          {preview && !changed ? (
            <Button size="sm" variant="ghost" onPress={() => onPreview(preview)}>
              {t("console.studio.ai.v2.preview")}
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" onPress={onDiscard}>
            {t("console.studio.ai.v2.discard")}
          </Button>
        </div>
      </Card>
    </li>
  );
}
