import { useCompleteConnectOAuth, useStartConnectOAuth } from "@academorix/api/react";
import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router";

import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";
import { isDesktop } from "@/functions/desktop-env.function";
import { webConsoleOrigin } from "@/functions/return-origin.function";

/*
 * "I already have a Stripe account" (feedback #19): Stripe Connect OAuth (Standard). `useLinkExistingStripe`
 * sends the owner to Stripe's authorise page; Stripe redirects back to `path` with `code` + `state`,
 * and `useConnectOAuthReturn` (mounted on every page that can be the return target) completes it once
 * and clears the query. The server checks the state belongs to this academy; nothing here is trusted.
 */

export function useLinkExistingStripe(path: string) {
  const start = useStartConnectOAuth();
  return {
    isPending: start.isPending,
    open: async () => {
      try {
        // A provider matches the redirect address exactly, so it cannot carry the from-desktop
        // mark; in the desktop app it is the web console's own address for this path.
        const origin = (isDesktop() && webConsoleOrigin()) || window.location.origin;
        const r = await start.mutateAsync({ redirectUri: `${origin}${path}` });
        window.location.assign(r.url);
      } catch (e) {
        notify.apiError(e);
      }
    },
  };
}

export function useConnectOAuthReturn() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const complete = useCompleteConnectOAuth();
  const done = useRef(false);
  const code = params.get("code");
  const state = params.get("state");
  const denied = params.get("error");
  useEffect(() => {
    if (done.current || (!(code && state) && !denied)) return;
    done.current = true;
    const next = new URLSearchParams(params);
    for (const k of ["code", "state", "scope", "error", "error_description"]) next.delete(k);
    setParams(next, { replace: true });
    if (denied || !code || !state) {
      notify.warning(t("console.pay.oauth.cancelled"));
      return;
    }
    complete.mutate(
      { code, state },
      {
        onSuccess: () => notify.success(t("console.pay.oauth.linked")),
        onError: (e) => notify.apiError(e),
      },
    );
    // oxlint-disable-next-line react-hooks/exhaustive-deps, react/exhaustive-effect-dependencies -- runs once per return from the provider (the params are cleared above); the mutation and t are not triggers
  }, [code, state, denied]);
  return { isPending: complete.isPending };
}
