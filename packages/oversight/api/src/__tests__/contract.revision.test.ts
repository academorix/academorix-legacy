import { describe, expect, it } from "vitest";

import { policyWith } from "../testing/auth-test-kit";
import { createFixtureOversightApi } from "../core/fixture/index";
import { isApiError } from "../index";
import { applied } from "../testing/approvals-test-kit";

/*
 * Concurrency tokens (apps/academorix/help/src/internal/specs/oversight-api.md, "Wire protocol", 7.5). The reads that show an
 * editable record carry its `revision`; the write that edits it sends it back and is answered
 * `aborted` / `stale_revision` when it is not the current one, with nothing written. A write that
 * sends none is applied to whatever is current. The revision changes on every write.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `revision-test-${(n += 1)}`;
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
    async academy(index: number) {
      const owner = (await api.demo!.listAcademyViewers()).filter((v) => v.role === "owner")[
        index
      ]!;
      await api.demo!.signInAsAcademy({
        academyId: owner.academyId,
        role: "owner",
        idempotencyKey: key(),
      });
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

/** The refusal of a write made from an older view of the record. */
const expectStale = async (run: () => Promise<unknown>) => {
  const e = await failure(run);
  expect(isApiError(e, "aborted")).toBe(true);
  expect((e as { reason?: string }).reason).toBe("stale_revision");
};

const GROUNDS = "The coach register shows two coaches without a valid first aid certificate.";
const REASON = "Send the renewed first aid certificate of both coaches.";
const WHY = "Agreed with the safeguarding lead at the November review.";

describe.each(AUTHORITIES)("revisions (%s)", (authorityId) => {
  it("saveSignInPolicy: a stale save is refused and writes nothing; a current or absent one passes", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const save = (revision: string | undefined, hours: number) =>
      api.saveSignInPolicy({
        ...policyWith({ absoluteHours: hours }),
        revision,
        idempotencyKey: key(),
      });
    const before = await api.getSignInSettings();
    expect(before.revision).toMatch(/^r\d+$/);
    await expectStale(() => save("r0", 4));
    expect((await api.getSignInSettings()).revision).toBe(before.revision);
    expect((await api.getSignInSettings()).policy).toEqual(before.policy);

    const saved = await save(before.revision, 4);
    expect(saved.policy.session.absoluteHours).toBe(4);
    expect(saved.revision).not.toBe(before.revision);
    expect((await api.getSignInSettings()).revision).toBe(saved.revision);
    // The old token is stale now, even for the same values.
    await expectStale(() => save(before.revision, 4));
    // No token: applied to what is current, and the token moves again.
    const again = await save(undefined, 12);
    expect(again.policy.session.absoluteHours).toBe(12);
    expect(again.revision).not.toBe(saved.revision);
  });

  it("saveBrandDraft and publishBrand share the brand's revision, which every write moves", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const before = await api.getBrandSettings();
    const draft = (colour: string, revision?: string) =>
      api.saveBrandDraft({ ...before.draft, colour, revision, idempotencyKey: key() });
    await expectStale(() => draft("#0B6E4F", "r0"));
    expect((await api.getBrandSettings()).changes).toBe(0);

    const saved = await draft("#0B6E4F", before.revision);
    expect(saved.draft.colour).toBe("#0B6E4F");
    expect(saved.revision).not.toBe(before.revision);
    await expectStale(() => draft("#123456", before.revision));
    expect((await api.getBrandSettings()).draft.colour).toBe("#0B6E4F");

    // Publishing from the view before the last save is stale; from the current view it passes.
    await expectStale(() => api.publishBrand({ revision: before.revision, idempotencyKey: key() }));
    expect((await api.getBrandSettings()).published?.colour).not.toBe("#0B6E4F");
    const published = await api.publishBrand({ revision: saved.revision, idempotencyKey: key() });
    expect(published.published?.colour).toBe("#0B6E4F");
    expect(published.revision).not.toBe(saved.revision);

    // Discarding moves the revision too; a save with no revision still works.
    const next = await draft("#224466");
    expect(next.revision).not.toBe(published.revision);
    const discarded = await api.discardBrandDraft({ idempotencyKey: key() });
    expect(discarded.revision).not.toBe(next.revision);
  });

  it("decideEvidence: an item's revision moves with its decision", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const before = await api.getEvidenceItem({ itemId: "ev_09" });
    expect(before.revision).toMatch(/^r\d+$/);
    const other = await api.getEvidenceItem({ itemId: "ev_10" });
    await expectStale(() =>
      api.decideEvidence({
        itemId: "ev_09",
        decision: "approve",
        revision: "r0",
        idempotencyKey: key(),
      }),
    );
    expect((await api.getEvidenceItem({ itemId: "ev_09" })).status).toBe("waiting");
    const decided = await api.decideEvidence({
      itemId: "ev_09",
      decision: "approve",
      revision: before.revision,
      idempotencyKey: key(),
    });
    expect(decided.status).toBe("approved");
    expect(decided.revision).not.toBe(before.revision);
    // Another item's revision is its own.
    expect((await api.getEvidenceItem({ itemId: "ev_10" })).revision).toBe(other.revision);
    // Without a token the call is applied to what is current, and moves that item's revision.
    const noToken = await api.decideEvidence({
      itemId: "ev_10",
      decision: "approve",
      idempotencyKey: key(),
    });
    expect(noToken.status).toBe("approved");
    expect(noToken.revision).not.toBe(other.revision);
  });

  it("issueCaseStep: a case's revision moves with its steps", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const elite = (await api.listAcademies({ limit: 100 })).items.find((r) =>
      /elite/.test(r.academy.id),
    )!;
    const opened = await api.openCase({
      academyId: elite.academy.id,
      standardKey: "people.first_aid",
      origin: "requirement",
      grounds: GROUNDS,
      idempotencyKey: key(),
    });
    expect(opened.revision).toMatch(/^r\d+$/);
    const step = async (revision: string | undefined) =>
      applied(
        await api.issueCaseStep({
          caseId: opened.id,
          kind: "notice",
          reason: REASON,
          revision,
          idempotencyKey: key(),
        }),
      );
    await expectStale(() => step("r0"));
    expect((await api.getCase({ caseId: opened.id })).step).not.toBe("notice");
    const issued = await step(opened.revision);
    expect(issued.step).toBe("notice");
    expect(issued.revision).not.toBe(opened.revision);
    expect((await api.getCase({ caseId: opened.id })).revision).toBe(issued.revision);
    // The next step from the old view is refused before the ladder is asked.
    await expectStale(() =>
      api.issueCaseStep({
        caseId: opened.id,
        kind: "warning",
        reason: REASON,
        revision: opened.revision,
        idempotencyKey: key(),
      }),
    );
  });

  it("planInspection: an academy's plan has a revision that moves when a visit is planned", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const first = (await api.listAcademies()).items.find((r) => r.score === 86)!;
    const options = await api.getInspectionPlanOptions({ academyId: first.academy.id });
    expect(options.revision).toMatch(/^r\d+$/);
    const input = (revision: string | undefined) => ({
      academyId: first.academy.id,
      branchId: options.branches[0]!.id,
      kind: "planned" as const,
      date: "2026-11-20",
      time: "09:00",
      inspectorId: options.inspectors[0]!.inspector.id,
      revision,
      idempotencyKey: key(),
    });
    await expectStale(() => api.planInspection(input("r0")));
    expect((await api.getInspectionPlanOptions({ academyId: first.academy.id })).revision).toBe(
      options.revision,
    );
    const planned = await api.planInspection(input(options.revision));
    expect(planned.inspection.date).toBe("2026-11-20");
    const after = await api.getInspectionPlanOptions({ academyId: first.academy.id });
    expect(after.revision).not.toBe(options.revision);
    await expectStale(() => api.planInspection({ ...input(options.revision), time: "14:00" }));
  });

  it("scheduleAppealHearing: an appeal's revision moves when the hearing is set", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const list = await api.listCases();
    const caseId = list.items.find((c) => c.id.endsWith("-2026-027"))!.id;
    const before = await api.getAppeal({ caseId });
    expect(before.revision).toMatch(/^r\d+$/);
    await signInAs("safeguarding_lead");
    const set = (revision: string | undefined, date: string) =>
      api.scheduleAppealHearing({ caseId, date, time: "10:00", revision, idempotencyKey: key() });
    await expectStale(() => set("r0", "2026-12-02"));
    expect((await api.getAppeal({ caseId })).hearing).toEqual(before.hearing);
    const moved = await set(before.revision, "2026-12-02");
    expect(moved.hearing?.date).toBe("2026-12-02");
    expect(moved.revision).not.toBe(before.revision);
    await expectStale(() => set(before.revision, "2026-12-03"));
    const last = await set(undefined, "2026-12-03");
    expect(last.hearing?.date).toBe("2026-12-03");
  });

  it("saveStandardChange: a standard's revision, and the draft's, move with every saved change", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const std = "people.background_check";
    const before = await api.getStandard({ standardId: std });
    const draftBefore = await api.getPackPublish();
    expect(before.revision).toMatch(/^r\d+$/);
    const save = async (revision: string | undefined, gate: boolean, grace: "keep" | "none") =>
      applied(
        await api.saveStandardChange({
          standardId: std,
          gate,
          grace,
          why: WHY,
          revision,
          idempotencyKey: key(),
        }),
      );
    await expectStale(() => save("r0", true, "none"));
    expect((await api.getStandard({ standardId: std })).revision).toBe(before.revision);
    const saved = await save(before.revision, true, "none");
    expect(saved.revision).not.toBe(before.revision);
    expect((await api.getPackPublish()).revision).not.toBe(draftBefore.revision);
    await expectStale(() => save(before.revision, true, "keep"));
    // Back to the version in force, from the current view.
    const back = await save(saved.revision, true, "keep");
    expect(back.revision).not.toBe(saved.revision);
  });

  it("setVisitTask and saveAcademyBadge: the academy's visit and badge carry revisions", async () => {
    const { api, academy } = make(authorityId);
    await academy(0);
    const visits = await api.getAcademyVisits();
    const visit = visits.visits.find((v) => v.id === "ins_planned_elite")!;
    expect(visit.revision).toMatch(/^r\d+$/);
    const tick = (revision: string | undefined, done: boolean) =>
      api.setVisitTask({
        visitId: visit.id,
        taskId: visit.tasks[0]!.id,
        done,
        revision,
        idempotencyKey: key(),
      });
    await expectStale(() => tick("r0", true));
    const unchanged = (await api.getAcademyVisits()).visits.find((v) => v.id === visit.id)!;
    expect(unchanged.revision).toBe(visit.revision);
    expect(unchanged.tasks[0]!.state).toBe(visit.tasks[0]!.state);
    const ticked = (await tick(visit.revision, true)).visits.find((v) => v.id === visit.id)!;
    expect(ticked.revision).not.toBe(visit.revision);
    // Adding a task is a write to the same visit: the old view is stale for a tick too.
    await api.addVisitTask({
      visitId: visit.id,
      text: "Unlock the equipment store",
      assigneeIndex: 1,
      idempotencyKey: key(),
    });
    await expectStale(() => tick(ticked.revision, false));
    expect((await tick(undefined, false)).visits[0]).toBeDefined();

    const badge = await api.getAcademyBadge();
    expect(badge.revision).toMatch(/^r\d+$/);
    const save = (revision: string | undefined) =>
      api.saveAcademyBadge({
        show: true,
        places: ["footer", "hero"],
        revision,
        idempotencyKey: key(),
      });
    await expectStale(() => save("r0"));
    expect((await api.getAcademyBadge()).settings.places).toEqual(badge.settings.places);
    const saved = await save(badge.revision);
    expect(saved.settings.places).toEqual(["footer", "hero"]);
    expect(saved.revision).not.toBe(badge.revision);
    await expectStale(() => save(badge.revision));
    expect((await save(undefined)).revision).not.toBe(saved.revision);
  });

  it("a replay of a write with the same key answers the first result and does not move the revision", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const before = await api.getSignInSettings();
    const input = {
      ...policyWith({ ssoRequired: false, absoluteHours: 8, forRecords: false }),
      revision: before.revision,
      idempotencyKey: key(),
    };
    const first = await api.saveSignInPolicy(input);
    const replay = await api.saveSignInPolicy(input);
    expect(replay).toEqual(first);
    expect((await api.getSignInSettings()).revision).toBe(first.revision);
  });

  it("Reset demo data clears every revision", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const before = await api.getSignInSettings();
    await api.saveSignInPolicy({ ...policyWith({ absoluteHours: 4 }), idempotencyKey: key() });
    expect((await api.getSignInSettings()).revision).not.toBe(before.revision);
    await api.demo!.resetDemoData({ idempotencyKey: key() });
    await signInAs("head_of_licensing");
    expect((await api.getSignInSettings()).revision).toBe(before.revision);
  });
});
