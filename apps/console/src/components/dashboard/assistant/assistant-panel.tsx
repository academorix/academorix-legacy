import type { AssistantKind, AssistantSavedRequest } from "@academorix/api";
import { useApi } from "@academorix/api/react";
import {
  Bell,
  CircleCheck,
  ClockArrowRotateLeft,
  Comments,
  Display,
  LayoutHeaderCellsLarge,
  ListCheck,
  Person,
  Persons,
  Sparkles,
  Xmark,
} from "@gravity-ui/icons";
import { ChainOfThought } from "@heroui-pro/react/chain-of-thought";
import { ChatConversation } from "@heroui-pro/react/chat-conversation";
import { ChatListView } from "@heroui-pro/react/chat-list-view";
import { ChatLoader } from "@heroui-pro/react/chat-loader";
import { ChatMessage } from "@heroui-pro/react/chat-message";
import { ChatMessageActions } from "@heroui-pro/react/chat-message-actions";
import { ChatSource } from "@heroui-pro/react/chat-source";
import { ChatTool } from "@heroui-pro/react/chat-tool";
import { PromptInput } from "@heroui-pro/react/prompt-input";
import { PromptSuggestion } from "@heroui-pro/react/prompt-suggestion";
import { Sheet } from "@heroui-pro/react/sheet";
import { TextShimmer } from "@heroui-pro/react/text-shimmer";
import { Button, Chip } from "@heroui/react";
import { errorSentence, notify } from "@/components/platform/notify";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { clsx } from "clsx";
import { useEffect, useRef, useState, type ComponentType, type SVGProps } from "react";

import { useI18n, useT } from "@/lib/i18n";

import { OverlaySheet } from "../drawer";
import { useAssistant, useCurrentAssistantContext } from "./assistant-context";
import { ASSISTANT_ABILITIES, contextLabel, ENGINE_STEPS, suggestedPrompts } from "./prompts";

/*
 * The Academorix Assistant panel — the console's one AI surface (no AI pages, no sidebar
 * items). A floating right drawer at ≥ 900px, a bottom sheet below (OverlaySheet). Built from
 * HeroUI Pro's AI components: ChatConversation + ChatMessage for the thread, PromptInput +
 * PromptSuggestion for the composer, ChatLoader / TextShimmer while a request saves,
 * ChatSource for the record it is about, ChainOfThought for the Engine preview and ChatTool
 * cards for "What I can do".
 *
 * There is no engine yet, and the panel never pretends otherwise: a prompt is recorded
 * through `assistantInterest` and answered with a fixed "coming soon — we saved your
 * request" note. The ChainOfThought is labelled a preview of the steps the Engine *will*
 * take — nothing runs. "Notify me" puts the user on the launch list. The thread lives for
 * the browser session (sessionStorage), like a real chat.
 */

const WAITLIST_KEY = ["assistant", "waitlist"] as const;
const REQUESTS_KEY = ["assistant", "requests"] as const;
const THREAD_KEY = "academorix.console.assistant.thread";
/** The "saving" state stays up at least this long, so it reads as a step, not a flicker. */
const MIN_SAVING_MS = 600;

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

const ABILITY_ICON: Record<AssistantKind, Icon> = {
  coach: Persons,
  academy: LayoutHeaderCellsLarge,
  athlete: Person,
  parent: Bell,
};

const KIND_ICON: Readonly<Record<string, Icon>> = {
  athlete: Person,
  team: Persons,
  register: ListCheck,
  thread: Comments,
  dashboard: Display,
};

interface Turn {
  id: number;
  prompt: string;
  status: "saving" | "saved" | "failed";
  /** What the request was about when it was sent (already sanitized), for the source chip. */
  about: { kind: string | null; label: string | null };
}

function readThread(): Turn[] {
  try {
    const raw = window.sessionStorage.getItem(THREAD_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Turn[];
    // A request still saving when the tab reloaded has no known outcome: show it as failed.
    return Array.isArray(parsed)
      ? parsed.map((x) => (x.status === "saving" ? { ...x, status: "failed" as const } : x))
      : [];
  } catch {
    return [];
  }
}

function writeThread(turns: readonly Turn[]) {
  try {
    window.sessionStorage.setItem(THREAD_KEY, JSON.stringify(turns.slice(-30)));
  } catch {
    /* storage blocked — the thread lasts while the console is open */
  }
}

export function AssistantPanel() {
  const t = useT();
  const { formatLocale } = useI18n();
  const { isOpen, close, request } = useAssistant();
  const ctx = useCurrentAssistantContext();
  const api = useApi();
  const qc = useQueryClient();
  const waitlist = useQuery({ queryKey: WAITLIST_KEY, queryFn: () => api.assistantWaitlist() });
  const recent = useQuery({
    queryKey: REQUESTS_KEY,
    queryFn: () => api.assistantRequests({ limit: 5 }),
    enabled: isOpen,
  });
  const notifying = waitlist.data?.notifying ?? false;
  const [draft, setDraft] = useState("");
  const [assistant, setAssistant] = useState<AssistantKind | null>(null);
  const [turns, setTurns] = useState<Turn[]>(readThread);
  const seq = useRef(turns.reduce((m, x) => Math.max(m, x.id), 0));
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => writeThread(turns), [turns]);

  const record = useMutation({
    mutationFn: (input: { prompt: string; notify: boolean }) =>
      api.assistantInterest({
        idempotencyKey: crypto.randomUUID(),
        context: { route: ctx.route, kind: ctx.kind, recordId: ctx.recordId },
        prompt: input.prompt,
        assistant,
        notify: input.notify,
      }),
    onSuccess: (res) => qc.setQueryData(WAITLIST_KEY, { notifying: res.notifying }),
  });

  const settle = (id: number, status: Turn["status"], startedAt: number) => {
    const wait = Math.max(0, MIN_SAVING_MS - (Date.now() - startedAt));
    window.setTimeout(
      () => setTurns((ts) => ts.map((x) => (x.id === id ? { ...x, status } : x))),
      wait,
    );
  };

  const send = (text: string) => {
    const prompt = text.trim();
    if (!prompt) return;
    const id = ++seq.current;
    const startedAt = Date.now();
    setTurns((ts) => [
      ...ts,
      { id, prompt, status: "saving", about: { kind: ctx.kind, label: ctx.label } },
    ]);
    setDraft("");
    record.mutate(
      { prompt, notify: false },
      {
        onSuccess: () => {
          settle(id, "saved", startedAt);
          void qc.invalidateQueries({ queryKey: REQUESTS_KEY });
        },
        onError: () => settle(id, "failed", startedAt),
      },
    );
  };

  const retry = (turn: Turn) => {
    setTurns((ts) => ts.filter((x) => x.id !== turn.id));
    send(turn.prompt);
  };

  const focusComposer = () =>
    panelRef.current
      ?.closest('[role="dialog"]')
      ?.querySelector<HTMLTextAreaElement>('[data-testid="assistant-input"]')
      ?.focus();

  // A "✨ Summarise" chip (or ⌘J) opened us: prefill, or send the chip's prompt.
  useEffect(() => {
    if (!request) return;
    if (request.assistant) setAssistant(request.assistant);
    if (request.prompt && request.send) send(request.prompt);
    else if (request.prompt) setDraft(request.prompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.at]);

  // ⌘J / the ✨ button: land in the composer (not on touch screens — no surprise keyboard).
  useEffect(() => {
    if (!isOpen || !window.matchMedia("(pointer: fine)").matches) return;
    const timer = window.setTimeout(focusComposer, 120);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  const notifyList = () =>
    record.mutate(
      { prompt: "", notify: true },
      {
        onSuccess: () => notify.success(t("console.assistant.onList")),
        onError: (e) => notify.danger(errorSentence(e)),
      },
    );

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      notify.danger(t("console.assistant.copyFailed"));
    }
  };

  const prompts = suggestedPrompts(ctx, t);
  const here = contextLabel(ctx, t);
  const ability = ASSISTANT_ABILITIES.find((a) => a.id === assistant);
  const replyText = `${t("console.assistant.reply.title")} — ${t("console.assistant.reply.saved")} ${t("console.assistant.reply.detail")}`;

  return (
    <OverlaySheet
      ariaLabel={t("console.assistant.title")}
      isOpen={isOpen}
      size="sm"
      onOpenChange={(o) => !o && close()}
    >
      <Sheet.Header className="flex flex-row items-start gap-3 border-b border-separator pt-[max(1rem,env(safe-area-inset-top))] pb-3">
        <span
          aria-hidden
          className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-secondary text-(--mark)"
        >
          <Sparkles className="size-4" />
        </span>
        <div ref={panelRef} className="min-w-0 flex-1">
          <Sheet.Heading className="type-h3 truncate">{t("console.assistant.title")}</Sheet.Heading>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <Chip size="sm" variant="soft">
              {t("console.assistant.comingSoon")}
            </Chip>
            {here ? (
              <span className="min-w-0" data-testid="assistant-context">
                <ContextSource kind={ctx.kind} label={here} />
              </span>
            ) : null}
          </div>
        </div>
        <Button
          isIconOnly
          aria-label={t("console.assistant.close")}
          className="-me-1.5 size-11 shrink-0 sm:size-9"
          size="sm"
          variant="ghost"
          onPress={close}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
      </Sheet.Header>

      <Sheet.Body className="flex min-h-0 flex-1 flex-col overflow-hidden p-0">
        <ChatConversation className="min-h-0 flex-1">
          <ChatConversation.Content className="flex-col gap-6 px-4 py-4">
            {/* The welcome — what the assistant will do — then the thread under it. */}
            <section aria-labelledby="assistant-abilities" className="space-y-2">
              <h3 className="type-label text-muted" id="assistant-abilities">
                {t("console.assistant.abilities")}
              </h3>
              <div className="flex flex-col gap-2">
                {ASSISTANT_ABILITIES.map((a) => {
                  const AbilityIcon = ABILITY_ICON[a.id];
                  const on = assistant === a.id;
                  return (
                    <ChatTool
                      key={a.id}
                      active={false}
                      className={clsx(on && "ring-1 ring-(--mark)")}
                      data-testid={`assistant-ability-${a.id}`}
                      state="input-available"
                      toolName={t(a.title)}
                    >
                      <ChatTool.Trigger>
                        <ChatTool.StatusIcon>
                          <AbilityIcon aria-hidden className="size-4 text-(--mark)" />
                        </ChatTool.StatusIcon>
                        <span className="min-w-0 flex-1 truncate text-start font-medium">
                          {t(a.title)}
                        </span>
                        <Chip size="sm" variant="soft">
                          {on ? <CircleCheck aria-hidden className="size-3" /> : null}
                          {t("console.assistant.comingSoon")}
                        </Chip>
                      </ChatTool.Trigger>
                      <ChatTool.Content>
                        <div className="space-y-2 pb-1">
                          <p className="type-small text-muted">{t(a.detail)}</p>
                          <Button
                            aria-pressed={on}
                            className="min-h-11 sm:min-h-8"
                            size="sm"
                            variant={on ? "primary" : "secondary"}
                            onPress={() => {
                              setAssistant(on ? null : a.id);
                              if (!on) focusComposer();
                            }}
                          >
                            {on
                              ? t("console.assistant.ability.using")
                              : t("console.assistant.ability.use")}
                          </Button>
                        </div>
                      </ChatTool.Content>
                    </ChatTool>
                  );
                })}
              </div>
            </section>

            {recent.data?.length ? (
              <section aria-labelledby="assistant-recent" className="space-y-2">
                <h3 className="type-label text-muted" id="assistant-recent">
                  {t("console.assistant.recent")}
                </h3>
                <ChatListView
                  aria-label={t("console.assistant.recent")}
                  density="compact"
                  items={recent.data}
                  onAction={(key) => {
                    const r = recent.data.find((x) => x.id === key);
                    if (!r) return;
                    setDraft(r.prompt);
                    focusComposer();
                  }}
                >
                  {(r: AssistantSavedRequest) => (
                    <ChatListView.Item id={r.id} textValue={r.prompt}>
                      <ChatListView.ItemContent>
                        <ChatListView.Icon>
                          <ClockArrowRotateLeft aria-hidden />
                        </ChatListView.Icon>
                        <ChatListView.Text>
                          <ChatListView.Title>{r.prompt}</ChatListView.Title>
                          <ChatListView.Preview>
                            {t("console.assistant.recentHint")}
                          </ChatListView.Preview>
                        </ChatListView.Text>
                        <ChatListView.Meta>
                          {new Intl.DateTimeFormat(formatLocale, {
                            hour: "numeric",
                            minute: "2-digit",
                          }).format(new Date(r.savedAt))}
                        </ChatListView.Meta>
                      </ChatListView.ItemContent>
                    </ChatListView.Item>
                  )}
                </ChatListView>
              </section>
            ) : null}

            <section
              aria-labelledby="assistant-soon"
              className="space-y-2 rounded-lg bg-surface-secondary px-4 py-3"
              data-testid="assistant-coming-soon"
            >
              <h3 className="text-sm font-semibold" id="assistant-soon">
                {t("console.assistant.reply.title")}
              </h3>
              <p className="type-small text-muted">{t("console.assistant.soon.body")}</p>
              {notifying ? (
                <p className="type-small inline-flex items-center gap-1.5" role="status">
                  <CircleCheck aria-hidden className="size-4 text-(--mark)" />
                  {t("console.assistant.onList")}
                </p>
              ) : (
                <Button
                  className="min-h-11 sm:min-h-9"
                  isPending={record.isPending && !turns.some((x) => x.status === "saving")}
                  size="sm"
                  onPress={notifyList}
                >
                  <Bell aria-hidden className="size-4" />
                  {t("console.assistant.notify")}
                </Button>
              )}
            </section>

            {/* Suggestions sit nearest the composer; with a thread they move above it. */}
            {turns.length === 0 ? <Suggestions prompts={prompts} onPick={send} /> : null}

            {turns.length ? (
              <ol
                aria-label={t("console.assistant.thread")}
                aria-live="polite"
                className="flex flex-col gap-6"
              >
                {turns.map((turn) => (
                  <li key={turn.id} className="flex flex-col gap-4">
                    <ChatMessage.User>
                      <ChatMessage.Bubble>
                        <ChatMessage.Content>{turn.prompt}</ChatMessage.Content>
                      </ChatMessage.Bubble>
                      <ChatMessageActions className="justify-end">
                        <ChatMessageActions.Copy
                          aria-label={t("console.assistant.copy")}
                          onPress={() => void copy(turn.prompt)}
                        />
                      </ChatMessageActions>
                    </ChatMessage.User>
                    <ChatMessage.Assistant data-testid="assistant-reply">
                      <ChatMessage.Avatar show alt={t("console.assistant.avatar")} fallback="✦" />
                      <ChatMessage.Body>
                        {turn.status === "saving" ? (
                          <div className="flex items-center gap-2 text-sm" role="status">
                            <TextShimmer className="text-muted">
                              {t("console.assistant.saving")}
                            </TextShimmer>
                            <ChatLoader.Dots aria-hidden />
                          </div>
                        ) : turn.status === "failed" ? (
                          <>
                            <ChatMessage.Content className="text-danger">
                              {t("console.assistant.failed")}
                            </ChatMessage.Content>
                            <Button
                              className="min-h-11 w-fit sm:min-h-8"
                              size="sm"
                              variant="secondary"
                              onPress={() => retry(turn)}
                            >
                              {t("console.assistant.retry")}
                            </Button>
                          </>
                        ) : (
                          <>
                            <ChatMessage.Content>
                              <p>
                                <strong className="font-semibold">
                                  {t("console.assistant.reply.title")}
                                </strong>{" "}
                                — {t("console.assistant.reply.saved")}{" "}
                                <span className="text-muted">
                                  {t("console.assistant.reply.detail")}
                                </span>
                              </p>
                            </ChatMessage.Content>
                            {contextLabel(turn.about, t) ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="type-small text-muted">
                                  {t("console.assistant.context")}
                                </span>
                                <ContextSource
                                  kind={turn.about.kind}
                                  label={contextLabel(turn.about, t)!}
                                />
                              </div>
                            ) : null}
                            <ChainOfThought defaultExpanded={false}>
                              <ChainOfThought.Trigger>
                                {t("console.assistant.preview")}
                              </ChainOfThought.Trigger>
                              <ChainOfThought.Content>
                                <ChainOfThought.Steps>
                                  {ENGINE_STEPS.map((s) => (
                                    <ChainOfThought.Step key={s.label} label={t(s.label)}>
                                      {t(s.body)}
                                    </ChainOfThought.Step>
                                  ))}
                                </ChainOfThought.Steps>
                              </ChainOfThought.Content>
                            </ChainOfThought>
                            <ChatMessageActions>
                              <ChatMessageActions.Copy
                                aria-label={t("console.assistant.copy")}
                                onPress={() => void copy(replyText)}
                              />
                            </ChatMessageActions>
                          </>
                        )}
                      </ChatMessage.Body>
                    </ChatMessage.Assistant>
                  </li>
                ))}
              </ol>
            ) : null}
          </ChatConversation.Content>
          <ChatConversation.ScrollAnchor />
        </ChatConversation>
      </Sheet.Body>

      <Sheet.Footer className="flex-col items-stretch gap-2 border-t border-separator pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {turns.length ? <Suggestions compact prompts={prompts} onPick={send} /> : null}
        <PromptInput
          className="w-full"
          size="sm"
          value={draft}
          onSubmit={() => send(draft)}
          onValueChange={setDraft}
        >
          <PromptInput.Shell>
            <PromptInput.Content>
              <PromptInput.TextArea
                aria-label={t("console.assistant.input")}
                data-testid="assistant-input"
                placeholder={
                  ability
                    ? t("console.assistant.placeholderFor", { ability: t(ability.title) })
                    : t("console.assistant.placeholder")
                }
              />
            </PromptInput.Content>
            <PromptInput.Toolbar>
              <PromptInput.ToolbarStart>
                {ability ? (
                  <Chip size="sm" variant="soft">
                    <Sparkles aria-hidden className="size-3 text-(--mark)" />
                    {t(ability.title)}
                  </Chip>
                ) : null}
              </PromptInput.ToolbarStart>
              <PromptInput.ToolbarEnd>
                <PromptInput.Send aria-label={t("console.assistant.send")} />
              </PromptInput.ToolbarEnd>
            </PromptInput.Toolbar>
          </PromptInput.Shell>
          <PromptInput.Footer>{t("console.assistant.footer")}</PromptInput.Footer>
        </PromptInput>
      </Sheet.Footer>
    </OverlaySheet>
  );
}

/** Context-aware suggestions: a list in the welcome, a scrolling row above the composer. */
function Suggestions({
  prompts,
  onPick,
  compact,
}: {
  prompts: readonly string[];
  onPick: (prompt: string) => void;
  compact?: boolean;
}) {
  const t = useT();
  return (
    <PromptSuggestion aria-label={compact ? t("console.assistant.suggested") : undefined}>
      {compact ? null : (
        <PromptSuggestion.Header>
          <PromptSuggestion.Title className="text-base">
            {t("console.assistant.suggested")}
          </PromptSuggestion.Title>
          <PromptSuggestion.Description>
            {t("console.assistant.suggestedHint")}
          </PromptSuggestion.Description>
        </PromptSuggestion.Header>
      )}
      <PromptSuggestion.Items
        className={clsx(
          compact && "flex flex-nowrap gap-2 overflow-x-auto pb-1 [scrollbar-width:none]",
        )}
      >
        {prompts.map((p) => (
          <PromptSuggestion.Item
            key={p}
            className={clsx("min-h-11 sm:min-h-9", compact ? "w-auto shrink-0" : "text-start")}
            showEndIcon={false}
            onPress={() => onPick(p)}
          >
            <span className="inline-flex min-w-0 items-center gap-2">
              <Sparkles aria-hidden className="size-3.5 shrink-0 text-(--mark)" />
              <span className={clsx(compact ? "whitespace-nowrap" : "whitespace-normal")}>{p}</span>
            </span>
          </PromptSuggestion.Item>
        ))}
      </PromptSuggestion.Items>
    </PromptSuggestion>
  );
}

/** The record a request is about, as a source chip ("Athlete · Omar"). Never a link out. */
function ContextSource({ kind, label }: { kind: string | null; label: string }) {
  const KindIcon = (kind && KIND_ICON[kind]) || Display;
  return (
    <ChatSource sourceType="document" title={label}>
      <ChatSource.Trigger>
        <ChatSource.Icon>
          <KindIcon aria-hidden className="size-3.5" />
        </ChatSource.Icon>
        <ChatSource.Title>{label}</ChatSource.Title>
      </ChatSource.Trigger>
    </ChatSource>
  );
}
