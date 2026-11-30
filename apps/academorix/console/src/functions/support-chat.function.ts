import { useSupportChatIdentity, useSupportSession } from "@academorix/api/react";
import { useLocation } from "react-router";

import { useChatwootWidget } from "./chatwoot.function";
import { useI18n } from "../components/i18n/i18n";
import { isSensitiveRoute } from "./chat-routes.function";
import { SUPPORT_SESSION_AT_LOAD } from "./support-session.function";

/*
 * Support chat for console staff (spec 046): one hook for the shell, whichever provider the
 * platform runs (`support.chat.provider` from `GET /support/chat/identity`, default "none"):
 *
 *   none      nothing loads, nothing else is asked for
 *   chatwoot  the self-hosted Chatwoot widget (chatwoot.ts), with the server-signed identity
 *
 * The console has ONE support chat (C11): any other provider the server names loads nothing.
 *
 * Never asked for while impersonating or on a sensitive route; each widget also shuts itself
 * down there.
 */

/** What the help panel shows about the chat (its privacy line). */
export interface SupportChatNotice {
  enabled: boolean;
  provider: "chatwoot";
  /** Where the chat's data lives: Academorix's own servers in the UAE. */
  region: "uae";
}

export function useSupportChat(): SupportChatNotice | null {
  const { locale, dir } = useI18n();
  const { pathname } = useLocation();
  const session = useSupportSession();
  const impersonating = SUPPORT_SESSION_AT_LOAD || Boolean(session.data?.actingFor);
  const sensitive = isSensitiveRoute(pathname);
  const chat = useSupportChatIdentity(locale, { enabled: !impersonating && !sensitive });
  const identity = impersonating ? null : (chat.data ?? null);
  const provider = identity?.provider ?? "none";

  const chatwootOn = useChatwootWidget({
    identity,
    pathname,
    impersonating,
    locale,
    rtl: dir === "rtl",
  });

  if (provider === "chatwoot")
    return { enabled: chatwootOn || identity?.enabled === true, provider, region: "uae" };
  return null;
}
