import { useGlobalSearchParams, usePathname } from "expo-router";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import {
  buildAssistantContext,
  type AssistantContext,
  type AssistantRecordKind,
} from "@/src/functions/assistant-context.function";
import { aiNotForRole } from "@academorix/api";
import { useAssistantAvailability } from "@academorix/api/react";
import { useI18n } from "@/src/components/i18n/i18n";
import { useSession } from "@/src/components/session/session";

import { AssistantSheet } from "./assistant-sheet";

/**
 * Academorix AI entry points. The provider owns the one assistant sheet and the context it
 * holds about the current screen. That context is only ever produced by
 * `buildAssistantContext` (src/functions/assistant-context.function.ts), which drops private routes (/safety,
 * /medical, /cases) and strips medical and safeguarding data; the server allow-lists again.
 * Each opening is a fresh request (`openedAt`), so the sheet runs a card's topic once.
 */

/** What an entry point may pass when it opens the sheet. Untrusted; it is allow-listed. */
export interface AssistantOpenRequest {
  /** Card topic id, e.g. "coach.brief" (a capability id, see capabilities.ts). */
  topic?: string;
  /** The record on screen. Only `{ kind, id, label }` survives. */
  record?: { kind: AssistantRecordKind; id: string; label?: string };
}

interface AssistantValue {
  open: (request?: AssistantOpenRequest) => void;
  close: () => void;
  /** Whether the assistant exists for this user at all (a signed-in persona). */
  available: boolean;
  /**
   * The server says AI is not for this person's role (an athlete under 18, medical or
   * safeguarding staff): entry points show "not available for this role" (`AiNotForRole`).
   */
  notForRole: boolean;
}

const AssistantCtx = createContext<AssistantValue>({
  open: () => undefined,
  close: () => undefined,
  available: false,
  notForRole: false,
});

export const useAssistant = () => useContext(AssistantCtx);

export function AssistantProvider({ children }: { children: ReactNode }) {
  const { persona } = useSession();
  const pathname = usePathname();
  const { t } = useI18n();
  const params = useGlobalSearchParams();
  const [isOpen, setOpen] = useState(false);
  const [request, setRequest] = useState<AssistantOpenRequest & { openedAt: number }>({
    openedAt: 0,
  });

  const open = useCallback((next?: AssistantOpenRequest) => {
    setRequest({ ...next, openedAt: Date.now() });
    setOpen(true);
  }, []);
  const close = useCallback(() => setOpen(false), []);

  // DPIA C10 and plan ai-full-scope §2: an athlete under 18, medical and safeguarding staff get
  // no AI; the server says so (never a client role check) and refuses every call too.
  const availability = useAssistantAvailability(!!persona);
  const roleHasNoAi = aiNotForRole(availability.data);
  // Built fresh from the route each time; the raw params/record never leave this call.
  const context: AssistantContext | null = useMemo(
    () =>
      // The assistant has no staff context yet (spec 054 wave 1 adds the staff tabs).
      persona && persona !== "staff" && !roleHasNoAi
        ? buildAssistantContext(t, {
            persona,
            pathname,
            params,
            record: request.record,
            topic: request.topic,
          })
        : null,
    [t, persona, pathname, params, request, roleHasNoAi],
  );

  const value = useMemo(
    () => ({
      open,
      close,
      available: !!persona && !roleHasNoAi,
      notForRole: !!persona && roleHasNoAi,
    }),
    [open, close, persona, roleHasNoAi],
  );

  const sheet = useMemo(
    () => ({ isOpen, setOpen, context, openedAt: request.openedAt }),
    [isOpen, context, request.openedAt],
  );

  return (
    <AssistantCtx.Provider value={value}>
      <AssistantSheetCtx.Provider value={sheet}>{children}</AssistantSheetCtx.Provider>
    </AssistantCtx.Provider>
  );
}

/**
 * The sheet's state, read by AssistantSheetHost. The provider sits ABOVE ToastProvider (toasts
 * open the assistant), but the sheet's chat uses toasts, so the sheet itself must render INSIDE
 * ToastProvider: the root layout mounts the host there. 1.1.0 (41) crashed after sign-in with
 * "useToast must be used within a ToastProvider" when the provider rendered the sheet itself.
 */
const AssistantSheetCtx = createContext<{
  isOpen: boolean;
  setOpen: (open: boolean) => void;
  context: AssistantContext | null;
  openedAt: number;
} | null>(null);

/** Renders the one assistant sheet. Mount it inside ToastProvider (src/app/_layout.tsx). */
export function AssistantSheetHost() {
  const sheet = useContext(AssistantSheetCtx);
  if (!sheet?.context) return null;
  return (
    <AssistantSheet
      isOpen={sheet.isOpen}
      onOpenChange={sheet.setOpen}
      context={sheet.context}
      openedAt={sheet.openedAt}
    />
  );
}
