import { uuidv7 } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import { authAs, testSlug } from "#lib/testing";
import { db } from "../../../database/database";
import {
  cleanDetails,
  recordSecurityEvent,
  recordSecurityEventIn,
  recordSecurityEventOrThrow,
} from "../services/security-events-store.service";

/*
 * Sign-in by realm, step f: security events keep words and counts only, the person reads their
 * own, and a realm's events are its administrators' (another organization's owner: not_found).
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

describe("security events", () => {
  it("keeps words and counts, never an address or free text", () => {
    expect(
      cleanDetails({
        method: "password",
        count: 3,
        ok: true,
        email: "sara@example.org",
        note: "two words",
        token: "a".repeat(80),
      }),
    ).toEqual({ method: "password", count: 3, ok: true });
  });

  it("shows a person their own events and nobody else's", async () => {
    const me = (
      await identity.createUser({
        email: `${testSlug("se")}@example.test`,
        name: "Sec Events",
        password: null,
        givenName: "Sec",
        familyName: "Events",
        verified: true,
      })
    ).userId;
    const other = (
      await identity.createUser({
        email: `${testSlug("so")}@example.test`,
        name: "Other",
        password: null,
        givenName: "Other",
        familyName: "Person",
        verified: true,
      })
    ).userId;
    await recordSecurityEvent({
      action: "step_up.succeeded",
      actorId: me,
      details: { factor: "totp" },
    });
    await recordSecurityEvent({ action: "passkey.added", actorId: other });
    const mine = await identity.mySecurityEvents(
      {},
      { authData: authAs({ tenantID: null, userID: me, name: "Sec" }) },
    );
    expect(mine.events.map((e) => e.action)).toEqual(["step_up.succeeded"]);
    expect(mine.events[0]!.details).toEqual({ factor: "totp" });
    expect(
      await code(
        identity.organizationSecurityEvents(
          { id: "acc_nonsense" },
          { authData: authAs({ tenantID: null, userID: me, name: "Sec" }) },
        ),
      ),
    ).toBe("not_found");
  });
});

/*
 * ACA-2640: the details are stored as a jsonb OBJECT (they were a jsonb string holding the
 * object's JSON), so SQL reads a key; a row stored the old way still reads as its object, and a
 * value that is not one reads as no details, never an error.
 */
describe("security event details (ACA-2640)", () => {
  async function someone(tag: string) {
    return (
      await identity.createUser({
        email: `${testSlug(tag)}@example.test`,
        name: `${tag} Events`,
        password: null,
        givenName: tag,
        familyName: "Events",
        verified: true,
      })
    ).userId;
  }

  /** The newest event of an action for a person: its jsonb type, `details->>'reason'`, value. */
  async function stored(actorId: string, action: string) {
    return db.queryRow<{ kind: string; reason: string | null; details: unknown }>`
      SELECT jsonb_typeof(details) AS kind, details->>'reason' AS reason, details
      FROM security_events WHERE actor_id = ${actorId} AND action = ${action}
      ORDER BY at DESC LIMIT 1`;
  }

  const signedIn = (userID: string) => ({
    authData: authAs({ tenantID: null, userID, name: "Sec" }),
  });

  it("stores the details as an object that SQL reads by key, through both writers", async () => {
    const me = await someone("sdo");
    await recordSecurityEventOrThrow({
      action: "sign_in.refused",
      actorId: me,
      realm: { kind: "organization", id: "acc_details_object" },
      details: { reason: "organization_sso_required", method: "other", tries: 2, ok: false },
    });
    await recordSecurityEvent({
      action: "step_up.failed",
      actorId: me,
      details: { reason: "wrong_code" },
    });
    await recordSecurityEvent({ action: "passkey.added", actorId: me });

    expect(await stored(me, "sign_in.refused")).toEqual({
      kind: "object",
      reason: "organization_sso_required",
      details: { reason: "organization_sso_required", method: "other", tries: 2, ok: false },
    });
    expect(await stored(me, "step_up.failed")).toEqual({
      kind: "object",
      reason: "wrong_code",
      details: { reason: "wrong_code" },
    });
    // No details: an empty object, not the string "{}".
    expect(await stored(me, "passkey.added")).toEqual({
      kind: "object",
      reason: null,
      details: {},
    });

    const byKey = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM security_events
      WHERE actor_id = ${me} AND details->>'reason' = 'organization_sso_required'
        AND (details->>'tries')::int = 2 AND (details->'ok') = 'false'::jsonb`;
    expect(byKey?.n).toBe(1);
    const strings = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM security_events
      WHERE actor_id = ${me} AND jsonb_typeof(details) <> 'object'`;
    expect(strings?.n).toBe(0);

    // Written within the same moment: compared by action, not by time.
    const mine = await identity.mySecurityEvents({}, signedIn(me));
    const byAction = mine.events
      .map((e): [string, Record<string, unknown>] => [e.action, e.details])
      .sort(([a], [b]) => a.localeCompare(b));
    expect(byAction).toEqual([
      ["passkey.added", {}],
      [
        "sign_in.refused",
        { reason: "organization_sso_required", method: "other", tries: 2, ok: false },
      ],
      ["step_up.failed", { reason: "wrong_code" }],
    ]);
  });

  it("stores the details as an object when written inside a transaction (recordSecurityEventIn)", async () => {
    const me = await someone("sdt");
    const tx = await db.begin();
    try {
      await recordSecurityEventIn(tx, {
        action: "step_up.failed",
        actorId: me,
        details: { reason: "wrong_code", tries: 1 },
      });
      await tx.commit();
    } catch (e) {
      await tx.rollback();
      throw e;
    }
    expect(await stored(me, "step_up.failed")).toEqual({
      kind: "object",
      reason: "wrong_code",
      details: { reason: "wrong_code", tries: 1 },
    });
  });

  it("reads a row stored the old way as its object, and any other value as no details", async () => {
    const me = await someone("sdl");
    const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000);
    // Exactly what the old writer stored: a jsonb string holding the object's JSON.
    await db.exec`
      INSERT INTO security_events (id, action, actor_id, details, at)
      VALUES (${uuidv7()}, 'step_up.succeeded', ${me},
        to_jsonb(${JSON.stringify({ factor: "totp", tries: 1 })}::text), ${at(5)})`;
    // Values no writer makes, read without an error: unparsable text, an array in a string, a
    // string in a string (parsed once only), a bare array, a number.
    await db.exec`
      INSERT INTO security_events (id, action, actor_id, details, at)
      VALUES (${uuidv7()}, 'step_up.failed', ${me}, to_jsonb(${"not json {"}::text), ${at(4)})`;
    await db.exec`
      INSERT INTO security_events (id, action, actor_id, details, at)
      VALUES (${uuidv7()}, 'passkey.added', ${me}, to_jsonb(${"[1,2]"}::text), ${at(3)})`;
    await db.exec`
      INSERT INTO security_events (id, action, actor_id, details, at)
      VALUES (${uuidv7()}, 'passkey.removed', ${me},
        to_jsonb(${JSON.stringify(JSON.stringify({ factor: "totp" }))}::text), ${at(2)})`;
    await db.exec`
      INSERT INTO security_events (id, action, actor_id, details, at)
      VALUES (${uuidv7()}, 'session.revoked', ${me}, '[1,2]'::jsonb, ${at(1)})`;
    await db.exec`
      INSERT INTO security_events (id, action, actor_id, details, at)
      VALUES (${uuidv7()}, 'session.locked', ${me}, '7'::jsonb, ${at(0.5)})`;
    // And one written now, to show both shapes list side by side.
    await recordSecurityEvent({ action: "session.unlocked", actorId: me, details: { way: "pin" } });

    const mine = await identity.mySecurityEvents({}, signedIn(me));
    expect(mine.events.map((e) => [e.action, e.details])).toEqual([
      ["session.unlocked", { way: "pin" }],
      ["session.locked", {}],
      ["session.revoked", {}],
      ["passkey.removed", {}],
      ["passkey.added", {}],
      ["step_up.failed", {}],
      ["step_up.succeeded", { factor: "totp", tries: 1 }],
    ]);
  });
});
