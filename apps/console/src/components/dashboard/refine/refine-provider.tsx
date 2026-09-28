
import { useApi } from "@academorix/api/react";
import { Refine } from "@refinedev/core";
import routerProvider from "@refinedev/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, type ReactNode } from "react";

import { useConsoleSession } from "@/lib/console-session";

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
  live.current = session;

  const providers = useMemo(
    () => ({
      data: createDataProvider(api),
      auth: createAuthProvider(() => live.current),
      access: createAccessControlProvider(() => live.current.me),
    }),
    [api],
  );

  // `can()` answers depend on the signed-in role: drop cached answers when it changes.
  const role = session.me?.consoleRole ?? null;
  useEffect(() => {
    void qc.invalidateQueries({ queryKey: ["access"] });
  }, [qc, role]);

  // Cross-resource consistency: a write anywhere refreshes both caches (fixture-sized).
  useEffect(
    () =>
      qc.getMutationCache().subscribe((event) => {
        if (event.type === "updated" && event.action.type === "success") {
          void qc.invalidateQueries({ queryKey: ["admin"] });
          void qc.invalidateQueries({ queryKey: ["tenant"] });
          void qc.invalidateQueries({ queryKey: ["data"] });
        }
      }),
    [qc],
  );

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
