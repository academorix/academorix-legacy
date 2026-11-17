import { describe, expect, it, vi } from "vitest";

import { actorOf } from "../../../../lib/audit";
import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant } from "../../../../lib/testing";
import { canonicalArgs, confirmedWrite } from "../../confirm-rule";
import { reminderSubject } from "./finance-rule";

/*
 * F24: the assistant's own call path marks every tool write as the assistant's
 * (docs/plans/actor-kind-f24-2026-11-16.md). A write tool calls the other service with the member's
 * own AuthData plus `actor { kind: agent, tool, onBehalfOf }`, and its `assistant.tool_executed`
 * line reads as an agent line. An Impersonation Session or an authority refuses the claim
 * (withAgentActor throws) and the tool answers with the existing error shape (a thrown Error whose
 * message is shown to the person), before any other service is called. The recorded audit input
 * is the mock's; the real producer is audit-publish.ts, which only wraps auditMessage.
 */

const mocks = vi.hoisted(() => ({
  audits: [] as { a: unknown; tenantId: string; input: Record<string, unknown> }[],
  remind: vi.fn(),
}));

vi.mock("../../audit-publish", () => ({
  recordAudit: async (a: unknown, tenantId: string, input: Record<string, unknown>) => {
    mocks.audits.push({ a, tenantId, input });
  },
}));
vi.mock("~encore/clients", () => ({ commerce: { remindInvoices: mocks.remind } }));

// Imported after the mocks are declared (vitest hoists vi.mock above the imports).
import { financeTools } from "./finance";
import { auditToolWrite } from "./write-audit";

const sara = authAs({
  tenantID: "ten_a",
  userID: "usr_sara",
  name: "Sara Haddad",
  grants: [grant("finance_manager", "academy")],
}) as AuthData & { tenantID: string; userID: string };

const impersonated = {
  ...sara,
  actingFor: {
    operatorUserID: "usr_op",
    operatorName: "Op",
    grantID: "sag_1",
    grantScope: "academy",
    sessionID: "ims_1",
    special: false,
    expiresAt: "2026-12-01T00:00:00.000Z",
  },
} as AuthData & { tenantID: string; userID: string };

const REFUSED = /Impersonation Session/;

const reminderTool = (a: typeof sara) => {
  const t = financeTools(a).find((x) => x.name === "send_payment_reminder");
  if (!t || t.kind !== "write") throw new Error("send_payment_reminder is a write tool");
  return t;
};

const confirmation = (subject: Record<string, unknown>) =>
  confirmedWrite("tok_sentinel-abc123-never-printed", {
    channel: "chat",
    tool: "send_payment_reminder",
    args: canonicalArgs({}),
    subject: canonicalArgs(subject),
    turnId: "turn_1",
    toolCallId: "call_1",
  });

const ctx = { handles: undefined as never, locale: "en" };

describe("a tool write is the assistant's", () => {
  it("the audit line reads kind agent, the tool, and the member as onBehalfOf", async () => {
    mocks.audits.length = 0;
    await auditToolWrite(sara, {
      tool: "send_payment_reminder",
      channel: "chat",
      key: "key-1",
      target: { type: "invoice", id: "inv_1" },
      counts: { invoices: 1 },
    });
    expect(mocks.audits).toHaveLength(1);
    const { a, input } = mocks.audits[0]!;
    expect(input.action).toBe("assistant.tool_executed");
    const actor = actorOf(a as AuthData);
    expect(actor).toMatchObject({
      kind: "agent",
      tool: "send_payment_reminder",
      userId: "usr_sara",
      onBehalfOf: { userId: "usr_sara" },
    });
    // The member's own AuthData stays unmarked: only the copy handed to the audit carries it.
    expect(sara.actor).toBeUndefined();
  });

  it("a tool write calls the other service with the actor on the member's AuthData", async () => {
    mocks.audits.length = 0;
    mocks.remind.mockReset().mockResolvedValue({ ok: ["inv_1"], failed: [] });
    const subject = reminderSubject(["inv_1"]);
    const out = await reminderTool(sara).run(confirmation(subject), subject, ctx);
    expect(out.model).toEqual({ reminded: 1, notReminded: 0 });
    expect(mocks.remind).toHaveBeenCalledTimes(1);
    const called = mocks.remind.mock.calls[0]![1] as { authData: AuthData };
    expect(called.authData.actor).toEqual({
      kind: "agent",
      tool: "send_payment_reminder",
      onBehalfOf: "usr_sara",
    });
    // The member's rights are untouched: same user, tenant and grants.
    expect(called.authData.userID).toBe("usr_sara");
    expect(called.authData.tenantID).toBe("ten_a");
    expect(called.authData.grants).toEqual(sara.grants);
    expect(mocks.audits).toHaveLength(1);
    expect(actorOf(mocks.audits[0]!.a as AuthData)).toMatchObject({
      kind: "agent",
      tool: "send_payment_reminder",
    });
  });

  it("the actor and the audit input hold no text a person wrote and no name but the member's", async () => {
    const input = mocks.audits[0]!.input;
    expect(JSON.stringify(input)).not.toMatch(/Haddad/);
    const actor = actorOf(mocks.audits[0]!.a as AuthData);
    expect(Object.keys(actor).sort()).toEqual(
      ["kind", "name", "onBehalfOf", "personId", "role", "tool", "userId"].sort(),
    );
  });
});

describe("an Impersonation Session refuses", () => {
  it("the audit refuses and writes nothing", async () => {
    mocks.audits.length = 0;
    await expect(
      auditToolWrite(impersonated, {
        tool: "send_payment_reminder",
        channel: "chat",
        key: "key-2",
        target: { type: "invoice", id: "inv_1" },
      }),
    ).rejects.toThrowError(REFUSED);
    expect(mocks.audits).toHaveLength(0);
  });

  it("the write tool throws the refusal as an Error before it calls the other service", async () => {
    mocks.remind.mockReset();
    const subject = reminderSubject(["inv_1"]);
    const run = reminderTool(impersonated).run(confirmation(subject), subject, ctx);
    await expect(run).rejects.toBeInstanceOf(Error);
    await expect(run).rejects.toThrowError(REFUSED);
    await expect(run).rejects.toMatchObject({ code: "permission_denied" });
    expect(mocks.remind).not.toHaveBeenCalled();
  });
});

describe("every write path goes through withAgentActor", () => {
  it("each write-capable tool and the audit helper name the tool they run as", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const src = (f: string) => readFileSync(join(__dirname, f), "utf8");
    const wrapped = (file: string, tool: string) =>
      expect(src(file)).toContain(`withAgentActor(a, "${tool}")`);
    wrapped("billing.ts", "book_session");
    wrapped("billing.ts", "cancel_booking");
    wrapped("athlete.ts", "goal_checkin");
    wrapped("coach.ts", "send_guardian_note");
    wrapped("finance.ts", "send_payment_reminder");
    expect(src("billing.ts")).toContain("withAgentActor(a, tool)");
    expect(src("write-audit.ts")).toContain("withAgentActor(a, o.tool)");
    // No write passes the member's plain AuthData to the other service.
    expect(src("finance.ts")).toMatch(/remindInvoices\([\s\S]*?authData: agent/);
    expect(src("coach.ts")).toMatch(/startThread\([\s\S]*?authData: agent/);
    expect(src("athlete.ts")).toMatch(/checkInGoal\([\s\S]*?authData: agent/);
    expect(src("billing.ts")).toMatch(/bookSession\([\s\S]*?authData: agent/);
    expect(src("billing.ts")).toMatch(/cancelSessionBooking\([\s\S]*?authData: agent/);
  });

  it("the MCP tools write only through runBooking and runCancel", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const mcp = readFileSync(join(__dirname, "..", "..", "mcp.ts"), "utf8");
    expect(mcp).toContain("runBooking(a, booking, quoted, yes)");
    expect(mcp).toContain("runCancel(a, bookingId, yes)");
    expect(mcp).not.toMatch(/scheduling\.(bookSession|cancelSessionBooking)/);
  });
});
