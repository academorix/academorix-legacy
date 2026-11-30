import { Button, Spinner } from "@heroui/react";
import { useEffect, useRef, useState } from "react";

import { Notice } from "@/components/platform";
import { useI18n } from "@/components/i18n/i18n";
import {
  loadTurnstile,
  TURNSTILE_SITE_KEY,
  turnstileLanguage,
  type TurnstileAction,
  type TurnstileApi,
  type TurnstileMode,
} from "@/functions/turnstile.function";

/*
 * The Cloudflare Turnstile check (ACA-2430), rendered where the server asks for it: the sign-up
 * account step and the sign-in link. Managed mode with `interaction-only`: the widget shows itself
 * only when Cloudflare needs the person to act, so most people see nothing but a short "loading"
 * line. States: loading (HeroUI Spinner), ready, failed to load (Notice + "Try again"), and a build
 * without a site key (Notice). The container is a labelled group; the Cloudflare frame carries its
 * own title. Layout uses logical, centred styles, so it reads the same in a right-to-left page.
 *
 * A token is single use: the parent bumps `resetKey` after every attempt (success or refusal) and
 * the widget asks Cloudflare for a new one. `onToken(null)` means "no valid token right now"
 * (expired, errored, being reset).
 */
export function TurnstileField({
  mode,
  action,
  onToken,
  resetKey = 0,
}: {
  mode: TurnstileMode;
  action: TurnstileAction;
  onToken: (token: string | null) => void;
  resetKey?: number;
}) {
  const { t, locale } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<{ api: TurnstileApi; id: string } | null>(null);
  const onTokenRef = useRef(onToken);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  // Mount: load the script (only now) and render the widget.
  useEffect(() => {
    if (mode !== "on") return;
    let live = true;
    // oxlint-disable-next-line react/set-state-in-effect -- the widget shows loading the moment its script starts loading (sign-up check: logic left as it is)
    setState("loading");
    onTokenRef.current(null);
    loadTurnstile()
      .then((api) => {
        if (!live || !box.current) return;
        const id = api.render(box.current, {
          sitekey: TURNSTILE_SITE_KEY,
          action,
          language: turnstileLanguage(locale),
          theme: "auto",
          appearance: "interaction-only",
          callback: (token) => {
            setState("ready");
            onTokenRef.current(token);
          },
          "error-callback": () => {
            setState("failed");
            onTokenRef.current(null);
          },
          "expired-callback": () => onTokenRef.current(null),
          "timeout-callback": () => onTokenRef.current(null),
        });
        widget.current = { api, id };
      })
      .catch(() => {
        if (live) setState("failed");
      });
    return () => {
      live = false;
      if (widget.current) {
        widget.current.api.remove(widget.current.id);
        widget.current = null;
      }
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `attempt` is the trigger: Try again renders a fresh widget (sign-up check: logic left as it is)
  }, [mode, action, locale, attempt]);

  // A new token after the parent used (or was refused) the last one.
  useEffect(() => {
    if (resetKey === 0 || !widget.current) return;
    onTokenRef.current(null);
    widget.current.api.reset(widget.current.id);
    setState("loading");
  }, [resetKey]);

  if (mode === "off") return null;
  if (mode === "unconfigured")
    return (
      <Notice kind="warning" role="status">
        {t("console.turnstile.unconfigured")}
      </Notice>
    );

  return (
    <div aria-label={t("console.turnstile.label")} className="space-y-2" role="group">
      {state === "loading" ? (
        <p
          aria-live="polite"
          className="type-small flex items-center gap-2 text-muted"
          role="status"
        >
          <Spinner aria-hidden size="sm" />
          {t("console.turnstile.loading")}
        </p>
      ) : null}
      {state === "failed" ? (
        <Notice kind="danger" role="alert">
          <span className="block">{t("console.turnstile.failed")}</span>
          <Button
            className="mt-2"
            size="sm"
            variant="secondary"
            onPress={() => setAttempt((n) => n + 1)}
          >
            {t("console.turnstile.retry")}
          </Button>
        </Notice>
      ) : null}
      {/* Cloudflare draws into this box; it stays empty until a challenge needs the person. */}
      <div ref={box} className="flex justify-center empty:hidden" />
    </div>
  );
}
