import { newPublicId } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { safety, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../lib/testing";

/*
 * `staffCover` (W13, ACA-1358): the Workforce insight board's read of first aid, the safeguarding lead rota and lapsing
 * credentials, by user id. Words, booleans and dates only (never a reference or issuer); a user who is not on this academy's
 * staff directory answers false, never an error and never another academy's facts.
 */

const as = (a: AuthData) => ({ authData: a });

interface Academy {
  tenantId: string;
  owner: AuthData;
}

async function academy(prefix: string): Promise<Academy> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${prefix} group`,
    slug: testSlug(prefix),
    name: `${prefix} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  return {
    tenantId: t.tenantId,
    owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)], name: "Olivia" }),
  };
}

/** A staff member with a login, on safety's directory, with the credentials given. */
async function staff(
  w: Academy,
  name: string,
  creds: { kind: string; expiresOn: string }[],
): Promise<string> {
  const userId = authAs({ tenantID: w.tenantId }).userID;
  const staffId = newPublicId("staff");
  await safety.syncStaff({ staffId, userId, name, title: "Coach" }, as(w.owner));
  for (const c of creds)
    await safety.saveCredential(
      {
        idempotencyKey: idem(),
        staffId,
        kind: c.kind,
        issuer: "Test issuer",
        referenceLast4: "1234",
        issuedOn: "2020-01-01",
        expiresOn: c.expiresOn,
      },
      as(w.owner),
    );
  return userId;
}

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

let A: Academy;
let B: Academy;
let aider: string;
let lapsed: string;
let lead: string;
let foreign: string;

beforeAll(async () => {
  A = await academy("sca");
  B = await academy("scb");
  aider = await staff(A, "Aida Aider", [{ kind: "first_aid", expiresOn: "2099-01-01" }]);
  lapsed = await staff(A, "Lars Lapsed", [
    { kind: "first_aid", expiresOn: inDays(-3) },
    { kind: "background_check", expiresOn: inDays(5) },
  ]);
  lead = await staff(A, "Lea Lead", []);
  await safety.syncDslRota({ members: [{ userId: lead, name: "Lea Lead" }] }, as(A.owner));
  foreign = await staff(B, "Fay Foreign", [{ kind: "first_aid", expiresOn: "2099-01-01" }]);
  await safety.syncDslRota({ members: [{ userId: foreign, name: "Fay Foreign" }] }, as(B.owner));
});

describe("staffCover", () => {
  it("answers first aid, the lead rota and lapsing credentials by user id", async () => {
    const r = await safety.staffCover({ userIds: [aider, lapsed, lead] }, as(A.owner));
    const by = new Map(r.staff.map((s) => [s.userId, s]));
    expect(by.get(aider)).toEqual({
      userId: aider,
      firstAid: true,
      safeguardingLead: false,
      lapsing: [],
    });
    expect(by.get(lapsed)?.firstAid).toBe(false);
    expect(by.get(lapsed)?.lapsing).toEqual(
      expect.arrayContaining([
        { kind: "first_aid", status: "expired", expiresOn: inDays(-3) },
        { kind: "background_check", status: "expiring", expiresOn: inDays(5) },
      ]),
    );
    expect(by.get(lead)).toMatchObject({ firstAid: false, safeguardingLead: true, lapsing: [] });
  });

  it("never carries a reference, an issuer or a name", async () => {
    const r = await safety.staffCover({ userIds: [aider, lapsed, lead] }, as(A.owner));
    // Every string VALUE in the answer is checked against the whole forbidden set, on word boundaries: a value "Lea" or
    // "Lea Lead" still fails, while a key such as `safeguardingLead` is not a value and does not match.
    // The answer carries that key since 18354999d7 "feat(workforce): the insight board for today and a period, safety
    // staffCover (ACA-1358)" (safety internal.ts StaffCoverWire), which a match on the whole JSON text caught.
    const forbidden = /\b(1234|Test issuer|Aida|Lars|Lea)\b/;
    const values: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === "string") values.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(r);
    expect(values.length).toBeGreaterThan(0);
    expect(values.filter((v) => forbidden.test(v))).toEqual([]);
    // Words, booleans and dates only, pinned structurally: no other field can carry a name, an issuer or a reference.
    expect(Object.keys(r)).toEqual(["staff"]);
    expect(r.staff).toHaveLength(3);
    for (const s of r.staff) {
      expect(Object.keys(s).sort()).toEqual(["firstAid", "lapsing", "safeguardingLead", "userId"]);
      for (const l of s.lapsing)
        expect(Object.keys(l).sort()).toEqual(["expiresOn", "kind", "status"]);
    }
    expect(r.staff.flatMap((s) => s.lapsing)).toHaveLength(2);
  });

  it("answers false for another academy's people: no facts cross academies", async () => {
    const r = await safety.staffCover({ userIds: [foreign] }, as(A.owner));
    expect(r.staff).toEqual([
      { userId: foreign, firstAid: false, safeguardingLead: false, lapsing: [] },
    ]);
  });

  it("answers an empty list, and refuses more than 500 people at once", async () => {
    expect((await safety.staffCover({ userIds: [] }, as(A.owner))).staff).toEqual([]);
    const many = Array.from({ length: 501 }, () => authAs({ tenantID: A.tenantId }).userID);
    const err = await safety.staffCover({ userIds: many }, as(A.owner)).then(
      () => null,
      (e: unknown) => e as { code?: string; details?: unknown },
    );
    expect(err?.code).toBe("invalid_argument");
    expect(stableCodeIn(err?.details)).toBe("safety_staff_cover_at_most");
  });
});
