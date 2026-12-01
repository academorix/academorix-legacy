// The Help Centre Assistant's browser part (ACA-2732), in plain JS so the components and the tests
// (scripts/assistant.test.mjs) share one copy. The browser talks only to this site's own route
// (`/api/assistant`, app/api/assistant/route.ts), which asks the backend's
// `POST /assistant/public/docs-help` (flags `ai.publicHelp` and `ai.publicHelp.docs`). No sign-in,
// no cookie, no storage: the question and its answer live in the open dialog only, and the
// question never goes to analytics (the Help Centre has none).

/** This site's route the browser asks. */
export const ASSISTANT_ROUTE = "/api/assistant";
/** The longest question, in characters (the backend's `PUBLIC_QUESTION_MAX`). */
export const QUESTION_MAX = 500;
/** The shortest typed search the "Ask the Assistant" row is offered for. */
export const ASK_MIN = 3;

/**
 * @typedef {{ n: number, path: string, title: string }} AssistantSource
 * @typedef {(
 *   | { kind: "answered", answer: string, sources: AssistantSource[] }
 *   | { kind: "declined", answer: string }
 *   | { kind: "not_found" }
 *   | { kind: "limited" }
 *   | { kind: "off" }
 *   | { kind: "error" }
 * )} AssistantResult
 * @typedef {{ type: "text", text: string } | { type: "cite", n: number }} AnswerSegment
 */

/**
 * A question as it is sent: one line, trimmed, at most QUESTION_MAX characters; null when empty or
 * too long.
 * @param {unknown} value
 * @returns {string | null}
 */
export function cleanAskQuestion(value) {
  if (typeof value !== "string") return null;
  const s = value
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s && [...s].length <= QUESTION_MAX ? s : null;
}

/**
 * Whether the search dialog offers to ask the Assistant about what was typed.
 * @param {boolean} enabled
 * @param {string} search
 */
export function offersAsk(enabled, search) {
  const q = cleanAskQuestion(search);
  return enabled && q !== null && [...q].length >= ASK_MIN;
}

/**
 * @param {unknown} value
 * @returns {AssistantSource[]}
 */
function readSources(value) {
  if (!Array.isArray(value)) return [];
  /** @type {AssistantSource[]} */
  const out = [];
  for (const s of value) {
    if (!s || typeof s !== "object") continue;
    const { n, path, title } = s;
    if (
      Number.isInteger(n) &&
      n === out.length + 1 &&
      typeof path === "string" &&
      /^\/(?:[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)?$/.test(path) &&
      typeof title === "string" &&
      title.trim()
    )
      out.push({ n, path, title: title.trim() });
  }
  return out;
}

/**
 * What an answer of this site's route means; each kind is one state of the answer view.
 * An answer without a cited page is never shown (it reads as not found).
 * @param {number} status
 * @param {unknown} body
 * @returns {AssistantResult}
 */
export function readAssistantResult(status, body) {
  const b = body && typeof body === "object" ? body : {};
  const code = "code" in b ? b.code : undefined;
  if (status === 429 || code === "resource_exhausted") return { kind: "limited" };
  if (status === 404 || code === "not_found") return { kind: "off" };
  if (status < 200 || status >= 300) return { kind: "error" };
  const outcome = "outcome" in b ? b.outcome : undefined;
  const answer = "answer" in b && typeof b.answer === "string" ? b.answer.trim() : "";
  if (outcome === "not_found") return { kind: "not_found" };
  if (outcome === "declined") return answer ? { kind: "declined", answer } : { kind: "error" };
  if (outcome === "answered") {
    const sources = readSources("sources" in b ? b.sources : undefined);
    return answer && sources.length ? { kind: "answered", answer, sources } : { kind: "not_found" };
  }
  return { kind: "error" };
}

/**
 * An answer as paragraphs of text and source numbers: `[n]` becomes a source mark when n is one
 * of the answer's `count` sources; any other bracket stays text. Paragraphs split on blank lines,
 * lines inside a paragraph on single newlines (kept as text "\n").
 * @param {string} answer
 * @param {number} count
 * @returns {AnswerSegment[][]}
 */
export function answerParagraphs(answer, count) {
  return answer
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      /** @type {AnswerSegment[]} */
      const out = [];
      let last = 0;
      for (const m of p.matchAll(/\[(\d{1,2})\]/g)) {
        const n = Number(m[1]);
        if (n < 1 || n > count) continue;
        const at = m.index ?? 0;
        const text = p.slice(last, at).replace(/[ \t]+$/, "");
        if (text) out.push({ type: "text", text });
        out.push({ type: "cite", n });
        last = at + m[0].length;
      }
      const rest = p.slice(last);
      if (rest) out.push({ type: "text", text: rest });
      return out;
    });
}

/**
 * A cited page in the reader's language: `/getting-started/roles` → `/ar/getting-started/roles`
 * (an untranslated page shows the English one there, as everywhere on the site).
 * @param {string} path
 * @param {string} lang
 */
export function sourceHref(path, lang) {
  return path === "/" ? `/${lang}` : `/${lang}${path}`;
}

/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} Fetch */

/**
 * The Assistant's status: whether it is on (both backend flags; the entry points show only then)
 * and, while the backend asks for a Cloudflare Turnstile check (ACA-2952), its public site key.
 * Never throws.
 * @param {Fetch} [fetchImpl]
 * @param {AbortSignal} [signal]
 * @returns {Promise<{ enabled: boolean, siteKey: string | null }>}
 */
export async function assistantStatus(fetchImpl = fetch, signal) {
  try {
    const r = await fetchImpl(ASSISTANT_ROUTE, { cache: "no-store", credentials: "omit", signal });
    const body = await r.json().catch(() => ({}));
    const b = body && typeof body === "object" ? body : {};
    const enabled = r.ok && "enabled" in b && b.enabled === true;
    const key = "turnstileSiteKey" in b ? b.turnstileSiteKey : undefined;
    return {
      enabled,
      siteKey:
        enabled && typeof key === "string" && /^[0-9A-Za-z_-]{8,128}$/.test(key) ? key : null,
    };
  } catch {
    return { enabled: false, siteKey: null };
  }
}

/**
 * Whether the Assistant is on (both backend flags): the entry points show only then.
 * @param {Fetch} [fetchImpl]
 * @param {AbortSignal} [signal]
 * @returns {Promise<boolean>}
 */
export async function assistantEnabled(fetchImpl = fetch, signal) {
  return (await assistantStatus(fetchImpl, signal)).enabled;
}

/**
 * Ask one question. Never throws: a network failure is `error`.
 * @param {string} question
 * @param {string} lang
 * @param {Fetch} [fetchImpl]
 * @param {AbortSignal} [signal]
 * @param {string} [turnstileToken]  the single-use token, only while the backend asks the check
 * @returns {Promise<AssistantResult>}
 */
export async function askAssistant(question, lang, fetchImpl = fetch, signal, turnstileToken) {
  const q = cleanAskQuestion(question);
  if (!q) return { kind: "error" };
  try {
    const r = await fetchImpl(ASSISTANT_ROUTE, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        turnstileToken
          ? { question: q, locale: lang, turnstileToken }
          : { question: q, locale: lang },
      ),
      cache: "no-store",
      credentials: "omit",
      signal,
    });
    return readAssistantResult(r.status, await r.json().catch(() => ({})));
  } catch {
    return { kind: "error" };
  }
}
