import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "./fixture/index";
import {
  isApiError,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_TEXT_KEYS,
  OVERSIGHT_WRITES,
  type OversightApi,
  type VisitChecklist,
} from "./index";

/*
 * Inspections in the field (design canvas, boards CcInspectionRoute, CcTabletChecklist,
 * CcTabletFinding, CcInspectorPhone, CcInspectorApp and CcCorrective), in the style of
 * contract.test.ts: written against `OversightApi`, run for both sample authorities.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;
const TODAY = "2026-11-14";
/** The sample day's visits: three of the first inspector, one of the second. */
const ON_SITE = "ins_today_3";
const NEXT = "ins_today_4";
const PLANNED = "ins_planned_elite";

const key = (() => {
  let n = 0;
  return () => `field-test-${(n += 1)}`;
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

const CHILD_FIELDS = /"(athleteName|childName|firstName|lastName|dateOfBirth|dob|guardian\w*)"/i;
const items = (c: VisitChecklist) => c.sections.flatMap((s) => s.items);

/** Answers the one item the sample visit has left and records the board's finding on it. */
async function recordFence(api: OversightApi) {
  return api.recordFinding({
    inspectionId: ON_SITE,
    itemId: "fence_no_gap",
    severity: "major",
    what: "A gap of about 40 cm under the fence beside the car park.",
    photos: ["fence-1615.jpg"],
    idempotencyKey: key(),
  });
}

describe.each(AUTHORITIES)("inspections in the field (%s)", (authorityId) => {
  it("lists its calls in the registry", () => {
    for (const call of [
      "getInspectionRoute",
      "getInspectorHome",
      "getVisitChecklist",
      "listCorrectiveActions",
      "getCorrectiveAction",
    ] as const)
      expect(OVERSIGHT_METHOD_DOMAINS[call]).toBe("inspections");
    for (const write of [
      "sendRouteToPhone",
      "startVisit",
      "answerChecklistItem",
      "checkVisitPhoto",
      "recordFinding",
      "closeVisit",
      "setInspectorDeviceOffline",
      "decideCorrectiveAction",
      "addCorrectiveActionToCase",
    ] as const) {
      expect(OVERSIGHT_METHOD_DOMAINS[write]).toBe("inspections");
      expect(OVERSIGHT_WRITES).toContain(write);
    }
  });

  describe("the day's routes", () => {
    it("shows the sample day as the board draws it", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("head_of_licensing");
      const view = await api.getInspectionRoute({ date: TODAY });
      expect(view.visits).toBe(4);
      expect(view.travelAsOf).toBe("16:35");
      expect(view.routes.map((r) => r.stops.length)).toEqual([3, 1]);
      const [first, second] = view.routes;
      expect(first!.stops.map((s) => s.order)).toEqual([1, 2, 3]);
      expect(first!.stops[0]!.checklist).toEqual({ items: 32, fromRecords: 18 });
      expect(first!.stops[0]!.endedAt).toBe("10:00");
      expect(first!.stops[1]!.legBefore).toMatchObject({ minutes: 55, via: "direct" });
      expect(first!.stops[1]!.placeApproximate).toBe(true);
      expect(first!.stops[2]!.legBefore).toMatchObject({ minutes: 75, via: "office" });
      expect(first!.stops[2]!.moved).toEqual({ from: "14:00", agreedOn: "2026-11-13" });
      expect(first!.stops[2]!.startedAt).toBe("15:32");
      expect(second!.stops[0]!.legBefore).toMatchObject({ minutes: 25, from: "17:05" });
      expect(second!.stops[0]!.inspection.noticeToAcademy).toBe(false);
      expect(first!.canSendToPhone).toBe(true);
    });

    it("cuts to reach, to the scope and to the inspector asked for", async () => {
      const { api, signInAs } = make(authorityId);
      const second = await signInAs("inspector", 1);
      const mine = await api.getInspectionRoute({ date: TODAY });
      expect(mine.routes).toHaveLength(1);
      expect(mine.routes[0]!.inspector.id).toBe(second.id);
      const session = await api.getSession();
      const outside = session.profile.organisation.offices.find(
        (o) => !session.reach.officeIds.includes(o.id),
      )!;
      const error = await failure(() => api.getInspectionRoute({ date: TODAY, scope: outside.id }));
      expect(isApiError(error, "not_found")).toBe(true);

      await signInAs("head_of_licensing");
      const one = await api.getInspectionRoute({ date: TODAY, inspectorId: second.id });
      expect(one.routes.map((r) => r.inspector.id)).toEqual([second.id]);
      const quiet = await api.getInspectionRoute({ date: "2026-11-15" });
      expect(quiet.routes).toEqual([]);
      expect(quiet.travelAsOf).toBeNull();
    });

    it("needs the section, and sending needs an inspector with a visit that day", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("call_centre");
      expect(
        isApiError(
          await failure(() => api.getInspectionRoute({ date: TODAY })),
          "permission_denied",
        ),
      ).toBe(true);
      await signInAs("head_of_licensing");
      const view = await api.getInspectionRoute({ date: TODAY });
      const inspectorId = view.routes[0]!.inspector.id;
      const sent = await api.sendRouteToPhone({ date: TODAY, inspectorId, idempotencyKey: key() });
      expect(sent.sentAt).toMatch(/^2026-11-14T/);
      expect((await api.getInspectionRoute({ date: TODAY })).routes[0]!.sentToPhoneAt).toBe(
        sent.sentAt,
      );
      const none = await failure(() =>
        api.sendRouteToPhone({ date: "2026-11-15", inspectorId, idempotencyKey: key() }),
      );
      expect(isApiError(none, "not_found")).toBe(true);
    });
  });

  describe("a visit's checklist", () => {
    it("is the follow-up of the board: 15 items, 6 from records, 14 answered", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("inspector");
      const c = await api.getVisitChecklist({ inspectionId: ON_SITE });
      expect(c.state).toBe("in_progress");
      expect(c.startedAt).toBe("15:32");
      expect(c.totals).toEqual({ items: 15, answered: 14, fromRecords: 6, openFindings: 2 });
      expect(c.sections.map((s) => [s.key, s.items.length])).toEqual([
        ["open_findings", 2],
        ["licensing", 2],
        ["people", 2],
        ["safeguarding", 3],
        ["health_safety", 4],
        ["facilities", 2],
      ]);
      expect(c.canAnswer).toBe(true);
      expect(c.contact?.role).toBe("owner");
      expect(c.severityRules.find((r) => r.severity === "major")?.replyDays).toBe(14);
      expect(items(c).find((i) => i.id === "fence_no_gap")!.answer).toBeNull();
      expect(
        items(c)
          .filter((i) => i.recheck)
          .map((i) => i.recheck!.severity),
      ).toEqual(["major", "minor"]);
    });

    it("is the whole pack for a planned visit: 32 items, 18 from records", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("inspector");
      const c = await api.getVisitChecklist({ inspectionId: PLANNED });
      expect(c.state).toBe("not_started");
      expect(c.totals).toMatchObject({ items: 32, answered: 18, fromRecords: 18 });
      expect(c.startBlocked).toBe("not_today");
      const early = await failure(() =>
        api.startVisit({ inspectionId: PLANNED, idempotencyKey: key() }),
      );
      expect(isApiError(early, "failed_precondition")).toBe(true);
    });

    it("sends listed keys only and nothing that could hold a child", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("inspector");
      for (const id of [ON_SITE, PLANNED, "ins_today_1"]) {
        const c = await api.getVisitChecklist({ inspectionId: id });
        expect(JSON.stringify(c)).not.toMatch(CHILD_FIELDS);
        for (const i of items(c)) {
          expect(OVERSIGHT_TEXT_KEYS.fieldItem as readonly string[]).toContain(i.textKey);
          expect(
            !i.evidence ||
              (OVERSIGHT_TEXT_KEYS.fieldEvidence as readonly string[]).includes(i.evidence.key),
          ).toBe(true);
          expect(
            !i.ask || (OVERSIGHT_TEXT_KEYS.fieldAsk as readonly string[]).includes(i.ask.key),
          ).toBe(true);
        }
      }
    });

    it("lets only the visit's own inspector write, and hides a visit outside reach", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("head_of_licensing");
      const read = await api.getVisitChecklist({ inspectionId: ON_SITE });
      expect(read.canAnswer).toBe(false);
      const denied = await failure(() =>
        api.answerChecklistItem({
          inspectionId: ON_SITE,
          itemId: "fence_no_gap",
          answer: "met",
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(denied, "permission_denied")).toBe(true);

      await signInAs("inspector", 1);
      for (const run of [
        () => api.getVisitChecklist({ inspectionId: ON_SITE }),
        () => api.startVisit({ inspectionId: ON_SITE, idempotencyKey: key() }),
        () => api.getVisitChecklist({ inspectionId: "no_such_visit" }),
      ]) {
        const error = await failure(run);
        expect(isApiError(error, "not_found")).toBe(true);
        expect((error as Error).message).toBe("Not found.");
      }
    });

    it("starts a visit of today once, and answers only a started one", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("inspector", 1);
      const before = await failure(() =>
        api.answerChecklistItem({
          inspectionId: NEXT,
          itemId: "surfaces_safe",
          answer: "met",
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(before, "failed_precondition")).toBe(true);
      const started = await api.startVisit({ inspectionId: NEXT, idempotencyKey: key() });
      expect(started.state).toBe("in_progress");
      expect(started.inspection.status).toBe("on_site");
      const again = await failure(() =>
        api.startVisit({ inspectionId: NEXT, idempotencyKey: key() }),
      );
      expect(isApiError(again, "failed_precondition")).toBe(true);
      const answered = await api.answerChecklistItem({
        inspectionId: NEXT,
        itemId: "surfaces_safe",
        answer: "not_seen",
        note: "Hall locked.",
        idempotencyKey: key(),
      });
      const item = items(answered).find((i) => i.id === "surfaces_safe")!;
      expect(item).toMatchObject({ answer: "not_seen", note: "Hall locked.", pending: false });
      const bad = await failure(() =>
        api.answerChecklistItem({
          inspectionId: NEXT,
          itemId: "no_such_item",
          answer: "met",
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(bad, "invalid_argument")).toBe(true);
    });

    it("keeps a photo only when no person may be in it", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("inspector");
      const kept = await api.checkVisitPhoto({
        inspectionId: ON_SITE,
        fileName: "fence-court-4.jpg",
        idempotencyKey: key(),
      });
      expect(kept.result).toBe("kept");
      const deleted = await api.checkVisitPhoto({
        inspectionId: ON_SITE,
        fileName: "group-on-court.jpg",
        idempotencyKey: key(),
      });
      expect(deleted.result).toBe("person_possible");
      const refused = await failure(() =>
        api.recordFinding({
          inspectionId: ON_SITE,
          itemId: "fence_no_gap",
          severity: "major",
          what: "A gap under the fence.",
          photos: ["group-on-court.jpg"],
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(refused, "invalid_argument")).toBe(true);
    });
  });

  describe("closing a visit", () => {
    it("refuses while an item is unanswered, then feeds the calendar, the academy and the actions", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("inspector");
      const early = await failure(() =>
        api.closeVisit({ inspectionId: ON_SITE, signature: "signed", idempotencyKey: key() }),
      );
      expect(isApiError(early, "failed_precondition")).toBe(true);

      const withFinding = await recordFence(api);
      expect(withFinding.totals.answered).toBe(15);
      expect(withFinding.findings).toHaveLength(1);
      expect(withFinding.findings[0]).toMatchObject({ severity: "major", replyBy: "2026-11-28" });

      const before = await api.listCorrectiveActions();
      const closed = await api.closeVisit({
        inspectionId: ON_SITE,
        signature: "declined",
        representativeNote: "Wants to reply to the finding first.",
        idempotencyKey: key(),
      });
      expect(closed.state).toBe("closed");
      expect(closed.report).toMatchObject({
        counts: { met: 12, not_met: 1, not_seen: 2, not_applicable: 0 },
        signature: "declined",
        pending: false,
      });
      expect(closed.report!.closes).toHaveLength(2);
      expect(closed.inspection.status).toBe("done");
      expect(closed.inspection.findings).toEqual({ major: 1 });

      // The two findings it found met are closed, the new one is an action waiting for a reply.
      const after = await api.listCorrectiveActions();
      expect(after.summary.open).toBe(before.summary.open - 1);
      expect(after.summary.acceptedThisMonth).toBe(before.summary.acceptedThisMonth + 2);
      expect(after.summary.bySeverity.minor).toBe(before.summary.bySeverity.minor - 1);
      expect(after.summary.bySeverity.major).toBe(before.summary.bySeverity.major);
      const raised = after.items.find((r) => r.id === closed.findings[0]!.correctiveActionId);
      expect(raised).toMatchObject({ status: "waiting", severity: "major", replyBy: "2026-11-28" });
      expect(raised!.title.key).toBe("item.fence_no_gap");

      // The academy's drawer says the same.
      const entity = await api.getEntity({ kind: "academy", id: closed.inspection.academy.id });
      expect(entity.kind === "academy" && entity.open.findings).toBe(1);

      const twice = await failure(() =>
        api.closeVisit({ inspectionId: ON_SITE, signature: "signed", idempotencyKey: key() }),
      );
      expect(isApiError(twice, "failed_precondition")).toBe(true);
    });

    it("keeps everything on the device while it is offline and sends it when it is back", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("inspector");
      const before = await api.listCorrectiveActions();
      await api.setInspectorDeviceOffline({ offline: true, idempotencyKey: key() });
      const withFinding = await recordFence(api);
      expect(withFinding.device).toMatchObject({ offline: true, pending: 2 });
      expect(withFinding.findings[0]!.pending).toBe(true);
      const closed = await api.closeVisit({
        inspectionId: ON_SITE,
        signature: "signed",
        idempotencyKey: key(),
      });
      expect(closed.report!.pending).toBe(true);
      // Nothing left the device: the visit is still on site and no action was raised or closed.
      expect(closed.inspection.status).toBe("on_site");
      expect((await api.listCorrectiveActions()).summary).toEqual(before.summary);
      const home = await api.getInspectorHome();
      expect(home.outbox.map((o) => o.kind).sort()).toEqual([
        "answers",
        "finding",
        "photo",
        "report",
      ]);

      const back = await api.setInspectorDeviceOffline({ offline: false, idempotencyKey: key() });
      expect(back).toEqual({ offline: false, sent: 3 });
      const sent = await api.getVisitChecklist({ inspectionId: ON_SITE });
      expect(sent.inspection.status).toBe("done");
      expect(sent.device.pending).toBe(0);
      expect((await api.listCorrectiveActions()).summary.open).toBe(before.summary.open - 1);
      expect((await api.getInspectorHome()).outbox).toEqual([]);
    });

    it("is forgotten by the demo's reset", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("inspector");
      await recordFence(api);
      await api.demo!.resetDemoData({ idempotencyKey: key() });
      await signInAs("inspector");
      const c = await api.getVisitChecklist({ inspectionId: ON_SITE });
      expect(c.totals.answered).toBe(14);
      expect(c.findings).toEqual([]);
    });
  });

  describe("the inspector app's home", () => {
    it("is the caller's own day, for an official who makes visits", async () => {
      const { api, signInAs } = make(authorityId);
      const me = await signInAs("inspector");
      const home = await api.getInspectorHome();
      expect(home.inspector.id).toBe(me.id);
      expect(home.visits.map((s) => s.inspection.status)).toEqual(["done", "done", "on_site"]);
      expect(home.next.length).toBeGreaterThan(0);
      expect(home.sent).toHaveLength(2);
      expect(JSON.stringify(home)).not.toMatch(CHILD_FIELDS);
      await signInAs("head_of_licensing");
      expect(isApiError(await failure(() => api.getInspectorHome()), "permission_denied")).toBe(
        true,
      );
    });
  });

  describe("corrective actions", () => {
    it("counts the sample world's totals and lists the named academies' rows", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("head_of_licensing");
      const view = await api.listCorrectiveActions();
      expect(view.summary).toEqual({
        open: 61,
        bySeverity: { critical: 2, major: 17, minor: 42 },
        waiting: 38,
        replied: 15,
        overdue: 8,
        acceptedThisMonth: 24,
      });
      expect(view.total).toBe(61);
      expect(view.items.slice(0, 3).map((r) => [r.status, r.severity, r.overdueDays])).toEqual([
        ["overdue", "critical", 22],
        ["overdue", "major", 8],
        ["overdue", "major", 8],
      ]);
      const order = view.items.map((r) => ["overdue", "replied", "waiting"].indexOf(r.status));
      expect(order).toEqual([...order].sort((a, b) => a - b));
      for (const r of view.items) {
        const k = r.title.key;
        expect(
          (OVERSIGHT_TEXT_KEYS.correctiveTitle as readonly string[]).includes(k) ||
            (k.startsWith("item.") &&
              (OVERSIGHT_TEXT_KEYS.fieldItem as readonly string[]).includes(k.slice(5))),
        ).toBe(true);
        expect(r.canDecide).toBe(true);
      }
      const critical = await api.listCorrectiveActions({ severity: "critical" });
      expect(critical.items.every((r) => r.severity === "critical")).toBe(true);
      expect(critical.total).toBe(2);
    });

    it("cuts the figures and the rows to reach", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("inspector", 1);
      const session = await api.getSession();
      const view = await api.listCorrectiveActions();
      expect(view.summary).toMatchObject({ open: 19, overdue: 6 });
      expect(view.items.every((r) => session.reach.officeIds.includes(r.officeId))).toBe(true);
      await signInAs("head_of_licensing");
      const all = await api.listCorrectiveActions();
      const outside = all.items.find((r) => !session.reach.officeIds.includes(r.officeId))!;
      await signInAs("inspector", 1);
      const error = await failure(() => api.getCorrectiveAction({ actionId: outside.id }));
      expect(isApiError(error, "not_found")).toBe(true);
      expect((error as Error).message).toBe("Not found.");
    });

    it("tells one action's story without a name: a register that names children is blocked", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("head_of_licensing");
      const detail = await api.getCorrectiveAction({ actionId: "ca_falcons_ratio" });
      expect(detail.number).toMatch(/-2026-0188$/);
      expect(detail.status).toBe("overdue");
      expect(detail.headline?.key).toBe("overdue_no_count");
      expect(detail.figures?.text.key).toMatch(/^ratio_figures/);
      const reply = detail.history.find((e) => e.kind === "reply")!;
      expect(reply.attachments).toEqual([
        { name: { key: "attachment_register", params: { date: "2026-11-03" } }, state: "blocked" },
      ]);
      expect(detail.history.find((e) => e.kind === "visit_planned")?.hiddenFromAcademy).toBe(true);
      expect(JSON.stringify(detail)).not.toMatch(CHILD_FIELDS);
      const listed = OVERSIGHT_TEXT_KEYS.correctiveText as readonly string[];
      for (const e of detail.history) expect(!e.text || listed.includes(e.text.key)).toBe(true);
      expect(detail.caseToAdd).toBeDefined();
    });

    it("accepts, reopens and asks again, and the figures follow", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("head_of_licensing");
      const before = (await api.listCorrectiveActions()).summary;
      const accepted = await api.decideCorrectiveAction({
        actionId: "ca_dunes_depth",
        decision: "accept",
        idempotencyKey: key(),
      });
      expect(accepted.status).toBe("accepted");
      expect(accepted.history.at(-1)).toMatchObject({ kind: "accepted" });
      const after = (await api.listCorrectiveActions()).summary;
      expect(after).toMatchObject({
        open: before.open - 1,
        replied: before.replied - 1,
        acceptedThisMonth: before.acceptedThisMonth + 1,
      });
      const twice = await failure(() =>
        api.decideCorrectiveAction({
          actionId: "ca_dunes_depth",
          decision: "accept",
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(twice, "failed_precondition")).toBe(true);
      const reopened = await api.decideCorrectiveAction({
        actionId: "ca_dunes_depth",
        decision: "reopen",
        idempotencyKey: key(),
      });
      expect(reopened.status).toBe("replied");
      expect((await api.listCorrectiveActions()).summary).toEqual(before);

      const silent = await failure(() =>
        api.decideCorrectiveAction({
          actionId: "ca_falcons_ratio",
          decision: "ask_again",
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(silent, "invalid_argument")).toBe(true);
      const asked = await api.decideCorrectiveAction({
        actionId: "ca_falcons_ratio",
        decision: "ask_again",
        message: "Send a count for each session, not a register.",
        idempotencyKey: key(),
      });
      expect(asked.status).toBe("overdue");
      expect(asked.history.at(-1)).toMatchObject({ kind: "asked_again" });

      const added = await api.addCorrectiveActionToCase({
        actionId: "ca_falcons_ratio",
        idempotencyKey: key(),
      });
      expect(added.addedToCase).toEqual(added.caseToAdd);
      expect(added.canAddToCase).toBe(false);
    });

    it("refuses a role without the section or the capability", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("analyst");
      expect(
        isApiError(await failure(() => api.listCorrectiveActions()), "permission_denied"),
      ).toBe(true);
      const denied = await failure(() =>
        api.decideCorrectiveAction({
          actionId: "ca_dunes_depth",
          decision: "accept",
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(denied, "permission_denied")).toBe(true);
    });

    it("shows nothing on an authority's first day", async () => {
      const { api, signInAs } = make(authorityId);
      await signInAs("head_of_licensing");
      await api.demo!.setDemoShow({ show: "firstRun", on: true, idempotencyKey: key() });
      const view = await api.listCorrectiveActions();
      expect(view.summary.open).toBe(0);
      expect(view.items).toEqual([]);
    });
  });
});
