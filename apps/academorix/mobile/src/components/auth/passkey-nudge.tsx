import { useMySecurity } from "@academorix/api/react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router, usePathname } from "expo-router";
import { useEffect, useRef } from "react";

import { passkeysSupported, shouldNudgePasskey } from "@/src/functions/passkey.function";
import { PERSONAS } from "@/src/functions/persona.function";
import { useSession } from "@/src/components/session/session";

/*
 * After a password sign-in, once per app run: offer a passkey (`src/app/security/add-passkey.tsx`)
 * when the device can hold one, the account has none and the person hasn't said "Don't ask
 * again" on this device. It waits until the persona's home is showing, so it never lands on
 * top of the personal journey, the security gate or another first-run sheet. Renders nothing.
 */

const keyOf = (userId: string) => `academorix.passkeyNudge.dismissed.${userId}`;

export const dismissPasskeyNudge = (userId: string) =>
  AsyncStorage.setItem(keyOf(userId), String(Date.now())).catch(() => undefined);

const isDismissed = (userId: string) =>
  AsyncStorage.getItem(keyOf(userId))
    .then((v) => v !== null)
    .catch(() => true);

export function PasskeyNudge() {
  const { me, persona, lastMethod } = useSession();
  const pathname = usePathname();
  const passkeys = useMySecurity(lastMethod === "password").data?.passkeys;
  const shown = useRef<string | null>(null);
  const path = useRef(pathname);
  useEffect(() => {
    path.current = pathname;
  }, [pathname]);
  const home = persona ? PERSONAS[persona].root : null;
  const atHome = !!home && pathname.startsWith(home);
  const userId = me?.user.id;

  useEffect(() => {
    if (!userId || shown.current === userId) return;
    const ready = shouldNudgePasskey({
      lastMethod,
      supported: passkeysSupported(),
      passkeys,
      dismissed: false,
      atHome,
    });
    if (!ready) return;
    shown.current = userId;
    let live = true;
    void isDismissed(userId).then((dismissed) => {
      if (dismissed || !live) return;
      // A beat after home appears; skipped if something else opened meanwhile.
      setTimeout(() => {
        if (live && home && path.current.startsWith(home)) router.push("/security/add-passkey");
      }, 1500);
    });
    return () => {
      live = false;
    };
  }, [userId, lastMethod, passkeys, atHome, home]);

  return null;
}
