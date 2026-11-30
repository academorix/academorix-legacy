import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { isApiError } from "../index";

/*
 * ACADEMY RECORD (boards CcAcademyLicence and CcAcademyShared), in the style of contract.test.ts:
 * run for both sample authorities. An academy outside reach is `not_found`, a document never
 * travels in an answer, and what an academy shares is counts already suppressed.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `record-test-${(n += 1)}`;
})();

function make(authorityId: string) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  return {
    api,
    async signInAs(role: string, nth = 0) {
      const official = (await api.demo!.listDemoOfficials()).filter((o) => o.role === role)[nth];
      if (!official) throw new Error(`no sample official ${nth} with role ${role}`);
      await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
      return official;
    },
  };
}

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

async function academyIds(api: ReturnType<typeof make>["api"]) {
  const rows = (await api.listAcademies({ limit: 100 })).items;
  const by = (re: RegExp) => rows.find((r) => re.test(r.academy.id))!.academy.id;
  return {
    elite: by(/elite/),
    ace: by(/ace_tennis/),
    padel: by(/padel/),
    handball: by(/handball/),
    rows,
  };
}

describe.each(AUTHORITIES)("academy record (%s)", (authorityId) => {
  it("lists an academy's documents with what is current, replaced and missing", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const { elite } = await academyIds(api);
    const docs = await api.getAcademyDocuments({ academyId: elite });
    expect(docs.items).toHaveLength(9);
    expect(docs.counts).toEqual({ current: 8, replaced: 1 });
    expect(docs.linkSeconds).toBe(300);
    const policies = docs.items.filter((d) => d.kind === "safeguarding_policy");
    expect(policies.map((d) => [d.version, d.status])).toEqual([
      [4, "approved"],
      [3, "replaced"],
    ]);
    const premises = docs.items.filter((d) => d.kind === "premises_approval");
    expect(premises.map((d) => d.status)).toEqual(["approved", "approved", "in_review"]);
    // A document that expires within 30 days says how many days are left.
    const insurance = docs.items.find((d) => d.kind === "insurance_certificate")!;
    expect(insurance.expiresInDays).toBe(20);
    // The filters are the server's.
    const current = await api.getAcademyDocuments({ academyId: elite, show: "current" });
    expect(current.items).toHaveLength(8);
    const safety = await api.getAcademyDocuments({ academyId: elite, pillar: "safeguarding" });
    expect(safety.items.every((d) => d.pillar === "safeguarding")).toBe(true);
    // Nothing of a document travels: no bytes, no address, no child.
    expect(JSON.stringify(docs)).not.toMatch(/https?:|base64|"url"/);
  });

  it("shows a branch without an approval as missing, and refuses to open what was never sent", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const rows = (await api.listAcademies({ limit: 100 })).items;
    let missing: { academyId: string; documentId: string } | null = null;
    for (const r of rows) {
      const docs = await api.getAcademyDocuments({ academyId: r.academy.id });
      const m = docs.items.find((d) => d.status === "missing");
      if (m) missing = { academyId: r.academy.id, documentId: m.id };
    }
    expect(missing).not.toBeNull();
    const error = await failure(() =>
      api.openAcademyDocument({ ...missing!, idempotencyKey: key() }),
    );
    expect(isApiError(error, "failed_precondition")).toBe(true);
    expect(isApiError(error) && error.reason).toBe("not_sent");
  });

  it("opens a document through a recorded link that shows in the academy's openings", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const { elite } = await academyIds(api);
    const before = await api.getAcademyShared({ academyId: elite });
    const doc = (await api.getAcademyDocuments({ academyId: elite })).items.find((d) => d.canOpen)!;
    const k = key();
    const opened = await api.openAcademyDocument({
      academyId: elite,
      documentId: doc.id,
      idempotencyKey: k,
    });
    expect(opened.lastsSeconds).toBe(300);
    expect(
      await api.openAcademyDocument({ academyId: elite, documentId: doc.id, idempotencyKey: k }),
    ).toEqual(opened);
    const after = await api.getAcademyShared({ academyId: elite });
    expect(after.openings.total).toBe(before.openings.total + 1);
    expect(after.openings.latest[0]!.what.key).toBe(doc.kind);
    const other = await failure(() =>
      api.openAcademyDocument({ academyId: elite, documentId: "doc_none", idempotencyKey: key() }),
    );
    expect(isApiError(other, "not_found")).toBe(true);
  });

  it("asks the registry again and moves the day it was checked", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const { elite, handball } = await academyIds(api);
    const before = await api.getAcademy({ academyId: elite });
    expect(before.licence.registryCheckedOn).toBe("2026-11-13");
    const check = await api.checkLicenceRegistry({ academyId: elite, idempotencyKey: key() });
    expect(check).toEqual({ checkedOn: "2026-11-14", matches: true });
    expect((await api.getAcademy({ academyId: elite })).licence.registryCheckedOn).toBe(
      "2026-11-14",
    );
    const none = await failure(() =>
      api.checkLicenceRegistry({ academyId: handball, idempotencyKey: key() }),
    );
    expect(isApiError(none, "failed_precondition")).toBe(true);
  });

  it("lists facilities per branch with the premises approval each one has", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const { elite } = await academyIds(api);
    const view = await api.getAcademyFacilities({ academyId: elite });
    expect(view.branches).toHaveLength(3);
    expect(view.summary).toEqual({ approved: 2, inReview: 1, missing: 0 });
    const review = view.branches.find((b) => b.premises.status === "in_review")!;
    expect(review.approval?.sentOn).toBe("2026-11-10");
    expect(review.approval?.reviewer.id).toBeDefined();
    const pool = view.branches.find((b) => b.facilities.some((f) => f.key === "pool"))!;
    expect(pool.checks).toMatchObject({ kind: "pool", status: "met" });
    expect(view.branches.every((b) => b.facilities.some((f) => f.key === "changing_rooms"))).toBe(
      true,
    );
  });

  it("shares only counts: figures arrive suppressed and banded, never a child", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const { elite } = await academyIds(api);
    const view = await api.getAcademyShared({ academyId: elite });
    expect(view.link.state).toBe("linked");
    expect(view.automatic.total).toBe(31);
    expect(view.automatic.rows.map((r) => r.key)).toEqual([
      "staff_verified",
      "credentials_expiring",
      "training_coverage",
      "sessions_within_ratio",
      "athletes_by_cell",
      "incidents_by_kind",
      "concerns_raised",
      "sessions_now",
    ]);
    const ratio = view.automatic.rows.find((r) => r.key === "sessions_within_ratio")!.value;
    expect(ratio).toMatchObject({ kind: "rate", sessions: 642 });
    const concerns = view.automatic.rows.find((r) => r.key === "concerns_raised")!.value;
    // Outside the safeguarding role a safety count is a band, never a number.
    expect(concerns).toMatchObject({ kind: "safety", value: { kind: "band" } });
    const incidents = view.automatic.rows.find((r) => r.key === "incidents_by_kind")!.value;
    expect(JSON.stringify(incidents)).not.toMatch(/"exact"/);
    expect(view.openings.total).toBe(27);
    expect(view.openings.since).toBe("2026-09-02");
    expect(view.openings.latest).toHaveLength(4);
    expect(view.documents.total).toBe(9);
    expect(view.documents.latest).toHaveLength(3);
    expect(view.requests!.items.map((r) => r.academy.id)).toEqual(
      view.requests!.items.map(() => elite),
    );
    expect(view.can.remind).toBe(false);

    const lead = make(authorityId);
    await lead.signInAs("safeguarding_lead");
    const own = await lead.api.getAcademyShared({ academyId: elite });
    const exact = own.automatic.rows.find((r) => r.key === "concerns_raised")!.value;
    expect(exact).toMatchObject({ kind: "safety", value: { kind: "exact" } });
  });

  it("shows a waiting link for an applicant, and a reminder goes once a day", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const { handball } = await academyIds(api);
    const view = await api.getAcademyShared({ academyId: handball });
    expect(view.link).toMatchObject({ state: "waiting" });
    expect(view.automatic.rows).toEqual([]);
    expect(view.can.remind).toBe(true);
    await api.remindAcademyLink({ academyId: handball, idempotencyKey: key() });
    const after = await api.getAcademyShared({ academyId: handball });
    expect(after.link).toMatchObject({ state: "waiting", remindedOn: "2026-11-14" });
    expect(after.can.remind).toBe(false);
    const again = await failure(() =>
      api.remindAcademyLink({ academyId: handball, idempotencyKey: key() }),
    );
    expect(isApiError(again, "failed_precondition")).toBe(true);
    const { elite } = await academyIds(api);
    const linked = await failure(() =>
      api.remindAcademyLink({ academyId: elite, idempotencyKey: key() }),
    );
    expect(isApiError(linked) && linked.reason).toBe("already_linked");
  });

  it("answers an academy outside reach not_found, as for one that does not exist", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const { rows } = await academyIds(api);
    await signInAs("inspector", 0);
    const mine = new Set((await api.listAcademies({ limit: 100 })).items.map((r) => r.academy.id));
    const outside = rows.map((r) => r.academy.id).find((id) => !mine.has(id))!;
    const unknown = await failure(() => api.getAcademyDocuments({ academyId: "aca_none" }));
    expect(isApiError(unknown, "not_found")).toBe(true);
    for (const run of [
      () => api.getAcademyDocuments({ academyId: outside }),
      () => api.getAcademyFacilities({ academyId: outside }),
      () => api.getAcademyShared({ academyId: outside }),
      () =>
        api.openAcademyDocument({ academyId: outside, documentId: "doc_x", idempotencyKey: key() }),
      () => api.checkLicenceRegistry({ academyId: outside, idempotencyKey: key() }),
    ]) {
      const error = await failure(run);
      expect(isApiError(error, "not_found")).toBe(true);
      expect(isApiError(error) && error.message).toBe(isApiError(unknown) ? unknown.message : "");
    }
  });

  it("closes a refused request, or raises it through the legal channel with a reference", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const { ace } = await academyIds(api);
    const shared = await api.getAcademyShared({ academyId: ace });
    const refused = shared.requests!.items.find((r) => r.status === "refused")!;
    expect(refused.can.close).toBe(true);
    const bad = await failure(() =>
      api.closeRequest({ requestId: refused.id, how: "legal_channel", idempotencyKey: key() }),
    );
    expect(isApiError(bad, "invalid_argument")).toBe(true);
    expect(isApiError(bad) && bad.details.map((d) => d.field)).toEqual(["reference"]);
    const closed = await api.closeRequest({
      requestId: refused.id,
      how: "legal_channel",
      reference: "ORD-2026-77",
      idempotencyKey: key(),
    });
    expect(closed.status).toBe("closed");
    expect(closed.closed).toMatchObject({ how: "legal_channel", reference: "ORD-2026-77" });
    expect(closed.can.close).toBe(false);
    const again = await failure(() =>
      api.closeRequest({ requestId: refused.id, how: "close", idempotencyKey: key() }),
    );
    expect(isApiError(again) && again.reason).toBe("not_refused");
    const after = await api.getAcademyShared({ academyId: ace });
    expect(after.requests!.items.find((r) => r.id === refused.id)!.status).toBe("closed");
    // A role that may not request records cannot close one.
    const analyst = make(authorityId);
    await analyst.signInAs("chairman");
    const denied = await failure(() =>
      analyst.api.closeRequest({ requestId: refused.id, how: "close", idempotencyKey: key() }),
    );
    expect(isApiError(denied, "permission_denied")).toBe(true);
  });
});
