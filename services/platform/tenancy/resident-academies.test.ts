import { stableCodeIn } from "@academorix/domain";
import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people, tenancy } from "~encore/clients";

import { buildTestWorld, draft, type TestWorld } from "../../academy/people/testing";
import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { getOrm } from "./orm";
import { memberDataIn } from "./resident-academies-rule";

/*
 * ACA-1497 (ADR 0077): resident academies, "rent not hire" — the isolation test the CTO decision
 * asks for, holding the owner's three-point rule:
 *   1. the host academy sees only the booking (here: the agreement carries the resident's public
 *      name and status, nothing about its members);
 *   2. no member, guardian or athlete data crosses between the academies, in either answer, and a
 *      third academy sees and changes nothing (not_found, no existence leak);
 *   3. an athlete's record crosses only with that child's guardian's consent for THAT academy,
 *      recorded with who, when and the wording version; a withdrawal stops it.
 * Plus RLS fail-closed on both tables. Tests written for box-green (encore test).
 */

const as = (a: AuthData) => ({ authData: a });

async function fail(p: Promise<unknown>): Promise<{ code: string; stable?: string }> {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return { code: err.code ?? String(e), stable: stableCodeIn(err.details) };
  }
  return { code: "ok" };
}

async function academy(tag: string) {
  const slug = testSlug(tag);
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug,
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({
    tenantID: t.tenantId,
    grants: [grant("owner", t.rootPath)],
    name: "Olivia",
  });
  return { ...t, slug, owner, name: `${tag} academy` };
}

async function slugOf(tenantId: string): Promise<string> {
  const [r] = await withGlobal(await getOrm(), (em) =>
    em.execute<{ slug: string }[]>(`SELECT slug FROM tenants WHERE id = ?::uuid`, [
      fromPublicId("tenant", tenantId),
    ]),
  );
  return r!.slug;
}

describe("resident academies (ACA-1497): isolation and the owner's three-point rule", () => {
  let host: Awaited<ReturnType<typeof academy>>;
  let other: Awaited<ReturnType<typeof academy>>;
  let R: TestWorld;
  let rOwner: AuthData;
  let agreementId: string;
  let athleteId: string;
  let guardian: AuthData;

  beforeAll(async () => {
    host = await academy("rhost");
    other = await academy("rthird");
    R = await buildTestWorld("rres");
    rOwner = R.owner;
    const created = await people.createAthlete(draft(R.teams.u10.id) as never, as(R.frontDesk));
    athleteId = created.athlete.id;
    const g = created.guardians[0]!.userId;
    await R.claim(g);
    guardian = R.guardianAuth(g, "Mona");
  });

  it("the host invites the resident by its workspace address; both see it as invited", async () => {
    const slug = await slugOf(R.tenantId);
    const h = await tenancy.inviteResidentAcademy({ idempotencyKey: idem(), slug }, as(host.owner));
    expect(h.agreements).toHaveLength(1);
    const mine = h.agreements[0]!;
    expect(mine).toMatchObject({ role: "host", status: "invited", academyName: "rres academy" });
    expect(mine.canAccept).toBe(false);
    agreementId = mine.id;

    const r = await tenancy.listResidentAgreements(as(rOwner));
    expect(r.agreements).toHaveLength(1);
    expect(r.agreements[0]).toMatchObject({
      id: agreementId,
      role: "resident",
      status: "invited",
      academyName: host.name,
      canAccept: true,
      canDecline: true,
    });
  });

  it("a second open agreement between the same two academies is refused", async () => {
    const slug = await slugOf(R.tenantId);
    expect(
      await fail(tenancy.inviteResidentAcademy({ idempotencyKey: idem(), slug }, as(host.owner))),
    ).toMatchObject({ code: "already_exists", stable: "tenancy_resident_already_open" });
  });

  it("an unknown address is not_found; an academy can't host itself", async () => {
    expect(
      await fail(
        tenancy.inviteResidentAcademy(
          { idempotencyKey: idem(), slug: "nosuchacademyzz9" },
          as(host.owner),
        ),
      ),
    ).toMatchObject({ code: "not_found", stable: "tenancy_resident_not_found" });
    expect(
      await fail(
        tenancy.inviteResidentAcademy({ idempotencyKey: idem(), slug: host.slug }, as(host.owner)),
      ),
    ).toMatchObject({ stable: "tenancy_resident_same_academy" });
  });

  it("only the resident accepts; the host can't accept its own invitation", async () => {
    expect(
      await fail(
        tenancy.acceptResidentAgreement(
          { idempotencyKey: idem(), id: agreementId },
          as(host.owner),
        ),
      ),
    ).toMatchObject({ stable: "tenancy_resident_not_allowed" });
    const r = await tenancy.acceptResidentAgreement(
      { idempotencyKey: idem(), id: agreementId },
      as(rOwner),
    );
    expect(r.agreements[0]).toMatchObject({ status: "active", canAccept: false, canEnd: true });
    const h = await tenancy.listResidentAgreements(as(host.owner));
    expect(h.agreements[0]).toMatchObject({ status: "active", role: "host" });
    expect(h.agreements[0]!.acceptedAt).not.toBeNull();
  });

  it("rule 1 + 2: neither side's answer carries the other academy's members", async () => {
    const h = await tenancy.listResidentAgreements(as(host.owner));
    const r = await tenancy.listResidentAgreements(as(rOwner));
    expect(memberDataIn(h)).toEqual([]);
    expect(memberDataIn(r)).toEqual([]);
    // The host's row carries the resident's public name only; the user who accepted stays in R.
    const rows = await withTenant(await getOrm(), { tenantID: host.tenantId }, (em) =>
      em.execute<{ changed_by: string | null }[]>(
        `SELECT changed_by::text FROM resident_agreements WHERE id = ?::uuid`,
        [fromPublicId("residentAgreement", agreementId)],
      ),
    );
    expect(rows[0]!.changed_by).toBeNull();
  });

  it("a third academy lists nothing and can't accept, decline or end the agreement", async () => {
    expect((await tenancy.listResidentAgreements(as(other.owner))).agreements).toEqual([]);
    for (const call of [
      tenancy.acceptResidentAgreement,
      tenancy.declineResidentAgreement,
      tenancy.endResidentAgreement,
    ])
      expect(
        await fail(call({ idempotencyKey: idem(), id: agreementId }, as(other.owner))),
      ).toMatchObject({ code: "not_found", stable: "tenancy_resident_not_found" });
  });

  it("staff without facilities.manage can't read or change agreements", async () => {
    expect(await fail(tenancy.listResidentAgreements(as(R.coach)))).toMatchObject({
      code: "permission_denied",
    });
    expect(
      await fail(
        tenancy.endResidentAgreement({ idempotencyKey: idem(), id: agreementId }, as(R.coach)),
      ),
    ).toMatchObject({ code: "permission_denied" });
  });

  it("rule 3: nothing is shared before the guardian's consent for THAT academy", async () => {
    const gate = () =>
      tenancy.residentRecordShareAllowed({
        residentTenantId: R.tenantId,
        hostTenantId: host.tenantId,
        athleteId,
      });
    expect(await gate()).toMatchObject({ allowed: false, reason: "no_consent" });
    // Another academy never counts, consent or not.
    expect(
      await tenancy.residentRecordShareAllowed({
        residentTenantId: R.tenantId,
        hostTenantId: other.tenantId,
        athleteId,
      }),
    ).toMatchObject({ allowed: false, reason: "no_agreement" });

    const mine = await tenancy.myResidentRecordConsents(as(guardian));
    expect(mine.items).toEqual([
      expect.objectContaining({ agreementId, athleteId, consented: false, academyName: host.name }),
    ]);
    expect(mine.texts[0]!.text).toContain(host.name);

    expect(
      await fail(
        tenancy.giveResidentRecordConsent(
          { idempotencyKey: idem(), agreementId, athleteId, consent: false },
          as(guardian),
        ),
      ),
    ).toMatchObject({ stable: "tenancy_resident_consent_needed" });

    const given = await tenancy.giveResidentRecordConsent(
      { idempotencyKey: idem(), agreementId, athleteId, consent: true },
      as(guardian),
    );
    expect(given.items[0]).toMatchObject({ consented: true, textVersion: given.consentVersion });
    expect(await gate()).toMatchObject({ allowed: true, reason: "consented" });

    // Who, when and the wording version are on the record, kept in the resident academy only.
    const rows = await withTenant(await getOrm(), { tenantID: R.tenantId }, (em) =>
      em.execute<{ guardian_user_id: string; text_version: string; given_at: Date }[]>(
        `SELECT guardian_user_id::text, text_version, given_at FROM resident_record_consents
          WHERE athlete_id = ?::uuid`,
        [fromPublicId("athlete", athleteId)],
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.guardian_user_id).toBe(fromPublicId("user", guardian.userID!));
    expect(rows[0]!.text_version).toBe(given.consentVersion);
    expect(rows[0]!.given_at).toBeTruthy();
    const inHost = await withTenant(await getOrm(), { tenantID: host.tenantId }, (em) =>
      em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM resident_record_consents`),
    );
    expect(inHost[0]!.n).toBe(0);
  });

  it("someone who isn't the child's guardian can't consent (not_found)", async () => {
    const stranger = R.guardianAuth(newPublicId("user"), "Stranger");
    expect(
      await fail(
        tenancy.giveResidentRecordConsent(
          { idempotencyKey: idem(), agreementId, athleteId, consent: true },
          as(stranger),
        ),
      ),
    ).toMatchObject({ code: "not_found" });
  });

  it("the record can't be edited, only withdrawn; a withdrawal stops sharing", async () => {
    await expect(
      withTenant(await getOrm(), { tenantID: R.tenantId }, (em) =>
        em.execute(`UPDATE resident_record_consents SET text_version = 'forged'`),
      ),
    ).rejects.toThrow(/append-only/);
    await tenancy.withdrawResidentRecordConsent(
      { idempotencyKey: idem(), agreementId, athleteId },
      as(guardian),
    );
    expect(
      await tenancy.residentRecordShareAllowed({
        residentTenantId: R.tenantId,
        hostTenantId: host.tenantId,
        athleteId,
      }),
    ).toMatchObject({ allowed: false, reason: "withdrawn" });
  });

  it("ending the agreement stops sharing even with a standing consent; it never reopens", async () => {
    await tenancy.giveResidentRecordConsent(
      { idempotencyKey: idem(), agreementId, athleteId, consent: true },
      as(guardian),
    );
    const h = await tenancy.endResidentAgreement(
      { idempotencyKey: idem(), id: agreementId },
      as(host.owner),
    );
    expect(h.agreements[0]).toMatchObject({ status: "ended", canEnd: false });
    expect((await tenancy.listResidentAgreements(as(rOwner))).agreements[0]).toMatchObject({
      status: "ended",
    });
    expect(
      await tenancy.residentRecordShareAllowed({
        residentTenantId: R.tenantId,
        hostTenantId: host.tenantId,
        athleteId,
      }),
    ).toMatchObject({ allowed: false, reason: "agreement_not_active" });
    expect(
      await fail(
        tenancy.acceptResidentAgreement({ idempotencyKey: idem(), id: agreementId }, as(rOwner)),
      ),
    ).toMatchObject({ stable: "tenancy_resident_not_allowed" });
    // A guardian can't consent against an ended agreement.
    expect(
      await fail(
        tenancy.giveResidentRecordConsent(
          { idempotencyKey: idem(), agreementId, athleteId, consent: true },
          as(guardian),
        ),
      ),
    ).toMatchObject({ code: "not_found" });
  });

  it("RLS fail-closed: outside withTenant both tables read zero rows", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    for (const t of ["resident_agreements", "resident_record_consents"]) {
      const rows = await conn.execute(`SELECT count(*)::int AS n FROM ${t}`);
      expect(rows[0]?.n).toBe(0);
    }
  });
});
