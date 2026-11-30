import type {
  AssistantAction,
  AssistantAnswer,
  AssistantAvailability,
  AssistantQuestion,
  AssistantRun,
  AssistantSuggestion,
  LocalizedText,
  OversightSession,
  TextRef,
} from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import {
  useAssistant,
  useAssistantRun,
  useSendAssistantDraft,
  useStartAssistantRun,
  useStopAssistantRun,
} from "@academorix/oversight-api/react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLocation, useSearchParams } from "react-router";

import { applyRun, isBusy, limitEnd, needsPolling } from "../../functions/assistant-run.function";
import { useFmt } from "../../functions/format.function";
import { useI18n } from "../i18n/i18n";
import { useNames } from "../../functions/names.function";
import { notify } from "../notify/notify";
import { isPersonRefusal } from "../../functions/person.function";
import { useTextRef } from "../../functions/text-ref.function";
import { writeFailureOf } from "../../functions/write-failure.function";

/*
 * The Assistant's docked panel (ui.md "The Assistant's fixed places"; board CcAiAssist). Whether
 * it is open lives in the address (`?assistant=1`), so a link reopens it; once open it stays open
 * while the official moves between pages, until they close it. The conversation is kept here, in
 * the shell's memory, for as long as the session's shell is mounted: never stored, never sent
 * anywhere but the Assistant's own calls.
 *
 * A question is a run (`startAssistantRun`): the server writes the answer block by block and the panel reads the
 * run again at the server's pace (`RunWatch`, one per run that is on its way) and shows each block as it
 * arrives. Stop (`stopAssistantRun`) keeps what was written. A refusal is not streamed: it arrives whole. Past six
 * runs a minute the server says wait and the panel counts it down. `askAssistant` (one answer, no Stop) is
 * not used. What a run's states mean for the panel is `lib/assistant-run.ts`.
 */

export const ASSISTANT_PARAM = "assistant";
/** The top-bar button: where focus goes back to when what opened the panel is gone. */
export const ASSISTANT_TOGGLE_ID = "oversight-assistant-toggle";
export const ASSISTANT_PANEL_ID = "oversight-assistant-panel";

export interface AssistantTurn {
  id: number;
  question: string;
  /** What was asked, to ask it again after a failure. */
  input: AssistantQuestion;
  /** The run the server made; `null` while it is being made. */
  runId: string | null;
  /** The run as it last stood: the blocks written so far, its sources, its state. */
  run: AssistantRun | null;
  /** The whole answer, once the run answered or refused. */
  answer: AssistantAnswer | null;
  /** The panel lost the connection while following the run: it offers to reconnect. */
  lost: boolean;
}

export type AssistantProblem = "length" | "person" | "assistant_off" | "permission_denied";

interface AssistantPanelState {
  /** The official's role includes the Assistant's section, so its entry points are shown. */
  available: boolean;
  /** The server's answer: on for this authority and this official. `false` until it is known. */
  enabled: boolean;
  availability: AssistantAvailability | undefined;
  isLoading: boolean;
  isError: boolean;
  /** What the availability read failed with (the state is classed by it). */
  error: unknown;
  retry: () => void;
  isOpen: boolean;
  open: () => void;
  close: () => void;
  turns: readonly AssistantTurn[];
  /** A question is being made or written: nothing else is asked until it ends or is stopped. */
  isAsking: boolean;
  problem: AssistantProblem | null;
  /** Stops a run that is writing; what was written stays. */
  stop: (turnId: number) => void;
  isStopping: boolean;
  /** Asks a question again after a failure, as a new run. */
  askAgain: (turnId: number) => void;
  /** Reads a run again after the connection to it was lost. */
  reconnect: (turnId: number) => void;
  /** The instant the server's rate limit ends (ms), or `null`: nothing is asked before it. */
  limitUntil: number | null;
  clearLimit: () => void;
  /** A question the official typed. */
  askText: (text: string) => void;
  /** One of the server's suggested questions, by id. Opens the panel. `false` when not offered. */
  askSuggestion: (id: string) => boolean;
  /** Whether the server offers this suggested question to this official. */
  offers: (id: string) => boolean;
  /** A suggested question in the reader's words. */
  words: (suggestion: AssistantSuggestion) => string;
  /** Something the Assistant offered to draft under an answer: asked as the next question. */
  askAction: (action: AssistantAction) => void;
  /**
   * The official sends a draft, after their yes. The draft of the conversation then says when
   * it was sent. Resolves to `true` once sent, `"person"` when the server refused the wording
   * because it holds a person (the editor shows it at the field), and `false` for any other
   * failure (said in a toast).
   */
  sendDraft: (draftId: string, to: string, text?: string) => Promise<true | "person" | false>;
  isSending: boolean;
}

const Context = createContext<AssistantPanelState | null>(null);

/** A sentence of an answer, with the ids it carries turned into the authority's own names. */
export function useSay() {
  const { td, text, band } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  const sentence = useTextRef();
  return useCallback(
    (
      prefix: string,
      ref: TextRef,
      /** Values of the sentence that are names, as the server sent them in every language. */
      named?: Readonly<Record<string, LocalizedText>>,
    ) => {
      const p = ref.params ?? {};
      const extra: Record<string, string | number> = {};
      if (typeof p.officeId === "string") extra.office = names.office(p.officeId);
      if (typeof p.sport === "string") extra.sport = td(`oversight.sport.${p.sport}`, p.sport);
      if (typeof p.athletes === "number") extra.athletes = n(p.athletes);
      // The band is said in the authority's own set of band words.
      if (typeof p.band === "string") extra.band = band(p.band);
      for (const [name, value] of Object.entries(named ?? {})) extra[name] = text(value);
      return sentence(prefix, ref, extra);
    },
    [td, text, band, n, names, sentence],
  );
}

/**
 * Follows one run that is on its way (the run's reads live under the hook; the turn's copy is kept in the
 * provider). Mounted only while the run is being made or written, so a finished run is not read again.
 */
function RunWatch({
  turn,
  onRun,
  onLost,
  register,
}: {
  turn: AssistantTurn;
  onRun: (id: number, run: AssistantRun) => void;
  onLost: (id: number, lost: boolean) => void;
  register: (id: number, refetch: (() => void) | null) => void;
}) {
  const { data, isError, refetch } = useAssistantRun(turn.runId, true);
  const { id } = turn;
  useEffect(() => {
    if (data) onRun(id, data);
  }, [data, id, onRun]);
  useEffect(() => {
    onLost(id, isError);
  }, [isError, id, onLost]);
  useEffect(() => {
    register(id, () => void refetch());
    return () => register(id, null);
  }, [id, refetch, register]);
  return null;
}

export function AssistantProvider({
  session,
  children,
}: {
  session: OversightSession;
  children: ReactNode;
}) {
  const available = session.can.sections.includes("assistant");
  const query = useAssistant(available);
  const start = useStartAssistantRun();
  const stopCall = useStopAssistantRun();
  const sendDraftCall = useSendAssistantDraft();
  const say = useSay();
  const { t, td } = useI18n();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const inAddress = params.get(ASSISTANT_PARAM) === "1";

  const [isOpen, setOpen] = useState(inAddress && available);
  const [turns, setTurns] = useState<readonly AssistantTurn[]>([]);
  const [problem, setProblem] = useState<AssistantProblem | null>(null);
  const [limitUntil, setLimitUntil] = useState<number | null>(null);
  const next = useRef(1);
  const turnsRef = useRef(turns);
  turnsRef.current = turns;
  const refetchers = useRef(new Map<number, () => void>());

  // A conversation belongs to one official of one authority: another signing in starts clean.
  const owner = `${session.authority.id}:${session.official.id}`;
  const [owned, setOwned] = useState(owner);
  if (owned !== owner) {
    setOwned(owner);
    setTurns([]);
    setProblem(null);
    setLimitUntil(null);
  }
  const opener = useRef<Element | null>(null);
  const openRef = useRef(isOpen);
  openRef.current = isOpen;

  const write = useCallback(
    (on: boolean) =>
      setParams(
        (prev) => {
          const out = new URLSearchParams(prev);
          if (on) out.set(ASSISTANT_PARAM, "1");
          else out.delete(ASSISTANT_PARAM);
          return out;
        },
        { replace: true },
      ),
    [setParams],
  );

  // The address and the panel agree: a link with the mark opens it, and an open panel puts its
  // mark on the next page's address, so moving between pages does not close it.
  useEffect(() => {
    if (!available) return;
    if (inAddress && !openRef.current) setOpen(true);
    else if (!inAddress && openRef.current) write(true);
    // Only a change of address is a reason to reconcile; `close` settles its own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

  const open = useCallback(() => {
    if (!available || openRef.current) return;
    opener.current = document.activeElement;
    openRef.current = true;
    setOpen(true);
    write(true);
  }, [available, write]);

  const close = useCallback(() => {
    if (!openRef.current) return;
    openRef.current = false;
    setOpen(false);
    write(false);
    // Focus returns to what opened the panel, or to the top bar's button.
    const back = opener.current;
    opener.current = null;
    requestAnimationFrame(() => {
      const target =
        back instanceof HTMLElement && back.isConnected
          ? back
          : document.getElementById(ASSISTANT_TOGGLE_ID);
      target?.focus();
    });
  }, [write]);

  const onRun = useCallback(
    (id: number, run: AssistantRun) =>
      setTurns((prev) => prev.map((turn) => (turn.id === id ? applyRun(turn, run) : turn))),
    [],
  );
  const onLost = useCallback(
    (id: number, lost: boolean) =>
      setTurns((prev) =>
        prev.map((turn) => (turn.id === id && turn.lost !== lost ? { ...turn, lost } : turn)),
      ),
    [],
  );
  const register = useCallback((id: number, refetch: (() => void) | null) => {
    if (refetch) refetchers.current.set(id, refetch);
    else refetchers.current.delete(id);
  }, []);

  const send = useCallback(
    (question: string, input: AssistantQuestion) => {
      // One question at a time, and none while the server's limit is running.
      if (start.isPending || turnsRef.current.some(isBusy)) return;
      if (limitUntil !== null && Date.now() < limitUntil) return;
      const id = next.current++;
      setProblem(null);
      setTurns((prev) => [
        ...prev,
        { id, question, input, runId: null, run: null, answer: null, lost: false },
      ]);
      const route = location.pathname;
      start.mutate(
        { question: input, ...(route.length <= 200 ? { context: { route } } : {}) },
        {
          onSuccess: ({ runId }) =>
            setTurns((prev) => prev.map((turn) => (turn.id === id ? { ...turn, runId } : turn))),
          onError: (error) => {
            setTurns((prev) => prev.filter((turn) => turn.id !== id));
            const failure = writeFailureOf(error);
            if (failure?.kind === "limited")
              setLimitUntil(limitEnd(Date.now(), failure.retryAfterSeconds));
            else if (isPersonRefusal(error)) setProblem("person");
            else if (isApiError(error, "invalid_argument")) setProblem("length");
            else if (isApiError(error, "failed_precondition") && error.reason === "assistant_off")
              setProblem("assistant_off");
            else if (isApiError(error, "permission_denied")) setProblem("permission_denied");
            else notify.error(t("oversight.assistant.error.generic"));
          },
        },
      );
    },
    [start, limitUntil, location.pathname, t],
  );

  const stop = useCallback(
    (id: number) => {
      const runId = turnsRef.current.find((turn) => turn.id === id)?.runId;
      if (!runId) return;
      stopCall.mutate(
        { runId },
        {
          onSuccess: (run) => onRun(id, run),
          onError: () => notify.error(t("oversight.assistant.error.stop")),
        },
      );
    },
    [stopCall, onRun, t],
  );

  const askAgain = useCallback(
    (id: number) => {
      const turn = turnsRef.current.find((x) => x.id === id);
      if (turn) send(turn.question, turn.input);
    },
    [send],
  );

  const sendDraft = useCallback(
    (draftId: string, to: string, text?: string) =>
      sendDraftCall.mutateAsync({ draftId, text }).then(
        ({ sentAt }) => {
          setTurns((prev) =>
            prev.map((turn) =>
              turn.answer?.kind === "draft" && turn.answer.draft.send?.draftId === draftId
                ? {
                    ...turn,
                    answer: {
                      ...turn.answer,
                      draft: {
                        ...turn.answer.draft,
                        send: { ...turn.answer.draft.send, sentAt },
                      },
                    },
                  }
                : turn,
            ),
          );
          notify.success(t("oversight.assistant.draft.sentToast", { to }));
          return true as const;
        },
        (error: unknown) => {
          if (isPersonRefusal(error)) return "person" as const;
          notify.error(t("oversight.assistant.draft.error.send"));
          return false as const;
        },
      ),
    [sendDraftCall, t],
  );

  const availability = query.data;
  const value = useMemo<AssistantPanelState>(() => {
    const suggestions = availability?.enabled ? availability.suggestions : [];
    const words = (s: AssistantSuggestion) =>
      say("oversight.assistantQuestion.", { key: s.textKey, params: s.params }, s.names);
    return {
      available,
      enabled: Boolean(availability?.enabled),
      availability,
      isLoading: available && query.isPending,
      isError: query.isError,
      error: query.error,
      retry: () => void query.refetch(),
      isOpen: isOpen && available,
      open,
      close,
      turns,
      isAsking: start.isPending || turns.some(isBusy),
      problem,
      stop,
      isStopping: stopCall.isPending,
      askAgain,
      reconnect: (id) => refetchers.current.get(id)?.(),
      limitUntil,
      clearLimit: () => setLimitUntil(null),
      askText: (text) => send(text, { text }),
      askSuggestion: (id) => {
        const found = suggestions.find((s) => s.id === id);
        if (!found) return false;
        open();
        send(words(found), { questionId: found.id });
        return true;
      },
      offers: (id) => suggestions.some((s) => s.id === id),
      words,
      askAction: (action) =>
        send(td(`oversight.assistantAction.${action.id}`, action.id), { questionId: action.id }),
      sendDraft,
      isSending: sendDraftCall.isPending,
    };
  }, [
    available,
    availability,
    query,
    isOpen,
    open,
    close,
    turns,
    start.isPending,
    stop,
    stopCall.isPending,
    askAgain,
    limitUntil,
    problem,
    send,
    say,
    td,
    sendDraft,
    sendDraftCall.isPending,
  ]);

  return (
    <Context.Provider value={value}>
      {/* One watcher for each run that is on its way: it reads the run at the server's pace. */}
      {turns.filter(needsPolling).map((turn) => (
        <RunWatch key={turn.id} turn={turn} register={register} onLost={onLost} onRun={onRun} />
      ))}
      {children}
    </Context.Provider>
  );
}

export function useAssistantPanel(): AssistantPanelState {
  const value = useContext(Context);
  if (!value) throw new Error("useAssistantPanel needs the shell's AssistantProvider");
  return value;
}
