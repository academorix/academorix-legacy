import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { FixtureRuntime, type StorageLike } from "../core/fixture/runtime";
import {
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_TEXT_KEYS,
  OVERSIGHT_WRITES,
  type OpenCaseInput,
} from "../index";
import { applied } from "../testing/approvals-test-kit";

/*
 * CASES, opening a case (design canvas, board CcCases "Open a case"), in the style of
 * contract.test.ts: written against `OversightApi`, run for both sample authorities. A case is
 * opened with no step issued yet; the owner must be able to issue steps in the academy's area; the
 * write is saved, shows in the list, the academy's counts and the audit log, and the demo's reset
 * clears it.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `cases-open-test-${(n += 1)}`;
})();

function make(authorityId: string, storage: StorageLike | null = null) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId, storage });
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

const reasonOf = (error: unknown) => (error as { reason?: string }).reason;
const codeOf = (error: unknown) => (error as { code?: string }).code;
const fieldsOf = (error: unknown) =>
  ((error as { details?: { field: string }[] }).details ?? []).map((d) => d.field);

const GROUNDS = "The coach register shows two coaches without a valid first aid certificate.";

describe.each(AUTHORITIES)("opening a case (%s)", (authorityId) => {
  it("is in the registry as a read and a write of the cases domain", () => {
    expect(OVERSIGHT_METHOD_DOMAINS.getOpenCaseOptions).toBe("cases");
    expect(OVERSIGHT_METHOD_DOMAINS.openCase).toBe("cases");
    expect(OVERSIGHT_WRITES).toContain("openCase");
    expect(OVERSIGHT_WRITES).not.toContain("getOpenCaseOptions");
  });

  it("offers academies with a licence, the pack's standards, the owners and the chain", async () => {
    const { api, signInAs } = make(authorityId);
    const licensing = await signInAs("head_of_licensing");
    const options = await api.getOpenCaseOptions();
    const register = (await api.listAcademies({ limit: 100 })).items;
    const applicants = register.filter((r) => r.licence.status === "applicant");
    expect(applicants.length).toBeGreaterThan(0);
    for (const a of applicants)
      expect(options.academies.map((x) => x.academy.id)).not.toContain(a.academy.id);
    expect(options.academies.length).toBeGreaterThan(5);
    expect(options.standards).toHaveLength(28);
    expect(options.standards.some((s) => s.gate)).toBe(true);
    expect(options.origins).toEqual(["finding", "alert", "requirement", "complaint"]);
    // The caller is the first owner; the chain is the authority's own.
    expect(options.owners[0]!.id).toBe(licensing.id);
    expect(options.chain.differentPeople).toBe(2);
    expect(options.chain.secondApproverFor).toContain("measure");
    expect(options.chain.secondApproverFor).not.toContain("close");
    expect(options.groundsLength).toEqual({ min: 20, max: 500 });
    // With no academy chosen there are no suggestions.
    expect(options.suggestions).toEqual([]);
  });

  it("suggests the grounds an academy's own record offers, marking what is already a case", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const rows = (await api.listAcademies({ limit: 100 })).items;
    const karate = rows.find((r) => /karate/.test(r.academy.id))!;
    const options = await api.getOpenCaseOptions({ academyId: karate.academy.id });
    const gate = options.suggestions.find((s) => s.standardKey === "people.background_check")!;
    expect(gate.origin).toBe("finding");
    expect(gate.hasOpenCase).toBe(true);
    const elite = rows.find((r) => /elite/.test(r.academy.id))!;
    const eliteOptions = await api.getOpenCaseOptions({ academyId: elite.academy.id });
    const aid = eliteOptions.suggestions.find((s) => s.standardKey === "people.first_aid")!;
    expect(aid.origin).toBe("requirement");
    expect(aid.hasOpenCase).toBe(false);
  });

  it("opens a case with no step: it is in the list, the academy's counts and the audit log", async () => {
    const { api, signInAs } = make(authorityId);
    const licensing = await signInAs("head_of_licensing");
    const before = await api.listCases();
    const elite = (await api.listAcademies({ limit: 100 })).items.find((r) =>
      /elite/.test(r.academy.id),
    )!;
    const casesOnPage = (await api.getAcademy({ academyId: elite.academy.id })).counts.cases!;

    const input: OpenCaseInput = {
      academyId: elite.academy.id,
      standardKey: "people.first_aid",
      origin: "requirement",
      grounds: `  ${GROUNDS}  `,
      idempotencyKey: key(),
    };
    const opened = await api.openCase(input);
    expect(opened.step).toBe("opened");
    expect(opened.ladderStep).toBeNull();
    expect(opened.owner.id).toBe(licensing.id);
    expect(opened.openedBy.id).toBe(licensing.id);
    expect(opened.academy.id).toBe(elite.academy.id);
    expect(opened.standard.key).toBe("people.first_aid");
    expect(opened.titleKey).toBe("people.first_aid");
    expect(opened.origin).toBe("requirement");
    expect(opened.nextDeadline).toBeNull();
    expect(opened.nextSteps).toEqual(["notice", "warning", "measure", "close"]);
    expect(opened.approverNeededFor).toContain("measure");
    // The opening is the timeline's first entry, with the grounds word for word (trimmed).
    expect(opened.timeline).toHaveLength(1);
    expect(opened.timeline[0]).toMatchObject({ kind: "opened", reason: GROUNDS });
    expect(OVERSIGHT_TEXT_KEYS.caseText).toContain(opened.timeline[0]!.text!.key);
    // A case never names a child.
    expect(JSON.stringify(opened)).not.toMatch(/ATH-/);

    // In the list, the head's figures and the academy's page.
    const after = await api.listCases();
    expect(after.total).toBe(before.total + 1);
    expect(after.summary.open).toBe(before.summary.open + 1);
    expect(after.summary.notStarted).toBe(before.summary.notStarted + 1);
    expect(after.summary.byStep).toEqual(before.summary.byStep);
    const row = after.items.find((r) => r.id === opened.id)!;
    expect(row).toMatchObject({ step: "opened", ladderStep: null, gate: false });
    expect((await api.listCases({ step: "opened" })).items.map((r) => r.id)).toContain(opened.id);
    expect((await api.getCase({ caseId: opened.id })).id).toBe(opened.id);
    expect((await api.getAcademy({ academyId: elite.academy.id })).counts.cases).toBe(
      casesOnPage + 1,
    );

    // In the audit log (the chairman reads it): an enforcement line naming the case, no reason.
    await signInAs("chairman");
    const log = await api.listAuditEntries({ limit: 100 });
    const line = log.items.find((e) => e.reference === opened.id)!;
    expect(line.kind).toBe("enforcement");
    expect(line.what.key).toBe("case_opened");
    expect(OVERSIGHT_TEXT_KEYS.auditText).toContain(line.what.key);
    expect(line.actor).toMatchObject({ kind: "official", official: { id: licensing.id } });
    expect(JSON.stringify(line)).not.toContain(GROUNDS);
  });

  it("numbers the cases it opens one after the other and answers a repeated key with the first", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const rows = (await api.listAcademies({ limit: 100 })).items;
    const id = (re: RegExp) => rows.find((r) => re.test(r.academy.id))!.academy.id;
    const one = key();
    const first = await api.openCase({
      academyId: id(/elite/),
      standardKey: "people.first_aid",
      origin: "alert",
      grounds: GROUNDS,
      idempotencyKey: one,
    });
    const again = await api.openCase({
      academyId: id(/elite/),
      standardKey: "people.first_aid",
      origin: "alert",
      grounds: GROUNDS,
      idempotencyKey: one,
    });
    expect(again.id).toBe(first.id);
    const second = await api.openCase({
      academyId: id(/gymnastics/),
      standardKey: "licensing.insurance",
      origin: "complaint",
      grounds: GROUNDS,
      idempotencyKey: key(),
    });
    expect(second.id).not.toBe(first.id);
    const serial = (caseId: string) => Number(caseId.split("-").pop());
    expect(serial(second.id)).toBe(serial(first.id) + 1);
    // Exactly two cases were added, the repeated key added none.
    const mine = (await api.listCases({ limit: 100 })).items.filter((r) =>
      [first.id, second.id].includes(r.id),
    );
    expect(mine).toHaveLength(2);
    expect(OVERSIGHT_TEXT_KEYS.caseText).toContain(first.timeline[0]!.text!.key);
    expect(OVERSIGHT_TEXT_KEYS.caseText).toContain(second.timeline[0]!.text!.key);
  });

  it("lets the owner issue the first step, which moves the case out of 'not started'", async () => {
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
    const before = await api.listCases();
    const issued = applied(
      await api.issueCaseStep({
        caseId: opened.id,
        kind: "notice",
        reason: "Send the renewed first aid certificate of both coaches.",
        idempotencyKey: key(),
      }),
    );
    expect(issued.step).toBe("notice");
    const after = await api.listCases();
    expect(after.summary.notStarted).toBe(before.summary.notStarted - 1);
    expect(after.summary.byStep.notice).toBe(before.summary.byStep.notice + 1);
    expect(after.summary.open).toBe(before.summary.open);
  });

  it("refuses an academy with no licence, a second case on the same standard and a wrong owner", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const rows = (await api.listAcademies({ limit: 100 })).items;
    const applicant = rows.find((r) => r.licence.status === "applicant")!;
    const input = (over: Partial<OpenCaseInput>): OpenCaseInput => ({
      academyId: rows.find((r) => /elite/.test(r.academy.id))!.academy.id,
      standardKey: "people.first_aid",
      origin: "requirement",
      grounds: GROUNDS,
      idempotencyKey: key(),
      ...over,
    });
    const none = await failure(() => api.openCase(input({ academyId: applicant.academy.id })));
    expect(codeOf(none)).toBe("failed_precondition");
    expect(reasonOf(none)).toBe("no_licence_yet");

    const karate = rows.find((r) => /karate/.test(r.academy.id))!;
    const clash = await failure(() =>
      api.openCase(input({ academyId: karate.academy.id, standardKey: "people.background_check" })),
    );
    expect(reasonOf(clash)).toBe("case_exists");

    // Whoever owns a case issues its steps: the auditor cannot, nor can an analyst.
    const officials = await api.demo!.listDemoOfficials();
    const analyst = officials.find((o) => o.role === "analyst")!;
    const wrong = await failure(() => api.openCase(input({ ownerId: analyst.id })));
    expect(codeOf(wrong)).toBe("failed_precondition");
    expect(reasonOf(wrong)).toBe("owner_not_allowed");
    const unknown = await failure(() => api.openCase(input({ ownerId: "ofc_nobody" })));
    expect(fieldsOf(unknown)).toEqual(["ownerId"]);
    // Nothing was opened by any of the refusals.
    expect((await api.listCases()).summary.notStarted).toBe(0);
  });

  it("checks the standard, the origin and the grounds field by field", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const elite = (await api.listAcademies({ limit: 100 })).items.find((r) =>
      /elite/.test(r.academy.id),
    )!;
    const error = await failure(() =>
      api.openCase({
        academyId: elite.academy.id,
        standardKey: "people.nothing" as OpenCaseInput["standardKey"],
        origin: "rumour" as OpenCaseInput["origin"],
        grounds: "Too short",
        idempotencyKey: key(),
      }),
    );
    expect(codeOf(error)).toBe("invalid_argument");
    expect(fieldsOf(error).sort()).toEqual(["grounds", "origin", "standardKey"]);
    const long = await failure(() =>
      api.openCase({
        academyId: elite.academy.id,
        standardKey: "people.first_aid",
        origin: "alert",
        grounds: "x".repeat(501),
        idempotencyKey: key(),
      }),
    );
    expect(fieldsOf(long)).toEqual(["grounds"]);
  });

  it("keeps an inspector to the academies of their own office and an analyst out", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const all = (await api.listAcademies({ limit: 100 })).items;
    await signInAs("inspector", 0);
    const mine = new Set((await api.listAcademies({ limit: 100 })).items.map((r) => r.academy.id));
    const outside = all.find((r) => !mine.has(r.academy.id) && r.licence.status !== "applicant")!;
    const options = await api.getOpenCaseOptions();
    expect(options.academies.every((a) => mine.has(a.academy.id))).toBe(true);
    const gone = await failure(() =>
      api.openCase({
        academyId: outside.academy.id,
        standardKey: "people.first_aid",
        origin: "alert",
        grounds: GROUNDS,
        idempotencyKey: key(),
      }),
    );
    expect(codeOf(gone)).toBe("not_found");
    // The same answer as an id that does not exist.
    const nothing = await failure(() =>
      api.openCase({
        academyId: "aca_nothing",
        standardKey: "people.first_aid",
        origin: "alert",
        grounds: GROUNDS,
        idempotencyKey: key(),
      }),
    );
    expect(codeOf(nothing)).toBe("not_found");
    expect((nothing as Error).message).toBe((gone as Error).message);

    await signInAs("analyst");
    const denied = await failure(() => api.getOpenCaseOptions());
    expect(codeOf(denied)).toBe("permission_denied");
  });

  it("is forgotten by the demo's reset, like every other write", async () => {
    const memory = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (k) => memory.get(k) ?? null,
      setItem: (k, v) => void memory.set(k, v),
      removeItem: (k) => void memory.delete(k),
    };
    const { api, signInAs } = make(authorityId, storage);
    const fresh = JSON.stringify(
      new FixtureRuntime({ latencyMs: 0, authorityId, storage: null }).state,
    );
    await signInAs("head_of_licensing");
    const elite = (await api.listAcademies({ limit: 100 })).items.find((r) =>
      /elite/.test(r.academy.id),
    )!;
    await api.openCase({
      academyId: elite.academy.id,
      standardKey: "people.first_aid",
      origin: "finding",
      grounds: GROUNDS,
      idempotencyKey: key(),
    });
    expect([...memory.values()][0]).toContain("openedCases");
    expect([...memory.values()][0]).toContain("The coach register");
    await api.demo!.resetDemoData({ idempotencyKey: key() });
    expect([...memory.values()][0]).toBe(fresh);
    expect(fresh).not.toContain("The coach register");
  });
});
