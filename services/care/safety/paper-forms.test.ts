import { PAPER_FORM_ATTESTATION_VERSION, PHOTO_CONSENT_TEXT_VERSION } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { idem } from "../../lib/testing";
import { consentFormTemplate, paperScan } from "../../academy/people/testing";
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
