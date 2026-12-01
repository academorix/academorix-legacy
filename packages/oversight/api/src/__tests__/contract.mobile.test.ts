import { describe, expect, it } from "vitest";

import { AUTHORITIES, failure, key, makeAuth } from "../testing/auth-test-kit";
import { OVERSIGHT_ROUTES } from "../core/http/routes";
import {
  DAY_BRIEF_KINDS,
  isApiError,
  isPendingApproval,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_WRITES,
  SYNC_RECORD_KINDS,
  type OversightApi,
  type SyncPullAnswer,
  type SyncUpsert,
} from "../index";

/*
 * THE PHONE (ACA-1327, `contracts/mobile.ts`): the sync delta, the push device, the day brief and
 * the phone's approvals inbox, written against `OversightApi` and run for both sample authorities.
 */

const TOKEN = "ExponentPushToken[aca1327-sample-token-0001]";
const OTHER_TOKEN = "ExponentPushToken[aca1327-sample-token-0002]";
const REASON = "The measure follows the corrective period that ended without a reply.";

type Harness = ReturnType<typeof makeAuth>;

const demoOf = (api: OversightApi) => {
  const demo = api.demo;
  if (!demo) throw new Error("the fixture adapter has a demo extension");
  return demo;
};

async function officialId(t: Harness, role: string, nth = 0): Promise<string> {
  const found = (await demoOf(t.api).listDemoOfficials()).filter((o) => o.role === role)[nth];
  if (!found) throw new Error(`no sample official ${nth} with role ${role}`);
  return found.id;
}

/** Pulls until nothing more waits, from a cursor (or from nothing). */
async function pullAll(api: OversightApi, sinceCursor?: string, limit?: number) {
  const answers: SyncPullAnswer[] = [];
  let cursor = sinceCursor;
  for (let n = 0; n < 50; n += 1) {
    const answer = await api.syncPull({
      ...(cursor === undefined ? {} : { sinceCursor: cursor }),
      ...(limit === undefined ? {} : { limit }),
    });
    answers.push(answer);
    cursor = answer.cursor;
    if (!answer.hasMore) break;
  }
  const last = answers.at(-1);
  if (!last) throw new Error("no answer");
  return {
    answers,
    cursor: last.cursor,
    upserts: answers.flatMap((a) => a.upserts),
    removals: answers.flatMap((a) => a.removals),
  };
}

const keyOf = (u: SyncUpsert) => `${u.kind}:${u.id}`;

/** Holds one approval for the chairman: the head of licensing issues a measure that needs them. */
async function holdOneForChairman(t: Harness): Promise<string> {
  await t.signInAs("head_of_licensing");
  const chairman = await officialId(t, "chairman");
  for (const c of (await t.api.listCases({ limit: 100 })).items) {
    const view = await t.api.getCase({ caseId: c.id });
    if (!view.nextSteps.includes("measure") || view.pendingSteps.length > 0) continue;
    const answer = await t.api.issueCaseStep({
      caseId: view.id,
      kind: "measure",
      reason: REASON,
      measure: { kind: "pause_new_members", until: "2027-02-01" },
      secondApproverId: chairman,
      idempotencyKey: key(),
    });
    if (!isPendingApproval(answer)) throw new Error("expected the measure to be held");
    return answer.approvalId;
  }
  throw new Error("no case allows a measure");
}

describe("the phone's calls in the registries", () => {
  it("lists the calls, their domains and the two writes", () => {
    expect(OVERSIGHT_METHOD_DOMAINS.syncPull).toBe("session");
    expect(OVERSIGHT_METHOD_DOMAINS.registerPushDevice).toBe("session");
    expect(OVERSIGHT_METHOD_DOMAINS.unregisterPushDevice).toBe("session");
    expect(OVERSIGHT_METHOD_DOMAINS.getDayBrief).toBe("overview");
    expect(OVERSIGHT_METHOD_DOMAINS.listMyApprovals).toBe("access");
    expect(OVERSIGHT_WRITES).toContain("registerPushDevice");
    expect(OVERSIGHT_WRITES).toContain("unregisterPushDevice");
    for (const read of ["syncPull", "getDayBrief", "listMyApprovals"])
      expect(OVERSIGHT_WRITES).not.toContain(read);
  });

  it("sends the push token in a body, never in a path or a query", () => {
    const route = OVERSIGHT_ROUTES.registerPushDevice;
    expect(route.verb).toBe("POST");
    expect(route.body).toContain("token");
    expect(route.query).not.toContain("token");
    expect(route.path).not.toContain("token");
  });
});

describe.each(AUTHORITIES)("sync pull (%s)", (authorityId) => {
  it("answers an inspector's visits and packs, in a stable order, then nothing new", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("inspector", 1);
    const home = await t.api.getInspectorHome();
    const first = await pullAll(t.api);
    expect(first.answers[0]?.reset).toBe(false);
    const visits = first.upserts.filter((u) => u.kind === "visit").map((u) => u.id);
    const expected = [...home.visits.map((s) => s.inspection.id), ...home.next.map((r) => r.id)];
    expect([...visits].sort()).toEqual([...expected].sort());
    const packs = first.upserts.filter((u) => u.kind === "visit_pack");
    for (const p of packs) expect(home.visits.map((s) => s.inspection.id)).toContain(p.id);
    // Kind, then id.
    const order = first.upserts.map((u) => `${SYNC_RECORD_KINDS.indexOf(u.kind)}:${u.id}`);
    expect(order).toEqual([...order].sort((a, b) => a.localeCompare(b)));
    const again = await t.api.syncPull({ sinceCursor: first.cursor });
    expect(again).toMatchObject({ upserts: [], removals: [], hasMore: false, reset: false });
  });

  it("pages by the limit and lands on the same records", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("inspector", 1);
    const whole = await pullAll(t.api);
    const paged = await pullAll(t.api, undefined, 1);
    expect(paged.answers.length).toBe(Math.max(1, whole.upserts.length));
    expect(paged.upserts.map(keyOf)).toEqual(whole.upserts.map(keyOf));
    expect(new Set(paged.upserts.map(keyOf)).size).toBe(paged.upserts.length);
    expect((await t.api.syncPull({ sinceCursor: paged.cursor })).upserts).toEqual([]);
  });

  it("sends a visit again when it changes", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("inspector", 1);
    const home = await t.api.getInspectorHome();
    const first = await pullAll(t.api);
    const target = home.visits.find((s) => s.inspection.status === "next");
    if (!target) throw new Error("the inspector has a visit to start today");
    await t.api.startVisit({ inspectionId: target.inspection.id, idempotencyKey: key() });
    const after = await pullAll(t.api, first.cursor);
    expect(after.upserts.map(keyOf)).toContain(`visit:${target.inspection.id}`);
    const changed = after.upserts.find((u) => keyOf(u) === `visit:${target.inspection.id}`);
    const before = first.upserts.find((u) => keyOf(u) === `visit:${target.inspection.id}`);
    expect(changed?.version).not.toBe(before?.version);
  });

  it("answers an official who carries out no visits with approvals only, and removes a decided one", async () => {
    const t = makeAuth(authorityId, { approvalsEnforced: true });
    const approvalId = await holdOneForChairman(t);
    await t.signInAs("chairman");
    const first = await pullAll(t.api);
    expect(first.upserts.every((u) => u.kind === "approval")).toBe(true);
    expect(first.upserts.map((u) => u.id)).toContain(approvalId);
    await t.api.decideApproval({
      approvalId,
      decision: "decline",
      reason: "The grounds do not yet show a repeated breach, so the step is too strong.",
      idempotencyKey: key(),
    });
    const after = await t.api.syncPull({ sinceCursor: first.cursor });
    expect(after.removals).toContainEqual({ kind: "approval", id: approvalId });
  });

  it("answers everything with reset for a cursor it does not hold or another official's", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("inspector", 1);
    const whole = await pullAll(t.api);
    const unknown = await t.api.syncPull({ sinceCursor: "s1.999999" });
    expect(unknown.reset).toBe(true);
    expect(unknown.upserts.map(keyOf)).toEqual(whole.upserts.map(keyOf));
    await t.signInAs("inspector", 0);
    const theirs = await t.api.syncPull({ sinceCursor: whole.cursor });
    expect(theirs.reset).toBe(true);
  });

  it("refuses a cursor that is not a cursor and a limit outside 1 to 200", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("inspector", 1);
    const bad = await failure(() => t.api.syncPull({ sinceCursor: "c1.b2Q6MA" }));
    expect(isApiError(bad, "invalid_argument")).toBe(true);
    for (const limit of [0, 201, 1.5]) {
      const refused = await failure(() => t.api.syncPull({ limit }));
      expect(isApiError(refused, "invalid_argument")).toBe(true);
    }
  });

  it("needs a session", async () => {
    const t = makeAuth(authorityId);
    const refused = await failure(() => t.api.syncPull());
    expect(isApiError(refused, "unauthenticated")).toBe(true);
  });
});

describe.each(AUTHORITIES)("push devices (%s)", (authorityId) => {
  const register = (t: Harness, token = TOKEN) =>
    t.api.registerPushDevice({
      platform: "ios",
      token,
      appVersion: "0.1.0 (12)",
      locale: "en",
      idempotencyKey: key(),
    });

  it("registers an install once, answers the same device again and never the token", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("inspector", 1);
    const first = await register(t);
    expect(first.deviceId).toMatch(/^pd_[0-9a-f]{16}$/);
    expect(JSON.stringify(first)).not.toContain(TOKEN);
    const again = await register(t);
    expect(again.deviceId).toBe(first.deviceId);
    expect(again.registeredAt).toBe(first.registeredAt);
    const other = await register(t, OTHER_TOKEN);
    expect(other.deviceId).not.toBe(first.deviceId);
  });

  it("refuses a value outside its form", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("inspector", 1);
    const cases = [
      { field: "token", input: { token: "short" } },
      { field: "token", input: { token: "has a space in the middle of it" } },
      { field: "platform", input: { platform: "web" } },
      { field: "appVersion", input: { appVersion: "latest" } },
      { field: "locale", input: { locale: "English" } },
    ];
    for (const c of cases) {
      // A wrong value as a client could send it over the wire: past the contract's types on purpose.
      const input = {
        platform: "android",
        token: TOKEN,
        appVersion: "1.0.0",
        locale: "ar",
        idempotencyKey: key(),
        ...c.input,
      };
      const refused = await failure(() => Reflect.apply(t.api.registerPushDevice, t.api, [input]));
      expect(isApiError(refused, "invalid_argument")).toBe(true);
      expect(JSON.stringify(refused)).toContain(c.field);
    }
  });

  it("stops pushes to the caller's device only, and moves a token to the official now holding the phone", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("inspector", 1);
    const mine = await register(t);
    await t.signInAs("inspector", 0);
    const notMine = await failure(() =>
      t.api.unregisterPushDevice({ deviceId: mine.deviceId, idempotencyKey: key() }),
    );
    expect(isApiError(notMine, "not_found")).toBe(true);
    // The phone changed hands: the token is now this official's, and the first one's device is gone.
    const moved = await register(t);
    expect(moved.deviceId).not.toBe(mine.deviceId);
    await t.signInAs("inspector", 1);
    const gone = await failure(() =>
      t.api.unregisterPushDevice({ deviceId: mine.deviceId, idempotencyKey: key() }),
    );
    expect(isApiError(gone, "not_found")).toBe(true);
    await t.signInAs("inspector", 0);
    const stopKey = key();
    await t.api.unregisterPushDevice({ deviceId: moved.deviceId, idempotencyKey: stopKey });
    // A replay of the same key answers the first result and changes nothing.
    await t.api.unregisterPushDevice({ deviceId: moved.deviceId, idempotencyKey: stopKey });
    const twice = await failure(() =>
      t.api.unregisterPushDevice({ deviceId: moved.deviceId, idempotencyKey: key() }),
    );
    expect(isApiError(twice, "not_found")).toBe(true);
  });
});

describe.each(AUTHORITIES)("day brief (%s)", (authorityId) => {
  it("tells an inspector their visits of the day", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("inspector", 1);
    const home = await t.api.getInspectorHome();
    const brief = await t.api.getDayBrief();
    expect(brief.visits?.total).toBe(home.visits.length);
    expect(brief.date).toBe(home.today);
    const visitsLine = brief.lines.find((l) => l.kind === "visits");
    const open = (brief.visits?.total ?? 0) - (brief.visits?.closed ?? 0);
    expect(visitsLine?.count ?? 0).toBe(open);
    expect(open).toBeGreaterThan(0);
    expect(brief.visits?.next).not.toBeNull();
  });

  it("tells an official who carries out no visits the approvals and queues they may see", async () => {
    const t = makeAuth(authorityId, { approvalsEnforced: true });
    await holdOneForChairman(t);
    await t.signInAs("chairman");
    const session = await t.api.getSession();
    const brief = await t.api.getDayBrief();
    expect(brief.visits).toBeNull();
    expect(brief.approvals.waiting).toBe(1);
    expect(brief.approvals.soonestExpiresAt).not.toBeNull();
    expect(brief.alerts).toEqual(session.counts.alerts);
    expect(brief.cases).toBe(session.counts.cases);
    // Urgent first, then in the kinds' order; never an empty line.
    const rank = (l: (typeof brief.lines)[number]) =>
      (l.urgent ? 0 : 10) + DAY_BRIEF_KINDS.indexOf(l.kind);
    const ranks = brief.lines.map(rank);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(brief.lines.every((l) => l.count > 0)).toBe(true);
  });
});

describe.each(AUTHORITIES)("the phone's approvals inbox (%s)", (authorityId) => {
  it("lists what waits for the caller, soonest to expire first, a page at a time", async () => {
    const t = makeAuth(authorityId, { approvalsEnforced: true });
    const held = await holdOneForChairman(t);
    await t.signInAs("chairman");
    const page = await t.api.listMyApprovals();
    expect(page.total).toBe(1);
    expect(page.items.map((a) => a.approvalId)).toEqual([held]);
    expect(page.nextCursor).toBeUndefined();
    const inbox = await t.api.listApprovals({ scope: "mine", state: "pending" });
    expect(page.items.map((a) => a.approvalId)).toEqual(inbox.items.map((a) => a.approvalId));
    const expiries = page.items.map((a) => a.expiresAt);
    expect(expiries).toEqual([...expiries].sort());
  });

  it("is empty for an official nothing waits for, and refuses a bad page", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("inspector", 1);
    expect(await t.api.listMyApprovals()).toEqual({ items: [], total: 0 });
    const badLimit = await failure(() => t.api.listMyApprovals({ limit: 0 }));
    expect(isApiError(badLimit, "invalid_argument")).toBe(true);
    const badCursor = await failure(() => t.api.listMyApprovals({ cursor: "nope" }));
    expect(isApiError(badCursor, "invalid_argument")).toBe(true);
  });
});
