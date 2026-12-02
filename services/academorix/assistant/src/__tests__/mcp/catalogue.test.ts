import {
  AI_CONNECTOR_AREA_SCOPES,
  AI_CONNECTOR_SCOPES,
  AI_TOOL_PERMISSION,
  connectorScopeDef,
  type AiConnectorAreaScope,
  type AiPermissionId,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { NO_PROFILE, type AgentProfile } from "../../modules/chat/functions/profile.function";
import { AGENT_TOOL_NAMES } from "../../modules/agent/functions/names.function";
import {
  academyAllows,
  agentToolEligible,
  DEFAULT_ACADEMY_TOOL_POLICY,
  listing,
  MCP_AGENT_TOOL_SCOPE,
  MCP_NEVER_TOOLS,
  parseAcademyToolPolicy,
  toolRefusal,
  uniqueTools,
  validateAcademyToolPolicy,
  visibleTools,
  type McpToolDef,
  type VisibilityFacts,
} from "../../modules/ai_consent/functions/mcp/catalogue";

/*
 * ACA-2725 done-when: tools/list is filtered per caller by the grant's scopes, iam (the person's
 * grants), AI permissions and the academy's tool opt-in; plus the safety-line denylist.
 */

const tool = (o: Partial<McpToolDef> & { name: string }): McpToolDef => ({
  title: o.name,
  description: "",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, openWorldHint: false },
  kind: "read",
  scope: "billing.read",
  permission: "billing.read",
  audiences: ["family"],
  optIn: false,
  ...o,
});

const guardian: AgentProfile = { ...NO_PROFILE, family: true };
const coach: AgentProfile = { ...NO_PROFILE, staff: true, coach: true };

const facts = (o: Partial<VisibilityFacts> = {}): VisibilityFacts => ({
  scopes: ["billing.read"],
  profile: guardian,
  allowed: null,
  policy: DEFAULT_ACADEMY_TOOL_POLICY,
  ...o,
});

describe("the four layers", () => {
  const balances = tool({ name: "child_balances" });

  it("lists a tool when every layer allows it", () => {
    expect(toolRefusal(balances, facts())).toBeNull();
    expect(visibleTools([balances], facts()).map((t) => t.name)).toEqual(["child_balances"]);
  });

  it("scope: the grant must hold the tool's scope", () => {
    expect(toolRefusal(balances, facts({ scopes: [] }))).toBe("scope_missing");
    expect(toolRefusal(balances, facts({ scopes: ["bookings.with_confirmation"] }))).toBe(
      "scope_missing",
    );
  });

  it("iam: the person's own grants must give one of the tool's audiences", () => {
    expect(toolRefusal(balances, facts({ profile: coach }))).toBe("not_offered");
    expect(toolRefusal(balances, facts({ profile: NO_PROFILE }))).toBe("not_offered");
  });

  it("AI permissions: null (flag off) changes nothing; a set must hold the permission", () => {
    const none: ReadonlySet<AiPermissionId> = new Set();
    expect(toolRefusal(balances, facts({ allowed: none }))).toBe("not_permitted");
    expect(toolRefusal(balances, facts({ allowed: new Set(["billing.read"]) }))).toBeNull();
  });

  it("academy: a hand-written tool unless switched off, a generated one only once switched on", () => {
    expect(toolRefusal(balances, facts({ policy: { on: [], off: ["child_balances"] } }))).toBe(
      "academy_off",
    );
    const generated = tool({ name: "attendance_report", optIn: true });
    expect(toolRefusal(generated, facts())).toBe("academy_off");
    expect(
      toolRefusal(generated, facts({ policy: { on: ["attendance_report"], off: [] } })),
    ).toBeNull();
  });

  it("an academy policy that couldn't be read lists nothing", () => {
    expect(academyAllows(balances, null)).toBe(false);
    expect(toolRefusal(balances, facts({ policy: null }))).toBe("academy_off");
  });

  it("each layer only narrows: refusing one never brings another back", () => {
    const all = [balances, tool({ name: "book_session", scope: "bookings.with_confirmation" })];
    const wide = visibleTools(all, facts({ scopes: [...AI_CONNECTOR_SCOPES] }));
    const narrow = visibleTools(
      all,
      facts({ scopes: [...AI_CONNECTOR_SCOPES], allowed: new Set(["billing.read"]) }),
    );
    expect(wide.length).toBe(2);
    expect(narrow.every((t) => wide.includes(t))).toBe(true);
  });

  it("a listing carries none of the layers' facts", () => {
    expect(Object.keys(listing(balances)).sort()).toEqual([
      "annotations",
      "description",
      "inputSchema",
      "name",
      "title",
    ]);
  });

  it("one definition per name, hand-written first", () => {
    const hand = tool({ name: "booking_quote", description: "hand" });
    const chat = tool({ name: "booking_quote", description: "chat" });
    expect(uniqueTools([hand, chat]).map((t) => t.description)).toEqual(["hand"]);
  });
});

describe("the safety-line denylist (ADR 0054 decision 4)", () => {
  it("never makes a message send or an in-app-only tool an outside tool", () => {
    for (const name of MCP_NEVER_TOOLS) expect(agentToolEligible(name), name).toBe(false);
    expect(MCP_NEVER_TOOLS).toContain("send_guardian_note");
    for (const name of MCP_NEVER_TOOLS)
      expect(Object.hasOwn(MCP_AGENT_TOOL_SCOPE, name), name).toBe(false);
  });

  it("a chat tool without a connector scope is never an outside tool", () => {
    expect(agentToolEligible("compose_guide")).toBe(false);
    expect(agentToolEligible("nothing_like_this")).toBe(false);
  });

  it("every scoped chat tool exists, has an AI permission and is never a send or a payment", () => {
    const names: readonly string[] = AGENT_TOOL_NAMES;
    for (const [name, scope] of Object.entries(MCP_AGENT_TOOL_SCOPE)) {
      expect(names, name).toContain(name);
      expect(Object.hasOwn(AI_TOOL_PERMISSION, name), name).toBe(true);
      expect(AI_TOOL_PERMISSION[name], name).not.toBe("messages.send");
      expect(scope, name).not.toMatch(/pay|export|delete|message/);
    }
  });

  it("no connector scope is about paying, exporting or deleting", () => {
    for (const s of [...AI_CONNECTOR_SCOPES, ...Object.values(MCP_AGENT_TOOL_SCOPE)])
      expect(s).not.toMatch(/pay|export|delete/);
  });
});

/*
 * ACA-3133: a scope may only reach a tool whose AI permission it covers. `family_week` reads the
 * family's sessions (`schedule.read`), so a grant holding `family.read` alone (billing.read +
 * athletes.read) must never list or call it.
 */
describe("a connector scope reaches only the tools its AI permissions cover (ACA-3133)", () => {
  const isAreaScope = (s: string): s is AiConnectorAreaScope =>
    (AI_CONNECTOR_AREA_SCOPES as readonly string[]).includes(s);

  it("every scoped chat tool's AI permission is one its connector scope covers", () => {
    for (const [name, scope] of Object.entries(MCP_AGENT_TOOL_SCOPE)) {
      expect(isAreaScope(scope), `${name} → ${scope}`).toBe(true);
      if (!isAreaScope(scope)) continue;
      const covers = connectorScopeDef(scope)?.aiPermissions ?? [];
      expect(covers, `${name} → ${scope}`).toContain(AI_TOOL_PERMISSION[name]);
    }
  });

  it("family_week needs schedule.read, never family.read", () => {
    expect(AI_TOOL_PERMISSION.family_week).toBe("schedule.read");
    expect(MCP_AGENT_TOOL_SCOPE.family_week).toBe("schedule.read");
    expect(connectorScopeDef("family.read")?.aiPermissions).not.toContain("schedule.read");
  });

  const familyWeek = tool({
    name: "family_week",
    scope: MCP_AGENT_TOOL_SCOPE.family_week ?? "",
    permission: "schedule.read",
    audiences: ["family"],
  });

  it("a family.read-only grant is refused family_week (scope_missing: no call, no data)", () => {
    const only = facts({ scopes: ["family.read"] });
    expect(toolRefusal(familyWeek, only)).toBe("scope_missing");
    expect(visibleTools([familyWeek], only)).toEqual([]);
    // The v1 scope that counts as family.read doesn't reach it either.
    expect(toolRefusal(familyWeek, facts({ scopes: ["billing.read"] }))).toBe("scope_missing");
  });

  it("a grant holding schedule.read reaches family_week (AI permission allowing it)", () => {
    const withSchedule = facts({ scopes: ["family.read", "schedule.read"] });
    expect(toolRefusal(familyWeek, withSchedule)).toBeNull();
    expect(
      toolRefusal(familyWeek, {
        ...withSchedule,
        allowed: new Set<AiPermissionId>(["schedule.read"]),
      }),
    ).toBeNull();
    expect(
      toolRefusal(familyWeek, {
        ...withSchedule,
        allowed: new Set<AiPermissionId>(["billing.read"]),
      }),
    ).toBe("not_permitted");
  });

  it("my_goals is not an outside tool: no scope maps it, so no grant lists or calls it", () => {
    // CTO ruling 2 Dec (ACA-3133): the tool stays in-app only for this release. It is on the
    // never list and has no connector scope, so it is never adapted (agent-tools.ts needs both).
    expect(AI_TOOL_PERMISSION.my_goals).toBe("athletes.drafts");
    expect(Object.hasOwn(MCP_AGENT_TOOL_SCOPE, "my_goals")).toBe(false);
    expect(MCP_NEVER_TOOLS).toContain("my_goals");
    expect(agentToolEligible("my_goals")).toBe(false);
    expect(Object.keys(MCP_AGENT_TOOL_SCOPE)).not.toContain("my_goals");
  });

  it("family.read still reaches the family tools it covers (children, billing_overview)", () => {
    expect(MCP_AGENT_TOOL_SCOPE.children).toBe("family.read");
    expect(MCP_AGENT_TOOL_SCOPE.billing_overview).toBe("family.read");
  });
});

describe("the academy's tool switch (ai.academy.tools)", () => {
  it("accepts on / off lists of tool names", () => {
    expect(validateAcademyToolPolicy({ on: [], off: [] })).toBeNull();
    expect(
      validateAcademyToolPolicy({ on: ["attendance_report"], off: ["book_session"] }),
    ).toBeNull();
    expect(validateAcademyToolPolicy({})).toBeNull();
  });

  it("refuses other shapes, unknown keys, bad names, repeats and a tool both on and off", () => {
    for (const v of [
      null,
      [],
      "x",
      { on: "x" },
      { on: ["Bad Name"] },
      { on: ["a_b", "a_b"] },
      { on: ["a_b"], off: ["a_b"] },
      { on: [], tenantId: "ten_x" },
      { on: Array.from({ length: 301 }, (_, i) => `t_${i}`) },
    ])
      expect(validateAcademyToolPolicy(v), JSON.stringify(v)).not.toBeNull();
  });

  it("reads anything malformed as the default", () => {
    expect(parseAcademyToolPolicy(undefined)).toEqual(DEFAULT_ACADEMY_TOOL_POLICY);
    expect(parseAcademyToolPolicy({ on: [1] })).toEqual(DEFAULT_ACADEMY_TOOL_POLICY);
    expect(parseAcademyToolPolicy({ off: ["book_session"] })).toEqual({
      on: [],
      off: ["book_session"],
    });
  });
});
