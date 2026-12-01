// Cloudflare Turnstile for the Help Centre Assistant (ACA-2952 wave f1), in plain JS so the answer
// view and the tests (scripts/assistant.test.mjs) share one copy. The backend decides whether a
// question needs the check (flag `ai.publicHelp.turnstile`, off everywhere until applied): its
// status hands this site the public site key only then (`GET /api/assistant` → `turnstileSiteKey`).
// Without a site key nothing here runs and no Cloudflare script is ever loaded.
//
// With one, each question gets a fresh single-use token: the script is fetched from
// challenges.cloudflare.com on the first question (never at page load; the page policy in
// lib/edge.mjs allows that one origin for scripts and frames), a managed widget with
// `interaction-only` renders in the answer view's own box (it shows itself only when Cloudflare
// needs the person to act) and is removed once it answered. Fail closed: no token (script
// blocked, error, timeout) means the question is not sent. The token is never kept or logged.

export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";
export const TURNSTILE_SCRIPT_URL = `${TURNSTILE_ORIGIN}/turnstile/v0/api.js?render=explicit`;
/** The widget `action` the backend checks for this form (public-turnstile-rule.ts). */
export const DOCS_TURNSTILE_ACTION = "docs-help";

/**
 * The widget `language`: Turnstile has the Help Centre's three; anything else is its own pick.
 * @param {string} lang
 */
export const turnstileLanguage = (lang) =>
  lang === "ar" || lang === "ru" || lang === "en" ? lang : "auto";

/** @type {Promise<any> | null} */
let loading = null;

/**
 * Loads Cloudflare's script once; rejects when it can't (blocked, offline) within 15 s.
 * @param {number} [timeoutMs]
 * @returns {Promise<any>}
 */
function loadTurnstile(timeoutMs = 15_000) {
  const w = /** @type {any} */ (window);
  if (w.turnstile) return Promise.resolve(w.turnstile);
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    const fail = () => {
      loading = null;
      script.remove();
      reject(new Error("turnstile script unavailable"));
    };
    const timer = window.setTimeout(fail, timeoutMs);
    script.addEventListener("load", () => {
      window.clearTimeout(timer);
      if (w.turnstile) resolve(w.turnstile);
      else fail();
    });
    script.addEventListener("error", () => {
      window.clearTimeout(timer);
      fail();
    });
    document.head.append(script);
  });
  return loading;
}

/**
 * One fresh token for one question, or null (fail closed). The widget renders into `box` and is
 * removed once it answered, when `signal` aborts, or after `timeoutMs` (60 s: time for a person to
 * finish an interactive check).
 * @param {{ siteKey: string, box: HTMLElement, lang: string, signal?: AbortSignal, timeoutMs?: number }} opts
 * @returns {Promise<string | null>}
 */
export async function turnstileToken(opts) {
  /** @type {any} */
  let api;
  try {
    api = await loadTurnstile();
  } catch {
    return null;
  }
  if (opts.signal?.aborted) return null;
  return new Promise((resolve) => {
    /** @type {string | null} */
    let id = null;
    let done = false;
    /** @param {string | null} token */
    const finish = (token) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      if (id !== null) {
        try {
          api.remove(id);
        } catch {
          // already gone
        }
      }
      resolve(token);
    };
    const onAbort = () => finish(null);
    const timer = window.setTimeout(() => finish(null), opts.timeoutMs ?? 60_000);
    opts.signal?.addEventListener("abort", onAbort);
    try {
      id = api.render(opts.box, {
        sitekey: opts.siteKey,
        action: DOCS_TURNSTILE_ACTION,
        language: turnstileLanguage(opts.lang),
        theme: "auto",
        appearance: "interaction-only",
        /** @param {string} token */
        callback: (token) => finish(token || null),
        "error-callback": () => finish(null),
        "expired-callback": () => finish(null),
        "timeout-callback": () => finish(null),
      });
    } catch {
      finish(null);
    }
  });
}
