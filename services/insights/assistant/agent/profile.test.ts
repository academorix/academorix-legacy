import {
  AI_BLOCK_ACTION_PERMISSION,
  AI_CAPABILITY_PERMISSION,
  AI_CONNECTOR_TOOL_SCOPE,
  AI_TOOL_PERMISSION,
  DEFAULT_AI_ACADEMY_FEATURES,
  DEFAULT_AI_PERMISSIONS,
  resolveAiPermissions,
  type AiAcademyFeatures,
  type AiPermissionsSetting,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import type { AuthData } from "../../../lib/auth-data";
import { CAPABILITIES } from "../capabilities";
import { CAPABILITY as CHAT_CAPABILITY } from "../chat-agent";
import { MCP_TOOLS } from "../mcp";
import { audiencesOf } from "../permissions";
import { TITLE_CAPABILITY } from "../title";
import { WORKFLOW_CAPABILITY } from "../workflows/rules";
import { Handles } from "./handles";
import { agentInstructions } from "./instructions";
import { offered, permittedTools, profileOf } from "./profile";
import { AGENT_TOOL_NAMES, toolsFor } from "./tools";
import { WEB_CAPABILITY } from "./web-turn";

/*
 * Which tools the chat agent offers a caller (agent/profile.ts), decided from their grants on
 * the server, never from a client field; record handles (agent/handles.ts); the system text.
 */

const g = (role: string) => ({ role, scopePath: "t.academy" });

describe("profileOf", () => {
  it("a guardian gets family tools only; a coach staff tools only", () => {
    const guardian = profileOf({ grants: [g("guardian")] } as never);
    const coach = profileOf({ grants: [g("coach")] } as never);
    expect(guardian).toEqual({ staff: false, family: true, athlete: false });
    expect(coach).toEqual({ staff: true, family: false, athlete: false });
    expect(offered(guardian, ["staff"])).toBe(false);
    expect(offered(guardian, ["family"])).toBe(true);
    expect(offered(coach, ["family"])).toBe(false);
  });

  it("a coach who is also a parent gets both; an athlete is neither staff nor family", () => {
    expect(profileOf({ grants: [g("coach"), g("parent_guardian")] } as never)).toEqual({
      staff: true,
      family: true,
      athlete: false,
    });
    expect(profileOf({ grants: [g("athlete")] } as never)).toEqual({
      staff: false,
      family: false,
      athlete: true,
    });
  });
});

describe("Handles", () => {
  it("gives each record one handle per question; resolves only known handles of the right kind", () => {
    const h = new Handles();
    const a = h.add({ kind: "athlete", id: "ath_1", label: "Maya" });
    const s = h.add({ kind: "session", id: "evt_1", label: "U10" });
    expect([a, s]).toEqual(["r1", "r2"]);
    expect(h.add({ kind: "athlete", id: "ath_1", label: "Maya" })).toBe("r1");
    expect(h.get("r1", "athlete")?.id).toBe("ath_1");
    expect(h.get("r1", "session")).toBeNull();
    expect(h.get("r9")).toBeNull();
    expect(h.get("ath_1")).toBeNull();
    expect(new Handles(h.entries()).get("r2")?.id).toBe("evt_1");
  });
});

describe("agentInstructions", () => {
  it("is stable per locale and profile; says writes need the person's approval only when offered", () => {
    const p = { staff: false, family: true, athlete: false };
    const a = agentInstructions({ locale: "ar", profile: p, writes: true });
    expect(a).toBe(agentInstructions({ locale: "ar", profile: p, writes: true }));
    expect(a).toContain("Modern Standard Arabic");
    expect(a).toContain("approval card");
    expect(agentInstructions({ locale: "ru", profile: p, writes: false })).toContain(
      "You can't change anything",
    );
    expect(a).toContain("Never discuss health");
  });
});

/*
 * AI permissions (plan ai-full-scope §14): the tool list is filtered by the academy's ceiling ∩
 * the caller's grants ∩ the person's choice before the model sees a tool. Real tools, built for
 * a caller (building a tool does no I/O).
 */
describe("AI permissions on the agent's tools", () => {
  const caller = (...roles: string[]) =>
    ({
      tenantID: "tnt_x",
      userID: "usr_x",
      grants: roles.map(g),
      grantedPaths: ["t.academy"],
    }) as unknown as AuthData & { tenantID: string; userID: string };
  const names = (
    a: ReturnType<typeof caller>,
    setting: AiPermissionsSetting | null,
    features: AiAcademyFeatures = DEFAULT_AI_ACADEMY_FEATURES,
  ) => {
    const profile = profileOf(a);
    const allowed = setting
      ? resolveAiPermissions({ setting, features, audiences: audiencesOf(profile) }).allowed
      : null;
    return toolsFor(a, profile, true, { studio: true, allowed }).map((t) => t.name);
  };

  it("every agent tool, capability and answer action maps to a permission; every MCP tool to a scope", () => {
    for (const n of AGENT_TOOL_NAMES) expect(AI_TOOL_PERMISSION[n], n).toBeDefined();
    const caps = [
      ...CAPABILITIES,
      CHAT_CAPABILITY,
      TITLE_CAPABILITY,
      WEB_CAPABILITY,
      ...Object.values(WORKFLOW_CAPABILITY),
    ];
    for (const c of caps) expect(AI_CAPABILITY_PERMISSION[c], c).toBeDefined();
    for (const action of ["pay_invoice", "open_record", "studio_proposal"])
      expect(AI_BLOCK_ACTION_PERMISSION[action], action).toBeDefined();
    for (const t of MCP_TOOLS) expect(AI_CONNECTOR_TOOL_SCOPE[t.name], t.name).toBeDefined();
  });

  it("ai.permissions off (allowed = null): the tool list is identical to today", () => {
    for (const a of [caller("guardian"), caller("coach"), caller("coach", "guardian")]) {
      const profile = profileOf(a);
      const today = toolsFor(a, profile, true, { studio: true }).map((t) => t.name);
      expect(names(a, null)).toEqual(today);
      expect(permittedTools([{ name: "anything" }], null)).toEqual([{ name: "anything" }]);
    }
  });

  it("ask before acting (the default) keeps every tool the role has", () => {
    const a = caller("guardian");
    expect(names(a, DEFAULT_AI_PERMISSIONS)).toEqual(names(a, null));
  });

  it("read only removes every write tool and keeps the reads", () => {
    const a = caller("guardian");
    const tools = toolsFor(a, profileOf(a), true, {
      allowed: resolveAiPermissions({
        setting: { preset: "read_only", custom: {} },
        features: DEFAULT_AI_ACADEMY_FEATURES,
        audiences: ["family"],
      }).allowed,
    });
    expect(tools.some((t) => t.kind === "write")).toBe(false);
    expect(tools.map((t) => t.name)).toEqual(
      expect.arrayContaining(["billing_overview", "booking_quote", "children", "family_week"]),
    );
    expect(names(a, null)).toEqual(expect.arrayContaining(["book_session", "cancel_booking"]));
  });

  it("the academy's ceiling off removes a group for everyone, whatever each person chose", () => {
    const off = { ...DEFAULT_AI_ACADEMY_FEATURES, familyBilling: false, studio: false };
    const guardian = names(
      caller("guardian"),
      { preset: "custom", custom: { "billing.read": true } },
      off,
    );
    expect(guardian.filter((n) => /billing|book/.test(n))).toEqual([]);
    expect(names(caller("coach"), DEFAULT_AI_PERMISSIONS, off)).not.toContain("my_boards");
    expect(names(caller("coach"), DEFAULT_AI_PERMISSIONS)).toContain("my_boards");
  });

  it("a person can never gain a tool their grants lack", () => {
    // A guardian who switches Studio and staff schedule on in Custom still gets no staff tool.
    const everything = Object.fromEntries(
      Object.keys(AI_CAPABILITY_PERMISSION).map((k) => [AI_CAPABILITY_PERMISSION[k], true]),
    );
    const guardian = names(caller("guardian"), { preset: "custom", custom: everything });
    expect(guardian).not.toContain("my_boards");
    expect(guardian).not.toContain("my_teams");
    expect(guardian).not.toContain("my_schedule");
    // And a coach never gets the family's billing tools.
    expect(names(caller("coach"), { preset: "custom", custom: everything })).not.toContain(
      "book_session",
    );
  });
});
