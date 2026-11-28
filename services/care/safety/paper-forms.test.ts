import { newPublicId } from "@academorix/db";
import { PAPER_FORM_ATTESTATION_VERSION, PHOTO_CONSENT_TEXT_VERSION } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, idem } from "../../lib/testing";
import { consentFormTemplate, paperScan, pendingPaperScan } from "../../academy/people/testing";
import { getOrm } from "./orm";
import { careWorld, code, type CareWorld } from "./test-world";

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
    await safety.setConsent(
      { idempotencyKey: idem(), athleteId: adam, kind: "transport", granted: false },
      { authData: A.guardian },
    );
    expect(await code(paper(A, adam, "transport"))).toBe("failed_precondition");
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

describe("legacy hand-over: a staff yes never becomes the answer over the family (ACA-2584)", () => {
  const system = () => authAs({ tenantID: A.tenantId, name: "Consent hand-over" });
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
    // It is the guardian's decision: staff can't put a paper form over it either.
    expect(await code(paper(A, kid, "transport"))).toBe("failed_precondition");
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
