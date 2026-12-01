import { useWorkforceDevices } from "@academorix/api/react";
import * as Crypto from "expo-crypto";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useSignedIn } from "@/src/components/session/session";
import { canMakePresenceKey, presencePublicKey } from "@/modules/presence-key";

import { ownPhones, ownPhonesQuery, workPhoneState, type WorkPhoneState } from "./work-phone-model";

/*
 * The person's work phone as the screens read it (ACA-2486): the server's list of their own
 * phones (`useWorkforceDevices` with their own staff id: a manager is otherwise answered everyone's
 * phones in reach), whether this build and phone can make the secure-chip key, and the
 * fingerprint of this phone's key so a screen can tell "this phone" from another. The key itself
 * never leaves the module; only its public half is hashed here, the way the server does.
 */

/** The fingerprint the server shows for this phone's key (16 hex), or null when the phone has none. */
export async function localPresenceFingerprint(): Promise<string | null> {
  const key = await presencePublicKey();
  if (!key) return null;
  try {
    const hex = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, key);
    return hex.slice(0, 16).toLowerCase();
  } catch {
    return null;
  }
}

export function useWorkPhone() {
  const { me } = useSignedIn();
  const staffId = me.user.id;
  const devices = useWorkforceDevices(ownPhonesQuery(staffId));
  const capable = useMemo(() => canMakePresenceKey(), []);
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  const refreshKey = useCallback(async () => {
    setFingerprint(await localPresenceFingerprint());
  }, []);
  useEffect(() => {
    let live = true;
    void localPresenceFingerprint().then((fp) => {
      if (live) setFingerprint(fp);
    });
    return () => {
      live = false;
    };
  }, []);
  const state: WorkPhoneState | null = devices.data
    ? workPhoneState(ownPhones(devices.data.items, staffId), fingerprint)
    : null;
  return { devices, capable, fingerprint, state, refreshKey };
}
