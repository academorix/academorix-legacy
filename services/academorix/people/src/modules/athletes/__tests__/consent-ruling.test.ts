import { fromPublicId, withTenant } from "@academorix/db";
import { consentInForce, consentStanding } from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { people, safety } from "~encore/clients";

import { authAs } from "../../../../../../platform/service-kit/testing";
import {
  chunksByAthlete,
  exportTenantConsents,
  guestLegacyRows,
  latestLegacy,
  linkLegacyRows,
} from "../actions/consent-legacy-export";
import { mirrorGranted, storedAnswer } from "../actions/consent-mirror";
import { onConsentChanged } from "../actions/consent-mirror-sub";
import { activeGuardiansOf, snapshotPhotoConsent } from "../services/core.service";
import {
  AthleteConsentRow,
  AthleteRow,
  ConsentLegacyExportRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import type { CreateAthleteRequest } from "../actions/athletes.action";
import {
  buildTestWorld,
  draft,
  idem,
  letters,
  untilSafetyKnowsGuardian,
  type TestWorld,
} from "../../../__tests__/testing";

/*
 * ACA-2584 (CTO ruling, 28 Nov 2026, FIG-88) in people: staff can NEVER record a consent as if the
 * guardian gave it (create, link, guest, setConsents, lead marketing); the guardian's own answer
 * goes to the Consent Centre, the one store, and people mirrors it; people's old link consents are
 * handed over honestly (a staff-recorded one is legacy paper, never the guardian's).
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof APIError ? e.code : String(e);
  }
};

const first = <T>(xs: readonly T[]): T => {
  const x = xs[0];
  if (x === undefined) throw new Error("expected at least one");
  return x;
};

/** A child of 9 on U10 with one new guardian, as the desk registers them (no consent ticks). */
const request = (guardianConsents?: Record<string, boolean>): CreateAthleteRequest => ({
  idempotencyKey: idem(),
  athlete: {
    firstName: "Tariq",
    lastName: `Nasser${letters()}`,
    dateOfBirth: "2017-03-02",
    gender: "male",
  },
  guardians: [
    {
      firstName: "Mona",
      lastName: "Nasser",
      email: `mona.${letters()}@example.com`,
      relationship: "mother",
      communication: { channels: ["email"], language: "en" },
      ...(guardianConsents ? { consents: guardianConsents } : {}),
    },
  ],
  documents: [],
  enrollment: { teamId: W.teams.u10.id, jerseyNumber: null },
  membership: null,
});

let W: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("cruling");
});

/** A frozen guardian link as people kept it before the ruling (pure tests). */
const link = (
  consents: Record<string, boolean>,
  consentLog: Record<string, { by: string | null; at: string | null }>,
  userId = "usr_mum",
) => ({
  athleteId: "ath_1",
  userId,
  consents,
  consentLog,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
});

/**
 * Safety's read model learns a child and their claimed guardians from people's
 * `athlete-registered` / `guardian-linked`. encore test does not deliver Pub/Sub in time (the 22d
 * full run delivered them minutes late, after this file's 30 s waits ran out, ACA-2630), so the
 * same facts go in through safety's own sync endpoint, as the other suites' worlds do
 * (video-analysis test-world, assistant run.test.ts). Add-only for guardians, like the event.
 */
async function safetyLearns(athleteId: string): Promise<void> {
  const x = await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    em.findOneOrFail(AthleteRow, { id: athleteId as never }, { filters: { scope: false } }),
  );
  await safety.syncAthlete(
    {
      athleteId,
      scopePath: x.scopePath,
      firstName: x.firstName,
      lastName: x.lastName,
      dateOfBirth: x.dateOfBirth,
      guardians: await activeGuardiansOf(W.tenantId, athleteId),
    },
    { authData: W.owner },
  );
}

async function child() {
  const r = await people.createAthlete(request(), { authData: W.frontDesk });
  for (const g of r.guardians) await W.claim(g.userId);
  await safetyLearns(r.athlete.id);
  return r;
}

describe("staff can't record a guardian's consent, on any path", () => {
  it("create, import-shaped drafts and guardian links refuse consent ticks", async () => {
    expect(
      await code(
        people.createAthlete(request({ photo: true, medical: true }), { authData: W.frontDesk }),
      ),
    ).toBe("permission_denied");
    // A "no" ticked by staff is a consent decision too: refused the same way.
    expect(
      await code(people.createAthlete(request({ transport: false }), { authData: W.owner })),
    ).toBe("permission_denied");
    const r = await child();
    expect(
      await code(
        people.upsertGuardianLink(
          {
            idempotencyKey: idem(),
            athleteId: r.athlete.id,
            guardian: { userId: first(r.guardians).userId },
            relationship: "mother",
            consents: { photo: true },
          },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("setConsents: staff are refused for every kind, with or without naming the guardian", async () => {
    const r = await child();
    const mona = first(r.guardians).userId;
    const KINDS: Record<string, boolean>[] = [
      { photo: true },
      { medical: true },
      { transport: false },
    ];
    for (const staff of [W.frontDesk, W.owner, W.admin])
      for (const consents of KINDS)
        for (const guardianUserId of [mona, undefined])
          expect(
            await code(
              people.setConsents(
                { idempotencyKey: idem(), athleteId: r.athlete.id, consents, guardianUserId },
                { authData: staff },
              ),
            ),
          ).toBe("permission_denied");
    // Nothing reached the Consent Centre or the mirror.
    await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
      expect(await em.count(AthleteConsentRow, { athleteId: r.athlete.id })).toBe(0);
    });
  });

  it("a lead's marketing opt-in is never recorded by staff; their opt-out is", async () => {
    const lead = (marketingConsent: boolean) =>
      people.createLead(
        {
          idempotencyKey: idem(),
          source: "phone",
          contact: { firstName: "Laila", lastName: "Hamdan", email: `l.${idem()}@example.com` },
          child: { firstName: "Omar", dateOfBirth: "2017-01-01" },
          marketingConsent,
        },
        { authData: W.frontDesk },
      );
    expect(await code(lead(true))).toBe("permission_denied");
    const l = await lead(false);
    expect(
      await code(
        people.updateLead(
          { idempotencyKey: idem(), id: l.id, patch: { marketingConsent: true } },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        people.updateLead(
          { idempotencyKey: idem(), id: l.id, patch: { marketingConsent: false } },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("ok");
  });
});

/*
 * R6 (ACA-2584; development twin of main hotfix #4 h1v, 9fa03c1002): from the athlete's 18th
 * birthday a guardian link takes no consent decision. On main the link's consent ticks were
 * dropped for an adult; here no link takes a tick at any age (the Consent Centre is the one store,
 * and staff ticks are refused), and the guardian's own answer through people reaches the Consent
 * Centre, which refuses it from 18 (safety_adult_decides_consent).
 */
describe("guardian consent ticks on a link from 18 (R6, main hotfix #4)", () => {
  /** An athlete (no team, so no age band applies) of the given birth date, guardian claimed. */
  const athleteBorn = async (dateOfBirth: string) => {
    const r = await people.createAthlete(
      draft(null, {
        athlete: {
          firstName: "Lina",
          lastName: `Haddad${letters()}`,
          dateOfBirth,
          gender: "female",
        },
      }) as never,
      { authData: W.frontDesk },
    );
    const guardianId = first(r.guardians).userId;
    await W.claim(guardianId);
    await safetyLearns(r.athlete.id);
    return { athleteId: r.athlete.id, guardianId };
  };

  it("the create flow and Link guardian take no tick for an adult: refused, nothing recorded", async () => {
    const adultDob = `${new Date().getUTCFullYear() - 20}-01-15`;
    // The create flow with the guardian's ticks (register, quick-add, imports): refused.
    expect(
      await code(
        people.createAthlete(
          draft(null, {
            athlete: {
              firstName: "Omar",
              lastName: `Haddad${letters()}`,
              dateOfBirth: adultDob,
              gender: "male",
            },
            guardians: [
              {
                firstName: "Huda",
                lastName: "Haddad",
                email: `huda.${letters()}@example.com`,
                relationship: "mother",
                communication: { channels: ["email"], language: "en" },
                consents: { photo: true, medical: true },
              },
            ],
          }) as never,
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
    // Link guardian on an adult's existing link, with ticks: refused, and nothing is on the link.
    const adult = await athleteBorn(adultDob);
    expect(
      await code(
        people.upsertGuardianLink(
          {
            idempotencyKey: idem(),
            athleteId: adult.athleteId,
            guardian: { userId: adult.guardianId },
            relationship: "mother",
            consents: { transport: true },
          },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
    const p = await people.athleteProfile({ id: adult.athleteId }, { authData: W.owner });
    expect(p.consents.transport).toMatchObject({ granted: false });
    expect(p.consents.photo).toMatchObject({ granted: false });
  });

  it("the guardian's own answer for an adult is refused by the Consent Centre; for a child it is taken", async () => {
    const adult = await athleteBorn(`${new Date().getUTCFullYear() - 19}-02-10`);
    const asAdultsGuardian = W.guardianAuth(adult.guardianId, "Huda Haddad");
    await untilSafetyKnowsGuardian(adult.athleteId, asAdultsGuardian);
    expect(
      await code(
        people.setConsents(
          { idempotencyKey: idem(), athleteId: adult.athleteId, consents: { photo: true } },
          { authData: asAdultsGuardian },
        ),
      ),
    ).toBe("failed_precondition");
    const p = await people.athleteProfile({ id: adult.athleteId }, { authData: W.owner });
    expect(p.consents.photo).toMatchObject({ granted: false });

    const kid = await athleteBorn(`${new Date().getUTCFullYear() - 11}-02-10`);
    const asKidsGuardian = W.guardianAuth(kid.guardianId, "Huda Haddad");
    await untilSafetyKnowsGuardian(kid.athleteId, asKidsGuardian);
    await people.setConsents(
      { idempotencyKey: idem(), athleteId: kid.athleteId, consents: { photo: true } },
      { authData: asKidsGuardian },
    );
    const k = await people.athleteProfile({ id: kid.athleteId }, { authData: W.owner });
    expect(k.consents.photo).toMatchObject({ granted: true, by: kid.guardianId, basis: "person" });
  });
});

describe("the guardian's own answer: Consent Centre first, people mirrors it", () => {
  it("records in the Consent Centre as the guardian and shows on the profile as theirs", async () => {
    const r = await child();
    const mona = first(r.guardians).userId;
    const asMona = W.guardianAuth(mona, "Mona Nasser");
    // The Consent Centre checks for itself that Mona is the child's guardian (its read model
    // follows people's events), so wait until it knows her.
    await untilSafetyKnowsGuardian(r.athlete.id, asMona);
    await people.setConsents(
      {
        idempotencyKey: idem(),
        athleteId: r.athlete.id,
        consents: { photo: true, medical: true, transport: false },
      },
      { authData: asMona },
    );
    const p = await people.athleteProfile({ id: r.athlete.id }, { authData: W.owner });
    expect(p.consents.photo).toMatchObject({ granted: true, by: mona, basis: "person" });
    expect(p.consents.medical).toMatchObject({ granted: true, basis: "person" });
    expect(p.consents.transport).toMatchObject({ granted: false, basis: "person" });
    // The Consent Centre holds the decision (people's medical = emergency treatment).
    await vi.waitFor(async () => {
      const c = await safety.consentCenter({ athleteId: r.athlete.id }, { authData: asMona });
      expect(c.current.photo).toMatchObject({ granted: true, basis: "person" });
      expect(c.current.emergency_treatment).toMatchObject({ granted: true, basis: "person" });
    });
  });

  it("a paper form staff put on file reaches people as paper, never as the guardian's", async () => {
    const r = await child();
    await onConsentChanged({
      version: 1,
      dedupeKey: `t:${r.athlete.id}`,
      tenantId: W.tenantId,
      athleteId: r.athlete.id,
      kind: "photo",
      granted: true,
      basis: "paper",
      occurredAt: new Date().toISOString(),
    });
    const p = await people.athleteProfile({ id: r.athlete.id }, { authData: W.owner });
    expect(p.consents.photo).toMatchObject({ granted: true, basis: "paper", by: null });
    // An older decision never overwrites a newer one.
    await onConsentChanged({
      version: 1,
      dedupeKey: `t2:${r.athlete.id}`,
      tenantId: W.tenantId,
      athleteId: r.athlete.id,
      kind: "photo",
      granted: false,
      basis: "person",
      occurredAt: "2020-01-01T00:00:00.000Z",
    });
    const again = await people.athleteProfile({ id: r.athlete.id }, { authData: W.owner });
    expect(again.consents.photo).toMatchObject({ granted: true, basis: "paper" });
  });

  it("the mirror keeps the answer IN FORCE: a lapsed legacy or unversioned photo yes is a no (ACA-1883)", async () => {
    const r = await child();
    const event = (over: Record<string, unknown>) =>
      onConsentChanged({
        version: 1,
        dedupeKey: `f:${r.athlete.id}:${String(over.occurredAt)}`,
        tenantId: W.tenantId,
        athleteId: r.athlete.id,
        kind: "photo",
        granted: true,
        basis: "paper_legacy",
        occurredAt: "2026-01-01T00:00:00.000Z",
        ...over,
      });
    // The Consent Centre says the raw record is a yes, but it is not in force (past its grace).
    await event({ inForce: false, inForceUntil: null });
    let p = await people.athleteProfile({ id: r.athlete.id }, { authData: W.owner });
    expect(p.consents.photo).toMatchObject({ granted: false, basis: "paper_legacy" });
    // In force inside its grace: counts until then.
    const later = new Date(Date.now() + 86_400_000).toISOString();
    await event({ occurredAt: "2026-02-01T00:00:00.000Z", inForce: true, inForceUntil: later });
    p = await people.athleteProfile({ id: r.athlete.id }, { authData: W.owner });
    expect(p.consents.photo?.granted).toBe(true);
    // Its grace ended: the facts sweep turns it off and republishes the snapshot (photoConsent false).
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(
        `UPDATE athlete_consents SET in_force_until = now() - interval '1 minute'
          WHERE athlete_id = ?::uuid AND kind = 'photo'`,
        [fromPublicId("athlete", r.athlete.id)],
      ),
    );
    p = await people.athleteProfile({ id: r.athlete.id }, { authData: W.owner });
    expect(p.consents.photo?.granted).toBe(false);
    await people.sweepOwedFacts();
    await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
      const row = await em.findOne(AthleteConsentRow, { athleteId: r.athlete.id, kind: "photo" });
      expect(row).toMatchObject({ granted: false, inForceUntil: null, basis: "paper_legacy" });
    });
    // A late redelivery of that decision, its grace end now past, can't turn it back on.
    await event({
      occurredAt: "2026-02-01T00:00:00.000Z",
      inForce: true,
      inForceUntil: "2026-03-01T00:00:00.000Z",
    });
    p = await people.athleteProfile({ id: r.athlete.id }, { authData: W.owner });
    expect(p.consents.photo?.granted).toBe(false);
  });

  it("pure: what the mirror stores and the snapshot publishes", () => {
    const now = new Date("2026-12-10T00:00:00.000Z");
    expect(storedAnswer({ granted: true, inForceUntil: null }, now)).toEqual({
      granted: true,
      inForceUntil: null,
    });
    expect(storedAnswer({ granted: true, inForceUntil: "2026-12-01T00:00:00.000Z" }, now)).toEqual({
      granted: false,
      inForceUntil: null,
    });
    const inGrace = { granted: true, inForceUntil: new Date("2026-12-28T00:00:00.000Z") };
    const lapsed = { granted: true, inForceUntil: new Date("2026-12-01T00:00:00.000Z") };
    expect(mirrorGranted(inGrace, now)).toBe(true);
    expect(mirrorGranted(lapsed, now)).toBe(false);
    expect(snapshotPhotoConsent(inGrace, [], now)).toBe(true);
    expect(snapshotPhotoConsent(lapsed, [link({ photo: true }, {})], now)).toBe(false);
  });

  it("D5 pure: before the hand-over only a guardian's own standing yes counts for development", () => {
    const own = link({ photo: true }, { photo: { by: "usr_mum", at: "2026-10-01T00:00:00.000Z" } });
    const desk = link(
      { photo: true },
      { photo: { by: "usr_desk", at: "2026-10-01T00:00:00.000Z" } },
      "usr_dad",
    );
    const tick = link({ photo: true }, {}, "usr_gran");
    const mumNo = link(
      { photo: false },
      { photo: { by: "usr_mum", at: "2026-09-01T00:00:00.000Z" } },
    );
    expect(snapshotPhotoConsent(null, [own])).toBe(true);
    // A desk yes or an unattributed tick is never in force for development before safety says so.
    expect(snapshotPhotoConsent(null, [desk])).toBe(false);
    expect(snapshotPhotoConsent(null, [tick])).toBe(false);
    // One guardian's own no wins over everything (R1, R3), whatever the order.
    expect(snapshotPhotoConsent(null, [mumNo, desk])).toBe(false);
    expect(snapshotPhotoConsent(null, [desk, mumNo])).toBe(false);
  });

  it("CTO ruling (1) pure: before the hand-over a legacy row from after the 18th birthday is not counted; one from before still is", () => {
    // Born 1 March 2008: 18 on 1 March 2026.
    const dob = "2008-03-01";
    const before = link(
      { photo: true },
      { photo: { by: "usr_mum", at: "2026-02-01T00:00:00.000Z" } },
    );
    const after = link(
      { photo: true },
      { photo: { by: "usr_mum", at: "2026-04-01T00:00:00.000Z" } },
    );
    const afterNo = link(
      { photo: false },
      { photo: { by: "usr_dad", at: "2026-05-01T00:00:00.000Z" } },
      "usr_dad",
    );
    const now = new Date("2026-11-28T00:00:00.000Z");
    expect(snapshotPhotoConsent(null, [after], now, dob)).toBe(false);
    expect(snapshotPhotoConsent(null, [before], now, dob)).toBe(true);
    // A guardian's own no from after 18 is history too: the childhood yes stands.
    expect(snapshotPhotoConsent(null, [before, afterNo], now, dob)).toBe(true);
    // An unknown date of birth reads as a child's record (counted).
    expect(snapshotPhotoConsent(null, [after], now, null)).toBe(true);
    const rows = [...linkLegacyRows({ ...after, guardianName: "Mona" })];
    expect(latestLegacy(rows, () => dob)).toEqual([]);
    expect(latestLegacy(rows)).toHaveLength(1);
  });
});

describe("legacy hand-over: honest, never inventing a guardian signer", () => {
  it("pure: a guardian's own decision is theirs, anyone else's is legacy paper; photo stays photo", () => {
    const rows = linkLegacyRows({
      athleteId: "ath_1",
      userId: "usr_mum",
      guardianName: "Mona Nasser",
      consents: { photo: true, medical: true, transport: false },
      consentLog: {
        photo: { by: "usr_desk", at: "2026-10-01T00:00:00.000Z", byName: "Hessa Desk" },
        medical: { by: "usr_mum", at: "2026-10-02T00:00:00.000Z" },
        transport: { by: null, at: null },
      },
    });
    expect(rows).toEqual([
      expect.objectContaining({
        kind: "photo",
        granted: true,
        basis: "paper_legacy",
        byUserId: "usr_desk",
        byName: "Hessa Desk",
        source: "legacy_people_link",
      }),
      expect.objectContaining({
        kind: "emergency_treatment",
        granted: true,
        basis: "person",
        byUserId: "usr_mum",
        byName: "Mona Nasser",
      }),
    ]);
    expect(rows.map((r) => r.kind)).not.toContain("video");
    // A tick nobody's decision was recorded for (no log, or a log with no recorder) is legacy
    // paper with no recorder: never counted as the guardian's, never dropped.
    const unattributed = linkLegacyRows({
      athleteId: "ath_1",
      userId: "usr_mum",
      guardianName: "Mona Nasser",
      consents: { photo: true, medical: true, transport: false },
      consentLog: { medical: { by: null, at: "2026-10-02T00:00:00.000Z" } },
      linkedAt: "2026-09-01T00:00:00.000Z",
    });
    expect(unattributed).toEqual([
      expect.objectContaining({
        kind: "photo",
        granted: true,
        at: "2026-09-01T00:00:00.000Z",
        basis: "paper_legacy",
        byUserId: null,
      }),
      expect.objectContaining({
        kind: "emergency_treatment",
        granted: true,
        basis: "paper_legacy",
        byUserId: null,
      }),
    ]);
    expect(
      guestLegacyRows({
        athleteId: "ath_2",
        createdBy: "usr_desk",
        createdAt: "2026-10-03T00:00:00.000Z",
        photo: false,
        medical: true,
      }),
    ).toEqual([
      expect.objectContaining({
        kind: "emergency_treatment",
        basis: "paper_legacy",
        source: "legacy_guest",
      }),
    ]);
    const latest = latestLegacy([
      { ...first(rows), at: "2026-10-01T00:00:00.000Z", granted: true },
      { ...first(rows), at: "2026-10-05T00:00:00.000Z", granted: false, sourceRef: "x" },
    ]);
    expect(latest).toHaveLength(1);
    expect(first(latest).granted).toBe(false);
  });

  it("pure: merged protectively across guardians, as the Consent Centre reads it", () => {
    const base = {
      athleteId: "ath_1",
      kind: "photo" as const,
      source: "legacy_people_link" as const,
    };
    const mumNo = {
      ...base,
      sourceRef: "a",
      granted: false,
      at: "2026-03-01T00:00:00.000Z",
      byUserId: "usr_mum",
      byName: "Mona",
      basis: "person" as const,
    };
    const deskYes = {
      ...base,
      sourceRef: "b",
      granted: true,
      at: "2026-05-01T00:00:00.000Z",
      byUserId: "usr_desk",
      byName: "Hessa Desk",
      basis: "paper_legacy" as const,
    };
    // The guardian's own no at t1, a desk yes at t2 (on her link or on the other guardian's): no.
    expect(latestLegacy([mumNo, deskYes])).toEqual([mumNo]);
    expect(latestLegacy([deskYes, mumNo])).toEqual([mumNo]);
    // A desk yes alone stands as legacy paper; a guardian's own later answer replaces it.
    expect(latestLegacy([deskYes])).toEqual([deskYes]);
    const mumYes = { ...mumNo, sourceRef: "c", granted: true, at: "2026-06-01T00:00:00.000Z" };
    expect(latestLegacy([deskYes, mumYes])).toEqual([mumYes]);
  });

  it("hands a staff-recorded yes over as legacy paper (no form) and a guardian's own as theirs, once", async () => {
    const r = await child();
    const mona = first(r.guardians).userId;
    // The links as people kept them before the ruling: photo recorded by the desk, medical by Mona.
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(
        `UPDATE guardian_links SET consents = ?::jsonb, consent_log = ?::jsonb
          WHERE athlete_id = ? AND user_id = ?`,
        [
          JSON.stringify({ photo: true, medical: true, transport: false }),
          JSON.stringify({
            photo: { by: W.frontDesk.userID, at: "2026-10-01T00:00:00.000Z", byName: "Hessa Desk" },
            medical: { by: mona, at: "2026-10-02T00:00:00.000Z", byName: "Mona Nasser" },
            transport: { by: null, at: null },
          }),
          fromPublicId("athlete", r.athlete.id),
          fromPublicId("user", mona),
        ],
      ),
    );
    // safety must know the athlete (its read model follows people's events).
    await vi.waitFor(
      async () => {
        const out = await exportTenantConsents(W.tenantId);
        expect(out.done).toBe(true);
      },
      { timeout: 30_000, interval: 500 },
    );
    const asMona = W.guardianAuth(mona, "Mona Nasser");
    const c = await safety.consentCenter({ athleteId: r.athlete.id }, { authData: asMona });
    expect(c.current.photo).toMatchObject({
      granted: true,
      basis: "paper_legacy",
      byName: "Hessa Desk",
      paperForm: {
        source: "legacy_people_link",
        hasFile: false,
        formTemplateId: null,
        formVersion: null,
      },
    });
    expect(c.current.emergency_treatment).toMatchObject({
      granted: true,
      basis: "person",
      paperForm: null,
    });
    // Nobody but the guardian is ever named as the signer of the guardian's own decision.
    expect(c.history.find((h) => h.kind === "photo")?.by).toBe(W.frontDesk.userID);
    const p = await people.athleteProfile({ id: r.athlete.id }, { authData: W.owner });
    expect(p.consents.photo).toMatchObject({ granted: true, basis: "paper_legacy" });
    // A second run imports nothing new (idempotent).
    const system = authAs({ tenantID: W.tenantId, name: "Consent hand-over" });
    const again = await safety.importLegacyConsents(
      {
        rows: linkLegacyRows({
          athleteId: r.athlete.id,
          userId: mona,
          guardianName: "Mona Nasser",
          consents: { photo: true, medical: true, transport: false },
          consentLog: {
            photo: { by: W.frontDesk.userID, at: "2026-10-01T00:00:00.000Z" },
            medical: { by: mona, at: "2026-10-02T00:00:00.000Z" },
          },
        }),
      },
      { authData: system },
    );
    expect(again.imported).toBe(0);
    // The whole hand-over run again for an academy already marked (an overlapping cron run, a
    // retry): done, nothing new imported, still marked once. A second mark used to throw, so every
    // later hand-over of the academy failed (r7, ACA-2630).
    expect(await exportTenantConsents(W.tenantId)).toMatchObject({ done: true, imported: 0 });
    await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
      expect(await em.count(ConsentLegacyExportRow, {})).toBe(1);
    });
    // The guardian confirms the legacy record: it becomes their own decision.
    const v = await safety.setConsent(
      { idempotencyKey: idem(), athleteId: r.athlete.id, kind: "photo", granted: true },
      { authData: asMona },
    );
    expect(v.current.photo).toMatchObject({
      granted: true,
      basis: "person",
      byName: "Mona Nasser",
    });
  });
});

describe("the mirror follows the standing decision and safety's resolved answer (ACA-2584 r3)", () => {
  const photoRow = async (athleteId: string) =>
    withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOne(AthleteConsentRow, { athleteId, kind: "photo" }),
    );
  const setLink = async (athleteId: string, userId: string, log: Record<string, unknown>) =>
    withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(
        `UPDATE guardian_links SET consents = ?::jsonb, consent_log = ?::jsonb
          WHERE athlete_id = ? AND user_id = ?`,
        [
          JSON.stringify({ photo: true }),
          JSON.stringify(log),
          fromPublicId("athlete", athleteId),
          fromPublicId("user", userId),
        ],
      ),
    );
  const handOver = () =>
    vi.waitFor(
      async () => {
        const out = await exportTenantConsents(W.tenantId);
        expect(out.done).toBe(true);
      },
      { timeout: 30_000, interval: 500 },
    );

  it("D1: the guardian's own no before the hand-over beats a later desk yes: mirror no, snapshot false", async () => {
    const r = await child();
    const mona = first(r.guardians).userId;
    const asMona = W.guardianAuth(mona, "Mona Nasser");
    await untilSafetyKnowsGuardian(r.athlete.id, asMona);
    // t1: Mona says no herself, in the Consent Centre.
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: r.athlete.id, kind: "photo", granted: false },
      { authData: asMona },
    );
    // t2, later: a desk tick on her link, as people kept it before the ruling.
    const t2 = new Date(Date.now() + 60_000).toISOString();
    await setLink(r.athlete.id, mona, {
      photo: { by: W.frontDesk.userID, at: t2, byName: "Hessa Desk" },
    });
    await handOver();
    const row = await photoRow(r.athlete.id);
    expect(row).toMatchObject({ granted: false, basis: "person" });
    expect(snapshotPhotoConsent(row, [])).toBe(false);
    // A late delivery of an announcement made before Mona's no (a yes on fewer decisions) can't
    // put a yes back, although it reaches people last.
    const t0 = "2026-01-01T00:00:00.000Z";
    await onConsentChanged({
      version: 1,
      dedupeKey: `late:${r.athlete.id}`,
      tenantId: W.tenantId,
      athleteId: r.athlete.id,
      kind: "photo",
      granted: true,
      basis: "paper_legacy",
      inForce: true,
      inForceUntil: null,
      decisionsThrough: t0,
      resolvedAt: new Date().toISOString(),
      occurredAt: t0,
    });
    expect((await photoRow(r.athlete.id))?.granted).toBe(false);
    const p = await people.athleteProfile({ id: r.athlete.id }, { authData: W.owner });
    expect(p.consents.photo).toMatchObject({ granted: false, basis: "person" });
  });

  it("D4: a re-announcement with the same decisions and a later read wins; an older read never does", async () => {
    const r = await child();
    const at = "2026-10-01T00:00:00.000Z";
    const event = (resolvedAt: string, inForce: boolean, inForceUntil: string | null) =>
      onConsentChanged({
        version: 1,
        dedupeKey: `d4:${r.athlete.id}:${resolvedAt}`,
        tenantId: W.tenantId,
        athleteId: r.athlete.id,
        kind: "photo",
        granted: true,
        basis: "person",
        inForce,
        inForceUntil,
        decisionsThrough: at,
        resolvedAt,
        occurredAt: at,
      });
    // The re-ask setting off: the old yes counts with no end.
    await event("2026-11-01T00:00:00.000Z", true, null);
    expect(await photoRow(r.athlete.id)).toMatchObject({ granted: true, inForceUntil: null });
    // Turned on: re-announced with its grace end, read later: the mirror follows the gate.
    const until = new Date(Date.now() + 10 * 86_400_000).toISOString();
    await event("2026-11-20T00:00:00.000Z", true, until);
    expect((await photoRow(r.athlete.id))?.inForceUntil?.toISOString()).toBe(until);
    // The first announcement delivered again (an older read) changes nothing.
    await event("2026-11-01T00:00:00.000Z", true, null);
    expect((await photoRow(r.athlete.id))?.inForceUntil?.toISOString()).toBe(until);
    // The grace ends: the facts sweep turns the row off (lapsed).
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(
        `UPDATE athlete_consents SET in_force_until = now() - interval '1 minute'
          WHERE athlete_id = ?::uuid AND kind = 'photo'`,
        [fromPublicId("athlete", r.athlete.id)],
      ),
    );
    await people.sweepOwedFacts();
    expect(await photoRow(r.athlete.id)).toMatchObject({ granted: false, inForceUntil: null });
    // Turned off again: re-announced on the same decisions, read later, in force with no end: the
    // lapsed row counts again.
    await event("2026-11-25T00:00:00.000Z", true, null);
    expect(await photoRow(r.athlete.id)).toMatchObject({ granted: true, inForceUntil: null });
  });

  it("D2: a hand-over re-run inside the grace writes nothing; after the lapse it never turns it back on", async () => {
    const r = await child();
    const mona = first(r.guardians).userId;
    await untilSafetyKnowsGuardian(r.athlete.id, W.guardianAuth(mona, "Mona Nasser"));
    // Mona's own photo yes, recorded in people before the photo wording had a version: safety
    // asks it again and it counts for 30 days (ACA-1883); the mirror keeps that end (R5).
    await setLink(r.athlete.id, mona, {
      photo: { by: mona, at: "2026-10-01T00:00:00.000Z", byName: "Mona Nasser" },
    });
    await handOver();
    const before = await photoRow(r.athlete.id);
    expect(before).toMatchObject({ granted: true, basis: "person", byUser: mona });
    expect(before?.inForceUntil).not.toBeNull();
    // Re-run inside the grace: the same resolved answer, nothing written.
    await exportTenantConsents(W.tenantId);
    const same = await photoRow(r.athlete.id);
    expect(same?.inForceUntil?.toISOString()).toBe(before?.inForceUntil?.toISOString());
    expect(same?.updatedAt.toISOString()).toBe(before?.updatedAt.toISOString());
    // The grace ends: the facts sweep turns the mirror off.
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(
        `UPDATE athlete_consents SET in_force_until = now() - interval '1 minute'
          WHERE athlete_id = ?::uuid AND kind = 'photo'`,
        [fromPublicId("athlete", r.athlete.id)],
      ),
    );
    await people.sweepOwedFacts();
    expect(await photoRow(r.athlete.id)).toMatchObject({ granted: false, inForceUntil: null });
    // A re-run once safety's grace is over too (its clock past the end): still no.
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(Date.now() + 40 * 86_400_000));
      await exportTenantConsents(W.tenantId);
    } finally {
      vi.useRealTimers();
    }
    expect(await photoRow(r.athlete.id)).toMatchObject({ granted: false, inForceUntil: null });
    const p = await people.athleteProfile({ id: r.athlete.id }, { authData: W.owner });
    expect(p.consents.photo?.granted).toBe(false);
  });
});

describe("D-C: the hand-over is chunked at athlete boundaries (ACA-2584 r4)", () => {
  const rows = (athleteId: string, n: number) =>
    Array.from({ length: n }, (_, i) => ({ athleteId, sourceRef: `${athleteId}:${i}` }));

  it("never cuts one athlete's rows across two calls, whatever order they were read in", () => {
    // ath_a has 498 rows, read in two runs; ath_b's 4 would straddle the 500-row boundary (some
    // read with the links, the rest appended with the guests).
    const input = [
      ...rows("ath_a", 300),
      ...rows("ath_b", 1),
      ...rows("ath_c", 10),
      ...rows("ath_a", 198),
      ...rows("ath_b", 3),
    ];
    const chunks = chunksByAthlete(input, 500);
    expect(chunks.map((c) => c.length)).toEqual([498, 14]);
    for (const id of ["ath_a", "ath_b", "ath_c"])
      expect(chunks.filter((c) => c.some((r) => r.athleteId === id))).toHaveLength(1);
    expect(chunks.flat()).toHaveLength(512);
  });

  it("an athlete with more rows than one call takes is the only one split", () => {
    const chunks = chunksByAthlete([...rows("ath_a", 2), ...rows("ath_b", 2500)], 500, 1000);
    expect(chunks.map((c) => c.length)).toEqual([2, 1000, 1000, 500]);
  });
});

describe("R4 ruling (CTO, FIG-88, 28 Nov): an unattributed tick reaches the mirror with its grace", () => {
  const DAY = 86_400_000;
  const row = async (athleteId: string, kind: string) =>
    withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.findOne(AthleteConsentRow, { athleteId, kind }),
    );

  it("transport lapses at the grace end in people too; emergency treatment stays; a guardian's confirmation turns it back on", async () => {
    const r = await child();
    const mona = first(r.guardians).userId;
    const asMona = W.guardianAuth(mona, "Mona Nasser");
    await untilSafetyKnowsGuardian(r.athlete.id, asMona);
    // Ticks nobody's name was recorded with, as people kept them before the ruling.
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(
        `UPDATE guardian_links SET consents = ?::jsonb, consent_log = ?::jsonb
          WHERE athlete_id = ? AND user_id = ?`,
        [
          JSON.stringify({ medical: true, transport: true }),
          JSON.stringify({
            medical: { by: null, at: "2026-03-01T00:00:00.000Z" },
            transport: { by: null, at: "2026-03-01T00:00:00.000Z" },
          }),
          fromPublicId("athlete", r.athlete.id),
          fromPublicId("user", mona),
        ],
      ),
    );
    const handedOver = Date.now();
    await vi.waitFor(
      async () => {
        const out = await exportTenantConsents(W.tenantId);
        expect(out.done).toBe(true);
      },
      { timeout: 30_000, interval: 500 },
    );
    // Transport: in force through the grace from the hand-over (the re-ask setting plays no part).
    const transport = await row(r.athlete.id, "transport");
    expect(transport).toMatchObject({ granted: true, basis: "paper_legacy", unattributed: true });
    const until = transport?.inForceUntil?.getTime() ?? 0;
    expect(until).toBeGreaterThan(handedOver + 29 * DAY);
    expect(until).toBeLessThanOrEqual(Date.now() + 30 * DAY);
    // Emergency treatment: in force with no end, still "not confirmed".
    expect(await row(r.athlete.id, "emergency_treatment")).toMatchObject({
      granted: true,
      inForceUntil: null,
      unattributed: true,
    });
    // The grace ends: the facts sweep turns transport off; emergency treatment stays on.
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(
        `UPDATE athlete_consents SET in_force_until = now() - interval '1 minute'
          WHERE athlete_id = ?::uuid AND kind = 'transport'`,
        [fromPublicId("athlete", r.athlete.id)],
      ),
    );
    await people.sweepOwedFacts();
    expect(await row(r.athlete.id, "transport")).toMatchObject({
      granted: false,
      inForceUntil: null,
    });
    expect((await row(r.athlete.id, "emergency_treatment"))?.granted).toBe(true);
    const p = await people.athleteProfile({ id: r.athlete.id }, { authData: W.owner });
    expect(p.consents.transport?.granted).toBe(false);
    expect(p.consents.medical?.granted).toBe(true);
    // With safety's clock past the grace too: a hand-over re-run keeps it off, and the Consent
    // Centre reads it as not given until Mona confirms; her confirmation is her own yes, in force.
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(Date.now() + 40 * DAY));
      await exportTenantConsents(W.tenantId);
      expect((await row(r.athlete.id, "transport"))?.granted).toBe(false);
      const lapsed = await safety.consentCenter({ athleteId: r.athlete.id }, { authData: asMona });
      expect(lapsed.current.transport).toMatchObject({ granted: true, basis: "paper_legacy" });
      expect(consentInForce("transport", lapsed.current.transport)).toBe(false);
      expect(consentStanding("transport", lapsed.current.transport)).toBe("not_given");
      expect(consentInForce("emergency_treatment", lapsed.current.emergency_treatment)).toBe(true);
      const v = await safety.setConsent(
        { idempotencyKey: idem(), athleteId: r.athlete.id, kind: "transport", granted: true },
        { authData: asMona },
      );
      expect(v.current.transport).toMatchObject({ granted: true, basis: "person" });
      expect(consentInForce("transport", v.current.transport)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
