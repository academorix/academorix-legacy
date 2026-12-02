import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { applyTrialSession } from "../../../../../people/src/modules/athletes/actions/internal.action";
import {
  buildTestWorld,
  idem,
  letters,
  type TestWorld,
} from "../../../../../people/src/__tests__/testing";
import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import {
  canonicalArgs,
  confirmedWrite,
  NOT_CONFIRMED,
  type ConfirmedWrite,
} from "../../chat/functions/confirm-rule.function";
import { Handles } from "../../chat/functions/handles.function";
import type { AgentTool, ToolContext, WriteTool } from "../../chat/functions/types.function";
import { attendanceMarkTools, MARK_CONSENT_CHANGED } from "../functions/attendance-mark";
import { marksSubject } from "../functions/attendance-mark-rule";
import { frontdeskTools } from "../functions/frontdesk";
import { leadSubject, trialSubject } from "../functions/frontdesk-rule";
import { ownerDeskTools } from "../functions/owner-desk";

/*
 * ACA-2722 under `encore test`: the role tool set's tools as they run, against two academies.
 * Threat TI (tenant isolation: the academy is the session's; a handle forged to another academy's
 * record finds nothing and changes nothing), SA (no write without the person's press: another
 * tool's press or a press for another record is refused before the service is called), RP (a
 * replayed approval writes once) and C9 (an athlete without an AI "yes" is never marked).
 */

type Caller = AuthData & { tenantID: string; userID: string };

function caller(a: AuthData): Caller {
  const tenantID = a.tenantID;
  if (!tenantID) throw new Error("a tenant caller is needed");
  return { ...a, tenantID };
}

let A: TestWorld;
let B: TestWorld;

const ctx = (): ToolContext => ({ handles: new Handles(), locale: "en" });

function tool(tools: readonly AgentTool[], name: string): AgentTool {
  const t = tools.find((x) => x.name === name);
  if (!t) throw new Error(`no tool ${name}`);
  return t;
}

function write(tools: readonly AgentTool[], name: string): WriteTool {
  const t = tool(tools, name);
  if (t.kind !== "write") throw new Error(`${name} is not a write`);
  return t;
}

/** The confirmation the person's press makes for exactly this tool and subject. */
const pressed = (name: string, subject: Record<string, unknown>, token = idem()): ConfirmedWrite =>
  confirmedWrite(token, {
    channel: "chat",
    tool: name,
    args: canonicalArgs({}),
    subject: canonicalArgs(subject),
    turnId: "turn-1",
    toolCallId: "call-1",
  });

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string; message?: string }) => e.code ?? e.message ?? String(e),
  );

/** A lead registered by the academy's own desk, and a trial session three days out. */
async function leadAndTrial(w: TestWorld, name: string) {
  const lead = await people.createLead(
    {
      idempotencyKey: idem(),
      source: "walk_in",
      contact: { firstName: name, lastName: `Desk${letters(4)}`, phone: "+971501234567" },
      marketingConsent: false,
    },
    { authData: w.frontDesk },
  );
  const sessionId = newPublicId("event");
  await applyTrialSession(w.tenantId, {
    id: sessionId,
    scopeId: w.teams.u10.scopeId,
    scopePath: w.teams.u10.scopePath,
    teamId: w.teams.u10.id,
    title: "Football trial · U10",
    sportKey: "football",
    branchName: "Downtown",
    venue: "Pitch 2",
    startsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    endsAt: new Date(Date.now() + 3 * 86_400_000 + 3_600_000).toISOString(),
    capacity: 12,
    status: "scheduled",
  });
  return { leadId: lead.id, sessionId };
}

const stageOf = async (w: TestWorld, leadId: string) =>
  (await people.getLead({ id: leadId }, { authData: w.owner })).lead.stage;

const bookedOn = async (w: TestWorld, sessionId: string) => {
  const { sessions } = await people.trialSessions({ authData: w.frontDesk });
  return sessions.find((s: { id: string }) => s.id === sessionId)?.booked ?? null;
};

beforeAll(async () => {
  A = await buildTestWorld("rta");
  B = await buildTestWorld("rtb");
});

describe("tenant isolation (threat TI)", () => {
  it("a handle forged to another academy's lead and trial books nothing there", async () => {
    const b = await leadAndTrial(B, `Bayan${letters(4)}`);
    const subject = trialSubject(b.leadId, b.sessionId);
    const book = write(frontdeskTools(caller(A.frontDesk)), "book_trial");
    // A's desk, holding a confirmation for exactly that subject, still reaches only its own academy.
    expect(await code(book.run(pressed("book_trial", subject), subject, ctx()))).toBe("not_found");
    expect(await stageOf(B, b.leadId)).toBe("new");
    expect(await bookedOn(B, b.sessionId)).toBe(0);
  });

  it("the pipeline lists only the session's own academy's leads", async () => {
    const mark = `Zaina${letters(5)}`;
    await leadAndTrial(B, mark);
    const pipeline = tool(ownerDeskTools(caller(A.owner)), "trials_pipeline");
    if (pipeline.kind !== "read") throw new Error("trials_pipeline is a read");
    const inA = JSON.stringify((await pipeline.run({}, ctx())).model);
    expect(inA).not.toContain(mark);
    const own = tool(ownerDeskTools(caller(B.owner)), "trials_pipeline");
    if (own.kind !== "read") throw new Error("trials_pipeline is a read");
    expect(JSON.stringify((await own.run({}, ctx())).model)).toContain(mark);
  });
});

describe("no write without the person's press (threat SA)", () => {
  it("another tool's press, or a press for another trial, books nothing", async () => {
    const a = await leadAndTrial(A, `Huda${letters(4)}`);
    const subject = trialSubject(a.leadId, a.sessionId);
    const book = write(frontdeskTools(caller(A.frontDesk)), "book_trial");
    expect(await code(book.run(pressed("register_lead", subject), subject, ctx()))).toBe(
      NOT_CONFIRMED,
    );
    const other = trialSubject(a.leadId, newPublicId("event"));
    expect(await code(book.run(pressed("book_trial", other), subject, ctx()))).toBe(NOT_CONFIRMED);
    expect(await stageOf(A, a.leadId)).toBe("new");
    expect(await bookedOn(A, a.sessionId)).toBe(0);
  });
});

describe("a replayed approval writes once (threat RP)", () => {
  it("book_trial: the same press twice is one booking", async () => {
    const a = await leadAndTrial(A, `Noor${letters(4)}`);
    const subject = trialSubject(a.leadId, a.sessionId);
    const book = write(frontdeskTools(caller(A.frontDesk)), "book_trial");
    const press = pressed("book_trial", subject);
    await book.run(press, subject, ctx());
    await book.run(press, subject, ctx());
    expect(await stageOf(A, a.leadId)).toBe("trial_booked");
    expect(await bookedOn(A, a.sessionId)).toBe(1);
  });

  it("register_lead: the same press twice is one lead, with no marketing consent", async () => {
    const last = `Replay${letters(5)}`;
    const subject = leadSubject({
      source: "phone",
      contact: { firstName: "Rania", lastName: last, email: null, phone: "+971501230000" },
      child: { firstName: "Adam" },
    });
    const register = write(frontdeskTools(caller(A.frontDesk)), "register_lead");
    const press = pressed("register_lead", subject);
    await register.run(press, subject, ctx());
    await register.run(press, subject, ctx());
    const board = await people.leadBoard({ q: last }, { authData: A.owner });
    const mine = board.leads.filter(
      (l: { contact: { lastName: string } }) => l.contact.lastName === last,
    );
    expect(mine).toHaveLength(1);
    expect(mine[0]?.consent.marketing).toBe(false);
    expect(mine[0]?.child?.dateOfBirth ?? null).toBeNull();
  });
});

describe("an athlete without an AI yes is never marked (C9)", () => {
  it("mark_attendance refuses at the write when consent is missing, before attendance is called", async () => {
    const subject = marksSubject(newPublicId("event"), [
      {
        athleteId: newPublicId("athlete"),
        firstName: "Sam",
        status: "present",
        minutesLate: null,
      },
    ]);
    const mark = write(attendanceMarkTools(caller(A.coach)), "mark_attendance");
    expect(await code(mark.run(pressed("mark_attendance", subject), subject, ctx()))).toBe(
      MARK_CONSENT_CHANGED,
    );
  });
});
