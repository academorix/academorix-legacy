/**
 * The Academorix Assistant — interest capture before the engine exists (the contract).
 *
 * FIXTURE ONLY TODAY. There is no model behind the console's ✨ assistant yet, so nothing
 * here answers a prompt. `assistantInterest` records that someone asked (and what they were
 * looking at) so the product team can see demand, and `notify: true` puts them on the
 * "tell me when it's live" list. The reply the console shows is its own copy, never a
 * generated answer.
 *
 * The context is route + record kind + record id only. Safeguarding and medical kinds are
 * refused (`invalid_argument`): the assistant never receives those records, not even
 * their ids — the console's context registry drops them first; this is the backstop.
 */
import type { Iso } from "@academorix/domain";

/** The four assistants the console's "What I can do" grid shows. */
export type AssistantKind = "coach" | "academy" | "athlete" | "parent";

/** Record kinds the assistant may never be given, on either side of the wire. */
export const ASSISTANT_DENIED_KINDS = [
  "safeguarding",
  "safeguarding-case",
  "concern",
  "medical",
  "medical-profile",
  "injury",
  "incident",
  "clearance",
] as const;

export interface AssistantContextRef {
  /** The console route the assistant was opened from ("/athletes/ath_adam"). */
  route: string;
  /** What the page is showing ("athlete", "team", "register", "thread", "dashboard"). */
  kind?: string | null;
  recordId?: string | null;
}

export interface AssistantInterestInput {
  idempotencyKey: string;
  context: AssistantContextRef;
  /** The prompt as typed or picked; empty for a plain "notify me". */
  prompt?: string;
  assistant?: AssistantKind | null;
  /** Put the caller on the launch notification list. */
  notify: boolean;
}

export interface AssistantInterest {
  id: string;
  savedAt: Iso;
  /** Whether the caller is on the launch list (now or from an earlier request). */
  notifying: boolean;
}

/** One of the caller's own saved requests (the panel's "Recent requests"). */
export interface AssistantSavedRequest {
  id: string;
  savedAt: Iso;
  prompt: string;
  route: string;
  kind: string | null;
}

export interface AssistantApi {
  /** Records a prompt / waitlist request. Never returns an answer — the engine isn't built. */
  assistantInterest(input: AssistantInterestInput): Promise<AssistantInterest>;
  /** Whether the caller already asked to be told at launch. */
  assistantWaitlist(): Promise<{ notifying: boolean }>;
  /**
   * The caller's own saved prompts, newest first (at most `limit`, default 10). Never anyone
   * else's, and never a "notify me" with no prompt.
   */
  assistantRequests(q?: { limit?: number }): Promise<readonly AssistantSavedRequest[]>;
}

// --- the context registry (shared by every client) ---------------------------------------

/** What a page tells the assistant it is showing. */
export interface AssistantContext {
  route: string;
  kind: string | null;
  recordId: string | null;
  /** A human label for the record ("Omar Haddad", "U10 Boys"), for prompts only. */
  label: string | null;
}

export type AssistantContextInput = Partial<Omit<AssistantContext, "route">> & { route?: string };

const DENIED = new Set<string>(ASSISTANT_DENIED_KINDS);

/** True when a kind (or a route) touches safeguarding or medical records. */
export function isDeniedAssistantKind(kind: string | null | undefined): boolean {
  if (!kind) return false;
  const k = kind.trim().toLowerCase();
  return DENIED.has(k) || k.startsWith("safeguarding") || k.startsWith("medical");
}

/** Routes whose records are never context, whatever kind a page claims. */
const DENIED_ROUTES = [
  /^\/health\/(safeguarding|medical|incidents|access-log)(\/|$)/,
  /^\/settings\/safeguarding(\/|$)/,
];

/**
 * The context the assistant may receive: a denied kind or route drops the record (kind,
 * id and label) and keeps only a neutral route, so nothing about the record leaks.
 */
export function sanitizeAssistantContext(ctx: AssistantContextInput): AssistantContext {
  const route = ctx.route?.split(/[?#]/)[0] || "/";
  const deniedRoute = DENIED_ROUTES.some((re) => re.test(route));
  if (deniedRoute || isDeniedAssistantKind(ctx.kind))
    return { route: deniedRoute ? "/" : route, kind: null, recordId: null, label: null };
  return {
    route,
    kind: ctx.kind?.trim() || null,
    recordId: ctx.recordId?.trim() || null,
    label: ctx.label?.trim() || null,
  };
}

/**
 * A tiny store: pages `set` what they show (innermost wins — a drawer over a page), and
 * the assistant reads `current()`. Every write goes through `sanitizeAssistantContext`.
 */
export function createAssistantContextRegistry() {
  const stack: { token: symbol; ctx: AssistantContextInput }[] = [];
  const listeners = new Set<() => void>();
  let route = "/";
  let snapshot: AssistantContext = sanitizeAssistantContext({ route });
  const emit = () => {
    // Sanitized on every read-out, against the route as it is now (a drawer registers
    // before the router's effects tell us its path).
    snapshot = sanitizeAssistantContext({ route, ...stack.at(-1)?.ctx });
    for (const l of listeners) l();
  };
  return {
    /** The current route (the fallback context when no page registered one). */
    setRoute(next: string) {
      route = next;
      emit();
    },
    /** Registers a page's context; returns the unregister function. */
    set(ctx: AssistantContextInput): () => void {
      const token = Symbol("assistant-context");
      stack.push({ token, ctx });
      emit();
      return () => {
        const i = stack.findIndex((e) => e.token === token);
        if (i >= 0) stack.splice(i, 1);
        emit();
      };
    },
    current: (): AssistantContext => snapshot,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}

export type AssistantContextRegistry = ReturnType<typeof createAssistantContextRegistry>;
