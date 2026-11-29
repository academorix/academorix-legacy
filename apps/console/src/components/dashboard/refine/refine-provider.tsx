import { refreshOnWrites, useApi } from "@academorix/api/react";
import { Refine } from "@refinedev/core";
import routerProvider from "@refinedev/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, type ReactNode } from "react";

import { useConsoleSession } from "@/components/console-session/console-session";

import { createAccessControlProvider } from "./access-control";
import { createAuthProvider, type ConsoleSessionView } from "./auth-provider";
import { createDataProvider } from "./data-provider";
import { notificationProvider } from "./notification-provider";
import { CONSOLE_RESOURCES } from "./resources";

/**
 * Refine for the academy console: data over `AcademorixClient`, auth + access control
 * from the console session, notifications through HeroUI Toast, resources from nav.ts.
 * Shares the app's one QueryClient, so Refine's cache and the `@academorix/api/react`
 * hooks invalidate together: any successful write refreshes both key spaces.
 */
export function ConsoleRefine({ children }: { children: ReactNode }) {
  const api = useApi();
  const qc = useQueryClient();
  const session = useConsoleSession();

  // Providers are created once; they read the live session through a ref.
  const live = useRef<ConsoleSessionView>(session);
  // oxlint-disable-next-line react/refs -- latest-session ref: the providers are made once and read the live session when Refine asks (auth: logic left as it is)
  live.current = session;

  const providers = useMemo(
    () => ({
      data: createDataProvider(api),
      // oxlint-disable-next-line react/refs -- the auth provider reads the session ref when Refine calls it, never while rendering (auth: logic left as it is)
      auth: createAuthProvider(() => live.current),
      // oxlint-disable-next-line react/refs -- access control reads the session ref when Refine asks `can()`, never while rendering (auth: logic left as it is)
      access: createAccessControlProvider(() => live.current.me),
    }),
    // oxlint-disable-next-line react/memo-dependencies -- `live` is a ref, stable for the component's life: the providers are made once per client (auth: logic left as it is)
    [api],
  );

  // `can()` answers depend on the signed-in role: drop cached answers when it changes.
  const role = session.me?.consoleRole ?? null;
  useEffect(() => {
    void qc.invalidateQueries({ queryKey: ["access"] });
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `role` is the trigger: cached can() answers are dropped when the signed-in role changes (auth: logic left as it is)
  }, [qc, role]);

  // Cross-resource consistency: a write anywhere refreshes both caches. Writes that land in the
  // same tick (a bulk action, a save + its follow-up) share ONE refresh, not one per write.
  // Refine's auth mutations (onError after every failed read) are not writes: see isDataWrite.
  useEffect(() => refreshOnWrites(qc, ["admin", "tenant", "data"]), [qc]);

  return (
    <Refine
      accessControlProvider={providers.access}
      authProvider={providers.auth}
      dataProvider={providers.data}
      notificationProvider={notificationProvider}
      options={{
        disableTelemetry: true,
        mutationMode: "pessimistic",
        reactQuery: { clientConfig: qc },
        syncWithLocation: false,
        warnWhenUnsavedChanges: false,
        redirect: { afterCreate: false, afterEdit: false, afterClone: false },
      }}
      resources={[...CONSOLE_RESOURCES]}
      routerProvider={routerProvider}
    >
      {children}
    </Refine>
  );
}
