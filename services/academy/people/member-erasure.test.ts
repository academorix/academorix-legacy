import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import {
  erasureAudit,
  ERASED_FIRST_NAME,
  ERASED_LAST_NAME,
  erasedEmail,
  onAccountErased,
} from "./member-erasure";
import { getOrm } from "./orm";
import { buildTestWorld, draft, type TestWorld } from "./testing";

/*
 * A member's account erasure reaches the academies' records: the guardian's phone, email and
 * name copy go in every academy they appear in, an athlete's own login link is cleared, unused
 * invites are revoked and no longer hold the address; the child, the link, consents, custody
 * note and everything of other people stay. A redelivery changes nothing.
 */

let A: TestWorld;
let B: TestWorld;
const email = `era.${Math.random().toString(36).slice(2, 8)}@example.com`;
const coEmail = `co.${Math.random().toString(36).slice(2, 8)}@example.com`;
const otherEmail = `oth.${Math.random().toString(36).slice(2, 8)}@example.com`;

let erased = "";
let coGuardian = "";
let otherGuardian = "";
let childA = "";
let childB = "";
let otherChildA = "";
let loginAthlete = "";
let otherChildB = "";
let otherGuardianB = "";

const guardianInput = (e: string, first: string, phone: string) => ({
  firstName: first,
  lastName: "Nasser",
  email: e,
  phone,
  relationship: "mother",
  consents: { photo: true, medical: true },
  communication: { channels: ["whatsapp", "email"], language: "ar" },
});

const q = async <T>(w: TestWorld, sql: string, params: unknown[] = []) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) => em.execute<T[]>(sql, params));
const guardianRow = (w: TestWorld, userId: string) =>
  q<{ first_name: string; last_name: string; email: string; phone: string | null }>(
    w,
    `SELECT first_name, last_name, email, phone FROM guardians WHERE user_id = ?::uuid`,
    [fromPublicId("user", userId)],
  ).then((r) => r[0]);
const links = (w: TestWorld, athleteId: string) =>
  q<Record<string, unknown>>(
    w,
    `SELECT * FROM guardian_links WHERE athlete_id = ?::uuid ORDER BY user_id`,
    [fromPublicId("athlete", athleteId)],
  );
const athleteRow = (w: TestWorld, id: string) =>
  q<{ first_name: string; last_name: string; user_id: string | null; status: string }>(
    w,
    `SELECT first_name, last_name, user_id, status FROM athletes WHERE id = ?::uuid`,
    [fromPublicId("athlete", id)],
  ).then((r) => r[0]!);
const invites = (w: TestWorld, userId: string) =>
  q<{ status: string; guardian_email: string }>(
    w,
    `SELECT status, guardian_email FROM family_invites WHERE guardian_user_id = ?::uuid`,
    [fromPublicId("user", userId)],
  );
const born = (yearsAgo: number) => `${new Date().getUTCFullYear() - yearsAgo}-01-01`;

beforeAll(async () => {
  A = await buildTestWorld("erpa");
  B = await buildTestWorld("erpb");
  // Academy A: the erased member and a co-guardian of one child.
  const a1 = await people.createAthlete(
    draft(A.teams.u10.id, {
      guardians: [
        guardianInput(email, "Mona", "+971 50 111 2222"),
        guardianInput(coEmail, "Huda", "+971 50 333 4444"),
      ],
    }) as never,
    { authData: A.frontDesk },
  );
  childA = a1.athlete.id;
  erased = a1.guardians.find((g) => g.user.email === email)!.user.id;
  coGuardian = a1.guardians.find((g) => g.user.email === coEmail)!.user.id;
  // Another family in A.
  const a2 = await people.createAthlete(
    draft(A.teams.u10.id, {
      guardians: [guardianInput(otherEmail, "Sara", "+971 50 555 6666")],
    }) as never,
    { authData: A.frontDesk },
  );
  otherChildA = a2.athlete.id;
  otherGuardian = a2.guardians[0]!.user.id;
  // The erased member is also the login of a 15-year-old athlete in A.
  loginAthlete = (
    await people.createAthlete(
      draft(A.teams.swim.id, {
        athlete: { firstName: "Lina", lastName: "Selfa", dateOfBirth: born(15), gender: "female" },
        guardians: [guardianInput(coEmail, "Huda", "+971 50 333 4444")],
      }) as never,
      { authData: A.frontDesk },
    )
  ).athlete.id;
  await people.linkAthleteLogin({ athleteId: loginAthlete, userId: erased }, { authData: A.owner });
  // Academy B: the same member (same address), and another family.
  const b1 = await people.createAthlete(
    draft(B.teams.u10.id, {
      guardians: [guardianInput(email, "Mona", "+971 50 111 2222")],
    }) as never,
    { authData: B.frontDesk },
  );
  childB = b1.athlete.id;
  if (b1.guardians[0]!.user.id !== erased) throw new Error("same address must be the same user");
  const b2 = await people.createAthlete(
    draft(B.teams.u10.id, {
      guardians: [guardianInput(otherEmail, "Sara", "+971 50 555 6666")],
    }) as never,
    { authData: B.frontDesk },
  );
  otherChildB = b2.athlete.id;
  otherGuardianB = b2.guardians[0]!.user.id;
  if (otherGuardianB !== otherGuardian) throw new Error("same address must be the same user");
  // A consent decision and a custody note the academy keeps.
  await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
    em.execute(
      `UPDATE guardian_links SET custody_note = 'pickup by mother only',
              consent_log = '{"photo":{"by":"usr_x","at":"2026-01-01T00:00:00.000Z"}}'::jsonb
        WHERE athlete_id = ?::uuid AND user_id = ?::uuid`,
      [fromPublicId("athlete", childA), fromPublicId("user", erased)],
    ),
  );
});

describe("people: account erased", () => {
  it("clears the member's contact details in every academy and nothing else", async () => {
    expect((await guardianRow(A, erased))!.phone).toBe("+971 50 111 2222");
    const before = {
      linksA: await links(A, childA),
      linksB: await links(B, childB),
      childA: await athleteRow(A, childA),
      childB: await athleteRow(B, childB),
      co: await guardianRow(A, coGuardian),
      other: await guardianRow(A, otherGuardian),
      otherB: await guardianRow(B, otherGuardian),
      otherLinksA: await links(A, otherChildA),
      otherLinksB: await links(B, otherChildB),
      otherChildA: await athleteRow(A, otherChildA),
      otherChildB: await athleteRow(B, otherChildB),
    };

    const r = await onAccountErased({ version: 1, userId: erased });
    expect(r.tenants).toBe(2);

    for (const w of [A, B]) {
      expect(await guardianRow(w, erased)).toEqual({
        first_name: ERASED_FIRST_NAME,
        last_name: ERASED_LAST_NAME,
        email: erasedEmail(erased),
        phone: null,
      });
    }
    // Links, consents, the consent log, the custody note, the children: unchanged.
    expect(await links(A, childA)).toEqual(before.linksA);
    expect(await links(B, childB)).toEqual(before.linksB);
    expect((await links(A, childA)).find((l) => l.custody_note)?.custody_note).toBe(
      "pickup by mother only",
    );
    expect(await athleteRow(A, childA)).toEqual(before.childA);
    expect(await athleteRow(B, childB)).toEqual(before.childB);
    // The co-guardian and another family (in A and B) are untouched.
    expect(await guardianRow(A, coGuardian)).toEqual(before.co);
    expect(await guardianRow(A, otherGuardian)).toEqual(before.other);
    expect(await guardianRow(B, otherGuardian)).toEqual(before.otherB);
    expect(await links(A, otherChildA)).toEqual(before.otherLinksA);
    expect(await links(B, otherChildB)).toEqual(before.otherLinksB);
    expect(await athleteRow(A, otherChildA)).toEqual(before.otherChildA);
    expect(await athleteRow(B, otherChildB)).toEqual(before.otherChildB);
  });

  it("keeps no copy of the address on an invite and revokes unused ones", async () => {
    for (const w of [A, B])
      for (const i of await invites(w, erased)) {
        expect(i.guardian_email).toBe(erasedEmail(erased));
        expect(["revoked", "accepted", "expired"]).toContain(i.status);
      }
    // The co-guardian's invites still name their address.
    expect((await invites(A, coGuardian)).every((i) => i.guardian_email === coEmail)).toBe(true);
    const inbox = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM family_invite_inbox WHERE user_id = ?::uuid`,
        [fromPublicId("user", erased)],
      ),
    );
    expect(inbox[0]!.n).toBe(0);
  });

  it("clears the athlete's login link; that login then gets not_found on the profile", async () => {
    expect((await athleteRow(A, loginAthlete)).user_id).toBeNull();
    await expect(
      people.athleteProfile({ id: loginAthlete }, { authData: A.guardianAuth(erased) }),
    ).rejects.toMatchObject({ code: "not_found" });
    // The athlete's own record stays.
    expect((await athleteRow(A, loginAthlete)).first_name).toBe("Lina");
  });

  it("a redelivery changes nothing", async () => {
    const snap = async () => ({
      g: await guardianRow(A, erased),
      gb: await guardianRow(B, erased),
      i: await invites(A, erased),
      a: await athleteRow(A, loginAthlete),
    });
    const before = await snap();
    const r = await onAccountErased({ version: 1, userId: erased });
    expect(r).toEqual({ tenants: 0, rows: 0 });
    expect(await snap()).toEqual(before);
  });

  it("an unknown user changes nothing", async () => {
    expect(await onAccountErased({ version: 1, userId: newPublicId("user") })).toEqual({
      tenants: 0,
      rows: 0,
    });
  });

  it("the audit event carries the user id and counts only", () => {
    // Pub/Sub does not deliver to the audit service under `encore test`; the event is built by
    // one function, so its content is checked here.
    const ev = erasureAudit("ten_x", erased, {
      guardians: 1,
      registrations: 2,
      invites: 3,
      invitesRevoked: 1,
      athleteLogins: 1,
      root: "root",
    });
    expect(ev.action).toBe("people_member.erased");
    expect(ev.target).toEqual({ type: "user", id: erased, label: null });
    expect(ev.changes!.map((c) => typeof (c as { after?: unknown }).after)).toEqual(
      Array(5).fill("number"),
    );
    const text = JSON.stringify(ev);
    for (const v of [email, "Mona", "+971", "pickup by mother"]) expect(text).not.toContain(v);
  });
});
