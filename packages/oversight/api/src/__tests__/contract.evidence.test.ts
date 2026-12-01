import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import {
  isApiError,
  OVERSIGHT_DOMAINS,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_TEXT_KEYS,
  OVERSIGHT_WRITES,
  type OversightApi,
} from "../index";

/*
 * EVIDENCE domain (design canvas, boards CcEvidenceQueue and CcEvidenceReview), in the style of
 * contract.test.ts: written against `OversightApi`, run for both sample authorities.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;
/** The board's item: an insurance certificate sent for a licence renewal. */
const BOARD_ITEM = "ev_06";
const REASON = "The certificate ends before the new licence period does.";

const key = (() => {
  let n = 0;
  return () => `evidence-test-${(n += 1)}`;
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

/** The academy's requirements as its page shows them. */
async function requirementsOf(api: OversightApi, academyId: string) {
  const page = await api.getAcademy({ academyId });
  return page.requirements;
}

describe.each(AUTHORITIES)("evidence (%s)", (authorityId) => {
  it("lists its calls in the registry", () => {
    expect(OVERSIGHT_DOMAINS).toContain("evidence");
    for (const call of [
      "getEvidenceAccess",
      "listEvidence",
      "getEvidenceItem",
      "openEvidenceDocument",
      "decideEvidence",
      "returnEvidenceUnread",
    ] as const)
      expect(OVERSIGHT_METHOD_DOMAINS[call]).toBe("evidence");
    for (const write of ["openEvidenceDocument", "decideEvidence", "returnEvidenceUnread"] as const)
      expect(OVERSIGHT_WRITES).toContain(write);
  });

  it("needs a session, and the evidence section for everything but who reviews", async () => {
    const { api, signInAs } = make(authorityId);
    expect(isApiError(await failure(() => api.getEvidenceAccess()), "unauthenticated")).toBe(true);
    await signInAs("analyst");
    // Board CcEvidenceQueue, second frame: an analyst learns who reviews, never the queue.
    const access = await api.getEvidenceAccess();
    expect(access.canReview).toBe(false);
    expect(access.reviewers).toHaveLength(3);
    expect(access.grantedBy).toHaveLength(1);
    expect(isApiError(await failure(() => api.listEvidence()), "permission_denied")).toBe(true);
    expect(
      isApiError(
        await failure(() => api.getEvidenceItem({ itemId: BOARD_ITEM })),
        "permission_denied",
      ),
    ).toBe(true);
    expect((await api.getSession())!.counts.evidence).toBeNull();
  });

  it("gives the board's queue to the head of licensing: 37 waiting, 5 over the target", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    expect((await api.getEvidenceAccess()).canReview).toBe(true);
    const list = await api.listEvidence();
    expect(list.summary).toEqual({ waiting: 37, overTarget: 5, targetDays: 2, escalated: 1 });
    expect((await api.getSession())!.counts.evidence).toBe(37);
    expect(list.week).toEqual({ decided: 64, reviewers: 4, onTimePct: 91 });
    expect(list.openingsToday).toHaveLength(3);
    expect(list.openingsToday[0]).toMatchObject({ itemId: BOARD_ITEM, live: true });
    expect(list.reviewers).toHaveLength(3);
    // Oldest first: the board's first row is the oldest.
    expect(list.items[0]!.id).toBe("ev_01");
    expect(list.oldestId).toBe("ev_01");
    const sent = list.items.map((r) => r.sentAt);
    expect([...sent].sort()).toEqual(sent);
    expect(list.items.every((r) => r.status === "waiting" && r.canReview)).toBe(true);
    expect(list.items.filter((r) => r.overTarget).length).toBeGreaterThan(0);
    // Nothing of the queue counts children or could hold one.
    expect(JSON.stringify(list)).not.toMatch(/"kind":"(value|suppressed)"/);
    for (const context of list.items.flatMap((r) => (r.context ? [r.context] : [])))
      expect(OVERSIGHT_TEXT_KEYS.evidenceText).toContain(context.key);
  });

  it("filters, pages and refuses what it does not know", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const all = await api.listEvidence();
    const first = await api.listEvidence({ limit: 5 });
    expect(first.items).toHaveLength(5);
    expect(first.nextCursor).toBeDefined();
    const second = await api.listEvidence({ limit: 5, cursor: first.nextCursor });
    expect(second.items[0]!.id).toBe(all.items[5]!.id);

    const safety = await api.listEvidence({ pillar: "safeguarding" });
    expect(safety.items.every((r) => r.pillar === "safeguarding")).toBe(true);
    expect(safety.total).toBeLessThan(all.total);
    // The figures of the head do not move with a filter.
    expect(safety.summary).toEqual(all.summary);

    const unassigned = await api.listEvidence({ reviewer: "unassigned" });
    expect(unassigned.items.length).toBeGreaterThan(0);
    expect(unassigned.items.every((r) => r.reviewer === null)).toBe(true);
    const declared = await api.listEvidence({ source: "declaration" });
    expect(declared.items.every((r) => r.source === "declaration")).toBe(true);

    const escalated = await api.listEvidence({ tab: "escalated" });
    expect(escalated.items.map((r) => r.id)).toEqual(["ev_15"]);
    const decided = await api.listEvidence({ tab: "decided" });
    expect(decided.items.map((r) => r.status)).toContain("returned_unread");
    expect(decided.items.every((r) => r.decidedAt !== undefined)).toBe(true);

    expect(
      isApiError(await failure(() => api.listEvidence({ limit: 0 })), "invalid_argument"),
    ).toBe(true);
    const scope = await failure(() => api.listEvidence({ scope: "off_nowhere" }));
    expect(isApiError(scope, "not_found")).toBe(true);
    expect((scope as Error).message).toBe("Not found.");
  });

  it("cuts the queue to an inspector's reach, with not_found outside it", async () => {
    const whole = make(authorityId);
    await whole.signInAs("head_of_licensing");
    const all = await whole.api.listEvidence({ limit: 100 });

    const { api, signInAs } = make(authorityId);
    await signInAs("inspector");
    const mine = await api.listEvidence({ limit: 100 });
    expect(mine.summary.waiting).toBeLessThan(37);
    expect((await api.getSession())!.counts.evidence).toBe(mine.summary.waiting);
    expect(mine.total).toBeLessThan(all.total);
    expect(mine.week.reviewers).toBeNull();
    const ids = new Set(mine.items.map((r) => r.id));
    const outside = all.items.find((r) => !ids.has(r.id))!;
    const hidden = await failure(() => api.getEvidenceItem({ itemId: outside.id }));
    const unknown = await failure(() => api.getEvidenceItem({ itemId: "ev_nowhere" }));
    expect(isApiError(hidden, "not_found")).toBe(true);
    expect((hidden as Error).message).toBe((unknown as Error).message);
    const decide = await failure(() =>
      api.decideEvidence({ itemId: outside.id, decision: "approve", idempotencyKey: key() }),
    );
    expect(isApiError(decide, "not_found")).toBe(true);
    // An inspector escalates; the head of licensing has nobody to escalate to.
    const item = await api.getEvidenceItem({ itemId: mine.items[0]!.id });
    expect(item.decisions).toEqual(["approve", "ask_again", "reject", "escalate"]);
  });

  it("gives the board's review: the insurance certificate of a licence renewal", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const item = await api.getEvidenceItem({ itemId: BOARD_ITEM });
    expect(item).toMatchObject({
      status: "waiting",
      standardKey: "licensing.insurance",
      pillar: "licensing",
      gate: true,
      weight: 3,
      pillarWeight: 15,
      reportsThrough: "portal",
      file: { name: "insurance-certificate-2026.pdf", pages: 3, sizeKb: 412 },
    });
    expect(item.licence?.validTo).toBe("2026-11-26");
    expect(item.decisions).toEqual(["approve", "ask_again", "reject"]);
    expect(item.can).toEqual({ open: true, returnUnread: true });
    expect(item.checks.map((c) => c.key)).toEqual([
      "insurer_listed",
      "cover_past_licence",
      "activities_covered",
      "covers_minors",
      "pages_readable",
    ]);
    expect(item.entered.map((f) => f.key)).toEqual([
      "sent",
      "sent_by",
      "for",
      "insurer",
      "policy",
      "cover",
      "activities",
      "public_liability",
    ]);
    // A reference is masked to its last four; money is minor units in the profile's currency.
    expect(item.entered.find((f) => f.key === "policy")?.value).toEqual({
      kind: "masked",
      last4: "4471",
    });
    const session = (await api.getSession())!;
    expect(item.entered.find((f) => f.key === "public_liability")?.value).toEqual({
      kind: "money",
      minor: 500_000_000,
      currency: session.profile.fineCurrency,
    });
    expect(item.previous).not.toBeNull();
    expect(item.next).not.toBeNull();
    for (const f of item.entered) expect(OVERSIGHT_TEXT_KEYS.evidenceField).toContain(f.key);
    for (const c of item.checks) expect(OVERSIGHT_TEXT_KEYS.evidenceCheck).toContain(c.key);
    // The document is never part of a read.
    expect(JSON.stringify(item)).not.toContain('"page"');
  });

  it("opens a document through a signed link of five minutes and records the opening", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const before = (await api.listEvidence()).openingsToday.length;
    const view = await api.openEvidenceDocument({ itemId: BOARD_ITEM, idempotencyKey: key() });
    expect(view).toMatchObject({ lastsSeconds: 300, download: false });
    expect(view.file.pages).toBe(3);
    expect(Date.parse(view.expiresAt) - Date.parse(view.openedAt)).toBe(300_000);
    expect(view.page.fields.map((f) => f.key)).toContain("policy");
    const after = await api.listEvidence();
    expect(after.openingsToday).toHaveLength(before + 1);
    expect(after.openingsToday.some((o) => o.id === view.openingId && o.live)).toBe(true);

    // No file: nothing to open (the registry check made by hand).
    const none = await failure(() =>
      api.openEvidenceDocument({ itemId: "ev_03", idempotencyKey: key() }),
    );
    expect(isApiError(none, "failed_precondition")).toBe(true);
    expect(reasonOf(none)).toBe("document_removed");
  });

  it("approves an item: the queue, the rail's badge and the academy's requirements move", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    // ev_09: an insurance certificate the academy's page shows "in review".
    const item = await api.getEvidenceItem({ itemId: "ev_09" });
    const before = await requirementsOf(api, item.academy.id);

    const idempotencyKey = key();
    const decided = await api.decideEvidence({
      itemId: "ev_09",
      decision: "approve",
      note: "Checked against the insurer's list by hand.",
      idempotencyKey,
    });
    expect(decided.status).toBe("approved");
    expect(decided.decision).toMatchObject({ status: "approved" });
    expect(decided.decision?.reason).toBeUndefined();
    expect(decided.decisions).toEqual([]);
    expect(decided.canReview).toBe(false);
    // The reviewers' note never comes back in a read the academy's side could share.
    expect(JSON.stringify(decided)).not.toContain("by hand.");
    expect(
      await api.decideEvidence({ itemId: "ev_09", decision: "approve", idempotencyKey }),
    ).toEqual(decided);

    const list = await api.listEvidence();
    expect(list.summary.waiting).toBe(36);
    expect(list.items.some((r) => r.id === "ev_09")).toBe(false);
    expect(list.week.decided).toBe(65);
    expect((await api.getSession())!.counts.evidence).toBe(36);
    expect((await api.listEvidence({ tab: "decided" })).items[0]!.id).toBe("ev_09");

    const after = await requirementsOf(api, item.academy.id);
    expect(after.approved).toBe(before.approved + 1);
    expect(after.inReview).toBe(before.inReview - 1);

    const twice = await failure(() =>
      api.decideEvidence({
        itemId: "ev_09",
        decision: "reject",
        reason: REASON,
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(twice, "failed_precondition")).toBe(true);
    expect(reasonOf(twice)).toBe("already_decided");

    await api.demo!.resetDemoData({ idempotencyKey: key() });
    await signInAs("head_of_licensing");
    expect((await api.listEvidence()).summary.waiting).toBe(37);
    expect(await requirementsOf(api, item.academy.id)).toEqual(before);
  });

  it("asks again with a reason the academy sees: the requirement goes back to the academy", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const item = await api.getEvidenceItem({ itemId: "ev_09" });
    const before = await requirementsOf(api, item.academy.id);

    const bare = await failure(() =>
      api.decideEvidence({ itemId: "ev_09", decision: "ask_again", idempotencyKey: key() }),
    );
    expect(isApiError(bare, "invalid_argument")).toBe(true);
    expect((bare as { details: { field: string }[] }).details[0]?.field).toBe("reason");
    const rejectBare = await failure(() =>
      api.decideEvidence({
        itemId: "ev_09",
        decision: "reject",
        reason: "short",
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(rejectBare, "invalid_argument")).toBe(true);

    const asked = await api.decideEvidence({
      itemId: "ev_09",
      decision: "ask_again",
      reason: REASON,
      idempotencyKey: key(),
    });
    expect(asked.status).toBe("asked_again");
    expect(asked.decision?.reason).toBe(REASON);
    const after = await requirementsOf(api, item.academy.id);
    expect(after.inReview).toBe(before.inReview - 1);
    expect(after.needsAcademy).toBe(before.needsAcademy + 1);
    expect((await api.getSession())!.counts.evidence).toBe(36);
  });

  it("lets a reviewer escalate once, and only the resolver decide after it", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("inspector");
    const mine = await api.listEvidence({ limit: 100 });
    const target = mine.items[0]!;
    const escalated = await api.decideEvidence({
      itemId: target.id,
      decision: "escalate",
      idempotencyKey: key(),
    });
    expect(escalated.status).toBe("escalated");
    expect(escalated.decisions).toEqual([]);
    expect(escalated.decision).toBeUndefined();
    const own = await failure(() =>
      api.decideEvidence({ itemId: target.id, decision: "approve", idempotencyKey: key() }),
    );
    expect(isApiError(own, "permission_denied")).toBe(true);
    expect((await api.listEvidence()).summary.escalated).toBe(mine.summary.escalated + 1);

    await signInAs("head_of_licensing");
    const head = await api.getEvidenceItem({ itemId: target.id });
    expect(head.decisions).toEqual(["approve", "ask_again", "reject"]);
    const noOne = await failure(() =>
      api.decideEvidence({ itemId: target.id, decision: "escalate", idempotencyKey: key() }),
    );
    expect(isApiError(noOne, "invalid_argument")).toBe(true);
    const done = await api.decideEvidence({
      itemId: target.id,
      decision: "approve",
      idempotencyKey: key(),
    });
    expect(done.status).toBe("approved");
  });

  it("returns a document that names a child unread and takes it out of the store", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    // The sample world's own return (board CcEvidenceReview, third frame).
    const sample = await api.getEvidenceItem({ itemId: "ev_16" });
    expect(sample).toMatchObject({ status: "returned_unread", file: null });
    expect(sample.can).toEqual({ open: false, returnUnread: false });

    const returned = await api.returnEvidenceUnread({ itemId: BOARD_ITEM, idempotencyKey: key() });
    expect(returned).toMatchObject({ status: "returned_unread", file: null, decisions: [] });
    const gone = await failure(() =>
      api.openEvidenceDocument({ itemId: BOARD_ITEM, idempotencyKey: key() }),
    );
    expect(reasonOf(gone)).toBe("document_removed");
    const list = await api.listEvidence();
    expect(list.summary.waiting).toBe(36);
    // The opening stays in the log, as a return.
    expect(list.openingsToday.find((o) => o.itemId === BOARD_ITEM)).toMatchObject({
      live: false,
      note: { key: "note.returned_unread" },
    });
    const twice = await failure(() =>
      api.returnEvidenceUnread({ itemId: BOARD_ITEM, idempotencyKey: key() }),
    );
    expect(reasonOf(twice)).toBe("already_decided");
  });

  it("refuses a decision from a role that does not review", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("chairman");
    for (const run of [
      () => api.decideEvidence({ itemId: BOARD_ITEM, decision: "approve", idempotencyKey: key() }),
      () => api.returnEvidenceUnread({ itemId: BOARD_ITEM, idempotencyKey: key() }),
      () => api.openEvidenceDocument({ itemId: BOARD_ITEM, idempotencyKey: key() }),
    ])
      expect(isApiError(await failure(run), "permission_denied")).toBe(true);
  });
});
