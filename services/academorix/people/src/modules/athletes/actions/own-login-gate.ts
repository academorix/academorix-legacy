import { fromPublicId, toPublicId } from "@academorix/db";
import { academyDay, type IsoDate } from "@academorix/domain";
import { warn } from "encore.dev/log";
import { config, settings, tenancy } from "~encore/clients";

import { coded } from "../../../../../../platform/service-kit/errors";
import { ATHLETE_OWN_LOGIN_FLAG } from "../../../../../../platform/service-kit/own-login";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";

/*
 * ACA-2775: the kill switch and the clock behind an athlete's own login and the 18th-birthday
 * handover (own-login-invites.ts, handover.ts).
 *
 * `identity.athleteOwnLogin` (lib/own-login.ts) is a platform flag: on in development and staging,
 * OFF in production until the handover notices and screens have their board (ACA-2786) and the
 * staging run. Off, or a store that cannot be read, and every own-login endpoint answers not_found
 * and the handover job does nothing (fails closed). Safety reads the same gate for the consent owner.
 */

/** Where the flag is read; a test switches it in its own process by replacing `flag`. */
export const ownLoginGate: { flag: () => Promise<boolean> } = {
  flag: async () => {
    try {
      const answer = await config.platformCapabilityFlag({ key: ATHLETE_OWN_LOGIN_FLAG });
      return answer.source === "store" && answer.on;
    } catch (e) {
      warn("own login: flag unreadable; the endpoints and the handover stay dark", {
        error: e instanceof Error ? e.name : "error",
      });
      return false;
    }
  },
};

/** Refuse with not_found while the flag is off (no hint that the feature exists). */
export async function requireOwnLogin(): Promise<void> {
  if (!(await ownLoginGate.flag()))
    throw coded.notFound("people_own_login_unavailable", "not found");
}

/** Where the academy's day is read; a test fixes the zone by replacing `zone`. */
export const academyClock: { zone: (tenantId: string) => Promise<string | null> } = {
  zone: async (tenantId) => {
    try {
      const r = await tenancy.academyProfile({ tenantId });
      return r.academy?.timezone ?? null;
    } catch (e) {
      warn("own login: academy zone unreadable; the UTC day is used", {
        error: e instanceof Error ? e.name : "error",
      });
      return null;
    }
  },
};

/** The academy's own calendar day at `now` (its first region's zone, else its country's). */
export async function academyToday(tenantId: string, now: Date): Promise<IsoDate> {
  return academyDay(now, await academyClock.zone(tenantId));
}

/**
 * The academy's `minor.ownLogin.minAge` as stored (clamped by the domain rule). Read as the academy
 * itself, so a caller from no membership (an invitee accepting) reads the same value.
 */
export async function ownLoginMinAgeSetting(tenantId: string): Promise<unknown> {
  const r = await settings.effectiveInternal(
    { scope: "tenant" },
    { authData: authAs({ tenantID: tenantId, name: "Own login" }) },
  );
  return r.entries.find((e) => e.key === "minor.ownLogin.minAge")?.value;
}

/*
 * Typed ids for the ORM from a public id held as a plain string (AuthData, a request, an event):
 * decoded and re-encoded, so a wrong prefix fails here instead of reaching a query.
 */
export const userRef = (id: string) => toPublicId("user", fromPublicId("user", id));
export const athleteRef = (id: string) => toPublicId("athlete", fromPublicId("athlete", id));
export const tenantRef = (id: string) => toPublicId("tenant", fromPublicId("tenant", id));
export const inviteRef = (id: string) =>
  toPublicId("familyInvite", fromPublicId("familyInvite", id));

/** An athlete whose own login no longer reaches their record (archived or a legacy `left`). */
export const hasLeft = (status: string): boolean => status === "archived" || status === "left";
