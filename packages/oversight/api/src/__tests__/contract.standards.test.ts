import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import {
  isApiError,
  OVERSIGHT_DOMAINS,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_TEXT_KEYS,
  OVERSIGHT_WRITES,
} from "../index";
import { applied } from "../testing/approvals-test-kit";

/*
 * STANDARDS domain (design canvas, boards CcStandards, CcStandard, CcPackPublish, CcRulebook),
 * in the style of contract.test.ts: written against `OversightApi`, run for both sample
 * authorities.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;
const BOARD_STANDARD = "people.background_check";
const WHY = "Agreed with the safeguarding lead at the November review.";

const key = (() => {
  let n = 0;
  return () => `standards-test-${(n += 1)}`;
})();

function make(authorityId: string) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  return {
    api,
    async signInAs(role: string, nth = 0) {
      const official = (await api.demo!.listDemoOfficials()).filter((o) => o.role === role)[nth];
      if (!official) throw new Error(`no sample official ${nth} with role ${role}`);
      await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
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

const reasonOf = (error: unknown) => (error as { reason?: string }).reason;

describe.each(AUTHORITIES)("standards (%s)", (authorityId) => {
  it("lists its calls in the registry", () => {
    expect(OVERSIGHT_DOMAINS).toContain("standards");
    for (const call of [
      "listStandardPacks",
      "getStandardPack",
      "getStandard",
      "getStandardChangeEffect",
      "saveStandardChange",
      "getPackPublish",
      "requestPackPublication",
      "approvePackPublication",
      "getRulebook",
      "getRule",
      "sendRuleDraft",
      "discardRuleDraft",
    ] as const)
      expect(OVERSIGHT_METHOD_DOMAINS[call]).toBe("standards");
    for (const write of [
      "saveStandardChange",
      "requestPackPublication",
      "approvePackPublication",
      "sendRuleDraft",
      "discardRuleDraft",
    ] as const)
      expect(OVERSIGHT_WRITES).toContain(write);
  });

  it("needs a session and the standards section", async () => {
    const { api, signInAs } = make(authorityId);
    expect(isApiError(await failure(() => api.listStandardPacks()), "unauthenticated")).toBe(true);
    await signInAs("call_centre");
    expect(isApiError(await failure(() => api.listStandardPacks()), "permission_denied")).toBe(
      true,
    );
    expect(isApiError(await failure(() => api.getRulebook()), "permission_denied")).toBe(true);
  });

  it("gives the board's three packs to the head of licensing", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const view = await api.listStandardPacks();
    expect(view.rules).toBe(7);
    expect(view.packs.map((p) => p.status)).toEqual(["in_force", "draft", "foreign"]);
    const [inForce, draft, foreign] = view.packs;
    expect(inForce).toMatchObject({
      version: "3",
      inForceFrom: "2026-09-01",
      standards: 28,
      pillars: 7,
      gates: 6,
      academies: 214,
    });
    expect(draft).toMatchObject({ version: "4", takesEffect: "2027-02-01", changes: 1 });
    expect(foreign).toMatchObject({ version: "1", standards: 9, academies: 38, gates: 2 });
    expect(foreign!.pillars).toBeUndefined();
  });

  it("gives the pack in force as 28 standards in 7 pillars that add up to 100 points", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const packs = await api.listStandardPacks();
    const view = await api.getStandardPack({ packId: packs.packs[0]!.id });
    expect(view.points).toBe(100);
    expect(view.groups).toHaveLength(7);
    const rows = view.groups.flatMap((g) => g.standards);
    expect(rows).toHaveLength(28);
    expect(rows.filter((r) => r.gate)).toHaveLength(6);
    expect(view.groups.reduce((n, g) => n + (g.weight ?? 0), 0)).toBe(100);
    for (const g of view.groups)
      expect(g.standards.reduce((n, s) => n + (s.weight ?? 0), 0)).toBe(g.weight);
    expect(rows.every((r) => r.canOpen && !r.changed)).toBe(true);
    expect(view.draft).toBeUndefined();
    expect(view.can).toEqual({ draftChange: true, publish: false, approve: false });
    // Every title, renewal and verifier is a word of the catalogue.
    for (const r of rows)
      expect(OVERSIGHT_TEXT_KEYS.standardsText).toContain(`renewal.${r.renewal}`);
  });

  it("gives the draft with its one change against version 3", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const packs = await api.listStandardPacks();
    const view = await api.getStandardPack({ packId: packs.packs[1]!.id });
    expect(view.draft).toMatchObject({ unchanged: 27, against: "3" });
    expect(view.draft!.changes).toHaveLength(1);
    const change = view.draft!.changes[0]!;
    expect(change).toMatchObject({
      key: "safeguarding.training_coverage",
      field: "renewal",
      before: { key: "renewal.every_24_months" },
      after: { key: "renewal.every_12_months" },
      effect: { key: "effect.renew_sooner", params: { academies: 38 } },
    });
    const rows = view.groups.flatMap((g) => g.standards);
    expect(rows.filter((r) => r.changed).map((r) => r.key)).toEqual([
      "safeguarding.training_coverage",
    ]);
    expect(view.can.publish).toBe(true);
  });

  it("gives another authority's pack read only, outside the score", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const packs = await api.listStandardPacks();
    const view = await api.getStandardPack({ packId: packs.packs[2]!.id });
    expect(view.points).toBeNull();
    expect(view.foreign?.countsInScore).toBe(false);
    expect(view.groups).toHaveLength(1);
    expect(view.groups[0]!.pillar).toBeNull();
    expect(view.groups[0]!.standards).toHaveLength(9);
    expect(view.groups[0]!.standards.every((s) => !s.canOpen && s.weight === null)).toBe(true);
    expect(view.can).toEqual({ draftChange: false, publish: false, approve: false });
    for (const s of view.groups[0]!.standards)
      expect(OVERSIGHT_TEXT_KEYS.foreignStandard).toContain(s.titleKey);
  });

  it("answers not_found for a pack or a standard that does not exist", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const pack = await failure(() => api.getStandardPack({ packId: "pack_nowhere" }));
    expect(isApiError(pack, "not_found")).toBe(true);
    expect((pack as Error).message).toBe("Not found.");
    const standard = await failure(() => api.getStandard({ standardId: "people.nothing" }));
    expect(isApiError(standard, "not_found")).toBe(true);
    expect((standard as Error).message).toBe("Not found.");
    // Another authority's standard has no page here.
    const foreign = await failure(() => api.getStandard({ standardId: "swim.lifeguard" }));
    expect(isApiError(foreign, "not_found")).toBe(true);
  });

  it("gives the board's standard: 198 met, 3 not met, 13 not yet known", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const view = await api.getStandard({ standardId: BOARD_STANDARD });
    expect(view).toMatchObject({
      key: BOARD_STANDARD,
      // The board draws "7 of 28" with premises under licensing; the sample pack keeps premises
      // under facilities, so the background check is its sixth standard.
      position: 6,
      pillar: "people",
      weight: 6,
      pillarWeight: 20,
      gate: true,
      source: "system",
      renewal: "continuous",
    });
    expect(view.pack).toMatchObject({ version: "3", inForceFrom: "2026-09-01", standards: 28 });
    expect(view.meeting).toMatchObject({ academies: 214, met: 198, notMet: 3, notKnown: 13 });
    expect(view.meeting.notKnownWhy).toEqual({ applicants: 7, beforeFirstReport: 6 });
    expect(view.meeting.notMetAcademies).toHaveLength(1);
    expect(view.meeting.notMetAcademies[0]).toMatchObject({ since: "2026-10-21", band: "below" });
    expect(view.meeting.moreNotMet.reduce((n, o) => n + o.academies, 0)).toBe(2);
    expect(view.comparison?.rows).toHaveLength(6);
    expect(view.comparison?.rows.filter((r) => r.changed)).toHaveLength(5);
    expect(view.facts.reuse).toHaveLength(2);
    expect(view.example?.status).toBe("approved");
    expect(view.draft).toMatchObject({ version: "4", hasGrace: true, change: null });
    expect(view.can.draftChange).toBe(true);
    expect(view.activity.map((a) => a.kind)).toEqual([
      "draft_started",
      "gate_failed",
      "version_in_force",
      "version_in_force",
    ]);
    // Nothing of a standard counts children.
    expect(JSON.stringify(view)).not.toMatch(/"kind":"(value|suppressed)"/);
  });

  it("cuts a standard's figures and named academies to the caller's reach", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("analyst");
    const whole = await api.getStandard({ standardId: BOARD_STANDARD });
    expect(whole.meeting.academies).toBe(214);
    // The analyst reads standards and drafts, but opens no case.
    expect(whole.meeting.notMetAcademies[0]?.caseId).toBeUndefined();
    await signInAs("inspector");
    const denied = await failure(() => api.getStandard({ standardId: BOARD_STANDARD }));
    expect(isApiError(denied, "permission_denied")).toBe(true);
  });

  it("shows the effect of removing the grace before it is saved", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const effect = await api.getStandardChangeEffect({
      standardId: BOARD_STANDARD,
      gate: true,
      grace: "none",
    });
    expect(effect).toMatchObject({ wouldMove: 16, staffInGrace: 21, more: 14 });
    expect(effect.byOffice.map((o) => o.academies)).toEqual([5, 7, 4]);
    expect(effect.includes).toHaveLength(2);
    const same = await api.getStandardChangeEffect({
      standardId: BOARD_STANDARD,
      gate: true,
      grace: "keep",
    });
    expect(same.wouldMove).toBe(0);

    await signInAs("chairman");
    const denied = await failure(() =>
      api.getStandardChangeEffect({ standardId: BOARD_STANDARD, gate: true, grace: "none" }),
    );
    expect(isApiError(denied, "permission_denied")).toBe(true);
  });

  it("saves a change into the draft, and takes it out again", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const saved = applied(
      await api.saveStandardChange({
        standardId: BOARD_STANDARD,
        gate: true,
        grace: "none",
        why: WHY,
        idempotencyKey: key(),
      }),
    );
    expect(saved.draft?.change).toMatchObject({ gate: true, grace: "none", why: WHY });
    expect(saved.gate).toBe(true);
    expect(saved.activity[0]?.kind).toBe("draft_changed");

    const packs = await api.listStandardPacks();
    expect(packs.packs[1]!.changes).toBe(2);
    const draft = await api.getStandardPack({ packId: packs.packs[1]!.id });
    expect(draft.draft!.changes.map((c) => c.field)).toEqual(["renewal", "grace"]);
    expect(draft.draft!.changes[1]!.why).toEqual({ typed: WHY });
    expect(draft.draft!.unchanged).toBe(26);
    // The version in force is never touched.
    const inForce = await api.getStandardPack({ packId: packs.packs[0]!.id });
    expect(inForce.groups.flatMap((g) => g.standards).every((s) => !s.changed)).toBe(true);

    const back = applied(
      await api.saveStandardChange({
        standardId: BOARD_STANDARD,
        gate: true,
        grace: "keep",
        why: WHY,
        idempotencyKey: key(),
      }),
    );
    expect(back.draft?.change).toBeNull();
    expect((await api.listStandardPacks()).packs[1]!.changes).toBe(1);
  });

  it("refuses a change without a reason, without a difference or without the capability", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const short = await failure(() =>
      api.saveStandardChange({
        standardId: BOARD_STANDARD,
        gate: true,
        grace: "none",
        why: "too short",
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(short, "invalid_argument")).toBe(true);
    expect((short as { details: { field: string }[] }).details[0]?.field).toBe("why");

    const nothing = await failure(() =>
      api.saveStandardChange({
        standardId: BOARD_STANDARD,
        gate: true,
        grace: "keep",
        why: WHY,
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(nothing, "invalid_argument")).toBe(true);
    expect(reasonOf(nothing)).toBe("nothing_changed");

    const noGrace = await failure(() =>
      api.saveStandardChange({
        standardId: "people.first_aid",
        gate: true,
        grace: "none",
        why: WHY,
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(noGrace, "invalid_argument")).toBe(true);

    await signInAs("chairman");
    const denied = await failure(() =>
      api.saveStandardChange({
        standardId: BOARD_STANDARD,
        gate: true,
        grace: "none",
        why: WHY,
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(denied, "permission_denied")).toBe(true);
  });

  it("works out the board's publish plan: 1 Feb 2027, 60 days' grace, 79 days' notice", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const view = await api.getPackPublish();
    expect(view.against).toBe("3");
    expect(view.changes).toHaveLength(1);
    expect(view.unchanged).toBe(27);
    expect(view.plan).toMatchObject({
      takesEffect: "2027-02-01",
      graceDays: 60,
      graceEnds: "2027-04-02",
      noticeOn: "2026-11-14",
      noticeDays: 79,
      earliest: "2026-12-14",
      tooSoon: false,
      labelDays: 30,
    });
    expect(view.rules).toEqual({ minNoticeDays: 30, graceDays: [0, 30, 60, 90] });
    expect(view.notice.academies).toBe(214);
    expect(view.predicted).toMatchObject({ academies: 38, staffDue: 212 });
    expect(view.checks).toHaveLength(5);
    expect(view.checks.every((c) => c.passed)).toBe(true);
    expect(view.publication).toBeNull();
    expect(view.can).toEqual({ publish: true, approve: false });

    // The board's refused date: 17 days after the notice.
    const soon = await api.getPackPublish({ takesEffect: "2026-12-01" });
    expect(soon.plan).toMatchObject({ noticeDays: 17, tooSoon: true, earliest: "2026-12-14" });
    expect(soon.checks.find((c) => c.key === "notice")?.passed).toBe(false);
  });

  it("publishes with four eyes: one official asks, another approves", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const before = await api.getPackPublish();

    const soon = await failure(() =>
      api.requestPackPublication({
        revision: before.revision,
        takesEffect: "2026-12-01",
        graceDays: 60,
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(soon, "invalid_argument")).toBe(true);
    expect(reasonOf(soon)).toBe("notice_too_short");

    const stale = await failure(() =>
      api.requestPackPublication({
        revision: "r0",
        takesEffect: "2027-02-01",
        graceDays: 60,
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(stale, "aborted")).toBe(true);

    const idempotencyKey = key();
    const asked = applied(
      await api.requestPackPublication({
        revision: before.revision,
        takesEffect: "2027-02-01",
        graceDays: 60,
        idempotencyKey,
      }),
    );
    expect(asked.publication).toMatchObject({
      status: "awaiting_approval",
      takesEffect: "2027-02-01",
      graceDays: 60,
      graceEnds: "2027-04-02",
    });
    expect(asked.can).toEqual({ publish: false, approve: false });
    // The same key replays; it does not ask twice.
    expect(
      await api.requestPackPublication({
        revision: before.revision,
        takesEffect: "2027-02-01",
        graceDays: 60,
        idempotencyKey,
      }),
    ).toEqual(asked);
    expect((await api.listStandardPacks()).packs[1]!.status).toBe("awaiting_approval");

    // The asker cannot give the second approval, and the draft is closed to changes.
    const own = await failure(() => api.approvePackPublication({ idempotencyKey: key() }));
    expect(isApiError(own, "permission_denied") || reasonOf(own) === "same_approver").toBe(true);
    const closed = await failure(() =>
      api.saveStandardChange({
        standardId: BOARD_STANDARD,
        gate: true,
        grace: "none",
        why: WHY,
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(closed, "failed_precondition")).toBe(true);
    expect(reasonOf(closed)).toBe("publication_pending");

    await signInAs("chairman");
    const waiting = await api.getPackPublish();
    expect(waiting.can).toEqual({ publish: false, approve: true });
    const approved = await api.approvePackPublication({ idempotencyKey: key() });
    expect(approved.publication?.status).toBe("published");
    expect(approved.publication?.approvedAt).toBeDefined();
    expect(approved.publication?.askedBy.id).not.toBe(approved.publication?.approver.id);
    expect((await api.listStandardPacks()).packs[1]!.status).toBe("published");

    const twice = await failure(() => api.approvePackPublication({ idempotencyKey: key() }));
    expect(isApiError(twice, "failed_precondition")).toBe(true);
    expect(reasonOf(twice)).toBe("nothing_to_approve");

    // The demo reset takes the draft back to where the sample world has it.
    await api.demo!.resetDemoData({ idempotencyKey: key() });
    await signInAs("head_of_licensing");
    expect((await api.listStandardPacks()).packs[1]!.status).toBe("draft");
  });

  it("gives the rulebook's seven rules, one of them being drafted", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const book = await api.getRulebook();
    expect(book.rules.map((r) => r.id)).toEqual([
      "R-01",
      "R-07",
      "R-12",
      "R-14",
      "R-18",
      "R-21",
      "R-25",
    ]);
    expect(book.draftsInReview).toBe(2);
    expect(book.packs).toBe(2);
    const by = (id: string) => book.rules.find((r) => r.id === id)!;
    expect(by("R-01").appliesTo.academies).toBe(201);
    expect(by("R-07").appliesTo.academies).toBe(214);
    expect(by("R-14").appliesTo.academies).toBe(41);
    expect(by("R-21").appliesTo.academies).toBe(23);
    expect(by("R-25")).toMatchObject({ status: "upcoming", since: "2027-03-01" });
    expect(by("R-25").appliesTo.academies).toBe(152);
    expect(by("R-12")).toMatchObject({ status: "draft", version: 3, draftVersion: 4 });
    for (const r of book.rules) {
      expect(OVERSIGHT_TEXT_KEYS.ruleTitle).toContain(r.titleKey);
      expect(OVERSIGHT_TEXT_KEYS.rulebookText).toContain(r.appliesTo.scope.key);
    }
  });

  it("gives one rule with its versions, and the draft with who it changes", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const pool = await api.getRule({ ruleId: "R-14" });
    expect(pool).toMatchObject({ version: 2, standards: 5, packVersion: "3", draft: null });
    expect(pool.versions.map((v) => v.status)).toEqual(["current", "past"]);
    expect(pool.applies).toHaveLength(4);
    expect(pool.split).toMatchObject({ params: { licensed: 39, provisional: 2 } });

    const ratios = await api.getRule({ ruleId: "R-12" });
    expect(ratios.versions.map((v) => v.status)).toEqual(["draft", "current", "past", "past"]);
    expect(ratios.draft).toMatchObject({ version: 4, against: 3, status: "draft" });
    expect(ratios.draft!.changes).toHaveLength(2);
    expect(ratios.draft!.changes[0]).toMatchObject({ kind: "changed", before: 8, after: 6 });
    expect(ratios.draft!.impact).toMatchObject({
      academies: 201,
      wouldFall: 64,
      noticeDays: 30,
      appliesFrom: "2027-02-01",
    });
    expect(ratios.draft!.impact.byOffice.map((o) => [o.academies, o.ofAcademies])).toEqual([
      [21, 61],
      [26, 82],
      [17, 71],
    ]);
    expect(ratios.draft!.approval.map((a) => a.step)).toEqual(["drafted", "reviewed", "waiting"]);
    expect(ratios.draft!.can).toEqual({ send: true, discard: true });

    const unknown = await failure(() => api.getRule({ ruleId: "R-99" }));
    expect(isApiError(unknown, "not_found")).toBe(true);
    expect((unknown as Error).message).toBe("Not found.");
  });

  it("sends a rule's draft for approval once, or discards it", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("chairman");
    const denied = await failure(() =>
      api.sendRuleDraft({ ruleId: "R-12", idempotencyKey: key() }),
    );
    expect(isApiError(denied, "permission_denied")).toBe(true);

    await signInAs("head_of_licensing");
    const none = await failure(() => api.sendRuleDraft({ ruleId: "R-14", idempotencyKey: key() }));
    expect(isApiError(none, "failed_precondition")).toBe(true);
    expect(reasonOf(none)).toBe("no_draft");

    const sent = await api.sendRuleDraft({ ruleId: "R-12", idempotencyKey: key() });
    expect(sent.draft).toMatchObject({ status: "sent", can: { send: false, discard: false } });
    expect(sent.draft!.approval.map((a) => a.step)).toEqual([
      "drafted",
      "reviewed",
      "sent",
      "waiting",
    ]);
    const again = await failure(() => api.sendRuleDraft({ ruleId: "R-12", idempotencyKey: key() }));
    expect(reasonOf(again)).toBe("no_draft");

    await api.demo!.resetDemoData({ idempotencyKey: key() });
    await signInAs("head_of_licensing");
    const discarded = await api.discardRuleDraft({ ruleId: "R-12", idempotencyKey: key() });
    expect(discarded).toMatchObject({ status: "in_force", draft: null });
    expect(discarded.versions.map((v) => v.status)).toEqual(["current", "past", "past"]);
    expect((await api.getRulebook()).draftsInReview).toBe(1);
  });
});
