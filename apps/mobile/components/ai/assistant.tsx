import { useGlobalSearchParams, usePathname } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import {
  buildAssistantContext,
  type AssistantContext,
  type AssistantRecordKind,
} from "@/lib/assistant-context";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";

import { AssistantSheet } from "./assistant-sheet";

/**
 * Academorix AI entry points — coming soon; the engine isn't built. The provider owns the one
 * assistant sheet and the context it holds about the current screen. That context is only ever
 * produced by `buildAssistantContext` (lib/assistant-context.ts), which drops private routes
 * (/safety, /medical, /cases) and strips medical and safeguarding data. Nothing here answers
 * a prompt: tapping one queues it and says so.
 */

/** What an entry point may pass when it opens the sheet. Untrusted; it is allow-listed. */
export interface AssistantOpenRequest {
  /** Card topic id, e.g. "coach.brief" (see TOPIC_PROMPT). */
  topic?: string;
  /** The record on screen. Only `{ kind, id, label }` survives. */
  record?: { kind: AssistantRecordKind; id: string; label?: string };
}

interface AssistantValue {
  open: (request?: AssistantOpenRequest) => void;
  close: () => void;
  /** Whether the assistant exists for this user at all (a signed-in persona). */
  available: boolean;
}

const AssistantCtx = createContext<AssistantValue>({
  open: () => undefined,
  close: () => undefined,
  available: false,
});

export const useAssistant = () => useContext(AssistantCtx);

const NOTIFY_KEY = "academorix.ai.notifyMe";

function readNotify(): boolean {
  try {
    return SecureStore.getItem(NOTIFY_KEY) === "1";
  } catch {
    return false;
  }
}

export function AssistantProvider({ children }: { children: ReactNode }) {
  const { persona } = useSession();
  const pathname = usePathname();
  const { t } = useI18n();
  const params = useGlobalSearchParams();
  const [isOpen, setOpen] = useState(false);
  const [request, setRequest] = useState<AssistantOpenRequest>({});
  const [notify, setNotifyState] = useState(readNotify);
  const [queued, setQueued] = useState<string | null>(null);

  const open = useCallback((next?: AssistantOpenRequest) => {
    setRequest(next ?? {});
    setQueued(null);
    setOpen(true);
  }, []);
  const close = useCallback(() => setOpen(false), []);

  const setNotify = useCallback(() => {
    setNotifyState(true);
    void SecureStore.setItemAsync(NOTIFY_KEY, "1").catch(() => undefined);
  }, []);

  // Built fresh from the route each time; the raw params/record never leave this call.
  const context: AssistantContext | null = useMemo(
    () =>
      persona
        ? buildAssistantContext(t, {
            persona,
            pathname,
            params,
            record: request.record,
            topic: request.topic,
          })
        : null,
    [t, persona, pathname, params, request],
  );

  const value = useMemo(() => ({ open, close, available: !!persona }), [open, close, persona]);

  return (
    <AssistantCtx.Provider value={value}>
      {children}
      {context ? (
        <AssistantSheet
          isOpen={isOpen}
          onOpenChange={setOpen}
          context={context}
          notified={notify}
          onNotify={setNotify}
          queued={queued}
          onQueue={setQueued}
        />
      ) : null}
    </AssistantCtx.Provider>
  );
}
