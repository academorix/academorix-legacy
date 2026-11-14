import type {
  AssistantAnswer,
  AssistantAvailability,
  AssistantSuggestion,
  OversightSession,
  TextRef,
} from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import { useAskAssistant, useAssistant } from "@academorix/oversight-api/react";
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

import { useFmt } from "./format";
import { useI18n } from "./i18n";
import { useNames } from "./names";
import { notify } from "./notify";
import { useTextRef } from "./text-ref";

/*
 * The Assistant's docked panel (ui.md "The Assistant's fixed places"; board CcAiAssist). Whether
 * it is open lives in the address (`?assistant=1`), so a link reopens it; once open it stays open
 * while the official moves between pages, until they close it. The conversation is kept here, in
 * the shell's memory, for as long as the session's shell is mounted: never stored, never sent
 * anywhere but `askAssistant`.
 */

export const ASSISTANT_PARAM = "assistant";
/** The top-bar button: where focus goes back to when what opened the panel is gone. */
export const ASSISTANT_TOGGLE_ID = "oversight-assistant-toggle";
export const ASSISTANT_PANEL_ID = "oversight-assistant-panel";

export interface AssistantTurn {
  id: number;
  question: string;
  answer: AssistantAnswer | null;
}

export type AssistantProblem = "length" | "assistant_off" | "permission_denied";

interface AssistantPanelState {
  /** The official's role includes the Assistant's section, so its entry points are shown. */
  available: boolean;
  /** The server's answer: on for this authority and this official. `false` until it is known. */
  enabled: boolean;
  availability: AssistantAvailability | undefined;
  isLoading: boolean;
  isError: boolean;
  retry: () => void;
  isOpen: boolean;
  open: () => void;
  close: () => void;
  turns: readonly AssistantTurn[];
  isAsking: boolean;
  problem: AssistantProblem | null;
  /** A question the official typed. */
  askText: (text: string) => void;
  /** One of the server's suggested questions, by id. Opens the panel. `false` when not offered. */
  askSuggestion: (id: string) => boolean;
  /** Whether the server offers this suggested question to this official. */
  offers: (id: string) => boolean;
  /** A suggested question in the reader's words. */
  words: (suggestion: AssistantSuggestion) => string;
}

const Context = createContext<AssistantPanelState | null>(null);

/** A sentence of an answer, with the ids it carries turned into the authority's own names. */
export function useSay() {
  const { td } = useI18n();
  const { n } = useFmt();
  const names = useNames();
  const sentence = useTextRef();
  return useCallback(
    (prefix: string, ref: TextRef) => {
      const p = ref.params ?? {};
      const extra: Record<string, string | number> = {};
      if (typeof p.officeId === "string") extra.office = names.office(p.officeId);
      if (typeof p.sport === "string") extra.sport = td(`oversight.sport.${p.sport}`, p.sport);
      if (typeof p.athletes === "number") extra.athletes = n(p.athletes);
      return sentence(prefix, ref, extra);
    },
    [td, n, names, sentence],
  );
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
  const ask = useAskAssistant();
  const say = useSay();
  const { t } = useI18n();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const inAddress = params.get(ASSISTANT_PARAM) === "1";

  const [isOpen, setOpen] = useState(inAddress && available);
  const [turns, setTurns] = useState<readonly AssistantTurn[]>([]);
  const [problem, setProblem] = useState<AssistantProblem | null>(null);
  const next = useRef(1);

  // A conversation belongs to one official of one authority: another signing in starts clean.
  const owner = `${session.authority.id}:${session.official.id}`;
  const [owned, setOwned] = useState(owner);
  if (owned !== owner) {
    setOwned(owner);
    setTurns([]);
    setProblem(null);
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

  const send = useCallback(
    (question: string, input: { questionId: string } | { text: string }) => {
      if (ask.isPending) return;
      const id = next.current++;
      setProblem(null);
      setTurns((prev) => [...prev, { id, question, answer: null }]);
      ask.mutate(input, {
        onSuccess: (answer) =>
          setTurns((prev) => prev.map((turn) => (turn.id === id ? { ...turn, answer } : turn))),
        onError: (error) => {
          setTurns((prev) => prev.filter((turn) => turn.id !== id));
          if (isApiError(error, "invalid_argument")) setProblem("length");
          else if (isApiError(error, "failed_precondition") && error.reason === "assistant_off")
            setProblem("assistant_off");
          else if (isApiError(error, "permission_denied")) setProblem("permission_denied");
          else notify.error(t("oversight.assistant.error.generic"));
        },
      });
    },
    [ask, t],
  );

  const availability = query.data;
  const value = useMemo<AssistantPanelState>(() => {
    const suggestions = availability?.enabled ? availability.suggestions : [];
    const words = (s: AssistantSuggestion) =>
      say("oversight.assistantQuestion.", { key: s.textKey, params: s.params });
    return {
      available,
      enabled: Boolean(availability?.enabled),
      availability,
      isLoading: available && query.isPending,
      isError: query.isError,
      retry: () => void query.refetch(),
      isOpen: isOpen && available,
      open,
      close,
      turns,
      isAsking: ask.isPending,
      problem,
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
    };
  }, [
    available,
    availability,
    query,
    isOpen,
    open,
    close,
    turns,
    ask.isPending,
    problem,
    send,
    say,
  ]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useAssistantPanel(): AssistantPanelState {
  const value = useContext(Context);
  if (!value) throw new Error("useAssistantPanel needs the shell's AssistantProvider");
  return value;
}
