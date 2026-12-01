// Academorix file contract:
// Purpose: Test fixtures for the Footbar from-18 consent rule (ACA-2674): pins the flag on, sets each athlete's age and each caller's family, and connects Footbar as the person the rule names.
// Boundary: what test-fixtures declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { withTenant } from "@academorix/db";
import { wearables } from "~encore/clients";

import type { AuthData } from "../../../../../platform/service-kit/auth-data";
import type { Relations } from "../../../../../platform/service-kit/relations";
import { authAs, grant, idem } from "../../../../../platform/service-kit/testing";
import { handleFootbarCallback } from "../../modules/wearables/actions/connect.action";
import { ConnectionRow } from "../../database/entities/entities";
import { getOrm } from "../../database/orm";
import { setRelationsForTests } from "../../modules/wearables/access/athlete-access.policy";
import { consentGiverReads } from "../../modules/wearables/access/consent-giver.policy";
import type { WearablesWorld } from "./test-world";

/*
 * Who records the Footbar consent (ACA-2674, consent-giver.policy.ts): under 18 only a guardian of
 * the athlete, from 18 only the athlete from their own login, staff and coaches never. A test file
 * pins the flag `wearables.footbarConsentFromEighteen` on (as development and staging run it) with
 * `pin()` in its beforeAll and puts everything back with `restore()` in its afterAll, so every
 * connect takes the rule's path whatever the flag store says. The age is the server's answer,
 * switched here per athlete; the caller's relationships come from the family registered for each
 * login (`setRelationsForTests`), never from the request. Tests only; never imported by a handler.
 */

/** The fixture one test file holds (see `consentGiverFixture`). */
export interface ConsentGiverFixture {
  /** Pins the flag on and installs the per-athlete age and per-caller family reads (beforeAll). */
  pin(): void;
  /** Puts the flag, age and relationship reads back as they were before `pin()` (afterAll). */
  restore(): void;
  /** A guardian of the world's athlete, who is then under 18 (the guardian records the consent). */
  guardianOf(w: WearablesWorld): AuthData;
  /** The athlete's own login; `adult` makes them 18 or over (then only they record the consent). */
  athleteSelf(w: WearablesWorld, adult: boolean): AuthData;
  /**
   * `who` connects Footbar for the world's athlete and the callback completes; throws unless the
   * connection is then live (status connected, tokens stored). Answers the OAuth state used.
   */
  connectAs(w: WearablesWorld, who: AuthData, code: string): Promise<string>;
}

/** A fresh fixture: its ages and families live only in this object, restored by `restore()`. */
export function consentGiverFixture(): ConsentGiverFixture {
  const adults = new Set<string>();
  const families = new Map<string, Relations>();
  let saved: typeof consentGiverReads | null = null;

  return {
    pin() {
      saved = { ...consentGiverReads };
      consentGiverReads.flag = async () => true;
      consentGiverReads.adult = async (athleteId) => adults.has(athleteId);
      setRelationsForTests((a) => families.get(a.userID) ?? {});
    },
    restore() {
      setRelationsForTests(null);
      if (saved) Object.assign(consentGiverReads, saved);
      saved = null;
    },
    guardianOf(w) {
      const g = authAs({
        tenantID: w.tenantId,
        grants: [grant("guardian", w.teamPath.split(".")[0]!)],
        name: "Gina Guardian",
      });
      families.set(g.userID, { childIds: [w.athleteId], athleteId: null });
      adults.delete(w.athleteId);
      return g;
    },
    athleteSelf(w, adult) {
      const s = authAs({
        tenantID: w.tenantId,
        grants: [grant("athlete", w.teamPath.split(".")[0]!)],
        name: "Sam Athlete",
      });
      families.set(s.userID, { childIds: [], athleteId: w.athleteId });
      if (adult) adults.add(w.athleteId);
      else adults.delete(w.athleteId);
      return s;
    },
    async connectAs(w, who, code) {
      const r = await wearables.connectFootbar(
        { idempotencyKey: idem(), athleteId: w.athleteId, consent: true },
        { authData: who },
      );
      const { outcome } = await handleFootbarCallback({ code, state: r.state }, async () => []);
      if (outcome !== "connected") throw new Error(`setup: Footbar connect failed (${outcome})`);
      const c = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        em.findOne(ConnectionRow, { athleteId: w.athleteId as never, provider: "footbar" }),
      );
      if (c?.status !== "connected" || !c.tokenBlob)
        throw new Error(`setup: Footbar connection not live (${c?.status ?? "none"})`);
      return r.state;
    },
  };
}
