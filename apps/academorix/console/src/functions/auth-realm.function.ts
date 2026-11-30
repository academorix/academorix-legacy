import { useSignInContext } from "@academorix/api/react";
import { useMemo } from "react";
import { useLocation } from "react-router";

import { useAuthAcademy } from "./auth-branding.function";
import {
  realmHostOf,
  realmView,
  realmWays,
  type RealmView,
  type RealmWays,
} from "./sign-in-realm.function";
import { CONSOLE_APEX } from "./workspace-host.function";

/*
 * The realm an auth page is for (ADR 0056, ui.md 5e "Sign-in by realm"): the host it was opened
 * for (lib/sign-in-realm.ts `realmHostOf`), the public sign-in context of that host, and the
 * academy's bootstrap branding as the fallback (lib/auth-branding.ts). Presentation only: the
 * session decides the tenant after a membership check, and the server checks every method and
 * every realm host again.
 */

/** The realm host of the current page, or null for the platform's own sign-in. */
export function useRealmHost(): string | null {
  const { pathname, search } = useLocation();
  const host = typeof window === "undefined" ? "" : window.location.host;
  return useMemo(
    () => realmHostOf({ host, pathname, search, apex: CONSOLE_APEX }),
    [host, pathname, search],
  );
}

/**
 * The page's realm and its ways in, `retry` for a context that could not be read and `retrying`
 * while it is asked again (the "Try again" button's busy state). `host`
 * overrides the page's own (the single sign-on return page brands itself by the realm the
 * sign-in started from); `undefined` reads it from the page.
 */
export function useAuthRealm(host?: string | null): {
  realm: RealmView;
  ways: RealmWays;
  retry: () => void;
  retrying: boolean;
} {
  const own = useRealmHost();
  const target = host === undefined ? own : host;
  const context = useSignInContext(target);
  const academy = useAuthAcademy();
  const { refetch } = context;
  return useMemo(() => {
    const realm = realmView({
      host: target,
      answer: context.data,
      failed: context.isError,
      academy,
      apex: CONSOLE_APEX,
    });
    return {
      realm,
      ways: realmWays(realm),
      retry: () => void refetch(),
      retrying: context.isFetching,
    };
  }, [target, context.data, context.isError, context.isFetching, academy, refetch]);
}
