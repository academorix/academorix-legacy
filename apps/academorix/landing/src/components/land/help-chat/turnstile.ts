/*
 * Cloudflare Turnstile for the site assistant (ACA-2952 wave f1). The backend decides whether a
 * question needs the check (flag `ai.publicHelp.turnstile`, off everywhere until applied): its
 * status hands this site the public site key only then (`GET /api/help` → `turnstileSiteKey`).
 * Without a site key nothing here runs and no Cloudflare script is ever loaded.
 *
 * With one, each question gets a fresh single-use token: the script is fetched from
 * challenges.cloudflare.com on the first question (never at page load), a managed widget with
 * `interaction-only` renders in the panel's own box (it shows itself only when Cloudflare needs the
 * person to act), and is removed again once it answered. Fail closed: no token (script blocked,
 * error, timeout) means the question is not sent and the panel shows its error.
 *
 * The token is never kept, logged or sent anywhere but this site's own route.
 *
 * ACA-2952 wave 2: the contact form uses the same loader with its own `action` (`contact`); its
 * site key comes from `GET /api/forms/contact` (`contactSiteKey`).
 */

export const TURNSTILE_SCRIPT_URL =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/** The widget `action` the backend checks for this form (public-turnstile-rule.ts). */
export const HELP_TURNSTILE_ACTION = "public-help";

/** The contact form's widget `action` (src/functions/forms/turnstile.function.ts checks it). */
export const CONTACT_TURNSTILE_ACTION = "contact";

/** Cloudflare's site keys: their shape, nothing else is rendered. */
const SITE_KEY = /^[0-9A-Za-z_-]{8,128}$/;

/**
 * The contact form's site key while its check is on (`GET /api/forms/contact`), else null: no
 * key, an error or no answer all mean "no widget" (the server then decides alone).
 */
export async function contactSiteKey(): Promise<string | null> {
  try {
    const res = await fetch("/api/forms/contact", { cache: "no-store" });
    if (!res.ok) return null;
    const body = (await res.json()) as { turnstileSiteKey?: unknown } | null;
    const key = body?.turnstileSiteKey;
    return typeof key === "string" && SITE_KEY.test(key) ? key : null;
  } catch {
    return null;
  }
}

/** The widget `language`: the site's three languages are Turnstile's too. */
export const turnstileLanguage = (locale: string): string =>
  locale === "ar" || locale === "ru" || locale === "en" ? locale : "auto";

interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      language: string;
      theme: "auto";
      appearance: "interaction-only";
      callback: (token: string) => void;
      "error-callback": () => void;
      "expired-callback": () => void;
      "timeout-callback": () => void;
    },
  ): string;
  remove(widgetId: string): void;
}

type TurnstileWindow = Window & { turnstile?: TurnstileApi };

let loading: Promise<TurnstileApi> | null = null;

/** Loads Cloudflare's script once; rejects when it can't (blocked, offline) within 15 s. */
function loadTurnstile(timeoutMs = 15_000): Promise<TurnstileApi> {
  const w = window as TurnstileWindow;
  if (w.turnstile) return Promise.resolve(w.turnstile);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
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
 * removed once it answered; 60 s gives a person time for an interactive check.
 */
export async function turnstileToken(opts: {
  siteKey: string;
  box: HTMLElement;
  locale: string;
  /** The widget `action`; the help chat's by default. */
  action?: string;
  timeoutMs?: number;
}): Promise<string | null> {
  let api: TurnstileApi;
  try {
    api = await loadTurnstile();
  } catch {
    return null;
  }
  return new Promise<string | null>((resolve) => {
    let id: string | null = null;
    let done = false;
    const finish = (token: string | null) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      if (id !== null) {
        try {
          api.remove(id);
        } catch {
          // already gone
        }
      }
      resolve(token);
    };
    const timer = window.setTimeout(() => finish(null), opts.timeoutMs ?? 60_000);
    try {
      id = api.render(opts.box, {
        sitekey: opts.siteKey,
        action: opts.action ?? HELP_TURNSTILE_ACTION,
        language: turnstileLanguage(opts.locale),
        theme: "auto",
        appearance: "interaction-only",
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
