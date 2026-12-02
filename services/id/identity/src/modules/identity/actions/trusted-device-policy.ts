import { toPublicId } from "@academorix/db";
import { warn } from "encore.dev/log";
import { config, iam, settings, support } from "~encore/clients";

import { db } from "../../../database/database";
import { activeMembershipsOf } from "../services/membership-store.service";
import {
  trustVerdict,
  type AcademyTrustFacts,
  type TrustFacts,
  type TrustVerdict,
} from "./trusted-device-rule";

/*
 * Whether an account may trust a device, and for how long (ACA-2770; the rule is trustVerdict in
 * trusted-device-rule.ts, threat model T4 and T5). Read fresh every time a device is trusted and every
 * time one is used: the flag, the Ops roster, the account's authority memberships, the platform's
 * `security.trustedDevice.days` and, for each academy the account is an active member of, its
 * effective `security.trustedDevice.days` (held to the platform's by the settings framework) and
 * `security.trustedDevice.alwaysAsk` with the member's roles there. Whatever can't be read is null,
 * and null refuses: the person types their code.
 *
 * The flag `identity.trustedDevices` (packages/academorix/api/src/core/flags.ts) is the kill switch: off, or
 * a store that cannot be read, and no device is trusted or used (the list and "forget" keep working).
 */

export const TRUSTED_DEVICES_FLAG = "identity.trustedDevices";
export const TRUSTED_DEVICE_DAYS_KEY = "security.trustedDevice.days";
export const TRUSTED_DEVICE_ALWAYS_ASK_KEY = "security.trustedDevice.alwaysAsk";

/** Most academies read for one account (an account in more is refused: unreadable). */
const MAX_ACADEMIES = 50;

const errorName = (e: unknown) => (e instanceof Error ? e.name : "error");

async function readFlag(): Promise<boolean | null> {
  try {
    const answer = await config.platformCapabilityFlag({ key: TRUSTED_DEVICES_FLAG });
    return answer.source === "store" ? answer.on : null;
  } catch (e) {
    warn("trusted devices: flag unreadable; no device is trusted", { error: errorName(e) });
    return null;
  }
}

async function readOperator(userUuid: string): Promise<boolean | null> {
  try {
    return (await support.isOperator({ userId: toPublicId("user", userUuid) })).operator;
  } catch (e) {
    warn("trusted devices: roster unreadable; no device is trusted", { error: errorName(e) });
    return null;
  }
}

/** An authority official: any membership of an authority (`usr_…`), active or suspended. */
async function readOfficial(userUuid: string): Promise<boolean | null> {
  try {
    const row = await db.queryRow<{ one: number }>`
      SELECT 1 AS one FROM authority_members WHERE user_id = ${toPublicId("user", userUuid)}
      LIMIT 1`;
    return row !== null;
  } catch (e) {
    warn("trusted devices: officials unreadable; no device is trusted", { error: errorName(e) });
    return null;
  }
}

async function readPlatformDays(): Promise<unknown> {
  try {
    const { values } = await settings.platformValues({ keys: [TRUSTED_DEVICE_DAYS_KEY] });
    return values[TRUSTED_DEVICE_DAYS_KEY];
  } catch (e) {
    warn("trusted devices: platform policy unreadable; no device is trusted", {
      error: errorName(e),
    });
    return null;
  }
}

async function readAcademies(userUuid: string): Promise<AcademyTrustFacts[] | null> {
  const userID = toPublicId("user", userUuid);
  try {
    const memberships = await activeMembershipsOf(userID);
    if (memberships.length > MAX_ACADEMIES) return null;
    if (memberships.length === 0) return [];
    const tenantIds = memberships.map((m) => String(m.tenantId));
    const { tenants } = await settings.tenantValues({
      tenantIds,
      keys: [TRUSTED_DEVICE_DAYS_KEY, TRUSTED_DEVICE_ALWAYS_ASK_KEY],
    });
    const byTenant = new Map(tenants.map((t) => [t.tenantId, t.values]));
    const out: AcademyTrustFacts[] = [];
    for (const tenantID of tenantIds) {
      const values = byTenant.get(tenantID);
      // An academy the settings did not answer for is unreadable.
      if (!values) return null;
      let roles: string[] | null = null;
      try {
        const { grants } = await iam.resolve({ userID, tenantID });
        roles = grants.flatMap((g) => (g.role ? [g.role] : []));
      } catch (e) {
        warn("trusted devices: roles unreadable; no device is trusted", { error: errorName(e) });
      }
      out.push({
        days: values[TRUSTED_DEVICE_DAYS_KEY],
        alwaysAsk: values[TRUSTED_DEVICE_ALWAYS_ASK_KEY],
        roles,
      });
    }
    return out;
  } catch (e) {
    warn("trusted devices: academies unreadable; no device is trusted", { error: errorName(e) });
    return null;
  }
}

/**
 * Where the flag and the facts are read; a test replaces `flag` (the switch alone) or `facts` (every
 * fact) in its own process to judge without the other services.
 */
export const trustedDevicePorts: {
  flag: () => Promise<boolean | null>;
  facts: (userUuid: string) => Promise<TrustFacts>;
} = {
  flag: readFlag,
  facts: async (userUuid) => {
    const flagOn = await trustedDevicePorts.flag();
    // Off: nothing else is asked of the other services.
    if (flagOn !== true)
      return { flagOn, operator: null, official: null, platformDays: null, academies: null };
    const [operator, official, platformDays, academies] = await Promise.all([
      readOperator(userUuid),
      readOfficial(userUuid),
      readPlatformDays(),
      readAcademies(userUuid),
    ]);
    return { flagOn, operator, official, platformDays, academies };
  },
};

/** May this account (Better Auth's user id) trust a device now, and for how many days. */
export async function trustPolicyFor(userUuid: string): Promise<TrustVerdict> {
  return trustVerdict(await trustedDevicePorts.facts(userUuid));
}

/** Whether the switch is on (the sign-in and trust routes answer 404 while it is off). */
export async function trustedDevicesOn(): Promise<boolean> {
  return (await trustedDevicePorts.flag()) === true;
}
