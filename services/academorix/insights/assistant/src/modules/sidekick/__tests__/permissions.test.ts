import { newPublicId } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ai, assistant, config } from "~encore/clients";

import { auditRecorded } from "../../../../../../../platform/audit/src/infra/topics";
import { buildTestWorld, type TestWorld } from "../../../../../../academy/people/src/__tests__/testing";
import type { AuthData } from "#lib/auth-data";
import { authAs, idem } from "#lib/testing";
import { profileOf } from "../../chat/functions/profile.function";
import { toolsFor } from "../../agent/functions";
import {
  aiPermissionsFor,
  assertCapabilityPermitted,
  NOT_PERMITTED,
} from "../actions/permissions.action";
import { agentSession } from "../../chat/services/chat-agent.service";
import type { ChatOutFrame } from "../../chat/functions/chat-dispatch.function";
import { handleMcp } from "../../connectors/actions/mcp.action";
import { fakeAi } from "../../../../../../../platform/ai/src/__tests__/fake-ai";

/*
 * AI permissions (plan ai-full-scope §14): `ai.permissions` off = every endpoint not_found and the
 * agent's tools exactly as today; on = the person narrows what the AI does (Read only / Ask before
 * acting / Custom), owners / admins set the academy's ceiling, and both are audited with ids and
 * counts only. The PUT is idempotent.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

let A: TestWorld;
let mona: AuthData & { tenantID: string; userID: string };

const flag = (value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId: A.tenantId,
      key: "ai.permissions",
      value,
      reason: "test",
    },
    { authData: operator },
  );

const setPerms = (
  who: AuthData,
  body: { preset: string; custom?: Record<string, boolean> },
  key = idem(),
) => assistant.setAiPermissions({ idempotencyKey: key, ...body }, { authData: who });

const toolNames = async (a: typeof mona) =>
  toolsFor(a, profileOf(a), true, { allowed: (await aiPermissionsFor(a))?.allowed ?? null }).map(
    (t) => t.name,
  );

beforeAll(async () => {
  A = await buildTestWorld("aiperms");
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: A.owner },
  );
  mona = A.guardianAuth(newPublicId("user"), "Mona") as typeof mona;
});

afterEach(() => vi.restoreAllMocks());

describe("AI permissions (flag-off path)", () => {
  it("ai.permissions off: every endpoint answers not_found", async () => {
    await expect(assistant.aiPermissions({ authData: mona })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(setPerms(mona, { preset: "read_only" })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(assistant.academyAiFeatures({ authData: A.owner })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      assistant.setAcademyAiFeatures(
        { idempotencyKey: idem(), features: { webSearch: false } },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("ai.permissions off: nothing is resolved and the tool list is identical to today", async () => {
    expect(await aiPermissionsFor(mona)).toBeNull();
    const today = toolsFor(mona, profileOf(mona), true).map((t) => t.name);
    expect(await toolNames(mona)).toEqual(today);
    await expect(assertCapabilityPermitted(mona, "family.billing")).resolves.toBeUndefined();
  });
});

describe("AI permissions (on)", () => {
  beforeAll(() => flag(true));

  it("the effective view: groups by role, counts, default Ask before acting, the never-list", async () => {
    const v = await assistant.aiPermissions({ authData: mona });
    expect(v.preset).toBe("ask_first");
    expect(v.groups.map((g) => g.id)).toContain("billing");
    expect(v.groups.map((g) => g.id)).not.toContain("studio");
    expect(v.allowed).toBe(v.total);
    expect(v.lockedByAcademy).toBe(0);
    expect(v.never).toEqual(["pay", "delete", "send_for_you", "change_permissions"]);
    const coach = await assistant.aiPermissions({ authData: A.coach });
    expect(coach.groups.map((g) => g.id)).toContain("studio");
    expect(coach.groups.map((g) => g.id)).not.toContain("billing");
  });

  it("Read only removes the write tools; a retried PUT replays once; the audit carries ids and counts", async () => {
    const spy = vi.spyOn(auditRecorded, "publish");
    const key = idem();
    const r = await setPerms(mona, { preset: "read_only" }, key);
    expect(r.preset).toBe("read_only");
    const again = await setPerms(mona, { preset: "read_only" }, key);
    expect(again).toEqual(r);
    const audits = spy.mock.calls
      .map((c) => c[0])
      .filter((m) => m.action === "assistant.permissions_changed");
    expect(audits).toHaveLength(1);
    const changes = Object.fromEntries(audits[0]!.changes.map((c) => [c.field, c.after]));
    expect(changes.preset).toBe("read_only");
    expect(typeof changes.allowed).toBe("number");
    expect(changes.off).toEqual(expect.arrayContaining(["billing.book"]));
    // Ids and counts only: no free text anywhere in the record.
    expect(JSON.stringify(audits[0]!.changes)).not.toMatch(/Mona/);
    const tools = await toolNames(mona);
    expect(tools).not.toContain("book_session");
    expect(tools).not.toContain("cancel_booking");
    expect(tools).toContain("billing_overview");
  });

  it("Custom switches narrow one area; an unknown permission or preset is refused", async () => {
    await expect(setPerms(mona, { preset: "act_freely" })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(setPerms(mona, { preset: "custom", custom: { pay: true } })).rejects.toMatchObject(
      { code: "invalid_argument" },
    );
    const r = await setPerms(mona, { preset: "custom", custom: { "billing.read": false } });
    const billing = r.groups.find((g) => g.id === "billing")!;
    expect(billing.permissions.find((p) => p.id === "billing.read")).toMatchObject({
      chosen: false,
      allowed: false,
    });
    await expect(assertCapabilityPermitted(mona, "family.billing")).rejects.toMatchObject({
      code: "permission_denied",
    });
    expect(await toolNames(mona)).not.toContain("billing_overview");
    // Back to the default for the next case.
    await setPerms(mona, { preset: "ask_first" });
    expect(await toolNames(mona)).toContain("book_session");
  });

  it("chat switched off (academy ceiling or the person's answers.ask): no chat turn reaches a model", async () => {
    const llm = fakeAi();
    const turn = async () => {
      const frames: ChatOutFrame[] = [];
      const s = agentSession(mona, async (f) => {
        frames.push(f);
      });
      await s.startTurn(
        { t: "ask", v: 2, question: "How is my child doing?", locale: "en" },
        new AbortController().signal,
      );
      return frames;
    };
    try {
      await assistant.setAcademyAiFeatures(
        { idempotencyKey: idem(), features: { chat: false } },
        { authData: A.owner },
      );
      await expect(assertCapabilityPermitted(mona, "assistant.chat")).rejects.toMatchObject({
        code: "permission_denied",
      });
      expect(await turn()).toEqual([
        expect.objectContaining({ t: "error", code: "permission_denied" }),
      ]);
      await assistant.setAcademyAiFeatures(
        { idempotencyKey: idem(), features: { chat: true } },
        { authData: A.owner },
      );
      await setPerms(mona, { preset: "custom", custom: { "answers.ask": false } });
      expect(await turn()).toEqual([
        expect.objectContaining({ t: "error", code: "permission_denied" }),
      ]);
      expect(llm.sent()).toEqual([]);
      expect(llm.stepCalls()).toEqual([]);
    } finally {
      llm.restore();
      await assistant.setAcademyAiFeatures(
        { idempotencyKey: idem(), features: { chat: true } },
        { authData: A.owner },
      );
      await setPerms(mona, { preset: "ask_first" });
    }
  });

  it("the academy's ceiling is for owners / admins only; switching an area off locks it for everyone", async () => {
    await expect(assistant.academyAiFeatures({ authData: A.coach })).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(
      assistant.setAcademyAiFeatures(
        { idempotencyKey: idem(), features: { familyBilling: false } },
        { authData: mona },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    const spy = vi.spyOn(auditRecorded, "publish");
    try {
      const r = await assistant.setAcademyAiFeatures(
        { idempotencyKey: idem(), features: { familyBilling: false } },
        { authData: A.owner },
      );
      expect(r.features).toMatchObject({ familyBilling: false, chat: true });
      const audit = spy.mock.calls
        .map((c) => c[0])
        .find((m) => m.action === "assistant.academy_features_changed");
      expect(audit?.changes).toEqual([
        { field: "familyBilling", before: true, after: false, class: "internal" },
      ]);
      const v = await assistant.aiPermissions({ authData: mona });
      expect(v.lockedByAcademy).toBe(2);
      expect(v.groups.find((g) => g.id === "billing")?.permissions[0]).toMatchObject({
        allowed: false,
        locked: "academy",
      });
      expect((await toolNames(mona)).filter((n) => /billing|book/.test(n))).toEqual([]);
      // The billing MCP connector obeys the same ceiling: nothing listed, a call refused.
      const list = (await handleMcp(mona, { jsonrpc: "2.0", id: 1, method: "tools/list" })) as {
        result: { tools: unknown[] };
      };
      expect(list.result.tools).toEqual([]);
      const called = (await handleMcp(mona, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "child_balances", arguments: {} },
      })) as { result: { isError?: boolean; content: { text: string }[] } };
      expect(called.result.isError).toBe(true);
      expect(called.result.content[0]!.text).toBe(NOT_PERMITTED);
      expect(
        (await assistant.academyAiFeatures({ authData: A.owner })).features.familyBilling,
      ).toBe(false);
    } finally {
      await assistant.setAcademyAiFeatures(
        { idempotencyKey: idem(), features: { familyBilling: true } },
        { authData: A.owner },
      );
    }
  });
});
