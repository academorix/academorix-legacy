import { fromPublicId, withTenant } from "@academorix/db";
import { APIError } from "encore.dev/api";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { people, safety } from "~encore/clients";

import { authAs } from "../../lib/testing";
import {
  exportTenantConsents,
  guestLegacyRows,
  latestLegacy,
  linkLegacyRows,
} from "./consent-legacy-export";
import { onConsentChanged } from "./consent-mirror-sub";
import { AthleteConsentRow } from "./entities";
import { getOrm } from "./orm";
import type { CreateAthleteRequest } from "./athletes";
import { buildTestWorld, idem, letters, type TestWorld } from "./testing";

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

async function child() {
  const r = await people.createAthlete(request(), { authData: W.frontDesk });
  for (const g of r.guardians) await W.claim(g.userId);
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

describe("the guardian's own answer: Consent Centre first, people mirrors it", () => {
  it("records in the Consent Centre as the guardian and shows on the profile as theirs", async () => {
    const r = await child();
    const mona = first(r.guardians).userId;
    const asMona = W.guardianAuth(mona, "Mona Nasser");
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
