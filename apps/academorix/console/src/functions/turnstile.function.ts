/*
 * Cloudflare Turnstile in the console (ACA-2430). The server decides whether it is needed
 * (`GET /signup/availability` → `captcha`, the `security.turnstile.enforce` setting); this file
 * only loads the widget script, and only when it is. The site key is public and comes from the
 * build (`VITE_TURNSTILE_SITE_KEY`, set per environment by a human; nothing is committed).
 *
 * The script is fetched from `challenges.cloudflare.com` on the first widget that mounts, never
 * at page load. The console's CSP is `frame-ancestors 'none'` only (src/worker/hosts.ts), so the
 * script and the challenge frame need no allowance; when a `script-src` / `frame-src` is added
 * there, it must name https://challenges.cloudflare.com.
 */

export const TURNSTILE_SITE_KEY = (
  (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) ?? ""
).trim();

export const TURNSTILE_SCRIPT_URL =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/**
 * The forms the server asks for a token on; the string is the widget `action` it checks. Sign-up
 * and the sign-in link follow `captcha` (ACA-2430); the password forms follow `passwordCaptcha`
 * (ACA-2952 wave 2, flag `identity.turnstile.passwordForms`).
 */
export type TurnstileAction =
  | "signup"
  | "magic-link"
  | "password-sign-in"
  | "password-reset"
  | "password-reset-confirm";

/**
 * `off`: the server does not ask (or has not answered yet) — nothing is rendered or loaded.
 * `on`: render the widget. `unconfigured`: the server asks but this build has no site key, so
 * the person is told instead of being left with a form that can only fail.
 */
export type TurnstileMode = "off" | "on" | "unconfigured";

export function turnstileMode(
  serverAsks: boolean | undefined,
  siteKey: string = TURNSTILE_SITE_KEY,
): TurnstileMode {
  if (serverAsks !== true) return "off";
  return siteKey ? "on" : "unconfigured";
}

/** The widget `language`: the three catalogue languages Turnstile also has; otherwise its own pick. */
export const turnstileLanguage = (locale: string): string =>
  locale === "ar" || locale === "ru" || locale === "en" ? locale : "auto";

export interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      language: string;
      theme: "auto";
      /** Managed mode: the widget shows itself only when Cloudflare needs the person to act. */
      appearance: "interaction-only";
      callback: (token: string) => void;
      "error-callback": () => void;
      "expired-callback": () => void;
      "timeout-callback": () => void;
    },
  ): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loading: Promise<TurnstileApi> | null = null;

/** Loads the Cloudflare script once; rejects when it can't (blocked, offline) within 15 s. */
export function loadTurnstile(timeoutMs = 15_000): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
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
    // oxlint-disable-next-line unicorn/prefer-add-event-listener -- one load handler on a script element this function made
    script.onload = () => {
      window.clearTimeout(timer);
      if (window.turnstile) resolve(window.turnstile);
      else fail();
    };
    // oxlint-disable-next-line unicorn/prefer-add-event-listener -- one error handler on a script element this function made
    script.onerror = () => {
      window.clearTimeout(timer);
      fail();
    };
    document.head.appendChild(script);
  });
  return loading;
}

/**
 * The stable code of a Turnstile refusal (`identity_turnstile_required` / `_failed` /
 * `_unavailable`), lower case so it names its `error.code.*` copy, or null for any other error.
 * The typed sign-up endpoint carries it as its stable code; the sign-in link (Better Auth) as the
 * provider code, upper case.
 */
export function turnstileRefusalCode(code: string | undefined | null): string | null {
  return typeof code === "string" && /^identity_turnstile_[a-z]+$/i.test(code)
    ? code.toLowerCase()
    : null;
}
