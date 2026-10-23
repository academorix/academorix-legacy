import type { IntercomIdentity } from "@academorix/api";
import { useEffectiveSettings, useIntercomIdentity, useSaveSetting } from "@academorix/api/react";
import { usePathname } from "expo-router";

import { useI18n } from "./i18n";
import { useSession } from "./session";
import {
  isSensitiveMobileRoute,
  mobileChatAllowed,
  shouldLoadMobileChat,
  useMobileChatFlag,
} from "./support-chat";

/*
 * The app's support chat gate in one hook (spec 046, criterion 6.10). `load` is true only while
 * the operator flag is on, the member is a guardian, their own consent (`support.chat.consent`,
 * a user-scope setting whose history is the consent record) is granted, no Impersonation Session
 * is pinned, the route is not sensitive and the server answered with an identity. The server
 * re-checks the flag and the consent before it signs anything.
 *
 * shortcut: the native Intercom SDK is not a dependency yet (needs the workspace's mobile keys
 * and a dev-client rebuild); when it lands, boot it with `identity` only while `load` is true
 * and log out of it as soon as `load` turns false.
 */
export function useMobileSupportChat(): {
  load: boolean;
  identity: IntercomIdentity | null;
  /** The guardian's recorded consent; null until the settings have loaded. */
  consent: boolean | null;
  setConsent: (granted: boolean) => Promise<unknown>;
  saving: boolean;
} {
  const { persona, support, me } = useSession();
  const { locale } = useI18n();
  const pathname = usePathname();
  const flagOn = useMobileChatFlag();
  const user = useEffectiveSettings(me ? "user" : null);
  const save = useSaveSetting();

  const entry = user.data?.entries.find((e) => e.key === "support.chat.consent");
  const consent = user.data ? entry?.value === true : null;
  const allowed = mobileChatAllowed({ flagOn, guardianConsent: consent === true, persona });
  // Never even ask for an identity while acting for someone, or on a sensitive route.
  const identity = useIntercomIdentity(locale, {
    enabled: allowed && !support && !isSensitiveMobileRoute(pathname),
  });
  const data = (allowed && !support ? identity.data : null) ?? null;

  const load =
    data !== null &&
    shouldLoadMobileChat({
      flagOn,
      guardianConsent: consent === true,
      persona,
      enabled: data.enabled,
      appId: data.appId,
      intercomUserJwt: data.intercomUserJwt,
      pathname,
      impersonating: support,
    });

  return {
    load,
    identity: data,
    consent,
    setConsent: (granted) =>
      save.mutateAsync({ scope: "user", key: "support.chat.consent", value: granted }),
    saving: save.isPending,
  };
}
