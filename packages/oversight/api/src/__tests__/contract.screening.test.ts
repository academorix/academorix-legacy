import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { holdsAPerson, refuseAPerson } from "../core/fixture/academy-notes";
import { isApiError } from "../index";

/*
 * Free text never holds a person (apps/oversight/oversight AGENTS.md; fixture `holdsAPerson`). EVERY field an
 * official or an academy writes in its own words is checked by the server, not only the academy
 * note: a reference to a child, an email, a number of six digits or more (in Latin, Arabic-Indic or
 * Persian digits) or a date of birth is refused with `invalid_argument`, reason `person_in_text`,
 * on the field, and nothing is kept.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

/** Each text holds a person in another way. */
const PEOPLE = {
  reference: "Seen with ATH-0000 on the court",
  email: "Write to somebody@example.com about it",
  digits: "Their number is 0501234567 on the form",
  arabicDigits: "رقمه ٠٥٠١٢٣٤٥٦٧ في الاستمارة",
  persianDigits: "شماره ۰۹۱۲۳۴۵۶۷۸ است",
  birth: "The date of birth is on the form",
  dottedPhone: "Call 050.123.4567 after training",
  bracketPhone: "Call (050) 123 4567 after training",
  bornNumeric: "Born 15/03/2012 according to the form",
  dobIso: "DOB: 2012-03-15",
  arabicBorn: "مولود ١٥/٠٣/٢٠١٢ حسب الاستمارة",
} as const;
const EVERY = Object.entries(PEOPLE);
/** A text of the right length for every field that holds no person. */
const CLEAN = "The renewed check was verified and the coach left sessions on the day.";

const key = (() => {
  let n = 0;
  return () => `screening-test-${(n += 1)}`;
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
      const viewers = await api.demo!.listAcademyViewers();
      const pick = viewers.filter((v) => v.role === "owner")[index]!;
      await api.demo!.signInAsAcademy({
        academyId: pick.academyId,
        role: "owner",
        idempotencyKey: key(),
      });
      return pick;
    },
  };
}

type Run = (text: string) => Promise<unknown>;

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  return null;
};

const reasonOf = (e: unknown) => (e as { reason?: string } | null)?.reason;
const fieldsOf = (e: unknown) =>
  ((e as { details?: { field: string }[] } | null)?.details ?? []).map((d) => d.field);

/**
 * The call refuses each kind of person, names the field and gives the reason, and a clean text
 * passes. Answers what went wrong, so a test says `expect(...).toEqual([])`.
 */
async function refusesEvery(field: string, run: Run, clean: string | null = CLEAN) {
  const wrong: string[] = [];
  for (const [name, text] of EVERY) {
    const error = await failure(() => run(text));
    if (!isApiError(error, "invalid_argument")) wrong.push(`${field}: ${name} was not refused`);
    else if (reasonOf(error) !== "person_in_text") wrong.push(`${field}: ${name} has no reason`);
    else if (!fieldsOf(error).includes(field)) wrong.push(`${field}: ${name} names no field`);
  }
  if (clean !== null && (await failure(() => run(clean))) !== null)
    wrong.push(`${field}: clean text was refused`);
  return wrong;
}

describe("what the server recognises as a person", () => {
  it("catches the digits of any script and says no for a plain sentence", () => {
    for (const [, text] of EVERY) expect(holdsAPerson(text)).toBe(true);
    expect(holdsAPerson("هاتفها ٠٥٠ ١٢٣ ٤٥٦٧")).toBe(true);
    expect(holdsAPerson(CLEAN)).toBe(false);
    expect(holdsAPerson("Two coaches and 12 sessions this week")).toBe(false);
    expect(holdsAPerson("مدربان و١٢ حصة هذا الأسبوع")).toBe(false);
  });

  it("does not take this app's own references, dates and counts for a person", () => {
    const ordinary = [
      "Raised again in ref C-2026-014 after the visit",
      "See case CC-2026-027 and request REQ-2026-0115",
      "Licence SP-AUH-2024-0618 was renewed (see AUD-2026-118300)",
      "Reviewed on 2026-11-20 and again on 20/11/2026",
      "The 2024 2025 season and the 2024-2025 season and 2024/25",
      "Kids aged 12 13 14 15 16 17 train together",
      "الحالة CC-2026-027 والطلب REQ-2026-0115 بتاريخ ٢٠٢٦-١١-٢٠",
    ];
    for (const text of ordinary) expect(holdsAPerson(text), text).toBe(false);
  });

  it("still refuses a phone or an identity number however it is written, and a date of birth", () => {
    const people = [
      "call 050.123.4567",
      "call (050) 123-4567",
      "call 050 123 4567 or 0501234567",
      "identity 784-1990-1234567-1",
      "born 15/03/2012",
      "born 15.3.12",
      "dob 2012-03-15",
      "Date of birth 15-03-2012",
      "مولود ١٥/٠٣/٢٠١٢",
      "تاريخ الميلاد: ١٥-٠٣-٢٠١٢",
      "seen with ATH-0000 on 2026-11-20",
      "CC-2026-027 and call 0501234567",
      "ref C-2026-014 call 050.123.4567",
    ];
    for (const text of people) expect(holdsAPerson(text), text).toBe(true);
  });

  it("refuses with the reason person_in_text and keeps quiet for clean text or none", () => {
    expect(() => refuseAPerson("note", CLEAN)).not.toThrow();
    expect(() => refuseAPerson("note", undefined)).not.toThrow();
    expect(() => refuseAPerson("note", PEOPLE.arabicDigits)).toThrow();
  });
});

describe.each(AUTHORITIES)("free text holds no person (%s)", (authorityId) => {
  it("an academy note, with Arabic-Indic digits too", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const academy = (await api.listAcademies({ limit: 1 })).items[0]!.academy.id;
    for (const [name, text] of EVERY) {
      const error = await failure(() =>
        api.addAcademyNote({ academyId: academy, note: text, idempotencyKey: key() }),
      );
      expect(isApiError(error, "invalid_argument"), name).toBe(true);
      expect(reasonOf(error), name).toBe("person_in_text");
      expect(fieldsOf(error), name).toContain("note");
    }
    await api.addAcademyNote({ academyId: academy, note: CLEAN, idempotencyKey: key() });
  });

  it("the quick note an inspector puts on a visit", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("inspector");
    expect(
      await refusesEvery("text", (text) =>
        api.saveQuickNote({ inspectionId: "ins_today_3", text, idempotencyKey: key() }),
      ),
    ).toEqual([]);
    // Only the clean text was kept.
    expect((await api.getQuickNotes()).notes.map((n) => n.text)).toEqual([CLEAN]);
  });

  it("the words an inspector writes on a checklist item and a finding", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("inspector");
    // The visit under way is the sample's own: ins_today_3 (see contract.field.test.ts).
    expect(
      await refusesEvery("what", (what) =>
        api.recordFinding({
          inspectionId: "ins_today_3",
          itemId: "fence_no_gap",
          severity: "major",
          what,
          idempotencyKey: key(),
        }),
      ),
    ).toEqual([]);
    expect(
      await refusesEvery("note", (note) =>
        api.answerChecklistItem({
          inspectionId: "ins_today_3",
          itemId: "fence_no_gap",
          answer: "met",
          note,
          idempotencyKey: key(),
        }),
      ),
    ).toEqual([]);
  });

  it("the written reason of a dismissed alert", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const target = (await api.listAlerts({ limit: 100 })).items.find(
      (a) => a.level === "warning" && a.can.dismiss,
    )!;
    expect(
      await refusesEvery("note", (note) =>
        api.dismissAlert({
          alertId: target.id,
          reason: "handled_in_case",
          note,
          ifReturns: "only_if_worse",
          idempotencyKey: key(),
        }),
      ),
    ).toEqual([]);
  });

  it("the grounds of a case that is opened, and the reason of a step on it", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const rows = (await api.listAcademies({ limit: 100 })).items;
    const elite = rows.find((r) => /elite/.test(r.academy.id))!.academy.id;
    expect(
      await refusesEvery("grounds", (grounds) =>
        api.openCase({
          academyId: elite,
          standardKey: "people.first_aid",
          origin: "requirement",
          grounds,
          idempotencyKey: key(),
        }),
      ),
    ).toEqual([]);
    const open = (await api.listCases()).items.filter((c) => c.step !== "closed");
    const target = open.find((c) => c.step === "notice") ?? open[0]!;
    const approver = (await api.getCase({ caseId: target.id })).approvers[0]!;
    for (const [name, text] of EVERY) {
      const error = await failure(() =>
        api.issueCaseStep({
          caseId: target.id,
          kind: "warning",
          reason: text,
          secondApproverId: approver.id,
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(error, "invalid_argument"), name).toBe(true);
      expect(reasonOf(error), name).toBe("person_in_text");
    }
  });

  it("the grounds an academy's appeal is recorded with", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const caseId = (await api.listCases()).items.find((c) => c.id.endsWith("-2026-036"))!.id;
    expect(
      await refusesEvery("grounds", (grounds) =>
        api.fileAppeal({ caseId, grounds, idempotencyKey: key() }),
      ),
    ).toEqual([]);
  });

  it("the reason a late appeal is ruled on, and the reasons of the committee's decision", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const cases = (await api.listCases()).items;
    const lateCase = cases.find((c) => c.id.endsWith("-2026-031"))!.id;
    const measureCase = cases.find((c) => c.id.endsWith("-2026-027"))!.id;
    await signInAs("safeguarding_lead");
    expect(
      await refusesEvery("reason", (reason) =>
        api.decideLateAppeal({
          caseId: lateCase,
          outcome: "accepted",
          reason,
          idempotencyKey: key(),
        }),
      ),
    ).toEqual([]);
    expect(
      await refusesEvery("reasons", (reasons) =>
        api.proposeAppealDecision({
          caseId: measureCase,
          outcome: "uphold",
          reasons,
          idempotencyKey: key(),
        }),
      ),
    ).toEqual([]);
  });

  it("the note and the reason of an evidence decision", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("inspector");
    const [first, second] = (await api.listEvidence()).items;
    expect(
      await refusesEvery("note", (note) =>
        api.decideEvidence({ itemId: first!.id, decision: "approve", note, idempotencyKey: key() }),
      ),
    ).toEqual([]);
    expect(
      await refusesEvery("reason", (reason) =>
        api.decideEvidence({
          itemId: second!.id,
          decision: "reject",
          reason,
          idempotencyKey: key(),
        }),
      ),
    ).toEqual([]);
  });

  it("the reason in a standard's change", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    expect(
      await refusesEvery("why", (why) =>
        api.saveStandardChange({
          standardId: "people.background_check",
          gate: true,
          grace: "none",
          why,
          idempotencyKey: key(),
        }),
      ),
    ).toEqual([]);
  });

  it("the words of a call, a complaint and an unlicensed operator", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("call_centre");
    const academy = (await api.listAcademies({ limit: 100 })).items.find(
      (a) => a.licence.status === "paused",
    )!.academy.id;
    expect(
      await refusesEvery("text", (text) =>
        api.logComplaint({
          academyId: academy,
          relation: "parent_or_guardian",
          topic: "communication",
          text,
          academyMayBeTold: true,
          idempotencyKey: key(),
        }),
      ),
    ).toEqual([]);
    expect(
      await refusesEvery(
        "description",
        (description) => api.logUnlicensedOperator({ description, idempotencyKey: key() }),
        "Trains children at a hall near the market, called Sunrise Sports on its flyers.",
      ),
    ).toEqual([]);
  });

  it("the name of an approval chain and of a connection, and what the connection is for", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    expect(
      await refusesEvery(
        "name",
        (name) =>
          api.addApprovalChain({ name, steps: ["analyst", "chairman"], idempotencyKey: key() }),
        "Waive a fee",
      ),
    ).toEqual([]);
    expect(
      await refusesEvery(
        "name",
        (name) =>
          api.addConnection({
            name,
            purpose: "Checks that a pool is inspected each year",
            mode: "check",
            idempotencyKey: key(),
          }),
        "Municipal pools registry",
      ),
    ).toEqual([]);
    expect(
      await refusesEvery(
        "purpose",
        (purpose) =>
          api.addConnection({
            name: "Pools registry",
            purpose,
            mode: "check",
            idempotencyKey: key(),
          }),
        "Checks that a pool is inspected each year",
      ),
    ).toEqual([]);
  });

  it("the reason an approval is delegated", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("chairman");
    const { delegate } = await api.getApprovals();
    expect(
      await refusesEvery(
        "reason",
        (reason) =>
          api.delegateApprovals({
            toOfficialId: delegate!.to[0]!.official.id,
            scopes: ["fine_small", "measure"],
            starts: "2026-11-20",
            ends: "2026-12-04",
            reason,
            idempotencyKey: key(),
          }),
        "Annual leave",
      ),
    ).toEqual([]);
  });

  it("the reason of an audit export and the auditor's note", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("auditor");
    expect(
      await refusesEvery(
        "reason",
        (reason) =>
          api.recordAuditExport({
            from: "2026-11-01",
            to: "2026-11-14",
            format: "csv",
            reason,
            idempotencyKey: key(),
          }),
        "Quarterly internal audit",
      ),
    ).toEqual([]);
    expect(
      await refusesEvery(
        "text",
        (text) => api.addAuditNote({ text, result: "question", idempotencyKey: key() }),
        "Approval recorded a day late",
      ),
    ).toEqual([]);
  });

  it("the reason of a request for a record, of its approval or refusal and of its closing", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const options = await api.getRequestOptions();
    const academy = (await api.listAcademies({ limit: 100 })).items.find(
      (a) => a.licence.status === "licensed",
    )!;
    expect(
      await refusesEvery("reason", (reason) =>
        api.createRequest({
          academyId: academy.academy.id,
          recordKind: "session_register",
          scope: { date: "2026-11-09" },
          legalBasisId: options.legalBases[0]!.id,
          reason,
          days: 1,
          includeIdentity: false,
          download: false,
          approverId: options.approvers[0]!.official.id,
          idempotencyKey: key(),
        }),
      ),
    ).toEqual([]);
  });

  it("the note on the approval or the refusal of a request", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const options = await api.getRequestOptions();
    const academy = (await api.listAcademies({ limit: 100 })).items.find(
      (a) => a.licence.status === "licensed",
    )!;
    const ask = () =>
      api.createRequest({
        academyId: academy.academy.id,
        recordKind: "session_register",
        scope: { date: "2026-11-09" },
        legalBasisId: options.legalBases[0]!.id,
        reason: CLEAN,
        days: 1,
        includeIdentity: false,
        download: false,
        approverId: options.approvers[0]!.official.id,
        idempotencyKey: key(),
      });
    const waiting = await ask();
    await signInAs("chairman");
    expect(
      await refusesEvery(
        "reason",
        (reason) => api.approveRequest({ requestId: waiting.id, reason, idempotencyKey: key() }),
        null,
      ),
    ).toEqual([]);
    expect(
      await refusesEvery("reason", (reason) =>
        api.declineRequest({ requestId: waiting.id, reason, idempotencyKey: key() }),
      ),
    ).toEqual([]);
  });

  it("the note that closes a refused request", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const academies = (await api.listAcademies({ limit: 100 })).items;
    for (const row of academies) {
      const shared = await api.getAcademyShared({ academyId: row.academy.id }).catch(() => null);
      const refused = shared?.requests?.items.find((r) => r.status === "refused");
      if (!refused) continue;
      expect(
        await refusesEvery(
          "note",
          (note) =>
            api.closeRequest({ requestId: refused.id, how: "close", note, idempotencyKey: key() }),
          null,
        ),
      ).toEqual([]);
      return;
    }
    throw new Error("no refused request in the sample world");
  });

  it("the message to an academy on a corrective action", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const action = (await api.listCorrectiveActions()).items[0]!;
    expect(
      await refusesEvery(
        "message",
        (message) =>
          api.decideCorrectiveAction({
            actionId: action.id,
            decision: "ask_again",
            message,
            idempotencyKey: key(),
          }),
        null,
      ),
    ).toEqual([]);
  });

  it("the representative's note when a visit is closed", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("inspector");
    expect(
      await refusesEvery(
        "representativeNote",
        (representativeNote) =>
          api.closeVisit({
            inspectionId: "ins_today_3",
            signature: "signed",
            representativeNote,
            idempotencyKey: key(),
          }),
        null,
      ),
    ).toEqual([]);
  });
});

describe.each(AUTHORITIES)("the rest of the free text holds no person (%s)", (authorityId) => {
  it("the name of an academy that is added", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const area = (await api.getAddAcademyOptions()).areas[0]!;
    expect(
      await refusesEvery(
        "name",
        (name) =>
          api.addAcademy({
            name,
            areaId: area.areaId,
            sports: ["athletics"],
            reportsThrough: "portal",
            idempotencyKey: key(),
          }),
        "Sample Harbour Rowing Club",
      ),
    ).toEqual([]);
  });

  it("a question put to the Assistant", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    if (!(await api.getSession())!.profile.assistant.enabled) return;
    expect(
      await refusesEvery("text", (text) => api.askAssistant({ text, idempotencyKey: key() })),
    ).toEqual([]);
  });

  it("the words a person edits into a draft before it is sent", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    if (!(await api.getSession())!.profile.assistant.enabled) return;
    await api.askAssistant({ questionId: "draft_inspection_brief", idempotencyKey: key() });
    expect(
      await refusesEvery("text", (text) =>
        api.sendAssistantDraft({ draftId: "inspection_brief", text, idempotencyKey: key() }),
      ),
    ).toEqual([]);
  });
});

describe.each(AUTHORITIES)("an academy's own words hold no person (%s)", (authorityId) => {
  it("a task for the visit, the answer to a finding", async () => {
    const { api, academy } = make(authorityId);
    await academy(0);
    expect(
      await refusesEvery(
        "text",
        (text) =>
          api.addVisitTask({
            visitId: "ins_planned_elite",
            text,
            assigneeIndex: 1,
            idempotencyKey: key(),
          }),
        "Unlock the equipment store",
      ),
    ).toEqual([]);
  });

  it("a reply to a finding, the reason a request is refused and a question about it", async () => {
    const { api, academy } = make(authorityId);
    await academy(4);
    const finding = (await api.getAcademyFindings()).findings[0]!;
    expect(
      await refusesEvery("text", (text) =>
        api.replyToFinding({ findingId: finding.id, text, files: [], idempotencyKey: key() }),
      ),
    ).toEqual([]);
    await academy(3);
    const row = (await api.getAcademyRequests()).requests.find((r) => r.state === "waiting")!;
    // Asking keeps the request waiting; refusing ends it, so it comes last.
    expect(
      await refusesEvery("question", (question) =>
        api.askRequestQuestion({ requestId: row.id, question, idempotencyKey: key() }),
      ),
    ).toEqual([]);
    expect(
      await refusesEvery("reason", (reason) =>
        api.refuseRequest({ requestId: row.id, reason, idempotencyKey: key() }),
      ),
    ).toEqual([]);
  });
});
