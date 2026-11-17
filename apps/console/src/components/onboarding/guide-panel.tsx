import { assistantLocale, type Answers } from "@academorix/api";
import { useAiSettings, useAssistantRun } from "@academorix/api/react";
import { decodeGuideValue, isGuideStep, type GuideValue } from "@academorix/domain";
import { Check, Xmark } from "@gravity-ui/icons";
import { ChatConversation } from "@heroui-pro/react/chat-conversation";
import { ChatLoader } from "@heroui-pro/react/chat-loader";
import { ChatMessage } from "@heroui-pro/react/chat-message";
import { PromptInput } from "@heroui-pro/react/prompt-input";
import { Sheet } from "@heroui-pro/react/sheet";
import { TextShimmer } from "@heroui-pro/react/text-shimmer";
import { Button, Chip } from "@heroui/react";
import { useState } from "react";

import { AI_FAILURE_KEY, aiFailureOf } from "@/components/dashboard/assistant/ai-errors";
import { OverlaySheet } from "@/components/dashboard/drawer";
import { useI18n } from "@/lib/i18n";
import { AiMark } from "@/components/platform/ai-mark";

/*
 * AI-guided onboarding (row 20.20, owner asks 2026-10-17 §5): an optional chat beside the
 * academy journey's form. The founder describes the academy; the assistant
 * (`onboarding.guide`) proposes answers for the current step; each proposal is applied only when
 * the founder presses "Use", and the step's own Continue still does every write. Hidden when the
 * academy's AI is off or the step has no guide — the manual form is always complete on its own.
 */

interface Proposal {
  key: string;
  value: GuideValue;
}

interface Turn {
  id: number;
  prompt: string;
  status: "pending" | "done" | "failed";
  reply?: string;
  proposals?: Proposal[];
  error?: string;
}

export function GuidePanel({
  stepId,
  onApply,
}: {
  stepId: string;
  /** Merge accepted answers into the step's draft (the runner remounts the form with them). */
  onApply: (patch: Answers) => void;
}) {
  const { t, locale } = useI18n();
  const ai = useAiSettings();
  const run = useAssistantRun();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [used, setUsed] = useState<Set<string>>(new Set());

  if (!isGuideStep(stepId) || !ai.data?.enabled) return null;

  const patchTurn = (id: number, p: Partial<Turn>) =>
    setTurns((ts) => ts.map((x) => (x.id === id ? { ...x, ...p } : x)));

  function ask(text: string) {
    const prompt = text.trim();
    if (!prompt || run.isPending) return;
    const id = Date.now();
    setTurns((ts) => [...ts, { id, prompt, status: "pending" }]);
    setDraft("");
    run.mutate(
      {
        capability: "onboarding.guide",
        subjectId: stepId,
        locale: assistantLocale(locale),
        text: prompt,
      },
      {
        onSuccess: (r) =>
          patchTurn(id, {
            status: "done",
            reply: r.text,
            proposals: r.suggestions.flatMap((s) => {
              const value = decodeGuideValue(stepId, s.key, s.value);
              return value === undefined ? [] : [{ key: s.key, value }];
            }),
          }),
        onError: (e) =>
          patchTurn(id, { status: "failed", error: t(AI_FAILURE_KEY[aiFailureOf(e)]) }),
      },
    );
  }

  function apply(turn: number, ps: readonly Proposal[]) {
    if (!ps.length) return;
    onApply(Object.fromEntries(ps.map((p) => [p.key, p.value])));
    setUsed((u) => new Set([...u, ...ps.map((p) => `${turn}:${p.key}`)]));
  }

  const show = (v: GuideValue) => (Array.isArray(v) ? v.join(", ") : v);

  return (
    <>
      <div className="flex justify-end">
        <Button
          className="min-h-11 gap-1.5 sm:min-h-8"
          data-testid="onb-guide-open"
          size="sm"
          variant="secondary"
          onPress={() => setOpen(true)}
        >
          <AiMark size={14} />
          {t("console.onb.guide.open")}
        </Button>
      </div>
      <OverlaySheet
        ariaLabel={t("console.onb.guide.title")}
        isOpen={open}
        size="sm"
        onOpenChange={setOpen}
      >
        <Sheet.Header className="flex flex-row items-start gap-3 border-b border-separator pt-[max(1rem,env(safe-area-inset-top))] pb-3">
          <span
            aria-hidden
            className="grid size-9 shrink-0 place-items-center rounded-surface bg-surface-secondary text-(--mark)"
          >
            <AiMark size={16} />
          </span>
          <div className="min-w-0 flex-1">
            <Sheet.Heading className="type-h3 truncate">
              {t("console.onb.guide.title")}
            </Sheet.Heading>
            <Chip className="mt-1" size="sm" variant="soft">
              {t("console.assistant.aiLabel")}
            </Chip>
          </div>
          <Button
            isIconOnly
            aria-label={t("console.assistant.close")}
            className="-me-1.5 size-11 shrink-0 sm:size-9"
            size="sm"
            variant="ghost"
            onPress={() => setOpen(false)}
          >
            <Xmark aria-hidden className="size-4" />
          </Button>
        </Sheet.Header>

        <Sheet.Body className="flex min-h-0 flex-1 flex-col overflow-hidden p-0">
          <ChatConversation className="min-h-0 flex-1">
            <ChatConversation.Content className="flex-col gap-6 px-4 py-4">
              <p className="type-small text-muted">{t("console.onb.guide.intro")}</p>
              <ol
                aria-label={t("console.onb.guide.title")}
                aria-live="polite"
                className="flex flex-col gap-6"
              >
                {turns.map((turn) => {
                  const fresh = (turn.proposals ?? []).filter(
                    (p) => !used.has(`${turn.id}:${p.key}`),
                  );
                  return (
                    <li key={turn.id} className="flex flex-col gap-4">
                      <ChatMessage.User>
                        <ChatMessage.Bubble>
                          <ChatMessage.Content>{turn.prompt}</ChatMessage.Content>
                        </ChatMessage.Bubble>
                      </ChatMessage.User>
                      <ChatMessage.Assistant data-testid="onb-guide-reply">
                        <ChatMessage.Avatar show alt={t("console.assistant.avatar")} fallback="✦" />
                        <ChatMessage.Body className="space-y-3">
                          {turn.status === "pending" ? (
                            <div className="flex items-center gap-2 type-small" role="status">
                              <TextShimmer className="text-muted">
                                {t("console.assistant.thinking")}
                              </TextShimmer>
                              <ChatLoader.Dots aria-hidden />
                            </div>
                          ) : turn.status === "failed" ? (
                            <ChatMessage.Content className="text-danger" role="alert">
                              {turn.error}
                            </ChatMessage.Content>
                          ) : (
                            <>
                              {turn.reply ? (
                                <ChatMessage.Content className="whitespace-pre-wrap">
                                  {turn.reply}
                                </ChatMessage.Content>
                              ) : null}
                              {turn.proposals?.length ? (
                                <section
                                  aria-label={t("console.onb.guide.proposals")}
                                  className="space-y-2 rounded-surface bg-surface-secondary px-3 py-3"
                                >
                                  <h3 className="type-label text-muted">
                                    {t("console.onb.guide.proposals")}
                                  </h3>
                                  <ul className="space-y-2">
                                    {turn.proposals.map((p) => {
                                      const done = used.has(`${turn.id}:${p.key}`);
                                      return (
                                        <li key={p.key} className="flex items-center gap-2">
                                          <div className="min-w-0 flex-1">
                                            <p className="type-small text-muted">
                                              {t.dynamic(`console.onb.guide.field.${p.key}`, p.key)}
                                            </p>
                                            <p className="truncate type-small font-medium">
                                              {show(p.value)}
                                            </p>
                                          </div>
                                          <Button
                                            aria-label={t("console.onb.guide.useField", {
                                              field: t.dynamic(
                                                `console.onb.guide.field.${p.key}`,
                                                p.key,
                                              ),
                                            })}
                                            className="min-h-11 shrink-0 sm:min-h-8"
                                            isDisabled={done}
                                            size="sm"
                                            variant={done ? "ghost" : "secondary"}
                                            onPress={() => apply(turn.id, [p])}
                                          >
                                            {done ? (
                                              <Check aria-hidden className="size-3.5" />
                                            ) : null}
                                            {done
                                              ? t("console.onb.guide.used")
                                              : t("console.onb.guide.use")}
                                          </Button>
                                        </li>
                                      );
                                    })}
                                  </ul>
                                  {fresh.length > 1 ? (
                                    <Button
                                      className="min-h-11 sm:min-h-8"
                                      size="sm"
                                      onPress={() => apply(turn.id, fresh)}
                                    >
                                      {t("console.onb.guide.useAll")}
                                    </Button>
                                  ) : null}
                                </section>
                              ) : (
                                <p className="type-small text-muted">
                                  {t("console.onb.guide.none")}
                                </p>
                              )}
                            </>
                          )}
                        </ChatMessage.Body>
                      </ChatMessage.Assistant>
                    </li>
                  );
                })}
              </ol>
            </ChatConversation.Content>
            <ChatConversation.ScrollAnchor />
          </ChatConversation>
        </Sheet.Body>

        <Sheet.Footer className="flex-col items-stretch gap-2 border-t border-separator pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <PromptInput
            className="w-full"
            size="sm"
            status={run.isPending ? "streaming" : "ready"}
            value={draft}
            onSubmit={() => ask(draft)}
            onValueChange={setDraft}
          >
            <PromptInput.Shell>
              <PromptInput.Content>
                <PromptInput.TextArea
                  aria-label={t("console.onb.guide.input")}
                  data-testid="onb-guide-input"
                  maxLength={2000}
                  placeholder={t.dynamic(
                    `console.onb.guide.placeholder.${stepId}`,
                    t("console.onb.guide.input"),
                  )}
                />
              </PromptInput.Content>
              <PromptInput.Toolbar>
                <PromptInput.ToolbarEnd>
                  <PromptInput.Send aria-label={t("console.assistant.send")} />
                </PromptInput.ToolbarEnd>
              </PromptInput.Toolbar>
            </PromptInput.Shell>
            <PromptInput.Footer>{t("console.onb.guide.footer")}</PromptInput.Footer>
          </PromptInput>
        </Sheet.Footer>
      </OverlaySheet>
    </>
  );
}
