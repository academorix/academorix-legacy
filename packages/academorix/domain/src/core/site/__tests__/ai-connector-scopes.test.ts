import { describe, expect, it } from "vitest";

import {
  AI_CONNECTOR_AREA_SCOPES,
  AI_CONNECTOR_LEGACY_AREA,
  AI_CONNECTOR_LEGACY_SCOPES,
  AI_CONNECTOR_NEVER_WORDS,
  AI_CONNECTOR_SCOPE_DEFS,
  AI_CONNECTOR_SCOPES,
  AI_CONNECTOR_STAFF_PERMISSIONS,
  AI_CONNECTOR_TOOL_SCOPE,
  areaScopeOf,
  cleanConnectorClientName,
  connectorGrantKind,
  connectorNow,
  connectorScopeNever,
  connectorScopesInEffect,
  grantScopesInEffect,
  isAiConnectorAreaScope,
  isAiConnectorCatalogue,
  NEVER_A_SCOPE,
  offeredAreaScopes,
  storedGrantInEffect,
  validateConnectorScopes,
  type AiConnectorLayers,
  type AiConnectorSide,
  type AiConnectorStaffPermission,
} from "../ai-connector-scopes";
import {
  AI_PERMISSIONS,
  DEFAULT_AI_ACADEMY_FEATURES,
  DEFAULT_AI_PERMISSIONS,
  isAiPermissionId,
  presetAllows,
  resolveAiPermissions,
  type AiAudience,
  type AiPermissionId,
} from "../../ai/ai-permissions";

/*
 * Connector grants v2 (ACA-2716): the area scopes, the never-words, the v1 scopes that migrate
 * unchanged, and the four layers of effective access, each of which only ever narrows.
 */

const NONE = {
  staff: false,
  family: false,
  athlete: false,
  coach: false,
  owner: false,
  finance: false,
};

/** Everything a profile's audiences allow under the default setting and the full ceiling. */
function allowedFor(audiences: AiAudience[]): ReadonlySet<AiPermissionId> {
  return resolveAiPermissions({
    setting: DEFAULT_AI_PERMISSIONS,
    features: DEFAULT_AI_ACADEMY_FEATURES,
    audiences,
  }).allowed;
}

function layers(over: Partial<AiConnectorLayers> = {}): AiConnectorLayers {
  return {
    switches: { ai: true, family: true, staff: true },
    profile: { ...NONE },
    excluded: false,
    staffPermission: () => true,
    aiAllowed: allowedFor(["staff", "family", "athlete"]),
    ...over,
  };
}

const guardian = { ...NONE, family: true };
const coach = { ...NONE, staff: true, coach: true };
const owner = { ...NONE, staff: true, owner: true };
const finance = { ...NONE, staff: true, finance: true };
const athlete = { ...NONE, athlete: true };

interface Stored {
  scopes: string[];
  kind: AiConnectorSide;
}

const scopes = (l: AiConnectorLayers) => offeredAreaScopes(connectorScopesInEffect(l));

describe("the area scopes", () => {
  it("are exactly the ten of the plan, each defined once, in the consent screen's order", () => {
    expect(AI_CONNECTOR_AREA_SCOPES).toEqual([
      "family.read",
      "family.book",
      "schedule.read",
      "attendance.write",
      "people.read",
      "finance.read",
      "finance.remind",
      "reports.read",
      "drafts.write",
      "help.read",
    ]);
    expect(AI_CONNECTOR_SCOPE_DEFS.map((d) => d.scope)).toEqual(AI_CONNECTOR_AREA_SCOPES);
  });

  it("every scope rests on known AI permissions and a known staff permission", () => {
    for (const d of AI_CONNECTOR_SCOPE_DEFS) {
      expect(d.aiPermissions.length, d.scope).toBeGreaterThan(0);
      for (const p of d.aiPermissions) expect(isAiPermissionId(p), `${d.scope} ${p}`).toBe(true);
      const known: readonly (AiConnectorStaffPermission | null)[] = [
        ...AI_CONNECTOR_STAFF_PERMISSIONS,
        null,
      ];
      expect(known, d.scope).toContain(d.staffPermission);
      const staffOnly = d.staffRoles !== null || d.staffPermission !== null;
      expect(!staffOnly || d.audiences.includes("staff"), d.scope).toBe(true);
    }
  });

  it("a write scope rests only on drafts and acts: Read only can never leave one in force", () => {
    for (const d of AI_CONNECTOR_SCOPE_DEFS.filter((x) => x.kind === "write"))
      for (const p of d.aiPermissions)
        expect(AI_PERMISSIONS.find((x) => x.id === p)?.kind, `${d.scope} ${p}`).not.toBe("read");
    const acts = AI_CONNECTOR_SCOPE_DEFS.filter((d) =>
      d.aiPermissions.every((p) => AI_PERMISSIONS.find((x) => x.id === p)?.kind === "act"),
    ).map((d) => d.scope);
    expect(acts).toEqual(["family.book", "attendance.write", "finance.remind"]);
    for (const s of acts) {
      const d = AI_CONNECTOR_SCOPE_DEFS.find((x) => x.scope === s);
      for (const p of d?.aiPermissions ?? [])
        expect(presetAllows({ preset: "read_only", custom: {} }, p)).toBe(false);
    }
  });

  it("attendance.mark is a staff act behind the approval card", () => {
    expect(AI_PERMISSIONS.find((p) => p.id === "attendance.mark")).toMatchObject({
      kind: "act",
      audiences: ["staff"],
      group: "schedule",
    });
  });
});

describe("safety lines: what is never a scope", () => {
  it("no scope carries a never-word", () => {
    for (const s of AI_CONNECTOR_SCOPES) expect(connectorScopeNever(s), s).toBe(false);
  });

  it("paying, refunds, permissions, exports, mass messages and deletes are refused", () => {
    expect(validateConnectorScopes(["family.read", "billing.pay"], "area")).toBe(
      "Paying is never a scope",
    );
    for (const s of [
      "finance.refund",
      "people.permissions",
      "reports.export",
      "messages.mass",
      "messages.broadcast",
      "people.delete",
      "medical.read",
      "safeguarding.read",
      "pickup.read",
      "documents.read",
      "bank.read",
      "roles.write",
      "grants.write",
    ])
      expect(validateConnectorScopes([s], "area"), s).toBe(NEVER_A_SCOPE);
    // Payroll carries "pay": refused with the paying sentence.
    expect(validateConnectorScopes(["payroll.read"], "area")).toBe("Paying is never a scope");
  });

  it("the never-words cover the plan's list", () => {
    for (const w of ["pay", "refund", "permission", "export", "mass", "delete"])
      expect(AI_CONNECTOR_NEVER_WORDS).toContain(w);
  });
});

describe("validating a request", () => {
  it("the v1 catalogue keeps today's rules", () => {
    expect(validateConnectorScopes(["billing.read"])).toBeNull();
    expect(validateConnectorScopes(["billing.read", "billing.pay"])).toBe(
      "Paying is never a scope",
    );
    expect(validateConnectorScopes(["payments"])).toBe("Paying is never a scope");
    expect(validateConnectorScopes([])).toMatch(/Choose/);
    expect(validateConnectorScopes(["billing.read", "billing.read"])).toMatch(/twice/);
    expect(validateConnectorScopes(["studio.write"])).toBe("Unknown scope");
    // An area scope is not a v1 scope.
    expect(validateConnectorScopes(["family.read"])).toBe("Unknown scope");
  });

  it("the area catalogue takes area scopes only", () => {
    expect(validateConnectorScopes(["family.read", "help.read"], "area")).toBeNull();
    expect(validateConnectorScopes(["billing.read"], "area")).toBe("Unknown scope");
    expect(validateConnectorScopes(["help.read", "help.read"], "area")).toMatch(/twice/);
    expect(validateConnectorScopes("help.read", "area")).toMatch(/Choose/);
    expect(isAiConnectorCatalogue("area")).toBe(true);
    expect(isAiConnectorCatalogue("everything")).toBe(false);
  });
});

describe("existing guardian grants migrate unchanged", () => {
  it("the v1 scopes stay valid and count as family.read / family.book", () => {
    expect(AI_CONNECTOR_LEGACY_SCOPES).toEqual(["billing.read", "bookings.with_confirmation"]);
    for (const s of AI_CONNECTOR_LEGACY_SCOPES) expect(AI_CONNECTOR_SCOPES).toContain(s);
    expect(AI_CONNECTOR_LEGACY_AREA).toEqual({
      "billing.read": "family.read",
      "bookings.with_confirmation": "family.book",
    });
    expect(areaScopeOf("billing.read")).toBe("family.read");
    expect(areaScopeOf("people.read")).toBe("people.read");
    expect(areaScopeOf("billing.pay")).toBeNull();
    expect(isAiConnectorAreaScope("billing.read")).toBe(false);
  });

  it("a v1 grant keeps exactly its billing tools for a guardian", () => {
    const inEffect = connectorScopesInEffect(layers({ profile: guardian }));
    expect(grantScopesInEffect(["billing.read"], inEffect)).toEqual(["family.read"]);
    expect(grantScopesInEffect(["billing.read", "bookings.with_confirmation"], inEffect)).toEqual([
      "family.read",
      "family.book",
    ]);
  });

  it("every billing MCP tool needs a family scope", () => {
    expect(Object.keys(AI_CONNECTOR_TOOL_SCOPE).sort()).toEqual([
      "book_session",
      "booking_quote",
      "cancel_booking",
      "child_balances",
      "explain_charges",
    ]);
    for (const s of Object.values(AI_CONNECTOR_TOOL_SCOPE))
      expect(["family.read", "family.book"]).toContain(s);
  });
});

describe("the four layers", () => {
  it("roles: each persona is offered only its own areas", () => {
    expect(scopes(layers({ profile: guardian }))).toEqual([
      "family.read",
      "family.book",
      "schedule.read",
      "help.read",
    ]);
    expect(scopes(layers({ profile: athlete }))).toEqual(["schedule.read", "help.read"]);
    expect(scopes(layers({ profile: coach }))).toEqual([
      "schedule.read",
      "attendance.write",
      "people.read",
      "drafts.write",
      "help.read",
    ]);
    expect(scopes(layers({ profile: finance }))).toEqual([
      "schedule.read",
      "people.read",
      "finance.read",
      "finance.remind",
      "drafts.write",
      "help.read",
    ]);
    expect(scopes(layers({ profile: owner }))).toEqual([
      "schedule.read",
      "attendance.write",
      "people.read",
      "finance.read",
      "finance.remind",
      "reports.read",
      "drafts.write",
      "help.read",
    ]);
    expect(scopes(layers({ profile: NONE }))).toEqual([]);
  });

  it("grants: a staff scope needs the iam permission held as staff", () => {
    const held = (keep: AiConnectorStaffPermission[]) => (p: AiConnectorStaffPermission) =>
      keep.includes(p);
    const without = scopes(layers({ profile: owner, staffPermission: held([]) }));
    expect(without).not.toContain("attendance.write");
    expect(without).not.toContain("people.read");
    expect(without).not.toContain("reports.read");
    expect(scopes(layers({ profile: owner, staffPermission: held(["reports.view"]) }))).toContain(
      "reports.read",
    );
    // A family scope never asks iam.
    expect(scopes(layers({ profile: guardian, staffPermission: held([]) }))).toContain(
      "family.read",
    );
  });

  it("ceiling: the staff switch off leaves a staff member only what families alone hold", () => {
    expect(
      scopes(layers({ profile: owner, switches: { ai: true, family: true, staff: false } })),
    ).toEqual([]);
    // A coach who is also a guardian keeps their own family's areas; schedule.read and help.read
    // would answer as staff (a tool acts as the whole person), so they stop with the staff switch.
    const both = { ...owner, family: true };
    expect(
      scopes(layers({ profile: both, switches: { ai: true, family: true, staff: false } })),
    ).toEqual(["family.read", "family.book"]);
    const inEffect = connectorScopesInEffect(layers({ profile: both }));
    expect(inEffect.get("schedule.read")).toEqual(["staff"]);
    expect(inEffect.get("help.read")).toEqual(["staff"]);
    expect(inEffect.get("family.read")).toEqual(["family"]);
    // A guardian who is not staff reaches the shared scopes through the family side.
    expect(connectorScopesInEffect(layers({ profile: guardian })).get("schedule.read")).toEqual([
      "family",
    ]);
    expect(
      scopes(layers({ profile: guardian, switches: { ai: true, family: false, staff: true } })),
    ).toEqual([]);
  });

  it("ceiling: the academy's AI switch off, or a person with no AI, leaves nothing", () => {
    expect(
      scopes(layers({ profile: owner, switches: { ai: false, family: true, staff: true } })),
    ).toEqual([]);
    expect(scopes(layers({ profile: owner, excluded: true }))).toEqual([]);
  });

  it("ceiling: an academy feature switched off removes the scopes resting on it", () => {
    const noBilling = resolveAiPermissions({
      setting: DEFAULT_AI_PERMISSIONS,
      features: { ...DEFAULT_AI_ACADEMY_FEATURES, familyBilling: false },
      audiences: ["family"],
    }).allowed;
    // family.read still rests on athletes.read; family.book rests on billing only.
    expect(scopes(layers({ profile: guardian, aiAllowed: noBilling }))).toEqual([
      "family.read",
      "schedule.read",
      "help.read",
    ]);
  });

  it("AI permissions: Read only removes every act; a Custom switch removes its scope", () => {
    const readOnly = resolveAiPermissions({
      setting: { preset: "read_only", custom: {} },
      features: DEFAULT_AI_ACADEMY_FEATURES,
      audiences: ["staff"],
    }).allowed;
    const s = scopes(layers({ profile: owner, aiAllowed: readOnly }));
    expect(s).not.toContain("attendance.write");
    expect(s).not.toContain("finance.remind");
    expect(s).toContain("finance.read");
    const custom = resolveAiPermissions({
      setting: { preset: "custom", custom: { "finance.read": false } },
      features: DEFAULT_AI_ACADEMY_FEATURES,
      audiences: ["staff"],
    }).allowed;
    expect(scopes(layers({ profile: finance, aiAllowed: custom }))).not.toContain("finance.read");
  });

  it("grant scopes: what is in force is the overlap, never more than the grant holds", () => {
    const inEffect = connectorScopesInEffect(layers({ profile: coach }));
    expect(grantScopesInEffect(["schedule.read", "finance.read"], inEffect)).toEqual([
      "schedule.read",
    ]);
    expect(grantScopesInEffect(["help.read", "made.up", "billing.pay"], inEffect)).toEqual([
      "help.read",
    ]);
    expect(grantScopesInEffect([], inEffect)).toEqual([]);
  });

  it("each layer only narrows: no single change adds a scope the others refused", () => {
    const base = new Set(scopes(layers({ profile: coach })));
    const narrower = [
      layers({ profile: coach, switches: { ai: true, family: true, staff: false } }),
      layers({ profile: coach, staffPermission: () => false }),
      layers({ profile: coach, aiAllowed: new Set<AiPermissionId>(["schedule.read"]) }),
      layers({ profile: { ...coach, coach: false } }),
    ];
    for (const l of narrower) for (const s of scopes(l)) expect(base.has(s), s).toBe(true);
  });
});

describe("the kind of a grant", () => {
  it("staff when any chosen scope comes only through the staff side; null when never offered", () => {
    const both = connectorScopesInEffect(layers({ profile: { ...owner, family: true } }));
    expect(connectorGrantKind(["family.read", "family.book"], both)).toBe("family");
    // For a staff holder the shared scopes are staff scopes.
    expect(connectorGrantKind(["schedule.read", "help.read"], both)).toBe("staff");
    expect(connectorGrantKind(["family.read", "finance.read"], both)).toBe("staff");
    const athleteOnly = connectorScopesInEffect(layers({ profile: athlete }));
    expect(connectorGrantKind(["schedule.read", "help.read"], athleteOnly)).toBe("family");
    const fam = connectorScopesInEffect(layers({ profile: guardian }));
    expect(connectorGrantKind(["family.read"], fam)).toBe("family");
    expect(connectorGrantKind(["finance.read"], fam)).toBeNull();
    expect(connectorGrantKind([], fam)).toBe("family");
  });
});

describe("a stored grant in force", () => {
  const both = { ...owner, family: true };

  it("a staff grant stops whole when the staff switch goes off, family scopes included", () => {
    const on = connectorNow(layers({ profile: both }));
    expect(on.staffOn).toBe(true);
    const g: Stored = { scopes: ["family.read", "finance.read"], kind: "staff" };
    expect(storedGrantInEffect(g, on)).toEqual(["family.read", "finance.read"]);
    const off = connectorNow(
      layers({ profile: both, switches: { ai: true, family: true, staff: false } }),
    );
    expect(storedGrantInEffect(g, off)).toEqual([]);
  });

  it("a family grant takes only the family side: it never becomes staff access", () => {
    // Given as a guardian; the person is now also a coach and the staff switch is on.
    const now = connectorNow(layers({ profile: both }));
    const g: Stored = { scopes: ["family.read", "schedule.read", "help.read"], kind: "family" };
    expect(storedGrantInEffect(g, now)).toEqual(["family.read"]);
    // The same grant for a guardian who is not staff keeps all three.
    expect(storedGrantInEffect(g, connectorNow(layers({ profile: guardian })))).toEqual([
      "family.read",
      "schedule.read",
      "help.read",
    ]);
  });

  it("a v1 guardian grant keeps working unchanged as a family grant", () => {
    const g: Stored = { scopes: ["billing.read", "bookings.with_confirmation"], kind: "family" };
    expect(storedGrantInEffect(g, connectorNow(layers({ profile: guardian })))).toEqual([
      "family.read",
      "family.book",
    ]);
  });

  it("an unreadable or closed academy leaves a grant nothing", () => {
    const g: Stored = { scopes: ["schedule.read"], kind: "family" };
    const closed = connectorNow(
      layers({ profile: guardian, switches: { ai: false, family: true, staff: true } }),
    );
    expect(storedGrantInEffect(g, closed)).toEqual([]);
  });
});

describe("client names", () => {
  it("are one clean line of at most 60 characters", () => {
    expect(cleanConnectorClientName("  My\n<b>Assistant</b> ", "x")).toBe("My b Assistant /b");
    expect(cleanConnectorClientName("", "claude")).toBe("claude");
    expect(cleanConnectorClientName("a".repeat(80), "x")).toHaveLength(60);
  });
});
