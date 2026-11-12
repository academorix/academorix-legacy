import {
  assistantLocale,
  isApiError,
  type AssistantCapability,
  type AssistantSavedRequest,
} from "@academorix/api";
import { useAiSettings, useApi, useAssistantChat, useAssistantRun } from "@academorix/api/react";
import {
  ChevronsCollapseHorizontal,
  ChevronsExpandHorizontal,
  ClockArrowRotateLeft,
  Comments,
  Display,
  ListCheck,
  Pencil,
  Person,
  Persons,
  Sparkles,
  Xmark,
} from "@gravity-ui/icons";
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
import { Button, Chip, TextArea } from "@heroui/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { clsx } from "clsx";
import { useEffect, useRef, useState, type ComponentType, type SVGProps } from "react";
import { useNavigate } from "react-router";

import { notify } from "@/components/platform/notify";
import { useI18n, useT } from "@/lib/i18n";

import { OverlaySheet } from "../drawer";
import { AI_FAILURE_KEY, aiFailure, aiFailureOf, type AiFailure } from "./ai-errors";
import { useAssistant, useCurrentAssistantContext } from "./assistant-context";
import { contextLabel, quickActions, suggestedPrompts, type QuickAction } from "./prompts";

/*
 * The Academorix Assistant panel — the console's one AI surface (no AI pages, no sidebar
 * items). A floating right drawer at ≥ 900px (560px, widen to 760px), a bottom sheet below
 * (OverlaySheet). Built from
 * HeroUI Pro's AI components.
 *
 *   - Chat streams over `/assistant/chat` (services/insights/assistant → services/platform/ai): the answer is
 *     written in as it arrives. The page's record (athlete, register, thread) is the context,
 *     already sanitized by the registry — never safeguarding or medical.
 *   - Quick drafts run one capability (`assistantRun`) on the record on screen.
 *   - Every answer is labelled AI-generated and can be edited in place before it is copied —
 *     nothing is saved or sent from here.
 *   - The academy's switch, provider and monthly limit live in Settings → AI (owners / admins);
 *     while AI is off the drawer says so and links there.
 *
 * The thread lives for the browser session (sessionStorage); typed prompts are also saved to
 * the caller's own history ("Recent requests").
 */

const REQUESTS_KEY = ["assistant", "requests"] as const;
const THREAD_KEY = "academorix.console.assistant.thread.v2";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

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
  status: "streaming" | "done" | "failed";
  /** The answer as written (or as the person edited it). */
  text: string;
  failure: AiFailure | null;
  /** The server's message for a generic failure (AGENTS.md rule 4), shown instead of the catalog line. */
  message?: string;
  /** What the request was about when it was sent (already sanitized), for the source chip. */
  about: { kind: string | null; label: string | null };
  /** A quick draft re-runs its capability on retry; a chat turn re-asks. */
  capability: AssistantCapability | null;
  subjectId: string | null;
}

function readThread(): Turn[] {
  try {
    const raw = window.sessionStorage.getItem(THREAD_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Turn[];
    // An answer still streaming when the tab reloaded has no known end: show it as failed.
    return Array.isArray(parsed)
      ? parsed.map((x) =>
          x.status === "streaming" ? { ...x, status: "failed" as const, failure: "generic" } : x,
        )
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
  const { formatLocale, locale } = useI18n();
  const aiLocale = assistantLocale(locale);
  const { isOpen, close, request } = useAssistant();
  const navigate = useNavigate();
  const ctx = useCurrentAssistantContext();
  const api = useApi();
  const qc = useQueryClient();
  const settings = useAiSettings(isOpen);
  const chat = useAssistantChat();
  const run = useAssistantRun();
  const recent = useQuery({
    queryKey: REQUESTS_KEY,
    queryFn: () => api.assistantRequests({ limit: 5 }),
    enabled: isOpen,
  });
  const [draft, setDraft] = useState("");
  const [turns, setTurns] = useState<Turn[]>(readThread);
  const [wide, setWide] = useState(false);
  const seq = useRef(turns.reduce((m, x) => Math.max(m, x.id), 0));
  const cancel = useRef<(() => void) | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const busy = turns.some((x) => x.status === "streaming");

  useEffect(() => writeThread(turns), [turns]);
  useEffect(() => () => cancel.current?.(), []);

  const patch = (id: number, p: Partial<Turn>) =>
    setTurns((ts) => ts.map((x) => (x.id === id ? { ...x, ...p } : x)));

  const fail = (id: number, failure: AiFailure, message?: string) => {
    patch(id, { status: "failed", failure, message });
    // An admin may have just turned AI off (or a secret may be missing): show the switch.
    if (failure === "off" || failure === "notConfigured")
      void qc.invalidateQueries({ queryKey: ["assistant", "ai-settings"] });
  };

  const addTurn = (prompt: string, extra: Pick<Turn, "capability" | "subjectId">) => {
    const id = ++seq.current;
    setTurns((ts) => [
      ...ts,
      {
        id,
        prompt,
        status: "streaming",
        text: "",
        failure: null,
        about: { kind: ctx.kind, label: ctx.label },
        ...extra,
      },
    ]);
    return id;
  };

  /** Stop the answer being written; what arrived so far stays as the draft. */
  const stop = () => {
    cancel.current?.();
    cancel.current = null;
    setTurns((ts) =>
      ts.map((x) =>
        x.status === "streaming" && x.capability === null
          ? x.text
            ? { ...x, status: "done" as const }
            : { ...x, status: "failed" as const, failure: "generic" as const }
          : x,
      ),
    );
  };

  const ask = (text: string) => {
    const question = text.trim();
    if (!question || busy) return;
    const history = turns
      .filter((x) => x.status === "done" && x.capability === null)
      .slice(-6)
      .flatMap((x) => [
        { role: "user" as const, text: x.prompt },
        { role: "assistant" as const, text: x.text },
      ]);
    const id = addTurn(question, { capability: null, subjectId: null });
    setDraft("");
    // The caller's own history of typed prompts ("Recent requests").
    void api
      .assistantInterest({
        idempotencyKey: crypto.randomUUID(),
        context: { route: ctx.route, kind: ctx.kind, recordId: ctx.recordId },
        prompt: question,
        notify: false,
      })
      .then(() => qc.invalidateQueries({ queryKey: REQUESTS_KEY }))
      .catch(() => undefined);
    if (!chat) return fail(id, "generic");
    cancel.current?.();
    let acc = "";
    cancel.current = chat.ask(
      {
        question,
        history,
        context: { route: ctx.route, kind: ctx.kind, recordId: ctx.recordId },
        locale: aiLocale,
      },
      {
        delta: (d) => {
          acc += d;
          patch(id, { text: acc });
        },
        done: () => patch(id, { status: "done", text: acc.trim() }),
        error: ({ code, message }) => fail(id, aiFailure(code, message), message),
      },
    );
  };

  const runAction = (a: QuickAction, label: string) => {
    const id = addTurn(label, { capability: a.capability, subjectId: a.subjectId });
    run.mutate(
      { capability: a.capability, subjectId: a.subjectId, locale: aiLocale },
      {
        onSuccess: (r) => patch(id, { status: "done", text: r.text }),
        onError: (e) => fail(id, aiFailureOf(e), isApiError(e) ? e.message : undefined),
      },
    );
  };

  const retry = (turn: Turn) => {
    setTurns((ts) => ts.filter((x) => x.id !== turn.id));
    if (turn.capability)
      runAction({ capability: turn.capability, subjectId: turn.subjectId }, turn.prompt);
    else ask(turn.prompt);
  };

  const focusComposer = () =>
    panelRef.current
      ?.closest('[role="dialog"]')
      ?.querySelector<HTMLTextAreaElement>('[data-testid="assistant-input"]')
      ?.focus();

  // A "✨ Summarise" chip (or ⌘J) opened us: prefill, or send the chip's prompt.
  useEffect(() => {
    if (!request) return;
    if (request.prompt && request.send) ask(request.prompt);
    else if (request.prompt) setDraft(request.prompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.at]);

  // ⌘J / the ✨ button: land in the composer (not on touch screens — no surprise keyboard).
  useEffect(() => {
    if (!isOpen || !window.matchMedia("(pointer: fine)").matches) return;
    const timer = window.setTimeout(focusComposer, 120);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify.success(t("console.assistant.copied"));
    } catch {
      notify.danger(t("console.assistant.copyFailed"));
    }
  };

  const prompts = suggestedPrompts(ctx, t);
  const actions = quickActions(ctx, t);
  const here = contextLabel(ctx, t);
  const ai = settings.data;
  // The switch, provider and limit live in Settings → AI; the drawer only chats.
  const openAiSettings = () => {
    close();
    void navigate("/settings/ai");
  };

  return (
    <OverlaySheet
      ariaLabel={t("console.assistant.title")}
      isOpen={isOpen}
      size={wide ? "lg" : "md"}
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
              {t("console.assistant.aiLabel")}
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
          aria-label={t(wide ? "console.assistant.narrow" : "console.assistant.widen")}
          aria-pressed={wide}
          className="hidden size-9 shrink-0 min-[900px]:inline-flex"
          size="sm"
          variant="ghost"
          onPress={() => setWide((w) => !w)}
        >
          {wide ? (
            <ChevronsCollapseHorizontal aria-hidden className="size-4" />
          ) : (
            <ChevronsExpandHorizontal aria-hidden className="size-4" />
          )}
        </Button>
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
            {ai && !ai.enabled ? (
              <section
                aria-labelledby="ai-off-title"
                className="space-y-2 rounded-lg bg-surface-secondary px-4 py-3"
                data-testid="ai-off"
              >
                <h3 className="type-small font-semibold" id="ai-off-title">
                  {t("console.assistant.settings.off")}
                </h3>
                {ai.canManage ? (
                  <Button className="min-h-11 sm:min-h-8" size="sm" onPress={openAiSettings}>
                    {t("console.assistant.settings.open")}
                  </Button>
                ) : (
                  <p className="type-small text-muted">
                    {t("console.assistant.settings.askAdmin")}
                  </p>
                )}
              </section>
            ) : null}

            {/* Quick drafts for the record on screen. */}
            <section aria-labelledby="assistant-actions" className="space-y-2">
              <h3 className="type-label text-muted" id="assistant-actions">
                {t("console.assistant.actions")}
              </h3>
              <div className="flex flex-col gap-2">
                {actions.map((a) => (
                  <ChatTool
                    key={a.capability}
                    active={false}
                    data-testid={`assistant-action-${a.capability}`}
                    state="input-available"
                    toolName={a.title}
                  >
                    <ChatTool.Trigger>
                      <ChatTool.StatusIcon>
                        <Sparkles aria-hidden className="size-4 text-(--mark)" />
                      </ChatTool.StatusIcon>
                      <span className="min-w-0 flex-1 truncate text-start font-medium">
                        {a.title}
                      </span>
                    </ChatTool.Trigger>
                    <ChatTool.Content>
                      <div className="space-y-2 pb-1">
                        <p className="type-small text-muted">{a.detail}</p>
                        <Button
                          className="min-h-11 sm:min-h-8"
                          isDisabled={ai?.enabled === false}
                          size="sm"
                          variant="secondary"
                          onPress={() => runAction(a, a.title)}
                        >
                          {t("console.assistant.action.run")}
                        </Button>
                      </div>
                    </ChatTool.Content>
                  </ChatTool>
                ))}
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

            {/* Suggestions sit nearest the composer; with a thread they move above it. */}
            {turns.length === 0 ? <Suggestions prompts={prompts} onPick={ask} /> : null}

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
                    </ChatMessage.User>
                    <ChatMessage.Assistant data-testid="assistant-reply">
                      <ChatMessage.Avatar show alt={t("console.assistant.avatar")} fallback="✦" />
                      <ChatMessage.Body>
                        <Reply
                          canManage={!!ai?.canManage}
                          turn={turn}
                          onCopy={(s) => void copy(s)}
                          onEdit={(s) => patch(turn.id, { text: s })}
                          onRetry={() => retry(turn)}
                        />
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
        {turns.length ? <Suggestions compact prompts={prompts} onPick={ask} /> : null}
        <PromptInput
          className="w-full"
          size="sm"
          status={busy ? "streaming" : "ready"}
          value={draft}
          onStop={stop}
          onSubmit={() => ask(draft)}
          onValueChange={setDraft}
        >
          <PromptInput.Shell>
            <PromptInput.Content>
              <PromptInput.TextArea
                aria-label={t("console.assistant.input")}
                data-testid="assistant-input"
                placeholder={t("console.assistant.placeholder")}
              />
            </PromptInput.Content>
            <PromptInput.Toolbar>
              <PromptInput.ToolbarEnd>
                <PromptInput.Send aria-label={t("console.assistant.send")} />
              </PromptInput.ToolbarEnd>
            </PromptInput.Toolbar>
          </PromptInput.Shell>
          <PromptInput.Footer>
            {/* Free text goes to the model as typed: say what must stay out (DPIA). */}
            <span className="block font-medium text-foreground">
              {t("console.assistant.freeTextGuard")}
            </span>
            {t("console.assistant.footer")}
          </PromptInput.Footer>
        </PromptInput>
      </Sheet.Footer>
    </OverlaySheet>
  );
}

/** One answer: streaming, failed (with the fix when there is one), or an editable draft. */
function Reply({
  turn,
  canManage,
  onCopy,
  onEdit,
  onRetry,
}: {
  turn: Turn;
  canManage: boolean;
  onCopy: (text: string) => void;
  onEdit: (text: string) => void;
  onRetry: () => void;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  if (turn.status === "streaming")
    // The chat sends only a checked answer, whole: "Thinking…" until then, never unchecked text.
    return turn.text ? (
      <ChatMessage.Content className="motion-answer whitespace-pre-wrap">
        {turn.text}
      </ChatMessage.Content>
    ) : (
      <div className="flex items-center gap-2 type-small" role="status">
        <TextShimmer className="text-muted">{t("console.assistant.thinking")}</TextShimmer>
        <ChatLoader.Dots aria-hidden />
      </div>
    );
  if (turn.status === "failed") {
    const f = turn.failure ?? "generic";
    return (
      <>
        <ChatMessage.Content className="text-danger" role="alert">
          {f === "generic" && turn.message ? turn.message : t(AI_FAILURE_KEY[f])}{" "}
          {f === "off" || f === "notConfigured"
            ? canManage
              ? t("console.assistant.error.fixAbove")
              : t("console.assistant.error.askAdmin")
            : null}
        </ChatMessage.Content>
        {f === "generic" || f === "rate" ? (
          <Button
            className="min-h-11 w-fit sm:min-h-8"
            size="sm"
            variant="secondary"
            onPress={onRetry}
          >
            {t("console.assistant.retry")}
          </Button>
        ) : null}
      </>
    );
  }
  return (
    <>
      {editing ? (
        <TextArea
          aria-label={t("console.assistant.draftLabel")}
          className="min-h-32 w-full"
          rows={8}
          value={turn.text}
          onChange={(e) => onEdit(e.target.value)}
        />
      ) : (
        <ChatMessage.Content className="motion-answer whitespace-pre-wrap">
          {turn.text}
        </ChatMessage.Content>
      )}
      <p className="type-small inline-flex items-center gap-1.5 text-muted">
        <Sparkles aria-hidden className="size-3.5 text-(--mark)" />
        {t("console.assistant.draftNote")}
      </p>
      {contextLabel(turn.about, t) ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="type-small text-muted">{t("console.assistant.context")}</span>
          <ContextSource kind={turn.about.kind} label={contextLabel(turn.about, t)!} />
        </div>
      ) : null}
      <ChatMessageActions>
        <ChatMessageActions.Copy
          aria-label={t("console.assistant.copy")}
          onPress={() => onCopy(turn.text)}
        />
        <Button
          aria-pressed={editing}
          className="min-h-11 gap-1.5 sm:min-h-8"
          size="sm"
          variant="ghost"
          onPress={() => setEditing((e) => !e)}
        >
          <Pencil aria-hidden className="size-3.5" />
          {editing ? t("console.assistant.doneEditing") : t("console.assistant.edit")}
        </Button>
      </ChatMessageActions>
    </>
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
          <PromptSuggestion.Title className="type-body">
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
