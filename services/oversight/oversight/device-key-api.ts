import { api, type Header } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error as logError, info } from "encore.dev/log";

import { guard } from "../../platform/service-kit/errors";
import { deviceKeyKeyring } from "./device-key-keyring";
import {
  askDeviceKey,
  authoritiesWithSpentDeviceKeys,
  purgeSpentDeviceKeys,
  type PreviousDeviceKeyAnswer,
} from "./device-key-store";
import { officialFor } from "./route-guards";

/*
 * The inspector's device key on the wire (ACA-860, row IN-7; the contract's `getInspectorDeviceKey`).
 * The authority and the official come from the session, never from the request: the caller's own key
 * only, so there is nothing to ask for. `sensitive: true` keeps the answer out of traces,
 * `Cache-Control: no-store` out of every cache; the key is never logged or audited by value.
 */

export interface InspectorDeviceKeyResponse {
  /** Names the key: every entry the device seals carries it. */
  keyId: string;
  /** 32 random bytes, base64url (AES-256-GCM). The device keeps it in memory only. */
  key: string;
  /** The official it was given to: the caller's user id. */
  officialId: string;
  issuedAt: string;
  /** Ask again after this: at most 12 hours ahead, never past the key's rotation. */
  expiresAt: string;
  /**
   * The key this one replaced, for 14 days after its rotation: the device re-seals what it still
   * holds under it, then forgets it. Null when there is none.
   */
  previous: PreviousDeviceKeyAnswer | null;
  cacheControl: Header<"Cache-Control">;
}

/** `GET /oversight/inspector/device/key` — the key the caller's device seals its outbox with. */
export const getInspectorDeviceKey = api(
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/oversight/inspector/device/key",
    tags: ["authority"],
    sensitive: true,
  },
  async (): Promise<InspectorDeviceKeyResponse> =>
    guard(async () => {
      const a = officialFor("getInspectorDeviceKey");
      const answer = await askDeviceKey(
        deviceKeyKeyring(),
        a.authority.authorityID,
        { userId: a.userID, role: a.authority.role },
        new Date(),
      );
      return { ...answer, cacheControl: "no-store" };
    }),
);

export interface DeviceKeyPurgeResult {
  authorities: number;
  deleted: number;
  failed: number;
}

/** Internal: delete every device key past its last usable day, one authority per transaction. */
export const runDeviceKeyPurge = api(
  { expose: false, method: "POST", path: "/internal/oversight/device-keys/purge" },
  async (): Promise<DeviceKeyPurgeResult> =>
    guard(async () => {
      const now = new Date();
      const ids = await authoritiesWithSpentDeviceKeys(now);
      let deleted = 0;
      let failed = 0;
      for (const id of ids) {
        try {
          deleted += await purgeSpentDeviceKeys(id, now);
        } catch (e) {
          failed += 1;
          // The authority id only: no official, no key.
          logError("oversight device key purge: an authority failed", {
            authorityId: id,
            error: e instanceof Error ? e.name : "unknown",
          });
        }
      }
      info("oversight device key purge", { authorities: ids.length, deleted, failed });
      return { authorities: ids.length, deleted, failed };
    }),
);

/** Every day: a device key never outlives its last usable day by more than a day. */
export const _oversightDeviceKeyPurge = new CronJob("oversight-device-key-purge", {
  title: "Oversight: delete inspectors' device keys past their last usable day",
  schedule: "45 3 * * *",
  endpoint: runDeviceKeyPurge,
});
