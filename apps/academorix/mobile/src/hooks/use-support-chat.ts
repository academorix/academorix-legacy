import type { IntercomIdentity, SupportChatProvider } from "@academorix/api";
import {
  useEffectiveSettings,
  useIntercomIdentity,
  useSaveSetting,
  useSupportChatIdentity,
} from "@academorix/api/react";
import { usePathname } from "expo-router";

import { useI18n } from "../components/i18n/i18n";
import { useSession } from "../components/session/session";
import {
  isSensitiveMobileRoute,
  mobileChatAllowed,
  shouldLoadMobileChat,
} from "../functions/support-chat.function";

/*
 * The app's support chat gate in one hook (spec 046, criterion 6.10). `load` is true only while
 * the member is a guardian, their own consent (`support.chat.consent`, a user-scope setting whose
 * history is the consent record) is granted, no Impersonation Session is pinned, the route is not
 * sensitive and the SERVER answered with an identity. Whether the platform offers the chat in the
 * app (the operator setting `support.chat.mobile`) is the server's answer alone: it checks that
 * setting and the consent before it signs anything, and the app keeps no copy of the switch.
 *
 * The provider is the platform's (`support.chat.provider` via `GET /support/chat/identity`,
 * default "none": no chat). For "intercom", `SupportChatRuntime` (lib/support-chat-runtime.tsx,
 * mounted in the root layout) boots the native Intercom SDK with `identity` only while `load` is
 * true and logs out of it as soon as `load` turns false.
 */

export function useMobileSupportChat(): {
  load: boolean;
  provider: SupportChatProvider;
  /** Intercom's identity (provider "intercom" only). */
  identity: IntercomIdentity | null;
  /** The guardian's recorded consent; null until the settings have loaded. */
  consent: boolean | null;
  setConsent: (granted: boolean) => Promise<unknown>;
  saving: boolean;
} {
  const { persona, support, me } = useSession();
  const { locale } = useI18n();
  const pathname = usePathname();
  const user = useEffectiveSettings(me ? "user" : null);
  const save = useSaveSetting();

  const entry = user.data?.entries.find((e) => e.key === "support.chat.consent");
  const consent = user.data ? entry?.value === true : null;
  const allowed = mobileChatAllowed({ guardianConsent: consent === true, persona });
  // Never even ask for an identity while acting for someone, or on a sensitive route.
  const ask = allowed && !support && !isSensitiveMobileRoute(pathname);
  const chat = useSupportChatIdentity({ enabled: ask });
  const chatData = (allowed && !support ? chat.data : null) ?? null;
  const provider: SupportChatProvider = chatData?.provider ?? "none";

  const intercomIdentity = useIntercomIdentity(locale, {
    enabled: ask && provider === "intercom",
  });
  const data =
    (allowed && !support && provider === "intercom" ? intercomIdentity.data : null) ?? null;

  const gate = {
    guardianConsent: consent === true,
    persona,
    pathname,
    impersonating: support,
  };
  const intercomOn =
    data !== null &&
    shouldLoadMobileChat({
      ...gate,
      enabled: data.enabled,
      appId: data.appId,
      intercomUserJwt: data.intercomUserJwt,
    });

  return {
    load: intercomOn,
    provider,
    identity: data,
    consent,
    setConsent: (granted) =>
      save.mutateAsync({ scope: "user", key: "support.chat.consent", value: granted }),
    saving: save.isPending,
  };
}
