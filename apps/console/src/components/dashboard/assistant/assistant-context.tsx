import {
  createAssistantContextRegistry,
  type AssistantContext,
  type AssistantContextInput,
} from "@academorix/api";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useLocation } from "react-router";

import { DictationJobToasts } from "./dictation-jobs";
import type { AssistantHandoff } from "./handoff-model";

/*
 * The Academorix Assistant's plumbing: one context registry for the console (pages say what
 * they show — `useAssistantContext({ kind: "athlete", recordId, label })`), and the open
 * state of the one assistant panel. Every write goes through the registry's sanitizer, so
 * safeguarding and medical records never reach the assistant (see @academorix/api
 * `sanitizeAssistantContext` and its test).
 */

const registry = createAssistantContextRegistry();

/** Registers what the page (or drawer) shows while it is mounted. Innermost wins. */
export function useAssistantContext(ctx: AssistantContextInput | null) {
  const kind = ctx?.kind ?? null;
  const recordId = ctx?.recordId ?? null;
  const label = ctx?.label ?? null;
  const enabled = ctx !== null;
  useEffect(() => {
    if (!enabled) return;
    return registry.set({ kind, recordId, label });
  }, [enabled, kind, recordId, label]);
}

/** The context the assistant would receive right now (sanitized). */
export function useCurrentAssistantContext(): AssistantContext {
  return useSyncExternalStore(registry.subscribe, registry.current, registry.current);
}

export interface OpenAssistantOptions {
  /** A prompt to put in the composer (a "✨ Summarise" chip). */
  prompt?: string;
  /** Send the prompt straight away (the chip's own prompt). */
  send?: boolean;
  /**
   * A page handed this work over ("Hand to the Assistant", R1-29): the panel names it in its
   * "Working on" strip and follows the turn it starts until the draft is handed back.
   */
  handoff?: AssistantHandoff;
}

interface AssistantState {
  isOpen: boolean;
  request: (OpenAssistantOptions & { at: number }) | null;
  open(opts?: OpenAssistantOptions): void;
  close(): void;
  toggle(): void;
}

const Ctx = createContext<AssistantState | null>(null);

export function AssistantProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  useEffect(() => registry.setRoute(pathname), [pathname]);

  const [isOpen, setOpen] = useState(false);
  const [request, setRequest] = useState<AssistantState["request"]>(null);
  const open = useCallback((opts: OpenAssistantOptions = {}) => {
    setRequest({ ...opts, at: Date.now() });
    setOpen(true);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  const toggle = useCallback(() => setOpen((o) => !o), []);
  const value = useMemo(
    () => ({ isOpen, request, open, close, toggle }),
    [isOpen, request, open, close, toggle],
  );
  return (
    <Ctx.Provider value={value}>
      {children}
      {/* A dictation pack download that fails says so, even after the assistant closed. */}
      <DictationJobToasts />
    </Ctx.Provider>
  );
}

export function useAssistant(): AssistantState {
  const s = useContext(Ctx);
  if (!s) throw new Error("useAssistant must be used inside <AssistantProvider>");
  return s;
}

/** Outside the provider (tests, isolated renders): no assistant, no chips. */
export function useOptionalAssistant(): AssistantState | null {
  return useContext(Ctx);
}
