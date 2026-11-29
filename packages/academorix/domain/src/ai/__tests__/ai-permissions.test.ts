import { describe, expect, it } from "vitest";

import {
  AI_BLOCK_ACTION_PERMISSION,
  AI_CAPABILITY_PERMISSION,
  AI_CONNECTOR_SCOPES,
  AI_CONNECTOR_TOOL_SCOPE,
  AI_NEVER,
  AI_PERMISSION_GROUPS,
  AI_PERMISSION_IDS,
  AI_PERMISSIONS,
  AI_TOOL_PERMISSION,
  AI_UI_ACTIONS,
  aiAllows,
  cleanConnectorClientName,
  DEFAULT_AI_ACADEMY_FEATURES,
  DEFAULT_AI_PERMISSIONS,
  isAiPermissionId,
  parseAiAcademyFeatures,
  parseAiPermissions,
  presetAllows,
  resolveAiPermissions,
  validateAiAcademyFeatures,
  validateAiPermissions,
  validateConnectorScopes,
} from "../ai-permissions";

/*
 * AI permissions (plan ai-full-scope §14): every tool, capability, answer action and UI action
 * maps to a permission; the presets resolve; the never-list has no toggle; the three layers only
 * narrow; connector scopes never include paying.
 */

describe("the permission catalogue", () => {
  it("ids are unique and every permission belongs to a listed group", () => {
    expect(new Set(AI_PERMISSION_IDS).size).toBe(AI_PERMISSION_IDS.length);
    for (const p of AI_PERMISSIONS) expect(AI_PERMISSION_GROUPS).toContain(p.group);
    for (const g of AI_PERMISSION_GROUPS)
      expect(AI_PERMISSIONS.some((p) => p.group === g)).toBe(true);
  });

  it("every tool, capability and answer action maps to a known permission", () => {
    for (const map of [AI_TOOL_PERMISSION, AI_CAPABILITY_PERMISSION, AI_BLOCK_ACTION_PERMISSION])
      for (const [name, id] of Object.entries(map))
        expect({ name, known: isAiPermissionId(id) }).toEqual({ name, known: true });
  });

  it("every UI action maps to a permission or to the never-list, never both", () => {
    expect(new Set(AI_UI_ACTIONS.map((a) => a.id)).size).toBe(AI_UI_ACTIONS.length);
    for (const a of AI_UI_ACTIONS.filter((x) => x.tier === "never")) {
      expect(a.permission).toBeNull();
      expect(AI_NEVER).toContain(a.never);
    }
    for (const a of AI_UI_ACTIONS.filter((x) => x.tier !== "never")) {
      expect(a.never).toBeNull();
      expect(isAiPermissionId(a.permission)).toBe(true);
    }
  });

  it("the never-list has no toggle: no permission id, no preset and no custom switch turns it on", () => {
    for (const n of AI_NEVER) expect(isAiPermissionId(n)).toBe(false);
    expect(validateAiPermissions({ preset: "custom", custom: { pay: true } })).toMatch(/unknown/);
    // Nothing that pays, deletes or changes permissions is an act the AI can be granted.
    for (const p of AI_PERMISSIONS) expect(p.id).not.toMatch(/pay|delete|permission/);
  });

  it("messages are drafts only and booking is the only family act", () => {
    expect(AI_PERMISSIONS.find((p) => p.id === "messages.drafts")?.kind).toBe("draft");
    expect(
      AI_PERMISSIONS.filter((p) => p.kind === "act" && p.audiences.includes("family")).map(
        (p) => p.id,
      ),
    ).toEqual(["billing.book", "app.navigate", "app.appearance", "app.ask_first"]);
  });

  it("phase 4 acts are for their persona only and read only removes them", () => {
    const of = (id: string) => AI_PERMISSIONS.find((p) => p.id === id)!;
    expect(of("messages.send")).toMatchObject({ kind: "act", audiences: ["staff"] });
    expect(of("finance.remind")).toMatchObject({ kind: "act", audiences: ["staff"] });
    expect(of("goals.checkin")).toMatchObject({ kind: "act", audiences: ["athlete"] });
    for (const id of ["messages.send", "finance.remind", "goals.checkin"] as const)
      expect(presetAllows({ preset: "read_only", custom: {} }, id)).toBe(false);
    expect(AI_TOOL_PERMISSION.send_guardian_note).toBe("messages.send");
    expect(AI_TOOL_PERMISSION.send_payment_reminder).toBe("finance.remind");
    expect(AI_TOOL_PERMISSION.goal_checkin).toBe("goals.checkin");
  });
});

describe("presets", () => {
  it("ask before acting (the default) allows everything; read only removes every act", () => {
    expect(DEFAULT_AI_PERMISSIONS.preset).toBe("ask_first");
    for (const p of AI_PERMISSIONS) {
      expect(presetAllows(DEFAULT_AI_PERMISSIONS, p.id)).toBe(true);
      expect(presetAllows({ preset: "read_only", custom: {} }, p.id)).toBe(p.kind !== "act");
    }
  });

  it("custom follows the person's switches and keeps the rest as ask before acting", () => {
    const s = { preset: "custom" as const, custom: { "web.search": false } };
    expect(presetAllows(s, "web.search")).toBe(false);
    expect(presetAllows(s, "billing.book")).toBe(true);
    // A custom map is ignored under another preset.
    expect(
      presetAllows({ preset: "ask_first", custom: { "web.search": false } }, "web.search"),
    ).toBe(true);
  });

  it("validates and parses the stored setting; an invalid one falls back to the default", () => {
    expect(validateAiPermissions(DEFAULT_AI_PERMISSIONS)).toBeNull();
    expect(validateAiPermissions({ preset: "act_freely", custom: {} })).toMatch(/preset/);
    expect(validateAiPermissions({ preset: "custom", custom: { "web.search": "no" } })).toMatch(
      /true or false/,
    );
    expect(validateAiPermissions({ preset: "custom", custom: {}, extra: 1 })).toMatch(/only/);
    expect(parseAiPermissions("nonsense")).toEqual(DEFAULT_AI_PERMISSIONS);
    expect(parseAiPermissions({ preset: "read_only", custom: {} }).preset).toBe("read_only");
  });
});

describe("the three layers", () => {
  const all = DEFAULT_AI_ACADEMY_FEATURES;

  it("the defaults allow exactly what the role sees", () => {
    const r = resolveAiPermissions({
      setting: DEFAULT_AI_PERMISSIONS,
      features: all,
      audiences: ["family"],
    });
    const family = AI_PERMISSIONS.filter((p) => p.audiences.includes("family")).map((p) => p.id);
    expect([...r.allowed].sort()).toEqual([...family].sort());
    expect(r.lockedByAcademy).toBe(0);
    expect(r.groups.map((g) => g.id)).not.toContain("studio");
    expect(r.groups.find((g) => g.id === "billing")).toMatchObject({ allowed: 2, total: 2 });
  });

  it("an academy switch off locks the area for everyone, whatever the person chose", () => {
    const r = resolveAiPermissions({
      setting: { preset: "custom", custom: { "billing.read": true } },
      features: { ...all, familyBilling: false },
      audiences: ["family"],
    });
    expect(r.allowed.has("billing.read")).toBe(false);
    expect(r.allowed.has("billing.book")).toBe(false);
    expect(r.lockedByAcademy).toBe(2);
    expect(r.groups.find((g) => g.id === "billing")?.permissions[0]).toMatchObject({
      chosen: true,
      allowed: false,
      locked: "academy",
    });
  });

  it("a person can never gain what their role lacks (a guardian's custom Studio switch is ignored)", () => {
    const r = resolveAiPermissions({
      setting: { preset: "custom", custom: { "studio.drafts": true, "setup.drafts": true } },
      features: all,
      audiences: ["family"],
    });
    expect(r.allowed.has("studio.drafts")).toBe(false);
    expect(r.allowed.has("setup.drafts")).toBe(false);
  });

  it("aiAllows: a mapped name follows the set; an unmapped one is never allowed", () => {
    const r = resolveAiPermissions({
      setting: { preset: "read_only", custom: {} },
      features: all,
      audiences: ["family"],
    });
    expect(aiAllows(r.allowed, AI_TOOL_PERMISSION, "billing_overview")).toBe(true);
    expect(aiAllows(r.allowed, AI_TOOL_PERMISSION, "book_session")).toBe(false);
    expect(aiAllows(r.allowed, AI_TOOL_PERMISSION, "pay_invoice_now")).toBe(false);
  });

  it("the ceiling setting validates; a missing switch stays on", () => {
    expect(validateAiAcademyFeatures({ webSearch: false })).toBeNull();
    expect(validateAiAcademyFeatures({ payments: true })).toMatch(/unknown/);
    expect(validateAiAcademyFeatures({ chat: "yes" })).toMatch(/true or false/);
    expect(parseAiAcademyFeatures({ webSearch: false })).toEqual({ ...all, webSearch: false });
    expect(parseAiAcademyFeatures(null)).toEqual(all);
  });
});

describe("outside assistant scopes", () => {
  it("paying is never a scope; scopes are known and listed once", () => {
    expect(AI_CONNECTOR_SCOPES.some((s) => /pay/.test(s))).toBe(false);
    expect(validateConnectorScopes(["billing.read"])).toBeNull();
    expect(validateConnectorScopes(["billing.read", "billing.pay"])).toBe(
      "Paying is never a scope",
    );
    expect(validateConnectorScopes(["payments"])).toBe("Paying is never a scope");
    expect(validateConnectorScopes([])).toMatch(/Choose/);
    expect(validateConnectorScopes(["billing.read", "billing.read"])).toMatch(/twice/);
    expect(validateConnectorScopes(["studio.write"])).toBe("Unknown scope");
  });

  it("every billing MCP tool needs a scope", () => {
    expect(Object.keys(AI_CONNECTOR_TOOL_SCOPE).sort()).toEqual([
      "book_session",
      "booking_quote",
      "cancel_booking",
      "child_balances",
      "explain_charges",
    ]);
    for (const s of Object.values(AI_CONNECTOR_TOOL_SCOPE))
      expect(AI_CONNECTOR_SCOPES).toContain(s);
  });

  it("client names are one clean line of at most 60 characters", () => {
    expect(cleanConnectorClientName("  My\n<b>Assistant</b> ", "x")).toBe("My b Assistant /b");
    expect(cleanConnectorClientName("", "claude")).toBe("claude");
    expect(cleanConnectorClientName("a".repeat(80), "x")).toHaveLength(60);
  });
});
