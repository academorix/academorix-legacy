import {
  aiNotForRole,
  answering,
  applyError,
  applyFrame,
  assistantLocale,
  attachmentChipView,
  attachmentHintVars,
  attachmentRoom,
  attachmentRefusalView,
  attachmentWaitLine,
  sentAttachmentsView,
  turnAttachmentsOf,
  turnWithoutAttachmentNames,
  historyOf,
  isApiError,
  newTurn,
  pressing,
  turnIsOpen,
  turnsFromThread,
  uiSettled,
  type AssistantChatFrame,
  type AssistantSavedRequest,
  type AttachmentLine,
  type Turn,
  type TurnAttachment,
} from "@academorix/api";
import { composerQualityMode, type AssistantQualityMode } from "@academorix/domain";
import {
  assistantKeys,
  useAiQualityModes,
  useAiSettings,
  useApi,
  useAssistantAttachments,
  useAssistantAvailability,
  useLoadedMemberConfig,
  useSidekickSettings,
  useMyAiCredits,
  useAssistantChat,
  useAssistantDraftFeedback,
  useAssistantRun,
  useAssistantThread,
  useAssistantThreads,
  useDeleteAssistantThread,
  useRenameAssistantThread,
} from "@academorix/api/react";
import {
  ChevronsCollapseHorizontal,
  CircleExclamation,
  ChevronsExpandHorizontal,
  CircleCheck,
  CircleQuestion,
  CircleXmark,
  ClockArrowRotateLeft,
  Comments,
  Display,
  ListCheck,
  Paperclip,
  Pencil,
  Person,
  Persons,
  Xmark,
} from "@gravity-ui/icons";
import {
  ChatAttachment,
  ChatAttachmentGroup,
  ChatAttachmentInput,
} from "@heroui-pro/react/chat-attachment";
import { ChatConversation } from "@heroui-pro/react/chat-conversation";
import { ChatListView } from "@heroui-pro/react/chat-list-view";

import { ChatMessage } from "@heroui-pro/react/chat-message";
import { ChatMessageActions } from "@heroui-pro/react/chat-message-actions";
import { ChatSource } from "@heroui-pro/react/chat-source";
import { ChatTool } from "@heroui-pro/react/chat-tool";
import { PromptInput } from "@heroui-pro/react/prompt-input";
import { PromptSuggestion } from "@heroui-pro/react/prompt-suggestion";
import { Sheet } from "@heroui-pro/react/sheet";
import { Button, Chip, TextArea } from "@heroui/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { clsx } from "clsx";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
  type SVGProps,
} from "react";
import { Link, useNavigate } from "react-router";

import { AiMark } from "@/components/platform/ai-mark";
import { AiNotForRole } from "@/components/platform/ai-not-for-role";
import { AiStatus } from "@/components/platform/ai-status";
import { ErrorState } from "@/components/platform/error-state";
import { AiThinking } from "@/components/platform/ai-thinking";
import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import {
  screenUiActions,
  useScreenUiActions,
  useUiRunner,
} from "@/components/platform/ui-tools/runner";
import { hasUndo, type UndoValue } from "@/components/platform/ui-tools/runner-model";
import { useI18n, useT, useTn } from "@/components/i18n/i18n";

import { formatNumber, formatTime } from "../datetime";
import { OverlaySheet, StackedOverlayProvider } from "../drawer";
import { AI_FAILURE_KEY, aiFailure, aiFailureOf, type AiFailure } from "./ai-errors";
import { escapeFellToPage } from "./escape-model";
import { failedReply } from "./failed-reply-model";
import { AnswerBlocks } from "./answer-blocks";
import { AnswerText } from "./answer-text";
import { AssistantConsent, useAssistantConsent } from "./assistant-consent";
import { ApprovalCard } from "./approval-card";
import { handoffPhase } from "./handoff-model";
import { HandoffStrip } from "./handoff-strip";
import { approvalEditSteps, creditsLine } from "./settings/sidekick-model";
import { SidekickSettingsGear } from "./settings/sidekick-settings";
import { AskCard, type AskAnswer } from "./ask-card";
import { useAssistant, useCurrentAssistantContext } from "./assistant-context";
import { useAssistantPageName } from "./assistant-pill";
import { lookingAtView, type LookingAtView } from "./assistant-pill-model";
import { OPEN_SIDEKICK_SETTINGS_EVENT } from "@/components/platform/ui-tools/registry";
import { contextLabel, quickActions, suggestedPrompts, type QuickAction } from "./prompts";
import { StepProgress } from "./step-progress";
import { ConversationsMenu, ThreadTitle } from "./thread-menu";
import { RaiseConcernAction } from "../safety/raise-concern-action";
import { QualityModePicker } from "./quality-mode-picker";
import { WebToggle } from "./web-toggle";
import { ATTACH_ACCEPT, consoleAttachmentFormat, outsideAccept } from "./attachments-model";
import { MentionMenu, useMention } from "./composer-mentions";
import { DictationButton, dictationSupported, useSpeechPacks } from "./composer-voice";

/*
 * The Academorix Assistant panel — the console's one AI surface (no AI pages, no sidebar
 * items). A floating right drawer at ≥ 900px (560px, widen to 760px), a bottom sheet below
 * (OverlaySheet). Built from
 * HeroUI Pro's AI components.
 *
 *   - Chat runs over `/assistant/chat` (services/academorix/assistant → services/platform/ai) as v2
 *     turns: while `ai.agent` is on, the server's agent streams its steps ("Worked for Ns"), may
 *     ask one question (AskCard) or show a server-built approval card for a write (ApprovalCard:
 *     only the person's press approves; the server checks the token inside the write), then sends
 *     the checked answer and its blocks (AnswerBlocks). With it off the server answers as before.
 *     The page's record (athlete, register, thread) is the context, already sanitized by the
 *     registry — never safeguarding or medical.
 *   - Stop cancels the turn; Regenerate re-runs the last question; thumbs up / down go to the
 *     drafts feedback endpoint (the answer's `draftId`).
 *   - An answer the server stopped after some text (a provider error mid-answer, ACA-2616) keeps
 *     that text, read-only, under a danger notice "The answer stopped." with Try again
 *     (`failed-reply-model.ts`); never a silent cut.
 *   - Quick drafts run one capability (`assistantRun`) on the record on screen.
 *   - Every answer is labelled AI-generated and can be edited in place before it is copied —
 *     nothing is saved or sent from here.
 *   - The academy's switch, provider and monthly limit live in Settings → AI (owners / admins);
 *     while AI is off the drawer says so and links there.
 *
 * Saved conversations (`ai.threads`): the server keeps the conversation and says which one a
 * question belongs to (`thread` frame); the panel remembers only its id for the browser session
 * and reloads it from the server. Without a saved conversation the turns live in sessionStorage,
 * as before. Typed prompts are also saved to the caller's own history ("Recent requests").
 */

const REQUESTS_KEY = ["assistant", "requests"] as const;

/** A running chat turn's controller (answer, approve / deny, cancel). */
type AssistantTurn = ReturnType<NonNullable<ReturnType<typeof useAssistantChat>>["turn"]>;
const THREAD_KEY = "academorix.console.assistant.thread.v3";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

const KIND_ICON: Readonly<Record<string, Icon>> = {
  athlete: Person,
  team: Persons,
  register: ListCheck,
  thread: Comments,
  dashboard: Display,
};

interface Saved {
  turns: Turn[];
  /** A saved conversation: only its id is kept here; the server has the messages. */
  threadId: string | null;
}

function readSaved(): Saved {
  try {
    const raw = window.sessionStorage.getItem(THREAD_KEY);
    if (!raw) return { turns: [], threadId: null };
    const parsed = JSON.parse(raw) as Partial<Saved>;
    const turns = Array.isArray(parsed.turns) ? parsed.turns : [];
    return {
      threadId: typeof parsed.threadId === "string" ? parsed.threadId : null,
      // An answer still running when the tab reloaded has no known end: show it as failed.
      turns: turns.map((x) =>
        turnIsOpen(x)
          ? {
              ...x,
              status: "failed" as const,
              failure: "generic" as const,
              ask: null,
              approval: null,
            }
          : x,
      ),
    };
  } catch {
    return { turns: [], threadId: null };
  }
}

function writeSaved(s: Saved) {
  try {
    window.sessionStorage.setItem(
      THREAD_KEY,
      JSON.stringify(
        s.threadId
          ? { turns: [], threadId: s.threadId }
          : // ACA-1513: attached files' names stay in memory, never in session storage.
            { turns: s.turns.slice(-30).map(turnWithoutAttachmentNames), threadId: null },
      ),
    );
  } catch {
    /* storage blocked — the thread lasts while the console is open */
  }
}

/** The old shell's frame: the panel as a drawer over the page (`OverlaySheet`). */
export function AssistantPanel() {
  return <AssistantSurface variant="sheet" />;
}

/**
 * The new shell's frame (R1-09): the same body inside the panel slot (`AssistantRegistrar`
 * registers it). The slot supplies the title and the close button, the page stays visible and
 * pushed aside, and the first-open choice is asked here.
 */
export function AssistantDocked() {
  return <AssistantSurface variant="slot" />;
}

/** No page context: what a removed "Looking at" chip sends (a neutral route, no record). */
const NO_CONTEXT = { route: "/", kind: null, recordId: null, label: null } as const;

/** A request opened the panel already handled (the body remounts each time the slot opens). */
let handledRequestAt = 0;

function AssistantSurface({ variant }: { variant: "sheet" | "slot" }) {
  const docked = variant === "slot";
  const t = useT();
  const tn = useTn();
  const { locale } = useI18n();
  const aiLocale = assistantLocale(locale);
  const { isOpen, close, request } = useAssistant();
  const navigate = useNavigate();
  const pageContext = useCurrentAssistantContext();
  const pageName = useAssistantPageName();
  /** "Looking at": the record the page registered, else the page; a closed page names nothing. */
  const looking = lookingAtView(
    { kind: pageContext.kind, label: contextLabel(pageContext, t) },
    pageName,
  );
  // "Looking at" can be removed: the next question then carries no page context. A new page or
  // record brings the chip back.
  const [stopped, setStopped] = useState(false);
  useEffect(() => setStopped(false), [pageContext.route, pageContext.kind, pageContext.recordId]);
  const ctx = stopped ? NO_CONTEXT : pageContext;
  const api = useApi();
  const qc = useQueryClient();
  const settings = useAiSettings(isOpen);
  const availability = useAssistantAvailability(isOpen);
  /** Item 11: "Search the web" only while the server says the academy allows it. */
  const webOn = availability.data?.features?.webSearch === true;
  /** Medical / safeguarding staff (and under-18 athletes): the server says AI is not for them. */
  const notForRole = aiNotForRole(availability.data);
  // The first-open choice is asked in the docked panel only, and only while the server enforces
  // a person's choice (`ai.permissions`) and AI can answer this person at all.
  const consent = useAssistantConsent({
    enforced: !docked
      ? false
      : availability.isError
        ? false
        : availability.data
          ? availability.data.available === false
            ? false
            : availability.data.features?.permissions
          : undefined,
    unavailable:
      notForRole || availability.data?.available === false || settings.data?.enabled === false,
  });
  const choosing = docked && consent.gate !== "skip" && consent.gate !== "answered";
  const [web, setWeb] = useState(false);
  /** ACA-1513: images and PDFs on a question, only while the server says `features.attachments`. */
  const attachOn = availability.data?.features?.attachments === true;
  const attach = useAssistantAttachments({ web: webOn && web });
  /**
   * ACA-1515: the Assistant's mode (Fast · Balanced · Smart), only while the server says
   * `features.qualityModes`. The person's pick lives in memory for this panel; a locked academy's
   * mode always wins, and the server decides again on every question.
   */
  const modesOn = availability.data?.features?.qualityModes === true;
  const modes = useAiQualityModes(isOpen && modesOn);
  const [pickedMode, setPickedMode] = useState<AssistantQualityMode | null>(null);
  const qualityMode = modesOn && modes.data ? composerQualityMode(modes.data, pickedMode) : null;
  const fileFormat = consoleAttachmentFormat(formatNumber);
  const lineText = (l: AttachmentLine) => ("text" in l ? l.text : t(l.key, l.vars));
  /** Each sent question's file ids, in memory only, so Try again sends the same files. */
  const sentFiles = useRef(new Map<number, readonly string[]>());
  /** ADR 0037: the screen's UI actions go with a question only while `ai.uiTools` is on. */
  const uiOn = availability.data?.features?.uiTools === true;
  const runner = useUiRunner();
  const screen = useScreenUiActions();
  /** What each undo-tier action replaced (Undo in the reply puts it back). */
  const undos = useRef(new Map<string, UndoValue>());
  const chat = useAssistantChat();
  const run = useAssistantRun();
  const feedback = useAssistantDraftFeedback();
  const renameThread = useRenameAssistantThread();
  const deleteThread = useDeleteAssistantThread();
  const recent = useQuery({
    queryKey: REQUESTS_KEY,
    queryFn: () => api.assistantRequests({ limit: 5 }),
    enabled: isOpen,
  });
  const [saved] = useState(readSaved);
  const [draft, setDraft] = useState("");
  // Composer extras: "@" mentions (plain text) and on-device dictation (`ai.dictation` + browser).
  const composerBox = useRef<HTMLDivElement>(null);
  const mention = useMention({ draft, setDraft, box: composerBox, enabled: isOpen && !choosing });
  const sidekick = useSidekickSettings(
    isOpen &&
      availability.data?.features?.settings === true &&
      availability.data?.features?.dictation === true,
  );
  const dictation = sidekick.data?.dictation === true && dictationSupported();
  const [turns, setTurns] = useState<Turn[]>(saved.turns);
  const [threadId, setThreadId] = useState<string | null>(saved.threadId);
  const [threadTitle, setThreadTitle] = useState<string | null>(null);
  /** A saved conversation being opened (from the menu, or the one restored after a reload). */
  const [opening, setOpening] = useState<string | null>(saved.threadId);
  const [wide, setWide] = useState(false);
  /** Work a page handed over (R1-29): its words and the turn it starts. */
  const [handoff, setHandoff] = useState<{ label: string; turnId: number } | null>(null);
  const threads = useAssistantThreads({ enabled: isOpen });
  const openThread = useAssistantThread(opening, isOpen);
  const seq = useRef(turns.reduce((m, x) => Math.max(m, x.id), 0));
  const active = useRef<{ id: number; turn: AssistantTurn } | null>(null);
  const threadRef = useRef(threadId);
  threadRef.current = threadId;
  const panelRef = useRef<HTMLDivElement>(null);
  // Dictation's on-device language packs, got ready on open: the member's language and the
  // academy's primary one (Member Config `locale.default`), first interaction for a gesture.
  const member = useLoadedMemberConfig();
  const academyLocale = member?.academy ? member.locale.default : null;
  const assistantRoot = useCallback(
    () => panelRef.current?.closest('[role="dialog"], [data-assistant-root]') ?? panelRef.current,
    [],
  );
  const speech = useSpeechPacks({
    enabled: isOpen && dictation,
    locale,
    academyLocale,
    root: assistantRoot,
  });

  const busy = turns.some(turnIsOpen) || opening !== null;
  const handoffTurn = handoff ? turns.find((x) => x.id === handoff.turnId) : undefined;

  useEffect(() => writeSaved({ turns, threadId }), [turns, threadId]);
  useEffect(() => () => active.current?.turn.cancel(), []);

  // A saved conversation arrived: it replaces what the panel shows.
  useEffect(() => {
    if (!opening) return;
    if (openThread.data && openThread.data.thread.id === opening) {
      setTurns(turnsFromThread(openThread.data.messages));
      seq.current = Math.max(seq.current, openThread.data.messages.length);
      setThreadId(openThread.data.thread.id);
      setThreadTitle(openThread.data.thread.title);
      setOpening(null);
    } else if (openThread.isError) {
      notify.danger(t("console.assistant.threads.loadFailed"));
      if (threadRef.current === opening) {
        setThreadId(null);
        setThreadTitle(null);
      }
      setOpening(null);
    }
  }, [opening, openThread.data, openThread.isError, t]);

  const patch = (id: number, p: Partial<Turn>) =>
    setTurns((ts) => ts.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const update = (id: number, fn: (x: Turn) => Turn) =>
    setTurns((ts) => ts.map((x) => (x.id === id ? fn(x) : x)));

  const offOrUnset = (failure: AiFailure | null) => {
    // An admin may have just turned AI off (or a secret may be missing): show the switch.
    if (failure === "off" || failure === "notConfigured")
      void qc.invalidateQueries({ queryKey: assistantKeys.aiSettings });
  };

  const fail = (id: number, failure: AiFailure, message?: string) => {
    patch(id, { status: "failed", failure, message });
    offOrUnset(failure);
  };

  const nextId = () => ++seq.current;

  /** Stop the running (or waiting) answer; the server drops a waiting question and its token. */
  const stop = () => {
    active.current?.turn.cancel();
    active.current = null;
  };

  /** Start a chat turn after `base` (the turns kept above it). */
  const startTurn = (
    question: string,
    base: readonly Turn[],
    regenerate = false,
    onWeb = false,
    /** ACA-1513: the clean files' ids and, for the bubble, their names (memory only). */
    files: { ids: readonly string[]; attachments: readonly TurnAttachment[] } | null = null,
  ) => {
    const id = nextId();
    const created = newTurn(id, question, {
      // A web question carries no record from the page.
      about: onWeb ? { kind: null, label: null } : { kind: ctx.kind, label: ctx.label },
      capability: null,
      subjectId: null,
    });
    // A web question never carries files (the server refuses them too).
    const withFiles = files?.ids.length && !onWeb ? files : null;
    const asked = withFiles ? { ...created, attachments: withFiles.attachments } : created;
    if (withFiles) sentFiles.current.set(id, withFiles.ids);
    setTurns([...base, onWeb ? { ...asked, web: true } : asked]);
    if (!chat) return fail(id, "generic");
    stop();
    const onFrame = (f: AssistantChatFrame) => update(id, (x) => applyFrame(x, f, Date.now()));
    const turn = chat.turn(
      {
        question,
        history: historyOf(base),
        context: {
          route: ctx.route,
          kind: ctx.kind,
          recordId: ctx.recordId,
          app: "console",
          ...(uiOn && runner && !onWeb ? { uiActions: screen } : {}),
        },
        locale: aiLocale,
        threadId: threadRef.current,
        regenerate,
        ...(onWeb ? { web: true } : {}),
        // A regenerate re-sends the stored question's own files on the server.
        ...(withFiles ? { attachments: withFiles.ids } : {}),
        // ACA-1515: a web question always runs one way, so it carries no mode.
        ...(qualityMode && !onWeb ? { qualityMode } : {}),
      },
      {
        thread: (f) => {
          onFrame(f);
          threadRef.current = f.threadId;
          setThreadId(f.threadId);
          setThreadTitle(f.title);
        },
        step: onFrame,
        ask: onFrame,
        approval: onFrame,
        ui: (f) => {
          onFrame(f);
          void runUi(id, f, () => turn);
        },
        blocks: (blocks) => onFrame({ t: "blocks", turnId: "", blocks }),
        delta: (text) => onFrame({ t: "delta", text }),
        done: (f) => {
          onFrame(f);
          if (active.current?.id === id) active.current = null;
          if (f.threadId) void qc.invalidateQueries({ queryKey: assistantKeys.threads });
        },
        error: (e) => {
          update(id, (x) => applyError(x, e, Date.now()));
          if (e.open) {
            // The server refused the answer or press (AGENTS.md rule 4); the card stays open.
            if (e.message) notify.danger(e.message);
            return;
          }
          if (active.current?.id === id) active.current = null;
          if (e.code !== "cancelled") offOrUnset(aiFailure(e.code, e.message));
          if (threadRef.current) void qc.invalidateQueries({ queryKey: assistantKeys.threads });
        },
      },
    );
    active.current = { id, turn };
  };

  /**
   * ADR 0037: run a `ui` frame through the console runner (its own tier check; the person's own
   * session) and answer with the status word. After a page change the new page registers its
   * actions first, so the next step is offered what that page can run.
   */
  const runUi = async (
    id: number,
    f: Extract<AssistantChatFrame, { t: "ui" }>,
    live: () => AssistantTurn,
  ) => {
    const r = runner
      ? await runner.run(f)
      : { status: "unavailable" as const, previous: undefined };
    if (r.previous) undos.current.set(f.uiId, r.previous);
    if (r.status === "done" && f.tier !== "undo")
      await new Promise((done) => window.setTimeout(done, 400));
    update(id, (x) => uiSettled(x, f.uiId, r.status));
    live().uiResult(f.uiId, r.status, screenUiActions());
  };

  /** Undo in the reply: the setting goes back to what it was before the AI changed it. */
  const undoUi = (id: number, uiId: string) => {
    const previous = undos.current.get(uiId);
    if (!previous || !runner) return;
    runner.undo(previous);
    undos.current.delete(uiId);
    update(id, (x) => uiSettled(x, uiId, "undone"));
  };

  const ask = (text: string) => {
    const question = text.trim();
    // Not before the first-open choice is made (the docked panel asks it first).
    if (!question || busy || choosing) return;
    // Send waits while a file uploads or is checked, a refused chip is still there, or the web
    // question has files (the line beside Send says which).
    const files = attachOn ? attach.send : null;
    if (files?.blocked) return;
    const sent = files?.ids.length
      ? { ids: files.ids, attachments: turnAttachmentsOf(attach.drafts) }
      : null;
    if (attach.drafts.length) attach.clear();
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
    startTurn(question, turns, false, webOn && web, sent);
  };

  const runAction = (a: QuickAction, label: string, base: readonly Turn[] = turns) => {
    const id = nextId();
    setTurns([
      ...base,
      newTurn(id, label, {
        about: { kind: ctx.kind, label: ctx.label },
        capability: a.capability,
        subjectId: a.subjectId,
      }),
    ]);
    run.mutate(
      { capability: a.capability, subjectId: a.subjectId, locale: aiLocale },
      {
        onSuccess: (r) => patch(id, { status: "done", text: r.text }),
        onError: (e) => fail(id, aiFailureOf(e), isApiError(e) ? e.message : undefined),
      },
    );
  };

  /**
   * Try again / Regenerate. The last answer of an agent turn re-runs on the server
   * (`regenerate`: a saved conversation replaces its last answer); anything else asks again.
   */
  const rerun = (turn: Turn) => {
    if (busy) return;
    const base = turns.filter((x) => x.id !== turn.id);
    if (turn.capability)
      return runAction(
        { capability: turn.capability, subjectId: turn.subjectId },
        turn.prompt,
        base,
      );
    const last = turn.web ? false : turns.at(-1)?.id === turn.id;
    // The same files go again (the files service keeps them for a day and checks them again).
    const ids = sentFiles.current.get(turn.id);
    const files = ids?.length && turn.attachments ? { ids, attachments: turn.attachments } : null;
    // A web answer asks the web again (it is never in a saved conversation to regenerate).
    startTurn(turn.prompt, base, last && !!turn.agent, !!turn.web && webOn, files);
  };

  const answerAsk = (turn: Turn, a: AskAnswer, label: string) => {
    const live = active.current;
    if (!turn.ask || live?.id !== turn.id) return;
    update(turn.id, (x) => answering(x, label));
    live.turn.answer({ askId: turn.ask.askId, ...a });
  };

  const pressApproval = (turn: Turn, press: "approve" | "deny") => {
    const live = active.current;
    if (!turn.approval || live?.id !== turn.id) return;
    update(turn.id, (x) => pressing(x, press));
    // Only this press, on the server-built card, sends the approval.
    if (press === "approve") live.turn.approve(turn.approval.token);
    else live.turn.deny(turn.approval.token);
  };

  /** Edit: the token is cancelled first (it can never be used), then the owning flow opens. */
  const editApproval = (turn: Turn) => {
    const steps = turn.approval ? approvalEditSteps(turn.approval) : null;
    if (!steps) return;
    pressApproval(turn, "deny");
    openScreen(steps[1].open);
  };

  const rate = (turn: Turn, verdict: "useful" | "wrong") => {
    if (!turn.draftId || turn.feedback === verdict) return;
    const before = turn.feedback ?? null;
    patch(turn.id, { feedback: verdict });
    feedback.mutate(
      { id: turn.draftId, verdict },
      {
        onSuccess: () => notify.success(t("console.assistant.feedback.thanks")),
        onError: (e) => {
          patch(turn.id, { feedback: before });
          if (isApiError(e)) notify.apiError(e);
          else notify.danger(t("console.assistant.feedback.failed"));
        },
      },
    );
  };

  const newChat = () => {
    stop();
    setTurns([]);
    setThreadId(null);
    threadRef.current = null;
    setThreadTitle(null);
    setOpening(null);
    setDraft("");
    setHandoff(null);
    attach.clear();
    sentFiles.current.clear();
  };

  const pickThread = (id: string) => {
    if (id === threadId && !opening) return;
    stop();
    setHandoff(null);
    setOpening(id);
  };

  const rename = async (title: string) => {
    if (!threadId) return;
    try {
      const th = await renameThread.mutateAsync({ id: threadId, title });
      setThreadTitle(th.title);
      notify.success(t("console.assistant.threads.renamed"));
    } catch (e) {
      notify.apiError(e);
      throw e;
    }
  };

  const remove = async () => {
    if (!threadId) return;
    try {
      await deleteThread.mutateAsync({ id: threadId });
      newChat();
      notify.success(t("console.assistant.threads.deleted"));
    } catch (e) {
      notify.apiError(e);
      throw e;
    }
  };

  /** Open an app screen from an answer block (the drawer closes so the screen shows). */
  const openScreen = (href: string) => {
    // The docked panel stays open beside the page; the drawer closes so the screen shows.
    if (!docked) close();
    void navigate(href);
  };

  const focusComposer = () =>
    panelRef.current
      ?.closest('[role="dialog"], [data-assistant-root]')
      ?.querySelector<HTMLTextAreaElement>('[data-testid="assistant-input"]')
      ?.focus();

  // A "✨ Summarise" chip (or ⌘J) opened us: prefill, or send the chip's prompt.
  useEffect(() => {
    if (!request || request.at <= handledRequestAt) return;
    handledRequestAt = request.at;
    // A hand-off follows the next turn: the one this prompt starts (or the person sends). A plain
    // open (⌘J, the header button) leaves a running hand-off as it is.
    if (request.handoff && request.prompt)
      setHandoff({ label: request.handoff.label, turnId: seq.current + 1 });
    // While an answer runs the prompt waits in the composer instead of being dropped.
    if (request.prompt && request.send && !choosing && !busy) ask(request.prompt);
    else if (request.prompt) setDraft(request.prompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.at]);

  // ⌘J / the ✨ button: land in the composer (not on touch screens — no surprise keyboard).
  useEffect(() => {
    if (!isOpen || !window.matchMedia("(pointer: fine)").matches) return;
    const timer = window.setTimeout(focusComposer, 120);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  // ACA-2188: focus can fall to the page body when the reply finishes (the element that held it
  // is replaced), and the drawer's Escape only hears keys inside the dialog. Close from the window
  // in that case, while this drawer is the top dialog.
  useEffect(() => {
    if (docked || !isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target;
      const dialog = panelRef.current?.closest('[role="dialog"]') ?? null;
      const dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
      const shouldClose = escapeFellToPage({
        key: e.key,
        defaultPrevented: e.defaultPrevented,
        targetIsPage: !(target instanceof Element) || target === document.body,
        panelOnTop: dialog !== null && dialogs[dialogs.length - 1] === dialog,
      });
      if (!shouldClose) return;
      e.preventDefault();
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [docked, isOpen, close]);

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
  const ai = settings.data;
  const savedThreads = threads.data?.threads ?? [];
  const lastId = turns.at(-1)?.id ?? null;
  // The switch, provider and limit live in Settings → AI; the drawer only chats.
  const openAiSettings = () => {
    if (!docked) close();
    void navigate("/settings/ai");
  };
  /** Custom was chosen: the area-by-area switches (the gear's drawer), else the settings page. */
  const openCustom = () => {
    if (availability.data?.features?.settings)
      window.dispatchEvent(new Event(OPEN_SIDEKICK_SETTINGS_EVENT));
    else openAiSettings();
  };

  const threadRow =
    threadId && threadTitle ? (
      <div className="mt-1">
        <ThreadTitle key={threadId} title={threadTitle} onDelete={remove} onRename={rename} />
      </div>
    ) : null;
  const conversationControls = (
    <>
      {turns.length || savedThreads.length || threadId ? (
        <ConversationsMenu
          currentId={threadId}
          threads={savedThreads}
          onNew={newChat}
          onOpen={pickThread}
        />
      ) : null}
      {availability.data?.features?.settings ? (
        // The Sidekick settings (`ai.sidekick.settings`): a drawer stacked over the panel.
        <SidekickSettingsGear onOpenThread={pickThread} />
      ) : null}
    </>
  );
  const conversation = (
    <ChatConversation className="min-h-0 flex-1">
      <ChatConversation.Content className="flex-col gap-6 px-4 py-4">
        {ai && !ai.enabled ? (
          <section
            aria-labelledby="ai-off-title"
            className="space-y-2 rounded-surface border border-separator bg-surface px-4 py-3"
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
              <p className="type-small text-muted">{t("console.assistant.settings.askAdmin")}</p>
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
                    <AiMark size={16} />
                  </ChatTool.StatusIcon>
                  <span className="min-w-0 flex-1 truncate text-start font-medium">{a.title}</span>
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
                      {formatTime(new Date(r.savedAt).toISOString())}
                    </ChatListView.Meta>
                  </ChatListView.ItemContent>
                </ChatListView.Item>
              )}
            </ChatListView>
          </section>
        ) : null}

        {/* Suggestions sit nearest the composer; with a thread they move above it. */}
        {turns.length === 0 && !opening ? <Suggestions prompts={prompts} onPick={ask} /> : null}

        {opening ? <AiThinking label={t("console.assistant.threads.loading")} /> : null}

        {handoff && !opening ? (
          <HandoffStrip
            label={handoff.label}
            phase={handoffPhase(handoffTurn)}
            startedAt={handoffTurn?.startedAt ?? null}
            onDismiss={() => setHandoff(null)}
            onStop={stop}
          />
        ) : null}

        {turns.length && !opening ? (
          <ol
            aria-label={t("console.assistant.thread")}
            aria-live="polite"
            className="flex flex-col gap-6"
          >
            {turns.map((turn) => (
              <li key={turn.id} className="flex flex-col gap-4">
                <ChatMessage.User>
                  <SentFiles turn={turn} />
                  <ChatMessage.Bubble>
                    <ChatMessage.Content>
                      {turn.promptRefused ? (
                        <span className="text-muted italic">
                          {t("console.assistant.threads.refused")}
                        </span>
                      ) : (
                        turn.prompt
                      )}
                      {turn.web ? (
                        <Chip className="mt-1 flex w-fit" size="sm" variant="soft">
                          {t("console.assistant.web.asked")}
                        </Chip>
                      ) : null}
                    </ChatMessage.Content>
                  </ChatMessage.Bubble>
                </ChatMessage.User>
                <ChatMessage.Assistant data-testid="assistant-reply">
                  <ChatMessage.Avatar show alt={t("console.assistant.avatar")} fallback="✦" />
                  <ChatMessage.Body className="min-w-0">
                    <Reply
                      canManage={!!ai?.canManage}
                      canRerun={!busy}
                      isLast={turn.id === lastId}
                      turn={turn}
                      onAnswer={(a, label) => answerAsk(turn, a, label)}
                      onApproval={(press) => pressApproval(turn, press)}
                      onApprovalEdit={() => editApproval(turn)}
                      onCopy={(s) => void copy(s)}
                      onEdit={(s) => patch(turn.id, { text: s })}
                      onOpen={openScreen}
                      onRate={(v) => rate(turn, v)}
                      onRerun={() => rerun(turn)}
                      onUndo={(uiId) => undoUi(turn.id, uiId)}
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
  );
  const attachRoom = attachOn ? attachmentRoom(attach.drafts) : 0;
  const chips = attach.drafts.map((d) => attachmentChipView(d, fileFormat));
  const refusedChips = chips.filter((c) => c.problem);
  const waitLine = attachOn ? attachmentWaitLine(attach.send.blocked, fileFormat) : null;
  /** The composer's shell: chips, the text, the toolbar (wrapped in the drop zone while attaching). */
  const shell = (
    <>
      <PromptInput.Content>
        {attachOn && chips.length ? (
          <PromptInput.Attachments data-testid="assistant-attachments">
            <ChatAttachmentGroup aria-label={t("ai.attach.list")} role="list">
              {chips.map((c) => {
                const stateLine = t(c.stateLine.key, c.stateLine.vars);
                return (
                  <ChatAttachment
                    key={c.key}
                    aria-label={t("ai.attach.chip", {
                      name: c.name,
                      size: c.size,
                      state: stateLine,
                    })}
                    data-state={c.state}
                    data-testid="assistant-attachment"
                    mimeType={c.mime}
                    name={c.name}
                    role="listitem"
                  >
                    <ChatAttachment.Preview />
                    <ChatAttachment.Info>
                      <ChatAttachment.Name />
                      <ChatAttachment.Size
                        className={clsx(c.state === "failed" && "text-danger")}
                      >{`${c.size} · ${stateLine}`}</ChatAttachment.Size>
                    </ChatAttachment.Info>
                    <ChatAttachment.Remove
                      aria-label={t("ai.attach.remove", { name: c.name })}
                      onPress={() => attach.remove(c.key)}
                    />
                  </ChatAttachment>
                );
              })}
            </ChatAttachmentGroup>
            {refusedChips.length ? (
              // Why a chip can't go: field-message style under the chips, never a box.
              <ul
                className="m-0 flex list-none flex-col gap-1 p-0"
                data-testid="assistant-attach-problems"
              >
                {refusedChips.map((c) => (
                  <li key={c.key} className="type-small flex items-start gap-1.5 text-danger">
                    <CircleExclamation aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                    <span className="min-w-0">
                      <span className="font-medium">{c.name}</span>{" "}
                      {c.problem ? lineText(c.problem) : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </PromptInput.Attachments>
        ) : null}
        <PromptInput.TextArea
          {...mention.inputAria}
          aria-label={t("console.assistant.input")}
          data-testid="assistant-input"
          placeholder={t("console.assistant.placeholder")}
        />
      </PromptInput.Content>
      <PromptInput.Toolbar>
        {webOn || attachOn || (modesOn && modes.data) ? (
          <PromptInput.ToolbarStart>
            {attachOn ? (
              <ChatAttachmentInput.Trigger
                render={(triggerProps) => (
                  <PromptInput.Action
                    {...triggerProps}
                    aria-label={t("ai.attach.button")}
                    data-testid="assistant-attach"
                    tooltip={t("ai.attach.button")}
                  >
                    <Paperclip aria-hidden className="size-4" />
                  </PromptInput.Action>
                )}
              />
            ) : null}
            {webOn ? <WebToggle isDisabled={busy} selected={web} onChange={setWeb} /> : null}
            {modesOn && modes.data && qualityMode && !(webOn && web) ? (
              <QualityModePicker
                isDisabled={busy}
                value={qualityMode}
                view={modes.data}
                onChange={setPickedMode}
              />
            ) : null}
          </PromptInput.ToolbarStart>
        ) : null}
        <PromptInput.ToolbarEnd>
          {waitLine && !busy ? (
            <span
              className="type-small min-w-0 text-end text-muted"
              data-testid="assistant-attach-wait"
              role="status"
            >
              {lineText(waitLine)}
            </span>
          ) : null}
          {dictation ? (
            <DictationButton
              academyLocale={academyLocale}
              isDisabled={busy}
              locale={locale}
              packs={speech}
              onText={(said) => setDraft((d) => (d.trim() ? `${d.trimEnd()} ${said}` : said))}
            />
          ) : null}
          <PromptInput.Send
            aria-label={t(busy ? "console.assistant.stop" : "console.assistant.send")}
            // Sending waits for the files; Stop never does.
            isDisabled={!busy && waitLine !== null}
          />
        </PromptInput.ToolbarEnd>
      </PromptInput.Toolbar>
    </>
  );
  const footerContent = (
    <>
      {notForRole ? <AiNotForRole className="py-2" /> : null}
      {turns.length && !notForRole ? <Suggestions compact prompts={prompts} onPick={ask} /> : null}
      {notForRole ? null : (
        <div ref={composerBox} className="w-full" onKeyDownCapture={mention.onKeyDownCapture}>
          <MentionMenu mention={mention} />
          <PromptInput
            className="w-full"
            // ACA-1995: the library locks (disables) the composer while a reply runs, and a
            // disabled textarea drops focus to the page body, where the dialog's Escape no longer
            // reaches it: the panel stayed open. Typing stays allowed; sending waits for the reply
            // (allowSubmitWhileRunning stays off).
            lockInputOnRun={false}
            size="sm"
            status={busy ? "streaming" : "ready"}
            value={draft}
            onStop={stop}
            onSubmit={() => ask(draft)}
            onValueChange={setDraft}
          >
            {attachOn ? (
              <ChatAttachmentInput
                accept={ATTACH_ACCEPT}
                disabled={attachRoom === 0}
                onFilesSelected={attach.add}
              >
                <ChatAttachmentInput.Dropzone
                  // The drop zone's filter drops a wrong type without a word: add those too, so
                  // each one shows as a refused chip saying why.
                  onDropCapture={(e) => {
                    if (attachRoom === 0) return;
                    const outside = outsideAccept(Array.from(e.dataTransfer?.files ?? []));
                    if (outside.length) attach.add(outside);
                  }}
                  render={(dropProps) => (
                    <PromptInput.Shell
                      {...dropProps}
                      className="data-[dragging=true]:border-accent data-[dragging=true]:bg-surface-secondary"
                    >
                      {shell}
                    </PromptInput.Shell>
                  )}
                />
              </ChatAttachmentInput>
            ) : (
              <PromptInput.Shell>{shell}</PromptInput.Shell>
            )}
            <PromptInput.Footer>
              {attachOn ? (
                <span className="block" data-testid="assistant-attach-hint">
                  {t("ai.attach.hint", attachmentHintVars(fileFormat))}
                </span>
              ) : null}
              {webOn && web ? (
                <span className="block" data-testid="assistant-web-hint">
                  {t("console.assistant.web.hint")}
                </span>
              ) : null}
              {/* Free text goes to the model as typed: say what must stay out (DPIA). */}
              <span className="block font-medium text-foreground">
                {tn("console.assistant.freeTextGuard")}
              </span>
              {t("console.assistant.footer")}
            </PromptInput.Footer>
          </PromptInput>
        </div>
      )}
    </>
  );
  /** The docked panel's body before the chat: the choice, or why there is no chat yet. */
  let gateView: ReactNode = null;
  if (choosing) {
    if (consent.gate === "ask") gateView = <AssistantConsent onCustom={openCustom} />;
    else if (consent.gate === "error")
      gateView = (
        <div className="px-4 py-4">
          <ErrorState compact error={consent.error} onRetry={consent.retry} />
        </div>
      );
    else
      gateView = (
        <div className="px-4 py-5">
          <AiThinking label={t("console.assistant.consent.loading")} />
        </div>
      );
  }

  // The docked panel is not inside a drawer, but its settings gear opens a stacked drawer
  // (useStackedOverlay): give it the same layer context a drawer would, as the panel's own host.
  if (docked)
    return (
      <StackedOverlayProvider addressed={false} depth={1} onAnyOpenChange={() => {}}>
        <div
          ref={panelRef}
          className="flex h-full min-h-0 flex-col"
          data-assistant-root=""
          data-testid="assistant-docked"
        >
          <div className="flex shrink-0 flex-col gap-1.5 border-b border-separator px-4 py-2">
            <div className="flex items-center gap-1.5">
              <Chip size="sm" variant="soft">
                {t("console.assistant.aiLabel")}
              </Chip>
              <span className="flex-1" />
              {choosing ? null : conversationControls}
            </div>
            <LookingAt
              view={looking}
              stopped={stopped}
              onRestore={() => setStopped(false)}
              onStop={() => setStopped(true)}
            />
            <p className="type-small m-0 text-muted" data-testid="assistant-cannot-see">
              {t("console.assistant.cannotSee")}
            </p>
            {choosing ? null : threadRow}
          </div>
          {choosing ? (
            <div className="min-h-0 flex-1 overflow-y-auto">{gateView}</div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{conversation}</div>
          )}
          {choosing ? null : (
            <div className="flex shrink-0 flex-col items-stretch gap-2 border-t border-separator px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {footerContent}
              <Link
                className="type-small w-fit text-accent underline-offset-2 hover:underline"
                to="/settings/ai"
              >
                {t("console.assistant.settings.open")}
              </Link>
            </div>
          )}
        </div>
      </StackedOverlayProvider>
    );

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
          className="grid size-9 shrink-0 place-items-center rounded-surface bg-surface-secondary text-(--mark)"
        >
          <AiMark size={16} />
        </span>
        <div ref={panelRef} className="min-w-0 flex-1">
          <Sheet.Heading className="type-h3 truncate">{t("console.assistant.title")}</Sheet.Heading>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <Chip size="sm" variant="soft">
              {t("console.assistant.aiLabel")}
            </Chip>
            {looking ? (
              <span className="min-w-0" data-testid="assistant-context">
                <ContextSource kind={looking.kind} label={looking.label} />
              </span>
            ) : null}
          </div>
          {threadRow}
        </div>
        {conversationControls}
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
        {conversation}
      </Sheet.Body>

      <Sheet.Footer className="flex-col items-stretch gap-2 border-t border-separator pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {footerContent}
      </Sheet.Footer>
    </OverlaySheet>
  );
}

type UiTrail = Extract<NonNullable<Turn["trail"]>[number], { kind: "ui" }>;

/** What an AI UI action did, as a step in the reply ("Opened Invoices"), with Undo when it has one. */
function UiStep({ entry, onUndo }: { entry: UiTrail; onUndo?: (uiId: string) => void }) {
  const t = useT();
  const a = entry.args;
  const what = a.record?.label
    ? a.record.label
    : a.route
      ? t.dynamic(`assistant.ui.route.${a.route}`, a.route)
      : a.labelKey
        ? t.dynamic(a.labelKey, "")
        : "";
  const line = t.dynamic(`console.assistant.ui.step.${entry.action}`, entry.action, { what });
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5" data-testid="assistant-ui-step">
      <AiMark size={12} />
      <span>{line}</span>
      {entry.status === "unavailable" || entry.status === "declined" ? (
        <span>({t(`console.assistant.ui.status.${entry.status}`)})</span>
      ) : entry.status === "undone" ? (
        <span>({t("console.assistant.ui.status.undone")})</span>
      ) : null}
      {hasUndo(entry.tier) && entry.status === "done" && onUndo ? (
        <Button
          aria-label={t("console.assistant.ui.undoLabel", { what: line })}
          className="min-h-11 sm:min-h-7"
          size="sm"
          variant="ghost"
          onPress={() => onUndo(entry.uiId)}
        >
          {t("console.assistant.ui.undo")}
        </Button>
      ) : null}
    </span>
  );
}

/**
 * One answer: the agent's steps and what the person decided on the way, a question or approval
 * card while the turn waits, then the answer (an editable draft with its blocks), a failure (with
 * the fix when there is one), or "Stopped".
 */
function Reply({
  turn,
  canManage,
  canRerun,
  isLast,
  onAnswer,
  onApproval,
  onApprovalEdit,
  onCopy,
  onEdit,
  onOpen,
  onRate,
  onRerun,
  onUndo,
}: {
  turn: Turn;
  canManage: boolean;
  /** No other answer is running. */
  canRerun: boolean;
  isLast: boolean;
  onAnswer: (a: AskAnswer, label: string) => void;
  onApproval: (press: "approve" | "deny") => void;
  /** Edit on the approval card: deny the token, then open the owning flow. */
  onApprovalEdit: (to: string) => void;
  onCopy: (text: string) => void;
  onEdit: (text: string) => void;
  onOpen: (href: string) => void;
  onRate: (verdict: "useful" | "wrong") => void;
  onRerun: () => void;
  /** Undo an undo-tier UI action the AI ran (ADR 0037). */
  onUndo?: (uiId: string) => void;
}) {
  const t = useT();
  const tn = useTn();
  const [editing, setEditing] = useState(false);
  const running = turn.status === "streaming" || turn.status === "paused";
  // Paused at the credit limit: the month's credits for the paused state (the server's ledger).
  const myCredits = useMyAiCredits(turn.status === "failed" && turn.failure === "cap");
  const steps = turn.steps ?? [];

  const progress = steps.length ? (
    <StepProgress
      running={running}
      startedAt={turn.startedAt ?? null}
      steps={steps}
      workedMs={turn.workedMs ?? null}
    />
  ) : null;
  const trail = turn.trail?.length ? (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {turn.trail.map((e, i) => (
        <li key={i} className="type-small inline-flex items-start gap-1.5 text-muted">
          {e.kind === "ui" ? (
            <UiStep entry={e} onUndo={onUndo} />
          ) : e.kind === "ask" ? (
            <>
              <CircleQuestion aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              {e.answer
                ? t("console.assistant.ask.answered", { answer: e.answer })
                : t("console.assistant.ask.skipped", { question: e.question })}
            </>
          ) : (
            <>
              {e.approved ? (
                <CircleCheck aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              ) : (
                <CircleXmark aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              )}
              {t(
                e.approved
                  ? "console.assistant.approval.approved"
                  : "console.assistant.approval.declined",
                { title: e.title },
              )}
            </>
          )}
        </li>
      ))}
    </ul>
  ) : null;

  if (running)
    return (
      <>
        {progress}
        {trail}
        {turn.ask ? <AskCard key={turn.ask.askId} ask={turn.ask} onAnswer={onAnswer} /> : null}
        {turn.approval ? (
          <ApprovalCard
            key={turn.approval.token}
            approval={turn.approval}
            onEdit={onApprovalEdit}
            onPress={onApproval}
          />
        ) : null}
        {turn.ask || turn.approval ? null : turn.text ? (
          // A quick draft's text, or a v1 answer: the chat sends only a checked answer, whole.
          <AnswerText className="motion-answer" text={turn.text} />
        ) : steps.length ? null : (
          <AiThinking label={t("console.assistant.thinking")} />
        )}
      </>
    );

  const rerun =
    canRerun && (isLast || turn.capability !== null || turn.status !== "done") ? (
      <Button className="min-h-11 w-fit sm:min-h-8" size="sm" variant="secondary" onPress={onRerun}>
        {t("console.assistant.retry")}
      </Button>
    ) : null;

  if (turn.status === "cancelled")
    return (
      <>
        {progress}
        {trail}
        <ChatMessage.Content className="text-muted" role="status">
          {turn.notKept
            ? t("console.assistant.threads.notKept")
            : t("console.assistant.error.stopped")}
        </ChatMessage.Content>
        {isLast ? rerun : null}
      </>
    );

  if (turn.status === "failed") {
    // ACA-1513: the server's typed refusal of the question's files, in our words, no retry.
    const refused = attachmentRefusalView(turn, consoleAttachmentFormat(formatNumber));
    if (refused)
      return (
        <>
          {progress}
          {trail}
          <Notice data-testid="assistant-attach-refused" kind="danger" title={tn(refused.title)}>
            {"text" in refused.body ? refused.body.text : tn(refused.body.key, refused.body.vars)}
          </Notice>
        </>
      );
    const { failure: f, partial, retry } = failedReply(turn);
    const why = (
      <>
        {turn.notKept
          ? t("console.assistant.threads.notKept")
          : f === "generic" && turn.message
            ? turn.message
            : tn(AI_FAILURE_KEY[f])}{" "}
        {!turn.notKept && (f === "off" || f === "notConfigured")
          ? canManage
            ? t("console.assistant.error.fixAbove")
            : t("console.assistant.error.askAdmin")
          : null}
      </>
    );
    return (
      <>
        {progress}
        {trail}
        {f === "cap" && !turn.notKept ? (
          <AiStatus credits={myCredits.data?.used ?? 0} state="paused" />
        ) : null}
        {partial ? (
          // ACA-2616: the stream stopped after some text. The text stays, read-only (no Copy, Edit
          // or thumbs: it is not a finished answer), and the notice says it stopped and why.
          <>
            <AnswerText className="motion-answer" text={partial} />
            <Notice
              actions={retry ? rerun : null}
              data-testid="assistant-answer-stopped"
              kind="danger"
              title={t("console.assistant.error.answerStopped")}
            >
              {why}
            </Notice>
          </>
        ) : (
          <>
            <ChatMessage.Content className="text-danger" role="alert">
              {why}
            </ChatMessage.Content>
            {/* No retry for "budget": the same question would spend a credit and stop again. */}
            {retry ? rerun : null}
            {/* ACA-3192 (board SafetyMapP2): a question the assistant may not answer because it
                touches safeguarding or medical records offers Raise a concern, shown only to the
                caller the server lets raise one. The signed refusal sentence stays as it is. */}
            {f === "denied" && !turn.notKept ? <RaiseConcernAction /> : null}
          </>
        )}
      </>
    );
  }

  if (turn.promptRefused)
    return (
      <ChatMessage.Content className="text-muted">
        {turn.text || t("console.assistant.error.refused")}
      </ChatMessage.Content>
    );

  return (
    <>
      {progress}
      {trail}
      {editing ? (
        <TextArea
          aria-label={t("console.assistant.draftLabel")}
          className="min-h-32 w-full"
          rows={8}
          value={turn.text}
          onChange={(e) => onEdit(e.target.value)}
        />
      ) : turn.text ? (
        <AnswerText className="motion-answer" text={turn.text} />
      ) : null}
      {turn.blocks?.length ? (
        <AnswerBlocks blocks={turn.blocks} canSaveGuides={canManage} onOpen={onOpen} />
      ) : null}
      <p className="type-small inline-flex items-center gap-1.5 text-muted">
        <AiMark size={14} />
        {t("console.assistant.draftNote")}
      </p>
      {creditsLine(turn, t, formatNumber) ? (
        // The server's ledger (ai.credits.tokenPriced on, ADR 0038), never the model's words.
        <p className="type-small text-muted" data-testid="assistant-credits">
          {creditsLine(turn, t, formatNumber)}
        </p>
      ) : null}
      {turn.nearCap ? (
        <p className="type-small" role="status">
          {t("console.ai.credits.nearCap")}
        </p>
      ) : null}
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
        {isLast && canRerun ? (
          <ChatMessageActions.Regenerate
            aria-label={t("console.assistant.regenerate")}
            data-testid="assistant-regenerate"
            onPress={onRerun}
          />
        ) : null}
        {turn.draftId ? (
          <>
            <ChatMessageActions.ThumbsUp
              aria-label={t("console.assistant.feedback.up")}
              aria-pressed={turn.feedback === "useful"}
              className={clsx(turn.feedback === "useful" && "bg-surface-secondary text-mark")}
              onPress={() => onRate("useful")}
            />
            <ChatMessageActions.ThumbsDown
              aria-label={t("console.assistant.feedback.down")}
              aria-pressed={turn.feedback === "wrong"}
              className={clsx(turn.feedback === "wrong" && "bg-surface-secondary text-mark")}
              onPress={() => onRate("wrong")}
            />
          </>
        ) : null}
      </ChatMessageActions>
    </>
  );
}

/**
 * The files a question went with (ACA-1513): file cards with name and size above its bubble, no
 * preview. The names live in memory only; a reopened conversation has none to show.
 */
function SentFiles({ turn }: { turn: Turn }) {
  const t = useT();
  const sent = sentAttachmentsView(turn, consoleAttachmentFormat(formatNumber));
  if (!sent) return null;
  return (
    <ChatAttachmentGroup
      aria-label={t("ai.attach.sent", { count: sent.count })}
      className="mb-2"
      data-testid="assistant-sent-files"
      role="list"
    >
      {sent.items.map((a, i) => (
        <ChatAttachment key={i} mimeType={a.mime} name={a.name} role="listitem">
          <ChatAttachment.Preview />
          <ChatAttachment.Info>
            <ChatAttachment.Name />
            <ChatAttachment.Size>{a.size}</ChatAttachment.Size>
          </ChatAttachment.Info>
        </ChatAttachment>
      ))}
    </ChatAttachmentGroup>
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
              <AiMark size={14} />
              <span className={clsx(compact ? "whitespace-nowrap" : "whitespace-normal")}>{p}</span>
            </span>
          </PromptSuggestion.Item>
        ))}
      </PromptSuggestion.Items>
    </PromptSuggestion>
  );
}

/**
 * The docked panel's "Looking at" chip (ui.md "The Assistant's fixed places"): the page's record
 * from the context registry, else the page's name, with a button that removes it (the next
 * question then carries no page context). Removed, it says so and offers to look again. A page
 * the sanitizer closes (medical, safeguarding) names nothing: there is nothing it may look at.
 */
function LookingAt({
  view,
  stopped,
  onStop,
  onRestore,
}: {
  view: LookingAtView;
  stopped: boolean;
  onStop: () => void;
  onRestore: () => void;
}) {
  const t = useT();
  if (stopped)
    return (
      <div className="flex flex-wrap items-center gap-1.5" data-testid="assistant-context-off">
        <span className="type-small text-muted">{t("console.assistant.lookingAt.off")}</span>
        <Button className="min-h-8" size="sm" variant="ghost" onPress={onRestore}>
          {t("console.assistant.lookingAt.restore")}
        </Button>
      </div>
    );
  if (!view) return null;
  const { kind, label } = view;
  return (
    <div
      className="flex min-w-0 items-center gap-1.5"
      data-looking-at={view.source}
      data-testid="assistant-context"
      role="group"
      aria-label={t("console.assistant.lookingAt")}
    >
      <span className="type-small shrink-0 text-muted">{t("console.assistant.lookingAt")}</span>
      <span className="min-w-0">
        <ContextSource kind={kind} label={label} />
      </span>
      <Button
        isIconOnly
        aria-label={t("console.assistant.lookingAt.remove", { label })}
        className="size-8 shrink-0"
        size="sm"
        variant="ghost"
        onPress={onStop}
      >
        <Xmark aria-hidden className="size-3.5" />
      </Button>
    </div>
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
