import { randomUUID } from "node:crypto";

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { people } from "~encore/clients";

import {
  erasureAudit,
  ERASED_NAME,
  ERASED_FIRST_NAME,
  ERASED_LAST_NAME,
  erasedEmail,
  onAccountErased,
} from "../listeners/member-erasure.listener";
import { getOrm } from "../../../database/orm";
import { buildTestWorld, draft, type TestWorld } from "../../../__tests__/testing";
import type * as AuditPublish from "../../people/functions/audit-publish.function";

// Every audit this handler publishes is recorded (key + attempt); a test can make the next
// publish throw to stand in for an outage between two academies.
const published: string[] = [];
const publishPlan: { failAt: number | null; calls: number } = { failAt: null, calls: 0 };
vi.mock("../../people/functions/audit-publish.function", async (orig) => {
  const m = await orig<typeof AuditPublish>();
  return {
    ...m,
    recordSystemAudit: vi.fn(async (...args: Parameters<typeof m.recordSystemAudit>) => {
      const n = publishPlan.calls++;
      if (publishPlan.failAt === n) throw new Error("audit topic unavailable");
      await m.recordSystemAudit(...args);
      published.push(args[2].dedupeKey ?? "");
    }),
  };
});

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
let regOnly = "";
let waitOnly = "";
let pfUser = "";
const pfEmail = `pf.${Math.random().toString(36).slice(2, 8)}@example.com`;
const inviteStatesBefore: string[] = [];
const ids = {
  waitA: randomUUID(),
  offerA: randomUUID(),
  waitB: randomUUID(),
  waitOtherA: randomUUID(),
  offerOtherA: randomUUID(),
  waitOtherB: randomUUID(),
  regA: randomUUID(),
  regCoA: randomUUID(),
  regOnlyB: randomUUID(),
  waitOnlyA: randomUUID(),
  offerOnlyA: randomUUID(),
};

const guardianInput = (e: string, first: string, phone: string) => ({
  firstName: first,
  lastName: "Nasser",
  email: e,
  phone,
  relationship: "mother",
  // ACA-2584 (CTO ruling, FIG-88): staff never record a guardian's consent; none is sent.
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
const guardianJson = (userId: string, e: string, first: string, phone: string) =>
  JSON.stringify({ userId, firstName: first, lastName: "Nasser", email: e, phone });
const insertRegistration = (w: TestWorld, id: string, guardian: string) =>
  q(
    w,
    `INSERT INTO registrations (id, tenant_id, scope_id, scope_path, channel, status, submitted_at,
                                child, guardian, sport_key, marketing_consent)
     VALUES (?::uuid, ?::uuid, ?::uuid, ?::ltree, 'public_link', 'submitted', now(),
             '{"firstName":"Kid"}'::jsonb, ?::jsonb, 'football', false)`,
    [
      id,
      fromPublicId("tenant", w.tenantId),
      fromPublicId("scope", w.rootScopeId),
      w.rootPath,
      guardian,
    ],
  );
const insertWaitlist = (w: TestWorld, id: string, userId: string, name: string) =>
  q(
    w,
    `INSERT INTO waitlist_entries (id, tenant_id, scope_id, scope_path, team_id, child,
                                   guardian_user_id, guardian_name, priority, status, joined_at,
                                   updated_at)
     VALUES (?::uuid, ?::uuid, ?::uuid, ?::ltree, ?::uuid, '{"firstName":"Kid"}'::jsonb, ?::uuid, ?,
             'standard', 'waiting', now(), now())`,
    [
      id,
      fromPublicId("tenant", w.tenantId),
      fromPublicId("scope", w.teams.u10.scopeId),
      w.teams.u10.scopePath,
      fromPublicId("team", w.teams.u10.id),
      fromPublicId("user", userId),
      name,
    ],
  );
const insertOffer = (w: TestWorld, id: string, userId: string, name: string) =>
  q(
    w,
    `INSERT INTO offers (id, tenant_id, scope_id, scope_path, team_id, child, guardian_user_id,
                         guardian_name, origin, status, sent_at, expires_at)
     VALUES (?::uuid, ?::uuid, ?::uuid, ?::ltree, ?::uuid, '{"firstName":"Kid"}'::jsonb, ?::uuid, ?,
             'manual', 'sent', now(), now() + interval '3 days')`,
    [
      id,
      fromPublicId("tenant", w.tenantId),
      fromPublicId("scope", w.teams.u10.scopeId),
      w.teams.u10.scopePath,
      fromPublicId("team", w.teams.u10.id),
      fromPublicId("user", userId),
      name,
    ],
  );
const insertInvite = (w: TestWorld, userId: string, e: string, status: "sent" | "held") =>
  q(
    w,
    `INSERT INTO family_invites (id, tenant_id, kind, athlete_ids, guardian_user_id, guardian_email,
                                 channel, token_hash, expires_at, status, resend_count, created_at,
                                 updated_at)
     VALUES (?::uuid, ?::uuid, 'guardian', ARRAY[]::uuid[], ?::uuid, ?, 'email', ?,
             now() + interval '7 days', ?, 0, now(), now())`,
    [
      randomUUID(),
      fromPublicId("tenant", w.tenantId),
      fromPublicId("user", userId),
      e,
      `sentinel-invite-${randomUUID()}-never-printed`,
      status,
    ],
  );
const waitRow = (w: TestWorld, id: string) =>
  q<{ guardian_name: string }>(w, `SELECT guardian_name FROM waitlist_entries WHERE id = ?::uuid`, [
    id,
  ]).then((r) => r[0]!.guardian_name);
const offerRow = (w: TestWorld, id: string) =>
  q<{ guardian_name: string }>(w, `SELECT guardian_name FROM offers WHERE id = ?::uuid`, [id]).then(
    (r) => r[0]!.guardian_name,
  );
const regRow = (w: TestWorld, id: string) =>
  q<{ guardian: Record<string, unknown> }>(
    w,
    `SELECT guardian FROM registrations WHERE id = ?::uuid`,
    [id],
  ).then((r) => r[0]!.guardian);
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
  // Invites nobody used: a sent one and a held one for the erased member, one for a co-guardian.
  await insertInvite(A, erased, email, "sent");
  await insertInvite(A, erased, email, "held");
  await insertInvite(A, coGuardian, coEmail, "sent");
  // Registrations, a waitlist entry and an offer in their own name (A and B), and the same of
  // other guardians (untouched).
  await insertRegistration(A, ids.regA, guardianJson(erased, email, "Mona", "+971 50 111 2222"));
  await insertRegistration(
    A,
    ids.regCoA,
    guardianJson(coGuardian, coEmail, "Huda", "+971 50 333 4444"),
  );
  await insertWaitlist(A, ids.waitA, erased, "Mona Nasser");
  await insertOffer(A, ids.offerA, erased, "Mona Nasser");
  await insertWaitlist(B, ids.waitB, erased, "Mona Nasser");
  await insertWaitlist(A, ids.waitOtherA, otherGuardian, "Sara Nasser");
  await insertOffer(A, ids.offerOtherA, otherGuardian, "Sara Nasser");
  await insertWaitlist(B, ids.waitOtherB, otherGuardian, "Sara Nasser");
  // Users the academies know only through a registration / only through a waitlist entry + offer.
  regOnly = newPublicId("user");
  await insertRegistration(
    B,
    ids.regOnlyB,
    guardianJson(regOnly, "ro@example.com", "Rita", "+971 50 000 1"),
  );
  waitOnly = newPublicId("user");
  await insertWaitlist(A, ids.waitOnlyA, waitOnly, "Wanda Nasser");
  await insertOffer(A, ids.offerOnlyA, waitOnly, "Wanda Nasser");
  // A member in both academies for the partial-failure test.
  const pfA = await people.createAthlete(
    draft(A.teams.u10.id, {
      guardians: [guardianInput(pfEmail, "Pia", "+971 50 777 8888")],
    }) as never,
    { authData: A.frontDesk },
  );
  pfUser = pfA.guardians[0]!.user.id;
  await people.createAthlete(
    draft(B.teams.u10.id, {
      guardians: [guardianInput(pfEmail, "Pia", "+971 50 777 8888")],
    }) as never,
    { authData: B.frontDesk },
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

    inviteStatesBefore.push(...(await invites(A, erased)).map((i) => i.status));
    expect(inviteStatesBefore).toEqual(expect.arrayContaining(["sent", "held"]));
    const untouched = {
      regCo: await regRow(A, ids.regCoA),
      waitOther: await waitRow(A, ids.waitOtherA),
      waitOtherB: await waitRow(B, ids.waitOtherB),
      offerOther: await offerRow(A, ids.offerOtherA),
      coInvites: await invites(A, coGuardian),
    };
    expect(await regRow(A, ids.regA)).toMatchObject({ phone: "+971 50 111 2222" });

    const r = await onAccountErased({ version: 1, userId: erased });
    expect(r.tenants).toBe(2);

    // registrations.guardian: contact copy rewritten, the user id stays.
    expect(await regRow(A, ids.regA)).toEqual({
      userId: erased,
      firstName: ERASED_FIRST_NAME,
      lastName: ERASED_LAST_NAME,
      email: erasedEmail(erased),
      phone: null,
    });
    // waitlist entries and offers: the name copy goes, in both academies.
    expect(await waitRow(A, ids.waitA)).toBe(ERASED_NAME);
    expect(await offerRow(A, ids.offerA)).toBe(ERASED_NAME);
    expect(await waitRow(B, ids.waitB)).toBe(ERASED_NAME);
    // Other guardians' registration, waitlist, offer and invites: untouched (A and B).
    expect(await regRow(A, ids.regCoA)).toEqual(untouched.regCo);
    expect(await waitRow(A, ids.waitOtherA)).toBe(untouched.waitOther);
    expect(await waitRow(B, ids.waitOtherB)).toBe(untouched.waitOtherB);
    expect(await offerRow(A, ids.offerOtherA)).toBe(untouched.offerOther);
    expect(await invites(A, coGuardian)).toEqual(untouched.coInvites);
    // The sole primary guardian of a child keeps the primary flag and the first contact slot.
    const solo = (await links(B, childB)).find((l) => l.user_id === fromPublicId("user", erased))!;
    expect(solo.is_primary).toBe(true);
    expect(solo.contact_order).toBe(1);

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
    // The erased member did have unused invites; now none is open and none keeps the address.
    expect(inviteStatesBefore).toEqual(expect.arrayContaining(["sent", "held"]));
    const after = await invites(A, erased);
    expect(after.length).toBeGreaterThanOrEqual(2);
    for (const w of [A, B])
      for (const i of await invites(w, erased)) {
        expect(i.guardian_email).toBe(erasedEmail(erased));
        expect(["revoked", "accepted", "expired"]).toContain(i.status);
      }
    expect(after.filter((i) => i.status === "revoked").length).toBeGreaterThanOrEqual(2);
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
      waitlistEntries: 1,
      offers: 1,
      root: "root",
    });
    expect(ev.action).toBe("people_member.erased");
    expect(ev.target).toEqual({ type: "user", id: erased, label: null });
    expect(ev.changes!.map((c) => typeof (c as { after?: unknown }).after)).toEqual(
      Array(7).fill("number"),
    );
    const text = JSON.stringify(ev);
    for (const v of [email, "Mona", "Nasser", "+971", "pickup by mother"])
      expect(text).not.toContain(v);
  });

  it("finds an academy that holds only a registration", async () => {
    const r = await onAccountErased({ version: 1, userId: regOnly });
    expect(r).toEqual({ tenants: 1, rows: 1 });
    expect(await regRow(B, ids.regOnlyB)).toEqual({
      userId: regOnly,
      firstName: ERASED_FIRST_NAME,
      lastName: ERASED_LAST_NAME,
      email: erasedEmail(regOnly),
      phone: null,
    });
  });

  it("finds an academy that holds only a waitlist entry and an offer", async () => {
    const r = await onAccountErased({ version: 1, userId: waitOnly });
    expect(r).toEqual({ tenants: 1, rows: 2 });
    expect(await waitRow(A, ids.waitOnlyA)).toBe(ERASED_NAME);
    expect(await offerRow(A, ids.offerOnlyA)).toBe(ERASED_NAME);
    expect(await onAccountErased({ version: 1, userId: waitOnly })).toEqual({
      tenants: 0,
      rows: 0,
    });
  });

  it("a message with another version changes nothing", async () => {
    const before = await guardianRow(A, pfUser);
    expect(before!.phone).toBe("+971 50 777 8888");
    const r = await onAccountErased({ version: 2, userId: pfUser } as never);
    expect(r).toEqual({ tenants: 0, rows: 0 });
    expect(await guardianRow(A, pfUser)).toEqual(before);
  });

  it("a failure in the second academy throws, rolls it back, and a re-run completes it", async () => {
    published.length = 0;
    publishPlan.calls = 0;
    publishPlan.failAt = 1; // the second academy's audit publish
    await expect(onAccountErased({ version: 1, userId: pfUser })).rejects.toThrow(
      "audit topic unavailable",
    );
    publishPlan.failAt = null;
    const keys = published.filter((k) => k.endsWith(`:${pfUser}`));
    expect(keys).toHaveLength(1); // the first academy's audit went out once
    const doneTenant = keys[0]!.split(":")[1]!;
    const [first, second] = doneTenant === A.tenantId ? [A, B] : [B, A];
    expect((await guardianRow(first, pfUser))!.phone).toBeNull();
    // The second academy's change rolled back with the failed publish.
    expect((await guardianRow(second, pfUser))!.phone).toBe("+971 50 777 8888");

    const again = await onAccountErased({ version: 1, userId: pfUser });
    expect(again.tenants).toBe(1); // only the academy still holding the details
    expect((await guardianRow(second, pfUser))!.phone).toBeNull();
    const all = published.filter((k) => k.endsWith(`:${pfUser}`));
    expect(all.sort()).toEqual(
      [`people.erased:${A.tenantId}:${pfUser}`, `people.erased:${B.tenantId}:${pfUser}`].sort(),
    );
  });
});
