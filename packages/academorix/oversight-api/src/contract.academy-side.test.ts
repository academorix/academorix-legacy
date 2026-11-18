import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "./fixture/index";
import { isApiError, OVERSIGHT_METHOD_DOMAINS, OVERSIGHT_WRITES } from "./index";

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `academy-side-test-${(n += 1)}`;
})();

function make(authorityId: string) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  return {
    api,
    /** Signs the academy's side in as an academy's owner (or admin), by the academy's name. */
    async academy(index: number, role: "owner" | "admin" = "owner") {
      const viewers = await api.demo!.listAcademyViewers();
      const owners = viewers.filter((v) => v.role === "owner");
      const pick = role === "admin" ? viewers.find((v) => v.role === "admin")! : owners[index]!;
      await api.demo!.signInAsAcademy({
        academyId: pick.academyId,
        role,
        idempotencyKey: key(),
      });
      return pick;
    },
    async official(role: string, nth = 0) {
      const official = (await api.demo!.listDemoOfficials()).filter((o) => o.role === role)[nth]!;
      await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
      return official;
    },
  };
}

// The sample world's academies in the order the demo lists their owners.
const ELITE = 0;
const FALCONS = 3;
const GYMNASTICS = 4;
const KARATE = 5;
const PADEL = 6;

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};
const reasonOf = (error: unknown) => (error as { reason?: string }).reason;

/*
 * ACADEMY SIDE domain (design canvas, boards AcRequirements, AcWhatWeShare, AcInspectionVisit,
 * AcFinding, AcRequest, AcBadge, AcLinkAccept), in the style of contract.test.ts: written against
 * `OversightApi`, run for both sample authorities.
 */

const CALLS = [
  "getAcademySide",
  "getAcademyRequirements",
  "getAcademyRequirement",
  "sendAcademyRequirement",
  "getAuthorityLinks",
  "acceptAuthorityLink",
  "declineAuthorityLink",
  "getWhatWeShare",
  "stopSharing",
  "getAcademyVisits",
  "confirmVisit",
  "askToMoveVisit",
  "addVisitTask",
  "setVisitTask",
  "getAcademyFindings",
  "getAcademyFinding",
  "checkFindingPhoto",
  "replyToFinding",
  "getAcademyRequests",
  "getAcademyRequest",
  "shareRequest",
  "refuseRequest",
  "askRequestQuestion",
  "withdrawRequestShare",
  "getAcademyBadge",
  "saveAcademyBadge",
] as const;

describe.each(AUTHORITIES)("academy side (%s)", (authorityId) => {
  it("lists its calls in the registry", () => {
    for (const call of CALLS) expect(OVERSIGHT_METHOD_DOMAINS[call]).toBe("academySide");
    for (const call of CALLS.filter((c) => c.startsWith("get")))
      expect(OVERSIGHT_WRITES).not.toContain(call);
    for (const call of CALLS.filter((c) => !c.startsWith("get")))
      expect(OVERSIGHT_WRITES).toContain(call);
  });

  describe("who is signed in", () => {
    it("lists the sample owners and one admin, the owner of the first academy by default", async () => {
      const { api } = make(authorityId);
      const viewers = await api.demo!.listAcademyViewers();
      expect(viewers.filter((v) => v.role === "owner")).toHaveLength(8);
      expect(viewers.filter((v) => v.role === "admin")).toHaveLength(1);
      expect(viewers.filter((v) => v.current)).toHaveLength(1);
      const session = await api.getAcademySide();
      expect(session.viewer.role).toBe("owner");
      expect(session.viewer.canManageMoney).toBe(true);
      expect(session.academy.branches.length).toBeGreaterThan(0);
      expect(session.counts.requirements).toBe(1);
    });

    it("signs in as an admin only for the first academy, and an admin has no money permission", async () => {
      const { api, academy } = make(authorityId);
      await academy(ELITE, "admin");
      const session = await api.getAcademySide();
      expect(session.viewer).toMatchObject({ role: "admin", canManageMoney: false });
      const error = await failure(() =>
        api.demo!.signInAsAcademy({
          academyId: "aca_nobody",
          role: "owner",
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(error, "not_found")).toBe(true);
      const bad = await failure(() =>
        api.demo!.signInAsAcademy({
          academyId: (session.academy as { id: string }).id.replace("elite", "falcons"),
          role: "admin",
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(bad)).toBe(true);
    });

    it("keeps the officials' session apart from the academy's", async () => {
      const { api } = make(authorityId);
      await expect(api.getSession()).rejects.toMatchObject({ code: "unauthenticated" });
      expect((await api.getAcademySide()).academy.name.en.length).toBeGreaterThan(0);
    });

    it("is reset with the demo", async () => {
      const { api, academy } = make(authorityId);
      await academy(FALCONS);
      await api.demo!.resetDemoData({ idempotencyKey: key() });
      const viewers = await api.demo!.listAcademyViewers();
      expect(viewers.find((v) => v.current)).toMatchObject({ role: "owner" });
      expect(viewers.findIndex((v) => v.current)).toBe(0);
    });
  });

  describe("requirements", () => {
    it("counts the first academy's 45 as the board does", async () => {
      const { api } = make(authorityId);
      const { counts, groups } = await api.getAcademyRequirements();
      expect(counts).toEqual({ all: 45, needsYou: 1, inReview: 2, approved: 41, coming: 1 });
      expect(groups.map((g) => g.key)).toEqual([
        "authority",
        "federation",
        "payments",
        "safety",
        "law",
      ]);
      const authority = groups[0]!;
      expect(authority).toMatchObject({ total: 28, approved: 26, needsYou: 1, inReview: 1 });
      expect(authority.rows.map((r) => r.state)).toEqual([
        "needs_you",
        "in_review",
        "approved",
        "approved",
        "coming",
      ]);
    });

    it("gives another academy the pack's own standing and nothing from other bodies", async () => {
      const { api, academy } = make(authorityId);
      await academy(FALCONS);
      const { counts, groups } = await api.getAcademyRequirements();
      expect(groups.map((g) => g.key)).toEqual(["authority"]);
      expect(counts.all).toBe(28);
      expect(counts.needsYou + counts.inReview + counts.approved).toBe(28);
    });

    it("offers the copy sent to a payment provider again, to the owner and to nobody else", async () => {
      const { api, academy } = make(authorityId);
      const owner = await api.getAcademyRequirement({ requirementId: "req_insurance" });
      expect(owner.mode).toBe("send");
      expect(owner.reuse).toMatchObject({ pages: 2, from: "payments" });
      expect(owner.reuse!.checks.every((c) => c.met)).toBe(true);
      expect(Number.isInteger(owner.reuse!.coverMinor)).toBe(true);
      await academy(ELITE, "admin");
      const admin = await api.getAcademyRequirement({ requirementId: "req_insurance" });
      expect(admin.reuse).toBeNull();
      expect(admin.reuseBlocked?.by.length).toBeGreaterThan(0);
      const denied = await failure(() =>
        api.sendAcademyRequirement({
          requirementId: "req_insurance",
          source: "reuse",
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(denied, "permission_denied")).toBe(true);
    });

    it("moves a requirement to review when it is sent, and keeps the counts honest", async () => {
      const { api } = make(authorityId);
      const sent = await api.sendAcademyRequirement({
        requirementId: "req_insurance",
        source: "reuse",
        idempotencyKey: key(),
      });
      expect(sent.mode).toBe("in_review");
      expect(sent.sent?.reused).toBe(true);
      const { counts } = await api.getAcademyRequirements();
      expect(counts).toEqual({ all: 45, needsYou: 1, inReview: 3, approved: 40, coming: 1 });
      const again = await failure(() =>
        api.sendAcademyRequirement({
          requirementId: "req_insurance",
          source: "reuse",
          idempotencyKey: key(),
        }),
      );
      expect(reasonOf(again)).toBe("not_asked");
    });

    it("takes a file chosen on the device, and only a document or a photo", async () => {
      const { api } = make(authorityId);
      const bad = await failure(() =>
        api.sendAcademyRequirement({
          requirementId: "req_first_aid",
          source: "upload",
          fileName: "certificate.exe",
          idempotencyKey: key(),
        }),
      );
      expect(reasonOf(bad)).toBe("file_type");
      await api.sendAcademyRequirement({
        requirementId: "req_first_aid",
        source: "upload",
        fileName: "first-aid-2027.pdf",
        idempotencyKey: key(),
      });
      const { counts } = await api.getAcademyRequirements();
      expect(counts.needsYou).toBe(0);
      expect(counts.inReview).toBe(3);
      expect((await api.getAcademySide()).counts.requirements).toBe(0);
    });

    it("explains a rule that is coming and answers an unknown requirement as not found", async () => {
      const { api } = make(authorityId);
      const coming = await api.getAcademyRequirement({ requirementId: "req_training_v4" });
      expect(coming.mode).toBe("coming");
      expect(coming.coming).toMatchObject({ graceDays: 60, version: "4" });
      const unknown = await failure(() =>
        api.getAcademyRequirement({ requirementId: "req_nothing" }),
      );
      expect(isApiError(unknown, "not_found")).toBe(true);
    });
  });

  describe("links and what is shared", () => {
    it("links the first academy to its authority (required) and asks it to link to a federation", async () => {
      const { api } = make(authorityId);
      const { links, waiting } = await api.getAuthorityLinks();
      expect(links.map((l) => [l.kind, l.state])).toEqual([
        ["authority", "linked"],
        ["federation", "waiting"],
      ]);
      expect(waiting).toBe(1);
      expect(links[0]!.required).toBe(true);
      expect(links[0]!.basis).not.toBeNull();
      expect(links[1]!.basis).toBeNull();
      expect(links[1]!.crosses).toEqual(["A", "C"]);
      expect(links[0]!.crosses).toEqual(["A", "B", "C", "D"]);
    });

    it("never stops or declines a link the licence requires", async () => {
      const { api } = make(authorityId);
      const stop = await failure(() =>
        api.stopSharing({ linkId: "lnk_authority", idempotencyKey: key() }),
      );
      expect(reasonOf(stop)).toBe("link_required");
      const decline = await failure(() =>
        api.declineAuthorityLink({ linkId: "lnk_authority", idempotencyKey: key() }),
      );
      expect(reasonOf(decline)).toBe("link_required");
    });

    it("starts sharing with a federation when the owner accepts, and stops it again", async () => {
      const { api } = make(authorityId);
      const before = await api.getWhatWeShare({ linkId: "lnk_federation" });
      expect(before.figures.total).toBe(0);
      const after = await api.acceptAuthorityLink({
        linkId: "lnk_federation",
        idempotencyKey: key(),
      });
      expect(after.links[1]).toMatchObject({ state: "linked" });
      expect(after.links[1]!.acceptedBy?.person.name.en.length).toBeGreaterThan(0);
      const share = await api.getWhatWeShare({ linkId: "lnk_federation" });
      expect(share.figures.total).toBe(3);
      const again = await failure(() =>
        api.acceptAuthorityLink({ linkId: "lnk_federation", idempotencyKey: key() }),
      );
      expect(reasonOf(again)).toBe("already_answered");
      const stopped = await api.stopSharing({ linkId: "lnk_federation", idempotencyKey: key() });
      expect(stopped.links[1]!.state).toBe("stopped");
    });

    it("lets only the owner accept", async () => {
      const { api, academy } = make(authorityId);
      await academy(ELITE, "admin");
      const error = await failure(() =>
        api.acceptAuthorityLink({ linkId: "lnk_federation", idempotencyKey: key() }),
      );
      expect(isApiError(error, "permission_denied")).toBe(true);
    });

    it("accepts the authority's own link for an academy that was waiting", async () => {
      const { api, academy } = make(authorityId);
      await academy(PADEL);
      const before = await api.getAuthorityLinks();
      expect(before.links[0]!.state).toBe("waiting");
      expect(before.links[0]!.can.accept).toBe(true);
      const after = await api.acceptAuthorityLink({
        linkId: "lnk_authority",
        idempotencyKey: key(),
      });
      expect(after.links[0]!.state).toBe("linked");
      expect(after.waiting).toBe(0);
    });

    it("says what crosses: figures as counts the server cut, documents, requests and openings", async () => {
      const { api } = make(authorityId);
      const share = await api.getWhatWeShare();
      expect(share.link.kind).toBe("authority");
      expect(share.figures.total).toBe(31);
      expect(share.figures.shown).toHaveLength(8);
      expect(share.documents.total).toBe(9);
      expect(share.documents.shown).toHaveLength(3);
      expect(share.openings.total).toBe(27);
      expect(share.openings.shown.length).toBeLessThanOrEqual(4);
      expect(share.requests.map((r) => r.state)).toContain("shared");
      const athletes = share.figures.shown.find((f) => f.key === "athletes_cells")!;
      expect(athletes.children).toBe(true);
      expect(JSON.stringify(share)).not.toMatch(/ATH-/);
    });

    it("answers a link that is not the academy's as not found", async () => {
      const { api } = make(authorityId);
      const error = await failure(() => api.getWhatWeShare({ linkId: "lnk_nothing" }));
      expect(isApiError(error, "not_found")).toBe(true);
    });
  });

  describe("visits", () => {
    it("shows the planned visit with its checklist split as the pack's items are", async () => {
      const { api } = make(authorityId);
      const { visits } = await api.getAcademyVisits();
      const visit = visits.find((v) => v.id === "ins_planned_elite")!;
      expect(visit).toMatchObject({
        phase: "planned",
        date: "2026-11-18",
        from: "10:00",
        to: "12:00",
      });
      expect(visit.checklist.items).toBe(32);
      expect(visit.checklist.fromRecords).toBe(18);
      expect(visit.checklist.toShow).toBe(14);
      expect(visit.checklist.sections.reduce((n, s) => n + s.onFile, 0)).toBe(18);
      expect(visit.told).toMatchObject({ workingDaysBefore: 5 });
      expect(visit.tasks.map((t) => t.state)).toEqual(["open", "done", "done", "open"]);
      expect(visit.can).toMatchObject({ confirm: true, askToMove: true });
    });

    it("never shows an unannounced visit before the inspector arrives", async () => {
      const { api, academy } = make(authorityId);
      await academy(FALCONS);
      const { visits } = await api.getAcademyVisits();
      expect(visits.some((v) => v.kind === "unannounced")).toBe(false);
    });

    it("confirms a visit once and asks to move it once", async () => {
      const { api } = make(authorityId);
      const confirmed = await api.confirmVisit({
        visitId: "ins_planned_elite",
        idempotencyKey: key(),
      });
      expect(confirmed.visits[0]!.confirmedOn).not.toBeNull();
      const again = await failure(() =>
        api.confirmVisit({ visitId: "ins_planned_elite", idempotencyKey: key() }),
      );
      expect(reasonOf(again)).toBe("not_confirmable");
      const moved = await api.askToMoveVisit({
        visitId: "ins_planned_elite",
        date: null,
        idempotencyKey: key(),
      });
      expect(moved.visits[0]!.moveAsked).not.toBeNull();
      const twice = await failure(() =>
        api.askToMoveVisit({ visitId: "ins_planned_elite", date: null, idempotencyKey: key() }),
      );
      expect(reasonOf(twice)).toBe("already_asked");
    });

    it("adds a task for someone of the team and ticks a task off", async () => {
      const { api } = make(authorityId);
      const before = await api.getAcademyVisits();
      const added = await api.addVisitTask({
        visitId: "ins_planned_elite",
        text: "Unlock the equipment store",
        assigneeIndex: 1,
        idempotencyKey: key(),
      });
      const tasks = added.visits[0]!.tasks;
      expect(tasks).toHaveLength(before.visits[0]!.tasks.length + 1);
      expect(tasks[tasks.length - 1]).toMatchObject({
        text: "Unlock the equipment store",
        state: "open",
      });
      const ticked = await api.setVisitTask({
        visitId: "ins_planned_elite",
        taskId: tasks[0]!.id,
        done: true,
        idempotencyKey: key(),
      });
      expect(ticked.visits[0]!.tasks[0]!.state).toBe("done");
      const short = await failure(() =>
        api.addVisitTask({
          visitId: "ins_planned_elite",
          text: "x",
          assigneeIndex: 0,
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(short, "invalid_argument")).toBe(true);
      const unknown = await failure(() =>
        api.confirmVisit({ visitId: "ins_nothing", idempotencyKey: key() }),
      );
      expect(isApiError(unknown, "not_found")).toBe(true);
    });
  });

  describe("findings", () => {
    it("lists what an academy must answer, the most overdue first", async () => {
      const { api, academy } = make(authorityId);
      await academy(GYMNASTICS);
      const { findings } = await api.getAcademyFindings();
      expect(findings.length).toBeGreaterThan(0);
      expect(findings.every((f) => f.state === "needs_reply")).toBe(true);
      const side = await api.getAcademySide();
      expect(side.counts.findings).toBe(findings.length);
      expect(side.activity.needsYou.some((a) => a.target.page === "findings")).toBe(true);
    });

    it("checks a photo for a person before it is added", async () => {
      const { api, academy } = make(authorityId);
      await academy(GYMNASTICS);
      const finding = (await api.getAcademyFindings()).findings[0]!;
      const bad = await api.checkFindingPhoto({
        findingId: finding.id,
        fileName: "children-on-the-mats.jpg",
        idempotencyKey: key(),
      });
      expect(bad).toEqual({ accepted: false, reason: "person_in_photo" });
      const good = await api.checkFindingPhoto({
        findingId: finding.id,
        fileName: "mats-after.jpg",
        idempotencyKey: key(),
      });
      expect(good.accepted).toBe(true);
    });

    it("sends a reply that moves the officials' corrective action to replied", async () => {
      const { api, academy, official } = make(authorityId);
      await academy(GYMNASTICS);
      const finding = (await api.getAcademyFindings()).findings[0]!;
      const detail = await api.getAcademyFinding({ findingId: finding.id });
      expect(detail.can.reply).toBe(true);
      expect(detail.maxLength).toBe(1000);
      const sent = await api.replyToFinding({
        findingId: finding.id,
        text: "We replaced the worn mats and checked the others.",
        files: [{ name: "mats-after.jpg", kind: "photo" }],
        idempotencyKey: key(),
      });
      expect(sent.state).toBe("reply_sent");
      expect(sent.reply?.text).toContain("replaced the worn mats");
      expect(sent.can.reply).toBe(false);
      await official("inspector", 0);
      const seen = await api.getCorrectiveAction({ actionId: finding.id });
      expect(seen.status).toBe("replied");
      const reply = seen.history.find((h) => h.kind === "reply");
      expect(reply?.message).toContain("replaced the worn mats");
      expect(reply?.attachments).toHaveLength(1);
      const again = await failure(() =>
        api.replyToFinding({
          findingId: finding.id,
          text: "A second answer",
          files: [],
          idempotencyKey: key(),
        }),
      );
      expect(reasonOf(again)).toBe("already_replied");
    });

    it("refuses a reply with no words, with too many words, or with a person in a photo", async () => {
      const { api, academy } = make(authorityId);
      await academy(GYMNASTICS);
      const finding = (await api.getAcademyFindings()).findings[0]!;
      const empty = await failure(() =>
        api.replyToFinding({ findingId: finding.id, text: "  ", files: [], idempotencyKey: key() }),
      );
      expect(isApiError(empty, "invalid_argument")).toBe(true);
      const long = await failure(() =>
        api.replyToFinding({
          findingId: finding.id,
          text: "x".repeat(1001),
          files: [],
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(long, "invalid_argument")).toBe(true);
      const person = await failure(() =>
        api.replyToFinding({
          findingId: finding.id,
          text: "We fixed it.",
          files: [{ name: "team-photo.jpg", kind: "photo" }],
          idempotencyKey: key(),
        }),
      );
      expect(reasonOf(person)).toBe("person_in_photo");
      expect((await api.getAcademyFinding({ findingId: finding.id })).state).toBe("needs_reply");
    });

    it("lets only the owner reply, and answers another academy's finding as not found", async () => {
      const { api, academy } = make(authorityId);
      await academy(GYMNASTICS);
      const mine = (await api.getAcademyFindings()).findings[0]!;
      await academy(KARATE);
      const other = await failure(() => api.getAcademyFinding({ findingId: mine.id }));
      expect(isApiError(other, "not_found")).toBe(true);
    });

    it("shows the last visit's report as counts of items", async () => {
      const { api } = make(authorityId);
      const { lastReport } = await api.getAcademyFindings();
      expect(lastReport).not.toBeNull();
      expect(lastReport!.met + lastReport!.notMet + lastReport!.notSeen).toBe(lastReport!.items);
    });
  });

  describe("requests", () => {
    it("shows an academy the request waiting for it, with the register as references only", async () => {
      const { api, academy } = make(authorityId);
      await academy(FALCONS);
      const { requests, waiting } = await api.getAcademyRequests();
      expect(waiting).toBe(1);
      const row = requests.find((r) => r.state === "waiting")!;
      const request = await api.getAcademyRequest({ requestId: row.id });
      expect(request.identityAsked).toBe(false);
      expect(request.families).toBe(10);
      const asked = request.records.find((r) => r.asked)!;
      expect(asked.preview!.rows).toHaveLength(5);
      expect(asked.preview!.rows.every((r) => /^ATH-•{4} \d{4}$/.test(r.athleteRef))).toBe(true);
      expect(asked.preview!.present).toBe(10);
      expect(request.records.filter((r) => !r.asked).every((r) => r.notAsked)).toBe(true);
      expect(request.can).toMatchObject({ share: true, ask: true, refuse: true, withdraw: false });
    });

    it("never lets anything but what is asked for be shared", async () => {
      const { api, academy } = make(authorityId);
      await academy(FALCONS);
      const row = (await api.getAcademyRequests()).requests.find((r) => r.state === "waiting")!;
      const notAsked = await failure(() =>
        api.shareRequest({ requestId: row.id, recordIds: ["rec_notes"], idempotencyKey: key() }),
      );
      expect(reasonOf(notAsked)).toBe("not_asked");
      const none = await failure(() =>
        api.shareRequest({ requestId: row.id, recordIds: [], idempotencyKey: key() }),
      );
      expect(isApiError(none, "invalid_argument")).toBe(true);
    });

    it("shares the record, and the officials' request is shared with the academy's owner named", async () => {
      const { api, academy, official } = make(authorityId);
      await academy(FALCONS);
      const row = (await api.getAcademyRequests()).requests.find((r) => r.state === "waiting")!;
      const shared = await api.shareRequest({
        requestId: row.id,
        recordIds: ["rec_register"],
        idempotencyKey: key(),
      });
      expect(shared.state).toBe("shared");
      expect(shared.can).toMatchObject({ share: false, withdraw: true });
      expect((await api.getAcademyRequests()).waiting).toBe(0);
      await official("head_of_licensing");
      const seen = await api.getRequestView({ requestId: row.id });
      expect(seen.record.kind).toBe("session_register");
      await official("head_of_licensing");
      const list = await api.listRequests({});
      expect(list.items.find((r) => r.id === row.id)!.status).toBe("shared");
    });

    it("refuses with a reason the officials read, and nothing is shared", async () => {
      const { api, academy, official } = make(authorityId);
      await academy(FALCONS);
      const row = (await api.getAcademyRequests()).requests.find((r) => r.state === "waiting")!;
      const short = await failure(() =>
        api.refuseRequest({ requestId: row.id, reason: "No.", idempotencyKey: key() }),
      );
      expect(isApiError(short, "invalid_argument")).toBe(true);
      const reason = "The register lists athletes only; the staff rota answers the ratio question.";
      const refused = await api.refuseRequest({
        requestId: row.id,
        reason,
        idempotencyKey: key(),
      });
      expect(refused.state).toBe("refused");
      expect(refused.refusal?.text).toBe(reason);
      await official("head_of_licensing");
      const list = await api.listRequests({});
      const seen = list.items.find((r) => r.id === row.id)!;
      expect(seen.status).toBe("refused");
      expect(seen.refusal?.note).toBe(reason);
    });

    it("asks a question and keeps the request waiting", async () => {
      const { api, academy } = make(authorityId);
      await academy(FALCONS);
      const row = (await api.getAcademyRequests()).requests.find((r) => r.state === "waiting")!;
      const asked = await api.askRequestQuestion({
        requestId: row.id,
        question: "Do you need the register only?",
        idempotencyKey: key(),
      });
      expect(asked.question?.text).toBe("Do you need the register only?");
      expect(asked.can.share).toBe(true);
    });

    it("withdraws a share that is readable, and the officials' request ends", async () => {
      const { api, official } = make(authorityId);
      const shared = (await api.getAcademyRequests()).requests.find((r) => r.state === "shared")!;
      const ended = await api.withdrawRequestShare({ requestId: shared.id, idempotencyKey: key() });
      expect(ended.state).toBe("withdrawn");
      await official("head_of_licensing");
      const list = await api.listRequests({});
      expect(list.items.find((r) => r.id === shared.id)!.status).toBe("ended");
      const again = await failure(() =>
        api.withdrawRequestShare({ requestId: shared.id, idempotencyKey: key() }),
      );
      expect(isApiError(again)).toBe(true);
    });

    it("lets only the owner answer, and hides a request that has not been approved", async () => {
      const { api, academy } = make(authorityId);
      await academy(FALCONS);
      const row = (await api.getAcademyRequests()).requests.find((r) => r.state === "waiting")!;
      await academy(ELITE, "admin");
      const other = await failure(() => api.getAcademyRequest({ requestId: row.id }));
      expect(isApiError(other, "not_found")).toBe(true);
      await academy(FALCONS);
      const all = await api.getAcademyRequests();
      expect(all.requests.every((r) => r.approvedBy !== null)).toBe(true);
    });
  });

  describe("the badge", () => {
    it("shows by the register's band and licence, never the score", async () => {
      const { api, academy } = make(authorityId);
      const elite = await api.getAcademyBadge();
      expect(elite).toMatchObject({ band: "meets", showing: true, whyNot: null, cameOff: null });
      expect(elite.rows.map((r) => r.shown)).toEqual([true, true, false, false, false, false]);
      expect(JSON.stringify(elite)).not.toMatch(/"score"/);
      await academy(KARATE);
      const karate = await api.getAcademyBadge();
      expect(karate).toMatchObject({ showing: false, whyNot: "paused", band: "below" });
      expect(karate.cameOff).toMatchObject({ reason: "gate_failed", now: "below" });
    });

    it("keeps the choice of where it shows, and refuses to show it nowhere", async () => {
      const { api } = make(authorityId);
      const saved = await api.saveAcademyBadge({
        show: true,
        places: ["footer", "hero", "hero"],
        idempotencyKey: key(),
      });
      expect(saved.settings).toEqual({ show: true, places: ["footer", "hero"] });
      const nowhere = await failure(() =>
        api.saveAcademyBadge({ show: true, places: [], idempotencyKey: key() }),
      );
      expect(isApiError(nowhere, "invalid_argument")).toBe(true);
      const off = await api.saveAcademyBadge({ show: false, places: [], idempotencyKey: key() });
      expect(off.showing).toBe(false);
    });
  });

  it("holds no child's name anywhere in the academy's side", async () => {
    const { api } = make(authorityId);
    const answers = JSON.stringify([
      await api.getAcademySide(),
      await api.getAcademyRequirements(),
      await api.getAuthorityLinks(),
      await api.getWhatWeShare(),
      await api.getAcademyVisits(),
      await api.getAcademyFindings(),
      await api.getAcademyRequests(),
      await api.getAcademyBadge(),
    ]);
    expect(answers).not.toMatch(/ATH-/);
  });

  it("replays a write with the same idempotency key", async () => {
    const { api } = make(authorityId);
    const k = key();
    await api.addVisitTask({
      visitId: "ins_planned_elite",
      text: "Check the first aid kits",
      assigneeIndex: 0,
      idempotencyKey: k,
    });
    await api.addVisitTask({
      visitId: "ins_planned_elite",
      text: "Check the first aid kits",
      assigneeIndex: 0,
      idempotencyKey: k,
    });
    const tasks = (await api.getAcademyVisits()).visits[0]!.tasks;
    expect(tasks.filter((t) => t.text === "Check the first aid kits")).toHaveLength(1);
  });
});
