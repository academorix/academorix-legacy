import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";
import { db } from "../../../database/database";

/*
 * ACA-2919 kill switch, r4b (CTO addendum 3): the pause ends by itself 60 minutes after it began,
 * against the real table, and the pause's security event (the audit identity keeps) is written in
 * the pause's own transaction. Encore suite: written, run on the test track (no Encore suites on
 * box 1). The pure rules are token-revocation-switch-rule.test.ts and support's
 * revocation-check-rule.test.ts; the Ops endpoint is support's ops-revocation-check.test.ts.
 */

const OPERATOR = "usr_0000000000000000000000000d";

/** An operator's AuthData (the Ops claim already passed) with a fresh passkey proof. */
const auth = {
  ...authAs({ tenantID: null, userID: OPERATOR, name: "Ops operator" }),
  operator: true,
  secondFactor: "passkey" as const,
  secondFactorAt: new Date().toISOString(),
};

const state = () => identity.tokenRevocationCheckState({ authData: auth });

/** No pause left holding by an earlier case. */
const endAnyPause = () =>
  identity.resumeTokenRevocationCheck({ reason: "test: a clean start" }, { authData: auth });

describe("ACA-2919 r4b: the pause turns the check back on by itself", () => {
  it("a pause 59 minutes old still holds; at 60 minutes the check is on again", async () => {
    await endAnyPause();
    const id = randomUUID();
    await db.exec`
      INSERT INTO token_revocation_check_pauses (id, paused_by, paused_at, resumes_at)
      VALUES (${id}::uuid, ${OPERATOR}, now() - interval '59 minutes', now() + interval '1 minute')`;
    try {
      const held = await state();
      expect(held.enforced).toBe(false);
      expect(held.pause?.id).toBe(id);

      // The same pause, its 60 minutes now up (the most its row may say: the table's CHECK).
      await db.exec`
        UPDATE token_revocation_check_pauses
           SET paused_at = now() - interval '60 minutes', resumes_at = now()
         WHERE id = ${id}::uuid`;
      const after = await state();
      expect(after.enforced).toBe(true);
      expect(after.pause).toBeNull();

      // A pause asked for now is a new one, not the old one returned.
      const next = await identity.pauseTokenRevocationCheck(
        { reason: "test: a new pause after the old one ended" },
        { authData: auth },
      );
      expect(next.alreadyPaused).toBe(false);
      expect(next.pause.id).not.toBe(id);
      expect(Date.parse(next.pause.resumesAt) - Date.parse(next.pause.pausedAt)).toBe(3_600_000);
    } finally {
      await endAnyPause();
    }
  });

  it("the table refuses a pause longer than 60 minutes", async () => {
    await expect(
      db.exec`
        INSERT INTO token_revocation_check_pauses (id, paused_by, paused_at, resumes_at)
        VALUES (${randomUUID()}::uuid, ${OPERATOR}, now(), now() + interval '61 minutes')`,
    ).rejects.toThrow();
  });

  it("a pause and an early end each write their security event (Ops realm, ids and times only)", async () => {
    await endAnyPause();
    const out = await identity.pauseTokenRevocationCheck(
      { reason: "test: the security event" },
      { authData: auth },
    );
    await identity.resumeTokenRevocationCheck({ reason: "test: ended early" }, { authData: auth });
    const rows = await db.rawQueryAll<{ action: string; actor: string; realm: string }>(
      `SELECT action, actor_id AS actor, realm_kind AS realm FROM security_events
        WHERE details->>'pause' = $1 ORDER BY action`,
      out.pause.id,
    );
    expect(rows).toEqual([
      { action: "token_revocation_check.paused", actor: OPERATOR, realm: "ops" },
      { action: "token_revocation_check.resumed", actor: OPERATOR, realm: "ops" },
    ]);
  });
});
