/*
 * The runtime half of the assistant contract part: the stable refusal messages and what the apps
 * make of them, the answer language, the chat catalogue re-exported from the domain package, and
 * the page-context sanitiser and registry. `assistant.ts` is generated (from
 * tools/scripts/data/contract-parts/assistant.json) and re-exports this file, so every name is
 * still imported from "./assistant".
 */
import { isDeniedAssistantKind } from "@academorix/domain";

import { isApiError } from "./errors";
import type {
  AssistantLocale,
  AiFailure,
  AssistantAvailability,
  AssistantContext,
  AssistantContextInput,
} from "./assistant";

/** Record kinds the assistant may never be given, on either side of the wire (domain rule). */
export { ASSISTANT_DENIED_KINDS, isDeniedAssistantKind } from "@academorix/domain";

/** Stable server refusals the apps key their copy on. */
export const AI_OFF_MESSAGE = "Academorix AI is turned off for this academy";

export const AI_CAP_MESSAGE = "This academy has used this month's AI allowance";

/** The provider refused the model (access denied / unknown model): never the provider's text. */
export const AI_MODEL_UNAVAILABLE_MESSAGE = "AI model not available";

/** The model declined the request (stop_reason "refusal"). */
export const AI_REFUSED_MESSAGE = "AI declined this request";

/** C9: the athlete a capability is about has no AI "yes" in the Consent Centre. */
export const AI_CONSENT_MISSING_MESSAGE =
  "Academorix AI isn't allowed for this athlete: a guardian (or the athlete, from 18) can allow it in the Consent Centre";

/** The platform kill switch (`ai.engine`) is off. */
export const AI_PLATFORM_OFF_MESSAGE = "Academorix AI is not available right now";

export function aiFailure(code: string, message: string): AiFailure {
  if (code === "failed_precondition" && message === AI_OFF_MESSAGE) return "off";
  if (
    code === "failed_precondition" &&
    (message === AI_MODEL_UNAVAILABLE_MESSAGE || message === AI_PLATFORM_OFF_MESSAGE)
  )
    return "unavailable";
  if (code === "failed_precondition" && message === AI_CONSENT_MISSING_MESSAGE) return "noConsent";
  if (code === "failed_precondition" && message === AI_REFUSED_MESSAGE) return "refused";
  if (code === "failed_precondition" && /not configured/.test(message)) return "notConfigured";
  if (code === "resource_exhausted") return message === AI_CAP_MESSAGE ? "cap" : "rate";
  if (code === "invalid_argument" && /safeguarding or medical/.test(message)) return "denied";
  if (code === "not_found") return "notFound";
  return "generic";
}

export const aiFailureOf = (e: unknown): AiFailure =>
  isApiError(e) ? aiFailure(e.code, e.message) : "generic";

/** The answer language for an app locale (pseudo-locales answer in English). */
export function assistantLocale(locale: string): AssistantLocale {
  const l = locale.slice(0, 2);
  return l === "ar" || l === "ru" ? l : "en";
}

/** Whether the availability answer means "AI is not for this role" (not a switch that is off). */
export const aiNotForRole = (a: Pick<AssistantAvailability, "reason"> | undefined): boolean =>
  a?.reason === "minor_athlete" || a?.reason === "role_excluded";

// --- the chat agent (protocol v2, docs/plans/ai-assistant-phases-2026-11-11.md §2.3–2.6) ----------

/** The question picker and the answer block catalogue (zod schemas live in the domain). */
export {
  ASK_LIMIT_PER_TURN,
  ASK_MAX_OPTIONS,
  ASK_MODES,
  ASK_RECORD_KINDS,
  ASK_TEXT_MAX,
  AskUserInput,
  BLOCK_ACTIONS,
  BLOCK_CHARTS,
  BLOCK_KINDS,
  BLOCK_UNITS,
  BLOCK_WIRE_KINDS,
  BlockInput,
  MAX_BLOCKS,
  MAX_BLOCK_ITEMS,
  ShowBlocksInput,
  type AskMode,
  type AskRecordKind,
  type BlockAction,
  type BlockKind,
} from "@academorix/domain";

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
