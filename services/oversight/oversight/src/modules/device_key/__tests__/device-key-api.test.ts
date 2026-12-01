import { newPublicId } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { oversight } from "~encore/clients";

import { authAs, grant } from "../../../../../../platform/service-kit/testing";
import { withAuthority } from "../../oversight/functions/authority-context";
import { DEVICE_KEY_ID, isDeviceKeyValue } from "../functions/device-key";
import { getOrm } from "../../../database/orm";
import { newAuthorityId, officialAs } from "../../../__tests__/testing";

/*
 * The inspector's device key on the wire (ACA-860, row IN-7): only an inspector gets one, their own; the
 * same key until its rotation and the previous one beside the new for 14 days; sealed at rest, never in
 * the clear; authorities never see each other's keys (RLS fail-closed); a key that will not open is
 * replaced; and the purge job deletes what is past its last usable day with one system line.
 */

const DAY = 86_400_000;

async function refusal(
  p: Promise<unknown>,
): Promise<{ code: unknown; stable: string | undefined }> {
  const caught = await p.then(
    () => null,
    (e: unknown) => e,
  );
  if (caught === null || typeof caught !== "object") throw new Error("expected a refusal");
  return {
    code: "code" in caught ? caught.code : undefined,
    stable: stableCodeIn("details" in caught ? caught.details : undefined),
  };
}

const count = async (sql: string) => {
  const rows = await (await getOrm()).em.fork().getConnection().execute<{ n: number }[]>(sql);
  return rows[0]?.n;
};

/** Runs SQL as one authority (the test's way to age a key or read what the store holds). */
async function asAuthority<T>(authorityId: string, sql: string, params: unknown[] = []) {
  return withAuthority(await getOrm(), authorityId, (em) => em.execute<T[]>(sql, params));
}

const linesOf = async (authorityId: string, whatKey: string) =>
  (
    await asAuthority<{ n: number }>(
      authorityId,
      `SELECT count(*)::int AS n FROM authority_audit_lines WHERE what_key = ?`,
      [whatKey],
    )
  )[0]?.n;

/** Moves an official's slot back in time: drawn `issuedDaysAgo` days ago, rotating `rotateDaysAgo` days ago. */
async function age(
  authorityId: string,
  officialId: string,
  slot: "current" | "previous",
  issuedDaysAgo: number,
  rotateDaysAgo: number,
) {
  const now = Date.now();
  const issued = new Date(now - issuedDaysAgo * DAY);
  await asAuthority(
    authorityId,
    `UPDATE inspector_device_keys
        SET issued_at = ?, rotate_at = ?, retired_at = ?
      WHERE official_id = ? AND slot = ?`,
    // Only a previous key has retired. Chosen here, not in a SQL CASE: Postgres types a bare
    // parameter inside CASE as text, which a timestamptz column refuses.
    [
      issued,
      new Date(now - rotateDaysAgo * DAY),
      slot === "previous" ? issued : null,
      officialId,
      slot,
    ],
  );
}

describe("oversight inspector device key", () => {
  const A = newAuthorityId();
  const B = newAuthorityId();

  it("hands an inspector a fresh 32-byte key of their own, kept for 12 hours at most", async () => {
    const inspector = officialAs({ authorityID: A, role: "inspector" });
    const before = Date.now();
    const k = await oversight.getInspectorDeviceKey({ authData: inspector });
    expect(k.keyId).toMatch(DEVICE_KEY_ID);
    expect(isDeviceKeyValue(k.key)).toBe(true);
    expect(k.officialId).toBe(inspector.userID);
    expect(k.previous).toBeNull();
    const expires = Date.parse(k.expiresAt);
    expect(expires).toBeGreaterThan(before);
    expect(expires).toBeLessThanOrEqual(Date.now() + 12 * 3_600_000);
    expect(Date.parse(k.issuedAt)).toBeGreaterThanOrEqual(before - 1000);
    expect(await linesOf(A, "oversight.audit.text.device_key_issued")).toBe(1);
  });

  it("answers the same key again, and writes no second line", async () => {
    const authority = newAuthorityId();
    const inspector = officialAs({ authorityID: authority, role: "inspector" });
    const first = await oversight.getInspectorDeviceKey({ authData: inspector });
    const again = await oversight.getInspectorDeviceKey({ authData: inspector });
    expect(again.keyId).toBe(first.keyId);
    expect(again.key).toBe(first.key);
    expect(again.issuedAt).toBe(first.issuedAt);
    expect(await linesOf(authority, "oversight.audit.text.device_key_issued")).toBe(1);
  });

  it("two tabs asking at once get one key", async () => {
    const authority = newAuthorityId();
    const inspector = officialAs({ authorityID: authority, role: "inspector" });
    const answers = await Promise.all(
      [0, 1, 2, 3].map(() => oversight.getInspectorDeviceKey({ authData: inspector })),
    );
    expect(new Set(answers.map((a) => a.keyId)).size).toBe(1);
    expect(await linesOf(authority, "oversight.audit.text.device_key_issued")).toBe(1);
  });

  it("each official has their own key, in each authority", async () => {
    const one = officialAs({ authorityID: A, role: "inspector" });
    const two = officialAs({ authorityID: A, role: "inspector" });
    // The same person, an official of a second authority too.
    const inB = { ...officialAs({ authorityID: B, role: "inspector" }), userID: one.userID };
    const k1 = await oversight.getInspectorDeviceKey({ authData: one });
    const k2 = await oversight.getInspectorDeviceKey({ authData: two });
    const k3 = await oversight.getInspectorDeviceKey({ authData: inB });
    expect(new Set([k1.keyId, k2.keyId, k3.keyId]).size).toBe(3);
    expect(new Set([k1.key, k2.key, k3.key]).size).toBe(3);
    expect(k3.officialId).toBe(one.userID);
  });

  it("refuses every role that does not carry out visits, and anyone who is not an official", async () => {
    for (const role of [
      "chairman",
      "head_of_licensing",
      "safeguarding_lead",
      "analyst",
      "technical_director",
      "call_centre",
      "auditor",
    ]) {
      const r = await refusal(
        oversight.getInspectorDeviceKey({ authData: officialAs({ authorityID: A, role }) }),
      );
      expect(r, role).toEqual({ code: "permission_denied", stable: "missing_permission" });
    }
    const member = authAs({ tenantID: newPublicId("tenant"), grants: [grant("owner", "root")] });
    const r = await refusal(oversight.getInspectorDeviceKey({ authData: member }));
    expect(r.code).toBe("not_found");
  });

  it("keeps the key sealed at rest: no value in the clear, bound to its row", async () => {
    const authority = newAuthorityId();
    const inspector = officialAs({ authorityID: authority, role: "inspector" });
    const k = await oversight.getInspectorDeviceKey({ authData: inspector });
    const rows = await asAuthority<{ key_blob: string; key_id: string; seal_key_id: string }>(
      authority,
      `SELECT key_blob, key_id, seal_key_id FROM inspector_device_keys WHERE official_id = ?`,
      [inspector.userID],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.key_id).toBe(k.keyId);
    expect(rows[0]?.key_blob).not.toContain(k.key);
    expect(
      Buffer.from(rows[0]?.key_blob ?? "", "base64").includes(Buffer.from(k.key, "base64url")),
    ).toBe(false);
  });

  it("a key moved to another official's row does not open: that official gets a new key", async () => {
    const authority = newAuthorityId();
    const x = officialAs({ authorityID: authority, role: "inspector" });
    const y = officialAs({ authorityID: authority, role: "inspector" });
    const kx = await oversight.getInspectorDeviceKey({ authData: x });
    const ky = await oversight.getInspectorDeviceKey({ authData: y });
    await asAuthority(
      authority,
      `UPDATE inspector_device_keys
          SET key_blob = (SELECT key_blob FROM inspector_device_keys WHERE official_id = ? AND slot = 'current')
        WHERE official_id = ? AND slot = 'current'`,
      [x.userID, y.userID],
    );
    const again = await oversight.getInspectorDeviceKey({ authData: y });
    expect(again.keyId).not.toBe(ky.keyId);
    expect(again.key).not.toBe(kx.key);
    expect(again.key).not.toBe(ky.key);
    expect(isDeviceKeyValue(again.key)).toBe(true);
  });

  it("rotates after 30 days and hands the old key beside the new one", async () => {
    const authority = newAuthorityId();
    const inspector = officialAs({ authorityID: authority, role: "inspector" });
    const old = await oversight.getInspectorDeviceKey({ authData: inspector });
    await age(authority, inspector.userID, "current", 31, 1);
    const next = await oversight.getInspectorDeviceKey({ authData: inspector });
    expect(next.keyId).not.toBe(old.keyId);
    expect(next.key).not.toBe(old.key);
    expect(next.previous).not.toBeNull();
    expect(next.previous?.keyId).toBe(old.keyId);
    expect(next.previous?.key).toBe(old.key);
    expect(Date.parse(next.previous?.retiredAt ?? "")).toBeGreaterThan(Date.now() - 60_000);
    expect(await linesOf(authority, "oversight.audit.text.device_key_rotated")).toBe(1);
    // The same pair until the previous key's last usable day.
    const again = await oversight.getInspectorDeviceKey({ authData: inspector });
    expect(again.keyId).toBe(next.keyId);
    expect(again.previous?.keyId).toBe(old.keyId);
    expect(await linesOf(authority, "oversight.audit.text.device_key_rotated")).toBe(1);
  });

  it("stops handing the previous key 14 days after its rotation, and deletes it", async () => {
    const authority = newAuthorityId();
    const inspector = officialAs({ authorityID: authority, role: "inspector" });
    await oversight.getInspectorDeviceKey({ authData: inspector });
    await age(authority, inspector.userID, "current", 31, 1);
    const next = await oversight.getInspectorDeviceKey({ authData: inspector });
    expect(next.previous).not.toBeNull();
    await age(authority, inspector.userID, "previous", 45, 15);
    const later = await oversight.getInspectorDeviceKey({ authData: inspector });
    expect(later.keyId).toBe(next.keyId);
    expect(later.previous).toBeNull();
    const slots = await asAuthority<{ slot: string }>(
      authority,
      `SELECT slot FROM inspector_device_keys WHERE official_id = ?`,
      [inspector.userID],
    );
    expect(slots.map((s) => s.slot)).toEqual(["current"]);
  });

  it("a key asked for only after its last usable day is replaced, with no previous", async () => {
    const authority = newAuthorityId();
    const inspector = officialAs({ authorityID: authority, role: "inspector" });
    const old = await oversight.getInspectorDeviceKey({ authData: inspector });
    await age(authority, inspector.userID, "current", 50, 20);
    const next = await oversight.getInspectorDeviceKey({ authData: inspector });
    expect(next.keyId).not.toBe(old.keyId);
    expect(next.previous).toBeNull();
    const rows = await asAuthority<{ slot: string; key_id: string }>(
      authority,
      `SELECT slot, key_id FROM inspector_device_keys WHERE official_id = ?`,
      [inspector.userID],
    );
    expect(rows).toEqual([{ slot: "current", key_id: next.keyId }]);
    expect(await linesOf(authority, "oversight.audit.text.device_key_rotated")).toBe(1);
  });

  it("RLS fail-closed: no key is read outside withAuthority, and B never sees A's", async () => {
    const inspector = officialAs({ authorityID: A, role: "inspector" });
    await oversight.getInspectorDeviceKey({ authData: inspector });
    expect(await count("SELECT count(*)::int AS n FROM inspector_device_keys")).toBe(0);
    const seenFromB = await asAuthority<{ n: number }>(
      B,
      `SELECT count(*)::int AS n FROM inspector_device_keys WHERE official_id = ?`,
      [inspector.userID],
    );
    expect(seenFromB[0]?.n).toBe(0);
    await expect(
      asAuthority(
        B,
        `INSERT INTO inspector_device_keys
           (authority_id, official_id, slot, key_id, seal_key_id, key_blob, issued_at, rotate_at)
         VALUES (?, ?, 'current', 'dk-0123456789abcdef01234567', 'dev', 'eA==', now(), now() + interval '1 day')`,
        [A, newPublicId("user")],
      ),
    ).rejects.toThrow();
  });

  it("the purge job deletes keys past their last usable day, with one system line", async () => {
    const authority = newAuthorityId();
    const kept = officialAs({ authorityID: authority, role: "inspector" });
    const spent = officialAs({ authorityID: authority, role: "inspector" });
    await oversight.getInspectorDeviceKey({ authData: kept });
    await oversight.getInspectorDeviceKey({ authData: spent });
    await age(authority, spent.userID, "current", 50, 20);
    const result = await oversight.runDeviceKeyPurge();
    expect(result.deleted).toBeGreaterThanOrEqual(1);
    expect(result.failed).toBe(0);
    const left = await asAuthority<{ official_id: string }>(
      authority,
      `SELECT official_id FROM inspector_device_keys`,
    );
    expect(left.map((r) => r.official_id)).toEqual([kept.userID]);
    expect(await linesOf(authority, "oversight.audit.text.device_keys_purged")).toBe(1);
    const lines = await asAuthority<{ actor_kind: string; what_params: { count: number } }>(
      authority,
      `SELECT actor_kind, what_params FROM authority_audit_lines
        WHERE what_key = 'oversight.audit.text.device_keys_purged'`,
    );
    expect(lines[0]).toMatchObject({ actor_kind: "system", what_params: { count: 1 } });
  });
});
