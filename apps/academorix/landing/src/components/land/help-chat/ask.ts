import type { Locale } from "@/src/functions/i18n/locale.function";

/*
 * The site assistant's two calls to `src/app/api/help/route.ts` (used as it is; it proxies the backend's
 * `GET /assistant/public/help/status` and `POST /assistant/public/help`, flag `ai.publicHelp`).
 * Nothing is kept: no storage, no cookie, and the question never goes to analytics.
 */

/** The window event "Ask a question" buttons dispatch (sections/company/ask-button.tsx, same string). */
export const HELP_OPEN_EVENT = "academorix:help-open";

/** One answer, the backend's `PublicHelpWire` shape (services/academorix/insights/assistant/src/modules/help/actions/public-help.action.ts). */
export interface HelpAnswer {
  answer: string;
  /** Answered by the backend's own fixed words (health, injuries, safeguarding): no model call. */
  local: boolean;
  aiGenerated: boolean;
}

/** What a question came back as; each kind is one of the board's states. */
export type HelpResult =
  | { kind: "answer"; answer: HelpAnswer }
  /** Over the per-visitor hourly limit (429, `resource_exhausted`). */
  | { kind: "limited" }
  /** The flag was turned off, or the site has no backend (404, `not_found`). */
  | { kind: "off" }
  /** Unavailable or the network failed (503, or anything unexpected). */
  | { kind: "error" };

/** Whether the launcher shows at all (board state 6: switched off, no button). */
export async function helpEnabled(signal?: AbortSignal): Promise<boolean> {
  try {
    const r = await fetch("/api/help", { cache: "no-store", signal });
    const body = (await r.json().catch(() => ({}))) as { enabled?: unknown };
    return r.ok && body.enabled === true;
  } catch {
    return false;
  }
}

export async function askHelp(question: string, locale: Locale): Promise<HelpResult> {
  try {
    const r = await fetch("/api/help", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question, locale }),
      cache: "no-store",
    });
    const body = (await r.json().catch(() => ({}))) as Partial<HelpAnswer> & { code?: unknown };
    if (r.status === 429 || body.code === "resource_exhausted") return { kind: "limited" };
    if (r.status === 404 || body.code === "not_found") return { kind: "off" };
    if (!r.ok || typeof body.answer !== "string" || !body.answer.trim()) return { kind: "error" };
    return {
      kind: "answer",
      answer: {
        answer: body.answer,
        local: body.local === true,
        aiGenerated: body.aiGenerated === true,
      },
    };
  } catch {
    return { kind: "error" };
  }
}
