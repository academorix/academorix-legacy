import { newPublicId, withTenant } from "@academorix/db";
import {
  PAPER_FORM_ATTESTATION_VERSION,
  PHOTO_CONSENT_TEXT_VERSION,
  consentInForce,
  consentStanding,
} from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { safety } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { authAs, idem } from "../../../../platform/service-kit/testing";
import {
  consentFormTemplate,
  paperScan,
  pendingPaperScan,
} from "../../../../academorix/people/src/__tests__/testing";
import { answersFrom } from "../../../../academorix/marketing/src/modules/site/actions/site-images.action";
import { reannouncePhotoConsents } from "../modules/safety/listeners/consent-reannounce";
import { ADULT_DECIDES_CONSENT } from "../modules/read_model/services/core.service";
import { athleteOwnLoginGate } from "../modules/safety/services/own-login-flag";
import * as events from "../infra/topics";
import { getOrm } from "../database/orm";
import { careWorld, code, type CareWorld } from "./test-world";
import { latestMediaConsents } from "../modules/read_model/functions/views.function";

/*
 * ACA-2584 (CTO ruling, 28 Nov 2026, FIG-88): staff can NEVER record a consent as if the guardian
 * gave it. The paper path: staff put the guardian's signed paper form on file (a private scan, the
 * academy's consent form version, the staff attestation) for photo, medical sharing, emergency
 * treatment and transport only. It reads "Paper form on file" (basis `paper`), counts for the
 * feature, is reported apart, and the guardian confirms it (their own row) or withdraws it.
 */

let A: CareWorld;
let B: CareWorld;
let template: { id: string; version: number };
let bTemplate: { id: string; version: number };

const cleanScan = (w: CareWorld, by: AuthData) => paperScan(w.tenantId, by);

const athlete = (w: CareWorld, i: number): string => {
  const id = w.u10.athletes[i];
  if (!id) throw new Error(`no U10 athlete ${i}`);
  return id;
};
const consentForm = (w: CareWorld) => consentFormTemplate(w.owner);

const paper = async (
  w: CareWorld,
  athleteId: string,
  kind: string,
  by: AuthData = w.frontDesk,
  form = template,
) =>
  safety.recordPaperConsentForm(
    {
      idempotencyKey: idem(),
      athleteId,
      kind,
      fileId: await cleanScan(w, by),
      formTemplateId: form.id,
      formVersion: form.version,
      attest: true,
      attestationVersion: PAPER_FORM_ATTESTATION_VERSION,
    },
    { authData: by },
  );

beforeAll(async () => {
  A = await careWorld("cpfa");
  B = await careWorld("cpfb");
  template = await consentForm(A);
  bTemplate = await consentForm(B);
});

describe("paper form on file (happy path)", () => {
  it("is recorded as paper by the staff member, never as the guardian, and counts for photos", async () => {
    const adam = athlete(A, 0);
    const out = await paper(A, adam, "photo");
    expect(out.kind).toBe("photo");
    expect(out.paperForm).toMatchObject({
      source: "upload",
      formTemplateId: template.id,
      formVersion: template.version,
      hasFile: true,
      attestedByName: "Dana Desk",
    });
    expect(out.current.photo).toMatchObject({ granted: true, basis: "paper", askAgain: false });
    // The guardian sees it as "Paper form on file", recorded by the desk.
    const centre = await safety.consentCenter({ athleteId: adam }, { authData: A.guardian });
    expect(centre.current.photo).toMatchObject({
      granted: true,
      basis: "paper",
      byName: "Dana Desk",
    });
    expect(centre.history.find((h) => h.kind === "photo")).toMatchObject({
      basis: "paper",
      by: A.frontDesk.userID,
    });
    // The ruling makes paper count as on file: photo features follow it.
    const allowed = await safety.photoConsents({ athleteIds: [adam] }, { authData: A.coach });
    expect(allowed.allowed).toEqual([adam]);
  });

  it("the guardian confirms it: their own row, against the current wording", async () => {
    const adam = athlete(A, 0);
    const v = await safety.setConsent(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        kind: "photo",
        granted: true,
        shownTextVersion: PHOTO_CONSENT_TEXT_VERSION,
      },
      { authData: A.guardian },
    );
    expect(v.current.photo).toMatchObject({
      granted: true,
      basis: "person",
      byName: "Sara Parent",
      textVersion: PHOTO_CONSENT_TEXT_VERSION,
      paperForm: null,
    });
    expect(v.history.filter((h) => h.kind === "photo").map((h) => h.basis)).toEqual([
      "person",
      "paper",
    ]);
  });

  it("the guardian withdraws a paper form at once", async () => {
    const kid = athlete(A, 1);
    await paper(A, kid, "transport");
    const v = await safety.setConsent(
      { idempotencyKey: idem(), athleteId: kid, kind: "transport", granted: false },
      { authData: A.otherGuardian },
    );
    expect(v.current.transport).toMatchObject({ granted: false, basis: "person" });
  });

  it("coverage counts paper apart from the guardian's own yes", async () => {
    const kid = athlete(A, 2);
    await paper(A, kid, "emergency_treatment");
    const r = await safety.consentReport({ authData: A.owner });
    const t = r.totals.emergency_treatment;
    expect(t.paper).toBeGreaterThanOrEqual(1);
    expect(t.granted + t.paper + t.paperLegacy).toBeLessThanOrEqual(t.total);
    const row = r.rows.find((x) => x.athleteId === kid);
    expect(row?.current.emergency_treatment).toMatchObject({ granted: true, basis: "paper" });
  });

  it("the scan: the guardian and staff in reach get a 5-minute link, another family doesn't", async () => {
    const kid = athlete(A, 0);
    const out = await paper(A, kid, "medical_sharing");
    const id = out.paperForm.id;
    const url = await safety.paperFormFileUrl(
      { athleteId: kid, paperFormId: id },
      { authData: A.guardian },
    );
    expect(url.url).toBeTruthy();
    expect(
      (
        await safety.paperFormFileUrl(
          { athleteId: kid, paperFormId: id },
          { authData: A.frontDesk },
        )
      ).url,
    ).toBeTruthy();
    expect(
      await code(
        safety.paperFormFileUrl({ athleteId: kid, paperFormId: id }, { authData: A.otherGuardian }),
      ),
    ).toBe("not_found");
    expect(
      await code(
        safety.paperFormFileUrl({ athleteId: kid, paperFormId: id }, { authData: A.coach }),
      ),
    ).toBe("not_found");
  });
});

describe("what staff can't do", () => {
  it("marketing, AI and every other kind are never on paper", async () => {
    const kid = athlete(A, 3);
    for (const kind of [
      "marketing",
      "ai",
      "video",
      "video_analysis",
      "data_sharing",
      "skills_challenges",
    ])
      expect(await code(paper(A, kid, kind)), kind).toBe("invalid_argument");
    const c = await safety.consentReport({ authData: A.owner });
    const row = c.rows.find((x) => x.athleteId === kid);
    expect(row?.current.marketing.granted).toBe(false);
    expect(row?.current.ai.granted).toBe(false);
  });

  it("staff can't write the guardian's consent through the Consent Centre, for any kind", async () => {
    const kid = athlete(A, 3);
    for (const kind of [
      "photo",
      "medical_sharing",
      "emergency_treatment",
      "transport",
      "marketing",
      "ai",
    ])
      for (const staff of [A.frontDesk, A.owner, A.admin])
        expect(
          await code(
            safety.setConsent(
              { idempotencyKey: idem(), athleteId: kid, kind, granted: true },
              { authData: staff },
            ),
          ),
          kind,
        ).toBe("not_found");
  });

  it("needs the attestation, the current attestation wording and the academy's consent form", async () => {
    const kid = athlete(A, 3);
    const base = {
      athleteId: kid,
      kind: "photo",
      formTemplateId: template.id,
      formVersion: template.version,
    };
    const as = { authData: A.frontDesk };
    expect(
      await code(
        safety.recordPaperConsentForm(
          {
            ...base,
            idempotencyKey: idem(),
            fileId: await cleanScan(A, A.frontDesk),
            attest: false,
            attestationVersion: PAPER_FORM_ATTESTATION_VERSION,
          },
          as,
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        safety.recordPaperConsentForm(
          {
            ...base,
            idempotencyKey: idem(),
            fileId: await cleanScan(A, A.frontDesk),
            attest: true,
            attestationVersion: "2020-01-01.1",
          },
          as,
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        safety.recordPaperConsentForm(
          {
            ...base,
            idempotencyKey: idem(),
            formVersion: template.version + 5,
            fileId: await cleanScan(A, A.frontDesk),
            attest: true,
            attestationVersion: PAPER_FORM_ATTESTATION_VERSION,
          },
          as,
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("paper never overrides an answer the guardian gave in the app", async () => {
    const adam = athlete(A, 0);
    // Over the guardian's own yes there is nothing to add.
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "data_sharing", granted: true },
      { authData: A.guardian },
    );
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "transport", granted: true },
      { authData: A.guardian },
    );
    expect(await code(paper(A, adam, "transport"))).toBe("failed_precondition");
  });

  it("R1/R2: paper after the guardian's withdrawal is stored as waiting, not a yes; their confirm makes it one", async () => {
    const adam = athlete(A, 0);
    // The guardian withdraws (their own no, after the yes above).
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "transport", granted: false },
      { authData: A.guardian },
    );
    const out = await paper(A, adam, "transport");
    expect(out.current.transport).toMatchObject({ granted: false, basis: "person" });
    expect(out.current.transport.pendingPaper).toMatchObject({ id: out.paperForm.id });
    // Visible to staff (the report) and to the guardian (the Consent Centre), and never counted.
    const r = await safety.consentReport({ authData: A.owner });
    const row = r.rows.find((x) => x.athleteId === adam);
    expect(row?.current.transport).toMatchObject({ granted: false });
    expect(row?.current.transport.pendingPaper?.id).toBe(out.paperForm.id);
    const centre = await safety.consentCenter({ athleteId: adam }, { authData: A.guardian });
    expect(centre.current.transport.pendingPaper?.id).toBe(out.paperForm.id);
    // The guardian confirms it in the app: their own yes.
    const v = await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "transport", granted: true },
      { authData: A.guardian },
    );
    expect(v.current.transport).toMatchObject({
      granted: true,
      basis: "person",
      byName: "Sara Parent",
      pendingPaper: null,
    });
  });

  it("R1: a medical sharing paper form after the guardian's no keeps medical sharing off", async () => {
    const kid = athlete(A, 0);
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: kid, kind: "medical_sharing", granted: false },
      { authData: A.guardian },
    );
    const out = await paper(A, kid, "medical_sharing");
    expect(out.current.medical_sharing.granted).toBe(false);
    expect(out.current.medical_sharing.pendingPaper).not.toBeNull();
  });

  it("a coach (no guardians.manage) can't put a paper form on file", async () => {
    expect(await code(paper(A, athlete(A, 4), "photo", A.coach))).toBe("not_found");
  });
});

describe("tenant isolation of paper forms", () => {
  it("B's staff can't put a paper form on A's child, nor read A's scan", async () => {
    const adam = athlete(A, 0);
    expect(await code(paper(B, adam, "photo", B.frontDesk, bTemplate))).toBe("not_found");
    const aForm = (await paper(A, athlete(A, 4), "photo")).paperForm.id;
    expect(
      await code(
        safety.paperFormFileUrl(
          { athleteId: athlete(A, 4), paperFormId: aForm },
          { authData: B.frontDesk },
        ),
      ),
    ).toBe("not_found");
    const report = await safety.consentReport({ authData: B.owner });
    expect(report.rows.map((r) => r.athleteId)).not.toContain(athlete(A, 4));
  });

  it("A's consent form can't back a paper form in B", async () => {
    expect(await code(paper(B, athlete(B, 0), "photo", B.frontDesk, template))).toBe(
      "invalid_argument",
    );
  });

  it("RLS fail-closed: consent_paper_forms without withTenant sees zero rows", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    expect((await conn.execute(`SELECT count(*)::int AS n FROM consent_paper_forms`))[0]?.n).toBe(
      0,
    );
  });

  it("the table is append-only (evidence): even past RLS an update is refused", async () => {
    const orm = await getOrm();
    await expect(
      orm.em.fork().transactional(async (em) => {
        await em.execute(`SELECT set_config('app.bypass_rls', 'on', true)`);
        await em.execute(`UPDATE consent_paper_forms SET kind = kind`);
      }),
    ).rejects.toThrow(/append-only/);
  });
});

describe("the scan is bound only after the record and its audit (ACA-2584)", () => {
  it("a failed bind leaves the upload for the retry: one record, the scan bound once finished", async () => {
    const kid = athlete(A, 2);
    const scan = await pendingPaperScan(A.tenantId, A.frontDesk);
    const body = {
      idempotencyKey: idem(),
      athleteId: kid,
      kind: "photo",
      fileId: scan.fileId,
      formTemplateId: template.id,
      formVersion: template.version,
      attest: true,
      attestationVersion: PAPER_FORM_ATTESTATION_VERSION,
    };
    const as = { authData: A.frontDesk };
    // The upload isn't finished, so binding it fails after the record committed.
    expect(await code(safety.recordPaperConsentForm(body, as))).toBe("failed_precondition");
    await scan.finish();
    const out = await safety.recordPaperConsentForm(body, as);
    expect(out.current.photo).toMatchObject({ granted: true, basis: "paper" });
    // One paper form, not two: the retry found its own record.
    const report = await safety.consentReport({ authData: A.owner });
    expect(report.rows.find((r) => r.athleteId === kid)?.current.photo.basis).toBe("paper");
    const url = await safety.paperFormFileUrl(
      { athleteId: kid, paperFormId: out.paperForm.id },
      as,
    );
    expect(url.url).toBeTruthy();
    // The same scan can't back another consent.
    expect(
      await code(
        safety.recordPaperConsentForm(
          { ...body, idempotencyKey: idem(), kind: "medical_sharing" },
          as,
        ),
      ),
    ).toBe("failed_precondition");
  });
});

/** One of A's U12 athletes (no guardians in safety until a test syncs some). */
const girl = (i: number): string => {
  const id = A.u12.athletes[i];
  if (!id) throw new Error(`no U12 athlete ${i}`);
  return id;
};

/** Re-sync one of A's athletes into safety with these guardians (as people's sync would). */
const withGuardians = async (
  team: "u10" | "u12",
  i: number,
  guardians: { userId: string; name: string }[],
) => {
  const t = team === "u10" ? A.u10 : A.u12;
  return safety.syncAthlete(
    {
      athleteId: team === "u10" ? athlete(A, i) : girl(i),
      scopePath: t.path,
      firstName: team === "u10" ? `Kid${i}` : `Girl${i}`,
      lastName: `Family${i}`,
      dateOfBirth: `${new Date().getUTCFullYear() - (team === "u10" ? 9 : 11)}-01-15`,
      athleteUserId: null,
      guardians: guardians.map((g, n) => ({ ...g, isPrimary: n === 0 })),
      teams: [
        {
          teamId: t.id,
          teamName: team === "u10" ? "U10 Boys" : "U12 Girls",
          teamPath: t.path,
        },
      ],
    },
    { authData: A.owner },
  );
};

describe("legacy hand-over: a staff yes never becomes the answer over the family (ACA-2584)", () => {
  const system = () => authAs({ tenantID: A.tenantId, name: "Consent hand-over" });
  beforeAll(async () => {
    // Sara is Kid2's and Kid3's guardian here, so a decision she recorded comes over as hers.
    await withGuardians("u10", 2, [{ userId: A.guardian.userID, name: "Sara Parent" }]);
    await withGuardians("u10", 3, [{ userId: A.guardian.userID, name: "Sara Parent" }]);
  });
  const t1 = "2026-03-01T09:00:00.000Z";
  const t2 = "2026-05-01T09:00:00.000Z";
  const t3 = "2026-07-01T09:00:00.000Z";
  const row = (
    athleteId: string,
    kind: string,
    granted: boolean,
    at: string,
    by: string | null,
    basis: "person" | "paper_legacy",
  ) => ({
    sourceRef: `t:${athleteId}:${kind}:${by ?? "none"}:${at}`,
    athleteId,
    kind,
    granted,
    at,
    byUserId: by,
    byName: basis === "person" ? "Sara Parent" : "Hessa Desk",
    basis,
    source: "legacy_people_link",
  });
  const current = async (athleteId: string) => {
    const r = await safety.consentReport({ authData: A.owner });
    const x = r.rows.find((y) => y.athleteId === athleteId);
    if (!x) throw new Error(`no report row for ${athleteId}`);
    return x.current;
  };

  it("the guardian's own no at t1 and a desk yes at t2: the current answer is no", async () => {
    const kid = athlete(A, 2);
    const out = await safety.importLegacyConsents(
      {
        rows: [
          row(kid, "transport", true, t2, A.frontDesk.userID, "paper_legacy"),
          row(kid, "transport", false, t1, A.guardian.userID, "person"),
        ],
      },
      { authData: system() },
    );
    expect(out.imported).toBe(2);
    expect((await current(kid)).transport).toMatchObject({
      granted: false,
      basis: "person",
      at: t1,
    });
    // It is the guardian's decision: a paper form after it only waits for them (R2).
    const later = await paper(A, kid, "transport");
    expect(later.current.transport).toMatchObject({ granted: false, basis: "person", at: t1 });
    expect(later.current.transport.pendingPaper).not.toBeNull();
  });

  it("two guardians: one said no, the other's link has a later desk yes: the answer is no", async () => {
    const kid = athlete(A, 3);
    await safety.importLegacyConsents(
      {
        rows: [
          row(kid, "emergency_treatment", false, t1, A.guardian.userID, "person"),
          row(kid, "emergency_treatment", true, t3, A.frontDesk.userID, "paper_legacy"),
        ],
      },
      { authData: system() },
    );
    expect((await current(kid)).emergency_treatment.granted).toBe(false);
  });

  it("an unattributed tick comes over as legacy paper with no attester, never as given", async () => {
    const kid = athlete(A, 4);
    const out = await safety.importLegacyConsents(
      {
        rows: [
          row(kid, "transport", true, t1, null, "paper_legacy"),
          // An unattributed "own" decision is not anyone's own: refused.
          row(kid, "emergency_treatment", true, t1, null, "person"),
        ],
      },
      { authData: system() },
    );
    expect(out).toMatchObject({ imported: 1, skipped: 1 });
    const c = await current(kid);
    expect(c.transport).toMatchObject({
      granted: true,
      basis: "paper_legacy",
      byName: "Not recorded (legacy)",
    });
    expect(c.emergency_treatment.granted).toBe(false);
    // R4: shown as "Recorded by the academy, not confirmed" and never counted.
    expect(c.transport.paperForm?.unattributed).toBe(true);
    expect(consentStanding("transport", c.transport)).toBe("unconfirmed");
  });

  it("a 'person' row naming someone safety doesn't know as the guardian comes over as legacy paper", async () => {
    const kid = girl(0);
    const out = await safety.importLegacyConsents(
      { rows: [row(kid, "photo", true, t1, A.otherGuardian.userID, "person")] },
      { authData: system() },
    );
    expect(out.imported).toBe(1);
    expect((await current(kid)).photo).toMatchObject({ basis: "paper_legacy" });
  });

  it("answers the resolved answer per athlete and kind; a re-run imports nothing and answers the same", async () => {
    const kid = athlete(A, 3);
    const rows = [row(kid, "transport", false, t1, A.guardian.userID, "person")];
    const first = await safety.importLegacyConsents({ rows }, { authData: system() });
    const again = await safety.importLegacyConsents({ rows }, { authData: system() });
    expect(again.imported).toBe(0);
    const pick = (o: typeof first) =>
      o.states.find((x) => x.athleteId === kid && x.kind === "transport");
    expect(pick(first)).toMatchObject({
      granted: false,
      inForce: false,
      basis: "person",
      byUser: A.guardian.userID,
    });
    expect(pick(again)).toMatchObject({
      granted: pick(first)?.granted,
      inForce: pick(first)?.inForce,
      inForceUntil: pick(first)?.inForceUntil,
      decisionsThrough: pick(first)?.decisionsThrough,
    });
  });
});

describe("R3: two guardians, every one must say yes (ACA-2584)", () => {
  beforeAll(async () => {
    await withGuardians("u12", 1, [
      { userId: A.guardian.userID, name: "Sara Parent" },
      { userId: A.otherGuardian.userID, name: "Khalid Parent" },
    ]);
  });

  it("guardian B's yes after guardian A's no stays no; B's own no is still recorded", async () => {
    const kid = girl(1);
    const set = (by: AuthData, granted: boolean) =>
      safety.setConsent(
        { idempotencyKey: idem(), athleteId: kid, kind: "photo", granted },
        { authData: by },
      );
    await set(A.guardian, false);
    const afterB = await set(A.otherGuardian, true);
    expect(afterB.current.photo).toMatchObject({ granted: false, byName: "Sara Parent" });
    // Paper on top changes nothing (and waits for the guardians).
    const out = await paper(A, kid, "photo");
    expect(out.current.photo.granted).toBe(false);
    // Sara says yes: both said yes now.
    expect((await set(A.guardian, true)).current.photo.granted).toBe(true);
    // Khalid's own later no wins again.
    expect((await set(A.otherGuardian, false)).current.photo.granted).toBe(false);
  });

  it("a second guardian's no while the first's no stands is recorded, and still stands after the first says yes", async () => {
    const kid = girl(1);
    const set = (by: AuthData, granted: boolean) =>
      safety.setConsent(
        { idempotencyKey: idem(), athleteId: kid, kind: "transport", granted },
        { authData: by },
      );
    await set(A.guardian, false);
    const v = await set(A.otherGuardian, false);
    expect(
      v.history.filter((h) => h.kind === "transport" && h.by === A.otherGuardian.userID),
    ).toHaveLength(1);
    const after = await set(A.guardian, true);
    expect(after.current.transport).toMatchObject({ granted: false, byName: "Khalid Parent" });
  });
});

describe("D4: the photo answer is announced again when the re-ask setting changes", () => {
  it("re-reads every athlete's photo answer with the academy's policy and announces it, ordered", async () => {
    const kid = athlete(A, 0);
    const spy = vi.spyOn(events.consentChanged, "publish").mockResolvedValue("msg");
    try {
      const out = await reannouncePhotoConsents(A.tenantId);
      expect(out.complete).toBe(true);
      const mine = spy.mock.calls.map(([m]) => m).filter((m) => m.athleteId === kid);
      expect(mine).toEqual([
        expect.objectContaining({
          kind: "photo",
          decisionsThrough: expect.any(String),
          resolvedAt: expect.any(String),
          inForce: expect.any(Boolean),
        }),
      ]);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("recordOwnConsents checks the guardian itself (ACA-2584)", () => {
  it("only a guardian safety knows, of an athlete safety knows; else not_found and nothing recorded", async () => {
    const own = (athleteId: string, by: AuthData) =>
      safety.recordOwnConsents(
        { athleteId, decisions: [{ kind: "photo", granted: true }] },
        { authData: by },
      );
    // Sara is not a guardian of Kid1, and nobody is of an athlete safety doesn't know.
    expect(await code(own(athlete(A, 1), A.guardian))).toBe("not_found");
    expect(await code(own(newPublicId("athlete"), A.guardian))).toBe("not_found");
    expect((await current1()).photo.granted).toBe(false);
    // Khalid is Kid1's guardian: his own yes, in force with no end (current wording).
    const out = await own(athlete(A, 1), A.otherGuardian);
    expect(out.states).toEqual([
      expect.objectContaining({
        kind: "photo",
        granted: true,
        basis: "person",
        inForce: true,
        inForceUntil: null,
      }),
    ]);
  });

  const current1 = async () => {
    const r = await safety.consentReport({ authData: A.owner });
    const x = r.rows.find((y) => y.athleteId === athlete(A, 1));
    if (!x) throw new Error("no report row for Kid1");
    return x.current;
  };
});

/** A new athlete on A's U12, known to safety with these guardians (as people's sync would add). */
const freshKid = async (first: string, guardians: { userId: string; name: string }[]) => {
  const id = newPublicId("athlete");
  await safety.syncAthlete(
    {
      athleteId: id,
      scopePath: A.u12.path,
      firstName: first,
      lastName: "Fresh",
      dateOfBirth: `${new Date().getUTCFullYear() - 11}-01-15`,
      athleteUserId: null,
      guardians: guardians.map((g, n) => ({ ...g, isPrimary: n === 0 })),
      teams: [{ teamId: A.u12.id, teamName: "U12 Girls", teamPath: A.u12.path }],
    },
    { authData: A.owner },
  );
  return id;
};

const sara = () => ({ userId: A.guardian.userID, name: "Sara Parent" });
const khalid = () => ({ userId: A.otherGuardian.userID, name: "Khalid Parent" });
const handOver = () => authAs({ tenantID: A.tenantId, name: "Consent hand-over" });
const decide = (by: AuthData, athleteId: string, kind: string, granted: boolean) =>
  safety.setConsent({ idempotencyKey: idem(), athleteId, kind, granted }, { authData: by });
const media = async (athleteId: string) =>
  (await safety.mediaConsents({ authData: A.owner })).decisions.filter(
    (d) => d.athleteId === athleteId,
  );
const legacy = (
  athleteId: string,
  ref: string,
  over: { kind: string; granted: boolean; at: string; byUserId: string; byName: string },
  basis: "person" | "paper_legacy",
) => ({
  sourceRef: `r4:${athleteId}:${ref}`,
  athleteId,
  ...over,
  basis,
  source: "legacy_people_link",
});

describe("D-A: mediaConsents is the Consent Centre's resolved answer (ACA-2584)", () => {
  it("guardian B's yes after guardian A's no, for video and marketing: no, and the website keeps the picture private", async () => {
    const kid = await freshKid("TwoGuardians", [sara(), khalid()]);
    // Photo: both guardians said yes. Video and marketing: Sara said no, Khalid yes later.
    await decide(A.guardian, kid, "photo", true);
    await decide(A.otherGuardian, kid, "photo", true);
    for (const kind of ["video", "marketing"]) {
      await decide(A.guardian, kid, kind, false);
      const v = await decide(A.otherGuardian, kid, kind, true);
      const yes = v.history.find((h) => h.kind === kind && h.by === A.otherGuardian.userID);
      if (!yes) throw new Error(`no ${kind} yes from the second guardian`);
      // The standing decision is Sara's older no; the decisions run through Khalid's later yes.
      const d = (await media(kid)).find((x) => x.kind === kind);
      expect(d).toMatchObject({ granted: false, decisionsThrough: yes.at });
      expect(Date.parse(d?.at ?? "")).toBeLessThan(Date.parse(yes.at));
    }
    expect((await media(kid)).map((d) => [d.kind, d.granted]).sort()).toEqual([
      ["marketing", false],
      ["photo", true],
      ["video", false],
    ]);
    // The academy's website (marketing site-images) reads the same answers: not public.
    const answers = answersFrom(
      [kid],
      [{ athleteId: kid, photoConsent: true, status: "active" }],
      (await safety.mediaConsents({ authData: A.owner })).decisions,
    );
    expect(answers.get(kid)).toMatchObject({ allowed: false, centreNo: true });
  });

  it("a paper photo form after a guardian's no: no", async () => {
    const kid = await freshKid("PaperAfterNo", [sara()]);
    await decide(A.guardian, kid, "photo", false);
    const out = await paper(A, kid, "photo");
    expect(out.current.photo.pendingPaper).not.toBeNull();
    expect((await media(kid)).find((d) => d.kind === "photo")).toMatchObject({ granted: false });
    const allowed = await safety.photoConsents({ athleteIds: [kid] }, { authData: A.coach });
    expect(allowed.allowed).toEqual([]);
  });

  it("a legacy staff yes after a guardian's no: no", async () => {
    const kid = await freshKid("LegacyAfterNo", [sara()]);
    const t1 = "2026-03-01T09:00:00.000Z";
    const t2 = "2026-05-01T09:00:00.000Z";
    await safety.importLegacyConsents(
      {
        rows: [
          legacy(
            kid,
            "no",
            {
              kind: "photo",
              granted: false,
              at: t1,
              byUserId: A.guardian.userID,
              byName: "Sara Parent",
            },
            "person",
          ),
          legacy(
            kid,
            "desk",
            {
              kind: "photo",
              granted: true,
              at: t2,
              byUserId: A.frontDesk.userID,
              byName: "Hessa Desk",
            },
            "paper_legacy",
          ),
        ],
      },
      { authData: handOver() },
    );
    expect((await media(kid)).find((d) => d.kind === "photo")).toMatchObject({
      granted: false,
      at: t1,
      decisionsThrough: t2,
    });
  });
});

describe("ACA-2584 r4: the legacy hand-over and a repeated no", () => {
  it("D-B: a person's no from a guardian safety doesn't know yet stays a no; paper after it only waits", async () => {
    const kid = await freshKid("UnknownGuardianNo", []);
    const out = await safety.importLegacyConsents(
      {
        rows: [
          legacy(
            kid,
            "no",
            {
              kind: "transport",
              granted: false,
              at: "2026-03-01T09:00:00.000Z",
              byUserId: A.otherGuardian.userID,
              byName: "Khalid Parent",
            },
            "person",
          ),
        ],
      },
      { authData: handOver() },
    );
    expect(out.imported).toBe(1);
    expect(out.states.find((x) => x.athleteId === kid && x.kind === "transport")).toMatchObject({
      granted: false,
      inForce: false,
      basis: "person",
    });
    const later = await paper(A, kid, "transport");
    expect(later.current.transport).toMatchObject({ granted: false, basis: "person" });
    expect(later.current.transport.pendingPaper).not.toBeNull();
  });

  it("a future-dated legacy decision is taken at the hand-over time: a later no outranks it", async () => {
    const kid = await freshKid("FutureDated", [sara()]);
    const future = new Date(Date.now() + 365 * 86_400_000).toISOString();
    const out = await safety.importLegacyConsents(
      {
        rows: [
          legacy(
            kid,
            "yes",
            {
              kind: "emergency_treatment",
              granted: true,
              at: future,
              byUserId: A.guardian.userID,
              byName: "Sara Parent",
            },
            "person",
          ),
        ],
      },
      { authData: handOver() },
    );
    const st = out.states.find((x) => x.athleteId === kid && x.kind === "emergency_treatment");
    expect(Date.parse(st?.at ?? "")).toBeLessThanOrEqual(Date.now());
    const v = await decide(A.guardian, kid, "emergency_treatment", false);
    expect(v.current.emergency_treatment).toMatchObject({ granted: false, basis: "person" });
    expect(
      v.history
        .filter((h) => h.kind === "emergency_treatment")
        .every((h) => Date.parse(h.at) <= Date.now()),
    ).toBe(true);
  });

  it("the guardian's no again dismisses a paper form waiting for them, and is recorded", async () => {
    const kid = await freshKid("DismissPaper", [sara()]);
    await decide(A.guardian, kid, "transport", false);
    const out = await paper(A, kid, "transport");
    expect(out.current.transport.pendingPaper).not.toBeNull();
    const v = await decide(A.guardian, kid, "transport", false);
    expect(v.current.transport).toMatchObject({
      granted: false,
      basis: "person",
      pendingPaper: null,
    });
    expect(
      v.history.filter((h) => h.kind === "transport" && h.by === A.guardian.userID && !h.granted),
    ).toHaveLength(2);
    // With nothing waiting any more, the same no again is not recorded a third time.
    const again = await decide(A.guardian, kid, "transport", false);
    expect(again.history.filter((h) => h.kind === "transport" && !h.granted)).toHaveLength(2);
  });
});

describe("R4 ruling (CTO, FIG-88, 28 Nov): unattributed ticks count only through the grace", () => {
  const DAY = 86_400_000;
  type LegacyRow = Parameters<typeof safety.importLegacyConsents>[0]["rows"][number];
  const tick = (athleteId: string, kind: string): LegacyRow => ({
    sourceRef: `r5:${athleteId}:${kind}`,
    athleteId,
    kind,
    granted: true,
    at: "2026-03-01T09:00:00.000Z",
    byUserId: null,
    byName: "",
    basis: "paper_legacy",
    source: "legacy_people_link",
  });
  const off = { reask: false, openedAt: null };

  it("transport and photo carry their grace end to people and the event; emergency treatment none; mediaConsents lapses with the re-ask OFF", async () => {
    const kid = await freshKid("Unconfirmed", [sara()]);
    const spy = vi.spyOn(events.consentChanged, "publish").mockResolvedValue("msg");
    const handedOver = Date.now();
    let out: Awaited<ReturnType<typeof safety.importLegacyConsents>>;
    let published: events.ConsentChangedV1[];
    try {
      out = await safety.importLegacyConsents(
        { rows: ["transport", "photo", "emergency_treatment"].map((k) => tick(kid, k)) },
        { authData: handOver() },
      );
      published = spy.mock.calls.map(([m]) => m).filter((m) => m.athleteId === kid);
    } finally {
      spy.mockRestore();
    }
    expect(out.imported).toBe(3);
    // The hand-over answer people mirrors, and the announcement every consumer keeps.
    const state = (kind: string) => out.states.find((x) => x.kind === kind && x.athleteId === kid);
    const event = (kind: string) => published.find((m) => m.kind === kind);
    for (const kind of ["transport", "photo"]) {
      expect(state(kind)).toMatchObject({
        inForce: true,
        basis: "paper_legacy",
        unattributed: true,
      });
      const until = Date.parse(state(kind)?.inForceUntil ?? "");
      expect(until).toBeGreaterThan(handedOver + 29 * DAY);
      expect(until).toBeLessThanOrEqual(Date.now() + 30 * DAY);
      expect(event(kind)).toMatchObject({
        inForce: true,
        inForceUntil: state(kind)?.inForceUntil,
        unattributed: true,
      });
    }
    expect(state("emergency_treatment")).toMatchObject({
      inForce: true,
      inForceUntil: null,
      unattributed: true,
    });
    expect(event("emergency_treatment")).toMatchObject({ inForce: true, inForceUntil: null });
    // mediaConsents (community, the website) with the photo re-ask OFF: in force now, not after.
    const photoAt = async (now: Date) =>
      (await withTenant(await getOrm(), A.owner, (em) => latestMediaConsents(em, off, now))).find(
        (d) => d.athleteId === kid && d.kind === "photo",
      );
    expect(await photoAt(new Date())).toMatchObject({ granted: true });
    expect(await photoAt(new Date(Date.now() + 31 * DAY))).toMatchObject({ granted: false });
    // The coverage report reads it as "not confirmed", never as given.
    const report = await safety.consentReport({ authData: A.owner });
    const row = report.rows.find((x) => x.athleteId === kid);
    expect(consentStanding("transport", row?.current.transport ?? { granted: false })).toBe(
      "unconfirmed",
    );
  });
});

describe("R6 (CTO ruling, FIG-88, 28 Nov): medical sharing is protective", () => {
  const DAY = 86_400_000;
  it("an unattributed medical sharing tick does not lapse: the coach keeps seeing it, still 'not confirmed'", async () => {
    const kid = await freshKid("Protected", [sara()]);
    const out = await safety.importLegacyConsents(
      {
        rows: [
          {
            sourceRef: `r6:${kid}:medical_sharing`,
            athleteId: kid,
            kind: "medical_sharing",
            granted: true,
            at: "2026-03-01T09:00:00.000Z",
            byUserId: null,
            byName: "",
            basis: "paper_legacy",
            source: "legacy_people_link",
          },
        ],
      },
      { authData: handOver() },
    );
    expect(out.imported).toBe(1);
    // No end on its own, unlike photo and transport (R4 above).
    const report = await safety.consentReport({ authData: A.owner });
    const s = report.rows.find((x) => x.athleteId === kid)?.current.medical_sharing;
    expect(s).toMatchObject({ granted: true, basis: "paper_legacy" });
    expect(s?.graceUntil ?? null).toBeNull();
    expect(s?.paperForm?.unattributed).toBe(true);
    const later = new Date(Date.now() + 400 * DAY);
    expect(consentInForce("medical_sharing", s ?? { granted: false }, later)).toBe(true);
    expect(consentStanding("medical_sharing", s ?? { granted: false }, later)).toBe("unconfirmed");
    // The medical service's read (careContext) keeps it for the on-duty coach.
    const ctx = await safety.careContext({ athleteIds: [kid] }, { authData: A.owner });
    expect(ctx.athletes.find((x) => x.id === kid)?.medicalSharing).toBe(true);
    // The guardian still sees it to confirm, as the academy's record, never as their own.
    const centre = await safety.consentCenter({ athleteId: kid }, { authData: A.guardian });
    expect(centre.current.medical_sharing).toMatchObject({ granted: true, basis: "paper_legacy" });
  });
});

describe("R6 (CTO ruling, FIG-88, 28 Nov): from 18 a guardian's paper or own decision is refused", () => {
  /*
   * R6 is the rule with `identity.athleteOwnLogin` off. The test cluster's config store holds that
   * flag ON (the owner-all-on global override), and then ACA-2775 applies instead: a guardian
   * neither reads nor decides an adult's consents (`consentCenter` answers
   * `safety_adult_decides_consents`; adult-consent-owner.test.ts covers that). This block pins the
   * flag off in its own process, as that file does, so it keeps proving the R6 branch.
   */
  const wasFlag = athleteOwnLoginGate.flag;
  beforeAll(() => {
    athleteOwnLoginGate.flag = async () => false;
  });
  afterAll(() => {
    athleteOwnLoginGate.flag = wasFlag;
  });

  const adultKid = async (first: string) => {
    const id = newPublicId("athlete");
    await safety.syncAthlete(
      {
        athleteId: id,
        scopePath: A.u12.path,
        firstName: first,
        lastName: "Adult",
        dateOfBirth: `${new Date().getUTCFullYear() - 19}-01-15`,
        athleteUserId: null,
        guardians: [{ ...sara(), isPrimary: true }],
        teams: [{ teamId: A.u12.id, teamName: "U12 Girls", teamPath: A.u12.path }],
      },
      { authData: A.owner },
    );
    return id;
  };

  it("staff can't put a guardian's paper form on file for an athlete of 18 or over, on any paper kind", async () => {
    const id = await adultKid("Paper");
    for (const kind of ["photo", "medical_sharing", "emergency_treatment", "transport"])
      await expect(paper(A, id, kind), kind).rejects.toMatchObject({
        code: "failed_precondition",
        message: ADULT_DECIDES_CONSENT,
      });
    const centre = await safety.consentCenter({ athleteId: id }, { authData: A.guardian });
    expect(centre.history).toEqual([]);
  });

  it("the guardian's own decision through people is refused too, and nothing is recorded", async () => {
    const id = await adultKid("Own");
    for (const kind of ["photo", "emergency_treatment", "transport"])
      await expect(
        safety.recordOwnConsents(
          { athleteId: id, decisions: [{ kind, granted: true }] },
          { authData: A.guardian },
        ),
        kind,
      ).rejects.toMatchObject({ code: "failed_precondition", message: ADULT_DECIDES_CONSENT });
    const centre = await safety.consentCenter({ athleteId: id }, { authData: A.guardian });
    expect(centre.history).toEqual([]);
    expect(centre.canDecide).toBe(false);
  });

  /*
   * CTO ruling (1) (ACA-2584 r8, 28 Nov): a legacy row people hands over that is dated on or after
   * the athlete's 18th birthday (a guardian's own or a staff `paper_legacy` row) is imported and
   * kept in the history, labelled `recordedAfterAdult`, and never counted. A row from before the
   * birthday still counts as the childhood answer.
   */
  const DAY = 86_400_000;
  // adultKid is born on 15 January, 19 years ago: 18 on 15 January last year.
  const eighteenth = Date.parse(`${new Date().getUTCFullYear() - 1}-01-15T00:00:00.000Z`);
  const afterEighteen = new Date(eighteenth + 40 * DAY).toISOString();
  const beforeEighteen = new Date(eighteenth - 200 * DAY).toISOString();
  const legacyRow = (
    athleteId: string,
    kind: string,
    at: string,
    basis: "person" | "paper_legacy",
  ) => ({
    sourceRef: `r8:${athleteId}:${kind}:${basis}:${at}`,
    athleteId,
    kind,
    granted: true,
    at,
    byUserId: basis === "person" ? A.guardian.userID : A.frontDesk.userID,
    byName: basis === "person" ? "Sara Parent" : "Hessa Desk",
    basis,
    source: "legacy_people_link",
  });

  it("CTO ruling (1): a legacy row dated after the 18th birthday is kept in the history, labelled and not counted; medical sharing is off with nothing else", async () => {
    const id = await adultKid("Late");
    const out = await safety.importLegacyConsents(
      {
        rows: [
          legacyRow(id, "medical_sharing", afterEighteen, "paper_legacy"),
          legacyRow(id, "transport", afterEighteen, "person"),
        ],
      },
      { authData: handOver() },
    );
    expect(out.imported).toBe(2);
    // The hand-over answer people mirrors: none. Nothing counted, so neither kind has an answer
    // (`at` null) and `importLegacyConsents` returns no state for it; people's mirror keeps
    // reading it as not given.
    for (const kind of ["medical_sharing", "transport"])
      expect(
        out.states.some((x) => x.athleteId === id && x.kind === kind),
        kind,
      ).toBe(false);
    // The medical service's read (careContext): no sharing for the on-duty coach.
    const ctx = await safety.careContext({ athleteIds: [id] }, { authData: A.owner });
    expect(ctx.athletes.find((x) => x.id === id)?.medicalSharing).toBe(false);
    // Kept in the history, each labelled as recorded after 18 (by staff / by the guardian).
    const centre = await safety.consentCenter({ athleteId: id }, { authData: A.guardian });
    expect(centre.current.medical_sharing).toMatchObject({
      granted: false,
      notCountedAfterAdult: 1,
    });
    const late = centre.history.filter((h) => h.recordedAfterAdult === true);
    expect(late.map((h) => [h.kind, h.basis]).sort()).toEqual([
      ["medical_sharing", "paper_legacy"],
      ["transport", "person"],
    ]);
    // Staff see the number next to the answer in the coverage report.
    const report = await safety.consentReport({ authData: A.owner });
    expect(report.rows.find((x) => x.athleteId === id)?.current.medical_sharing).toMatchObject({
      granted: false,
      notCountedAfterAdult: 1,
    });
  });

  it("CTO ruling (1): a legacy row dated before the 18th birthday still counts as the childhood answer", async () => {
    const id = await adultKid("Early");
    const out = await safety.importLegacyConsents(
      { rows: [legacyRow(id, "medical_sharing", beforeEighteen, "paper_legacy")] },
      { authData: handOver() },
    );
    expect(out.imported).toBe(1);
    const ctx = await safety.careContext({ athleteIds: [id] }, { authData: A.owner });
    expect(ctx.athletes.find((x) => x.id === id)?.medicalSharing).toBe(true);
    const centre = await safety.consentCenter({ athleteId: id }, { authData: A.guardian });
    expect(centre.current.medical_sharing).toMatchObject({
      granted: true,
      basis: "paper_legacy",
      adultToAnswer: true,
    });
    expect(centre.current.medical_sharing.notCountedAfterAdult ?? 0).toBe(0);
    expect(centre.history.some((h) => h.recordedAfterAdult === true)).toBe(false);
  });
});
