import type { Locale } from "@/src/functions/i18n/locale.function";

/*
 * The site assistant's two calls to `src/app/api/help/route.ts` (used as it is; it proxies the backend's
 * `GET /assistant/public/help/status` and `POST /assistant/public/help`, flag `ai.publicHelp`).
 * Nothing is kept: no storage, no cookie, and the question never goes to analytics. While the
 * backend asks for a Cloudflare Turnstile check (ACA-2952), the status carries its public site key
 * and each question its single-use token (turnstile.ts).
 */

/** The window event "Ask a question" buttons dispatch (sections/company/ask-button.tsx, same string). */
export const HELP_OPEN_EVENT = "academorix:help-open";

/** One answer, the backend's `PublicHelpWire` shape (services/academorix/assistant/src/modules/help/actions/public-help.action.ts). */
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

/** A Turnstile site key as the route hands it on: Cloudflare's shape, else null. */
export function readSiteKey(v: unknown): string | null {
  return typeof v === "string" && /^[0-9A-Za-z_-]{8,128}$/.test(v) ? v : null;
}

/** What the launcher needs: whether it shows, and the Turnstile site key while the check is asked. */
export interface HelpStatus {
  enabled: boolean;
  siteKey: string | null;
}

/** The assistant's status (board state 6: switched off, no button). Never throws. */
export async function helpStatus(signal?: AbortSignal): Promise<HelpStatus> {
  try {
    const r = await fetch("/api/help", { cache: "no-store", signal });
    const body = (await r.json().catch(() => ({}))) as {
      enabled?: unknown;
      turnstileSiteKey?: unknown;
    };
    const enabled = r.ok && body.enabled === true;
    return { enabled, siteKey: enabled ? readSiteKey(body.turnstileSiteKey) : null };
  } catch {
    return { enabled: false, siteKey: null };
  }
}

/** Whether the launcher shows at all (board state 6: switched off, no button). */
export async function helpEnabled(signal?: AbortSignal): Promise<boolean> {
  return (await helpStatus(signal)).enabled;
}

/** Ask one question; `turnstileToken` only while the backend asks for the check. */
export async function askHelp(
  question: string,
  locale: Locale,
  turnstileToken?: string,
): Promise<HelpResult> {
  try {
    const r = await fetch("/api/help", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        turnstileToken ? { question, locale, turnstileToken } : { question, locale },
      ),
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
