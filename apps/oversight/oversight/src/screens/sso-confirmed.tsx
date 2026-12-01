import { CircleCheck, TriangleExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useState } from "react";

import { EnvironmentStrip } from "@/components/environment-strip/environment-strip";
import { PoweredBy } from "@/components/powered-by/powered-by";
import { LanguageMenu, ThemeToggle } from "@/components/preferences/preferences";
import { SSO_STEP_UP_CHANNEL, ssoStepUpOutcomeOf } from "@/functions/auth-errors.function";
import { useT } from "@/components/i18n/i18n";

/*
 * Where the authority's provider comes back after a single sign-on step-up (board AuthRealmStates F),
 * in the tab "Confirm with your <provider> account" opened. The outcome is in the fragment
 * (`#sso_step_up=confirmed` or `failed`), never a token. The page tells the tab that asked (a
 * broadcast channel, same origin only), clears the fragment and says what happened; the record
 * itself is opened again in that tab, by the person.
 */
export function SsoConfirmedScreen() {
  const t = useT();
  const [outcome] = useState(() =>
    typeof window === "undefined" ? null : ssoStepUpOutcomeOf(window.location.hash),
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const hash = window.location.hash;
    if (outcome && typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel(SSO_STEP_UP_CHANNEL);
      // A broadcast channel has no target origin: it reaches this origin's own tabs only.
      const tell: (message: string) => void = channel.postMessage.bind(channel);
      tell(hash);
      channel.close();
    }
    // The outcome is read once: nothing stays in the address bar.
    if (hash) window.history.replaceState(null, "", window.location.pathname);
  }, [outcome]);
  const confirmed = outcome?.outcome === "confirmed";
  return (
    <div className="flex min-h-screen flex-col">
      <EnvironmentStrip />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col p-6 sm:p-10">
        <div className="flex items-center justify-end gap-1">
          <ThemeToggle />
          <LanguageMenu />
        </div>
        <div
          className="flex flex-1 flex-col justify-center gap-4 py-8"
          data-sso-confirmed={confirmed ? "confirmed" : "failed"}
          role="status"
        >
          <h1 className="flex items-center gap-2 type-page-title">
            {confirmed ? (
              <CircleCheck aria-hidden className="size-6 shrink-0 text-success" />
            ) : (
              <TriangleExclamation aria-hidden className="size-6 shrink-0 text-warning" />
            )}
            {confirmed
              ? t("oversight.auth.ssoConfirmed.title")
              : t("oversight.auth.ssoConfirmed.failedTitle")}
          </h1>
          <p className="text-muted">
            {confirmed
              ? t("oversight.auth.ssoConfirmed.body")
              : t("oversight.auth.ssoConfirmed.failedBody")}
          </p>
          <div>
            <Button size="lg" variant="secondary" onPress={() => window.location.assign("/")}>
              {t("oversight.auth.ssoConfirmed.back")}
            </Button>
          </div>
        </div>
        <PoweredBy className="justify-center" />
      </main>
    </div>
  );
}
