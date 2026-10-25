import { describe, expect, it } from "vitest";

import { ID_PREFIX, isId, parseId } from "./ids";
import {
  ACADEMORIX_SCOPE_PRESETS,
  ACADEMORIX_SCOPE_TYPES,
  MAX_SCOPE_DEPTH,
  ScopeTypeError,
  allowedParentLevels,
  ancestorPaths,
  ancestors,
  buildScopeTree,
  checkScopePlacement,
  childrenOf,
  defineScopeTypes,
  descendants,
  isScopeLabel,
  levelLabel,
  parentPath,
  pathDepth,
  previewScopeLevelChange,
  rebasePath,
  resolveScopeLevels,
  resolveScopeSettings,
  scopeLabelFromName,
  validateScopeTree,
  validateTenantScopeConfig,
  visibleScopeLevels,
  type ScopeCommercialSettings,
} from "./scopes";
import { isWithin, type ScopeNode } from "./tenancy";

const node = (
  id: string,
  type: string,
  path: string,
  parentId: string | null,
  name = id,
): ScopeNode => ({
  id: id as ScopeNode["id"],
  type,
  name,
  path,
  parentId: parentId as ScopeNode["parentId"],
});

/** Elite: academy → organization → branch → team (the chain preset). */
const chain: ScopeNode[] = [
  node("scp_elite", "academy", "elite", null, "Elite Sports Academy"),
  node("scp_sport", "organization", "elite.sport", "scp_elite", "Elite Sport"),
  node("scp_aq", "organization", "elite.aquatics", "scp_elite", "Elite Aquatics"),
  node("scp_dt", "branch", "elite.sport.downtown", "scp_sport", "Downtown"),
  node("scp_ma", "branch", "elite.sport.marina", "scp_sport", "Marina"),
  node("scp_ry", "branch", "elite.aquatics.downtown", "scp_aq", "Riyadh"),
  node("scp_u10", "team", "elite.sport.downtown.u10", "scp_dt", "U10"),
  node("scp_u12", "team", "elite.sport.downtown.u12", "scp_dt", "U12"),
  node("scp_swim", "team", "elite.sport.marina.swim", "scp_ma", "Swim"),
  node("scp_ry1", "team", "elite.aquatics.downtown.u10", "scp_ry", "Riyadh U10"),
];

/** Ace: academy → team only. */
const single: ScopeNode[] = [
  node("scp_ace", "academy", "ace", null, "Ace Tennis Club"),
  node("scp_mini", "team", "ace.mini", "scp_ace", "Mini tennis"),
  node("scp_perf", "team", "ace.performance", "scp_ace", "Performance squad"),
];

const chainLevels = resolveScopeLevels(ACADEMORIX_SCOPE_TYPES, ACADEMORIX_SCOPE_PRESETS.chain);
const singleLevels = resolveScopeLevels(ACADEMORIX_SCOPE_TYPES, ACADEMORIX_SCOPE_PRESETS.single);

describe("ids", () => {
  it("registers the account and business entity prefixes", () => {
    expect(ID_PREFIX.account).toBe("acc");
    expect(ID_PREFIX.entity).toBe("ent");
    expect(isId("account", "acc_elite")).toBe(true);
    expect(parseId("entity", "ent_1")).toBe("ent_1");
    expect(() => parseId("account", "ent_1")).toThrow();
  });

  it("answers false for a missing route param instead of throwing", () => {
    expect(isId("athlete", undefined)).toBe(false);
    expect(isId("athlete", 42)).toBe(false);
  });
});

describe("defineScopeTypes", () => {
  it("orders the Academorix preset root → leaf and marks roles", () => {
    expect(ACADEMORIX_SCOPE_TYPES.keys).toEqual([
      "academy",
      "organization",
      "region",
      "branch",
      "team",
    ]);
    expect(ACADEMORIX_SCOPE_TYPES.root.key).toBe("academy");
    expect(ACADEMORIX_SCOPE_TYPES.leaf.key).toBe("team");
    expect(ACADEMORIX_SCOPE_TYPES.types.map((t) => t.role)).toEqual([
      "root",
      "level",
      "level",
      "level",
      "leaf",
    ]);
    expect(ACADEMORIX_SCOPE_TYPES.types.map((t) => t.rank)).toEqual([0, 1, 2, 3, 4]);
    expect(ACADEMORIX_SCOPE_TYPES.get("branch")?.optional).toBe(true);
    expect(ACADEMORIX_SCOPE_TYPES.get("team")?.optional).toBe(false);
    expect(ACADEMORIX_SCOPE_TYPES.has("venue")).toBe(false);
  });

  it("sorts by rank regardless of declaration order", () => {
    const set = defineScopeTypes([
      { key: "leaf", label: "L", pluralLabel: "Ls", allowedParents: ["mid", "top"], icon: "x" },
      { key: "top", label: "T", pluralLabel: "Ts", allowedParents: [], icon: "x" },
      {
        key: "mid",
        label: "M",
        pluralLabel: "Ms",
        allowedParents: ["top"],
        icon: "x",
        optional: true,
      },
    ]);
    expect(set.keys).toEqual(["top", "mid", "leaf"]);
  });

  const t = (key: string, allowedParents: string[], optional = false) => ({
    key,
    label: key,
    pluralLabel: `${key}s`,
    allowedParents,
    icon: "x",
    optional,
  });

  it.each([
    ["no types", []],
    ["duplicate keys", [t("a", []), t("a", [])]],
    ["unknown parent", [t("a", []), t("b", ["zzz"])]],
    ["self parent", [t("a", []), t("b", ["b", "a"])]],
    ["two roots", [t("a", []), t("b", []), t("c", ["a", "b"])]],
    ["two leaves", [t("a", []), t("b", ["a"]), t("c", ["a"])]],
    ["optional leaf", [t("a", []), t("b", ["a"], true)]],
    ["bad key", [t("A-b", []), t("c", ["A-b"])]],
    [
      "required level only under optional",
      [t("a", []), t("o", ["a"], true), t("r", ["o"]), t("leaf", ["r"])],
    ],
    [
      "too deep",
      [t("a", []), t("b", ["a"]), t("c", ["b"]), t("d", ["c"]), t("e", ["d"]), t("f", ["e"])],
    ],
  ])("rejects %s", (_, input) => {
    expect(() => defineScopeTypes(input as never)).toThrow(ScopeTypeError);
  });

  it("rejects a cycle", () => {
    expect(() =>
      defineScopeTypes([t("a", []), t("b", ["a", "c"]), t("c", ["b"]), t("leaf", ["c"])] as never),
    ).toThrow(/cycle/);
  });

  it("allows exactly MAX_SCOPE_DEPTH levels", () => {
    expect(MAX_SCOPE_DEPTH).toBe(5);
    const ok = defineScopeTypes([
      t("a", []),
      t("b", ["a"]),
      t("c", ["b"]),
      t("d", ["c"]),
      t("e", ["d"]),
    ] as never);
    expect(ok.keys).toHaveLength(5);
  });
});

describe("tenant scope config", () => {
  it("always keeps root and leaf on, and narrows allowed parents to enabled levels", () => {
    const levels = resolveScopeLevels(ACADEMORIX_SCOPE_TYPES, { enabled: ["branch"] });
    expect(levels.enabled.map((l) => l.key)).toEqual(["academy", "branch", "team"]);
    expect(allowedParentLevels(levels, "team")).toEqual(["academy", "branch"]);
    expect(allowedParentLevels(levels, "organization")).toEqual([]);
    expect(allowedParentLevels(singleLevels, "team")).toEqual(["academy"]);
  });

  it("applies label overrides and falls back to the definition", () => {
    const levels = resolveScopeLevels(ACADEMORIX_SCOPE_TYPES, {
      enabled: ["academy", "branch", "team"],
      labels: {
        branch: { label: "Campus", pluralLabel: "Campuses" },
        team: { label: "Squad" },
        academy: { label: "  " },
      },
    });
    expect(levelLabel(levels, "branch")).toBe("Campus");
    expect(levelLabel(levels, "branch", { plural: true })).toBe("Campuses");
    expect(levelLabel(levels, "team", { plural: true })).toBe("Squad");
    expect(levelLabel(levels, "academy")).toBe("Academy");
    expect(levelLabel(levels, "nope")).toBe("nope");
    expect(levels.all.find((l) => l.key === "branch")?.defaultLabel).toBe("Branch");
  });

  it("validates a config before it is saved", () => {
    expect(
      validateTenantScopeConfig(ACADEMORIX_SCOPE_TYPES, ACADEMORIX_SCOPE_PRESETS.chain),
    ).toEqual([]);
    const issues = validateTenantScopeConfig(ACADEMORIX_SCOPE_TYPES, {
      enabled: ["branch", "venue"],
      labels: { branch: { label: "" }, team: { label: "x".repeat(33) }, venue: { label: "Court" } },
    });
    expect(issues.join("\n")).toMatch(/Unknown level "venue"/);
    expect(issues.join("\n")).toMatch(/Academy is always the top level/);
    expect(issues.join("\n")).toMatch(/Team is always the bottom level/);
    expect(issues.join("\n")).toMatch(/blank/);
    expect(issues.join("\n")).toMatch(/32 characters/);
    expect(issues.join("\n")).toMatch(/unknown level "venue"/);
  });
});

describe("paths", () => {
  it("mirrors ltree containment", () => {
    expect(isWithin("elite.sport.downtown", "elite.sport")).toBe(true);
    expect(isWithin("elite.sport", "elite.sport")).toBe(true);
    expect(isWithin("elite.sporty", "elite.sport")).toBe(false);
  });

  it("splits, walks and rebases paths", () => {
    expect(pathDepth("elite")).toBe(1);
    expect(pathDepth("elite.sport.downtown.u10")).toBe(4);
    expect(parentPath("elite.sport")).toBe("elite");
    expect(parentPath("elite")).toBeNull();
    expect(ancestorPaths("elite.sport.downtown")).toEqual(["elite", "elite.sport"]);
    expect(ancestorPaths("elite")).toEqual([]);
    expect(rebasePath("elite.sport.downtown.u10", "elite.sport", "elite.main")).toBe(
      "elite.main.downtown.u10",
    );
    expect(rebasePath("elite.aquatics", "elite.sport", "elite.main")).toBe("elite.aquatics");
  });

  it("mints ltree labels from names", () => {
    expect(scopeLabelFromName("Downtown Sports Park")).toBe("downtown_sports_park");
    expect(scopeLabelFromName("  !!  ")).toBe("node");
    expect(scopeLabelFromName("x".repeat(80))).toHaveLength(40);
    expect(isScopeLabel("u10_girls")).toBe(true);
    expect(isScopeLabel("U10")).toBe(false);
    expect(isScopeLabel("a.b")).toBe(false);
  });

  it("walks nodes: ancestors nearest first, descendants shallowest first, children", () => {
    expect(ancestors(chain, "scp_u10").map((n) => n.id)).toEqual([
      "scp_dt",
      "scp_sport",
      "scp_elite",
    ]);
    expect(ancestors(chain, "scp_elite")).toEqual([]);
    expect(ancestors(chain, "scp_missing")).toEqual([]);
    expect(descendants(chain, "scp_sport").map((n) => n.id)).toEqual([
      "scp_dt",
      "scp_ma",
      "scp_u10",
      "scp_u12",
      "scp_swim",
    ]);
    expect(descendants(chain, "scp_u10")).toEqual([]);
    expect(childrenOf(chain, "scp_elite").map((n) => n.id)).toEqual(["scp_sport", "scp_aq"]);
  });

  it("builds a nested tree sorted by name", () => {
    const [root] = buildScopeTree(chain);
    expect(root!.node.id).toBe("scp_elite");
    expect(root!.children.map((c) => c.node.name)).toEqual(["Elite Aquatics", "Elite Sport"]);
    expect(root!.children[1]!.children[0]!.children.map((c) => c.depth)).toEqual([4, 4]);
  });
});

describe("validation", () => {
  it("accepts both fixture shapes", () => {
    expect(validateScopeTree(chain, chainLevels)).toEqual([]);
    expect(validateScopeTree(single, singleLevels)).toEqual([]);
  });

  it("reports levels the tenant does not use", () => {
    const codes = validateScopeTree(chain, singleLevels).map((i) => i.code);
    expect(codes).toContain("level_disabled");
    expect(codes).toContain("parent_not_allowed");
  });

  it("reports structural problems", () => {
    const broken: ScopeNode[] = [
      node("scp_a", "academy", "a", null),
      node("scp_b", "academy", "b", null),
      node("scp_t", "team", "a.t", "scp_a"),
      node("scp_x", "team", "a.t.x", "scp_t"),
      node("scp_o", "organization", "a.o", "scp_gone"),
      node("scp_p", "organization", "zz.p", "scp_a"),
      node("scp_q", "organization", "a.Bad", "scp_a"),
      node("scp_r", "organization", "a.t", "scp_a"),
      node("scp_s", "branch", "s", null),
      node("scp_v", "venue", "a.v", "scp_a"),
    ];
    const codes = new Set(validateScopeTree(broken, chainLevels).map((i) => i.code));
    for (const c of [
      "multiple_roots",
      "leaf_has_children",
      "parent_missing",
      "bad_path",
      "duplicate_path",
      "root_missing",
      "unknown_type",
    ])
      expect(codes).toContain(c);
  });

  it("checks a create or move against the tenant's levels", () => {
    expect(
      checkScopePlacement(chain, chainLevels, { type: "branch", parentId: "scp_sport" }),
    ).toBeNull();
    expect(
      checkScopePlacement(chain, chainLevels, { type: "team", parentId: "scp_dt" }),
    ).toBeNull();
    expect(
      checkScopePlacement(chain, chainLevels, { type: "branch", parentId: "scp_dt" })?.code,
    ).toBe("parent_not_allowed");
    expect(
      checkScopePlacement(chain, chainLevels, { type: "team", parentId: "scp_u10" })?.code,
    ).toBe("parent_not_allowed");
    expect(
      checkScopePlacement(chain, chainLevels, { type: "region", parentId: "scp_sport" })?.code,
    ).toBe("level_disabled");
    expect(
      checkScopePlacement(chain, chainLevels, { type: "venue", parentId: "scp_sport" })?.code,
    ).toBe("unknown_type");
    expect(checkScopePlacement(chain, chainLevels, { type: "academy", parentId: null })?.code).toBe(
      "multiple_roots",
    );
    expect(
      checkScopePlacement(chain, chainLevels, { type: "academy", parentId: "scp_sport" })?.code,
    ).toBe("root_has_parent");
    expect(checkScopePlacement(chain, chainLevels, { type: "team", parentId: null })?.code).toBe(
      "parent_missing",
    );
    expect(
      checkScopePlacement(chain, chainLevels, { type: "team", parentId: "scp_gone" })?.code,
    ).toBe("parent_missing");
    expect(
      checkScopePlacement(single, singleLevels, { type: "team", parentId: "scp_ace" }),
    ).toBeNull();
    expect(
      checkScopePlacement(single, singleLevels, { type: "branch", parentId: "scp_ace" })?.code,
    ).toBe("level_disabled");
  });

  it("rejects moving a node under itself or a descendant, and archived parents", () => {
    expect(
      checkScopePlacement(chain, chainLevels, {
        type: "branch",
        parentId: "scp_aq",
        nodeId: "scp_dt",
      }),
    ).toBeNull();
    const all = resolveScopeLevels(ACADEMORIX_SCOPE_TYPES);
    expect(
      checkScopePlacement(chain, all, {
        type: "organization",
        parentId: "scp_sport",
        nodeId: "scp_sport",
      })?.code,
    ).toBe("parent_not_allowed");
    const archived = chain.map((n) =>
      n.id === "scp_aq" ? { ...n, status: "archived" as const } : n,
    );
    expect(
      checkScopePlacement(archived, chainLevels, { type: "branch", parentId: "scp_aq" })?.code,
    ).toBe("parent_archived");
  });

  it("enforces the maximum depth", () => {
    const all = resolveScopeLevels(ACADEMORIX_SCOPE_TYPES);
    const deep: ScopeNode[] = [
      node("scp_1", "academy", "a", null),
      node("scp_2", "organization", "a.b", "scp_1"),
      node("scp_3", "region", "a.b.c", "scp_2"),
      node("scp_4", "branch", "a.b.c.d", "scp_3"),
      node("scp_5", "team", "a.b.c.d.e", "scp_4"),
      node("scp_6", "team", "a.b.c.d.e.f", "scp_5"),
    ];
    expect(validateScopeTree(deep, all).map((i) => i.code)).toContain("too_deep");
    // A branch holding a team fits under a region at depth 3 (branch 4, team 5).
    const tree: ScopeNode[] = [
      ...deep.slice(0, 5),
      node("scp_b2", "branch", "a.x", "scp_1"),
      node("scp_t2", "team", "a.x.t", "scp_b2"),
    ];
    expect(
      checkScopePlacement(tree, all, { type: "branch", parentId: "scp_3", nodeId: "scp_b2" }),
    ).toBeNull();
    expect(checkScopePlacement(tree, all, { type: "team", parentId: "scp_4" })).toBeNull();
  });
});

describe("single-node levels", () => {
  it("hides a level with exactly one node", () => {
    const oneOrg = chain.filter(
      (n) => n.id !== "scp_aq" && n.id !== "scp_ry" && n.id !== "scp_ry1",
    );
    expect(visibleScopeLevels(chainLevels, oneOrg).map((l) => l.key)).toEqual(["branch", "team"]);
    expect(visibleScopeLevels(chainLevels, chain).map((l) => l.key)).toEqual([
      "organization",
      "branch",
      "team",
    ]);
    expect(visibleScopeLevels(singleLevels, single, { keepRoot: true }).map((l) => l.key)).toEqual([
      "academy",
      "team",
    ]);
  });

  it("ignores archived nodes when counting", () => {
    const archived = chain.map((n) =>
      n.id === "scp_aq" ? { ...n, status: "archived" as const } : n,
    );
    expect(visibleScopeLevels(chainLevels, archived).map((l) => l.key)).not.toContain(
      "organization",
    );
  });
});

describe("level-change migration preview", () => {
  it("removing organizations moves branches up and rewrites every path below", () => {
    const p = previewScopeLevelChange({
      nodes: chain,
      set: ACADEMORIX_SCOPE_TYPES,
      to: ACADEMORIX_SCOPE_PRESETS.branches,
    });
    expect(p.blocked).toEqual([]);
    expect(p.removed.map((r) => [r.node.id, r.ownerAfter])).toEqual([
      ["scp_sport", "scp_elite"],
      ["scp_aq", "scp_elite"],
    ]);
    const after = new Map(p.after.map((n) => [n.id, n]));
    expect(after.get("scp_dt")).toMatchObject({ parentId: "scp_elite", path: "elite.downtown" });
    // Two branches labelled "downtown" now share a parent: the second gets a suffix.
    expect(after.get("scp_ry")?.path).toBe("elite.downtown_2");
    expect(after.get("scp_ry1")?.path).toBe("elite.downtown_2.u10");
    expect(after.get("scp_u10")?.path).toBe("elite.downtown.u10");
    expect(p.moves.find((m) => m.nodeId === "scp_u10")).toMatchObject({
      fromPath: "elite.sport.downtown.u10",
      toPath: "elite.downtown.u10",
      fromParentId: "scp_dt",
      toParentId: "scp_dt",
    });
    expect(p.moves.some((m) => m.nodeId === "scp_elite")).toBe(false);
    expect(
      validateScopeTree(
        p.after,
        resolveScopeLevels(ACADEMORIX_SCOPE_TYPES, ACADEMORIX_SCOPE_PRESETS.branches),
      ),
    ).toEqual([]);
  });

  it("adding branches to a single-venue academy creates a default branch holding the teams", () => {
    const p = previewScopeLevelChange({
      nodes: single,
      set: ACADEMORIX_SCOPE_TYPES,
      to: ACADEMORIX_SCOPE_PRESETS.branches,
    });
    expect(p.blocked).toEqual([]);
    expect(p.created).toHaveLength(1);
    expect(p.created[0]).toMatchObject({
      type: "branch",
      name: "Main branch",
      parentId: "scp_ace",
      id: "scp_new_branch_1",
    });
    const after = new Map(p.after.map((n) => [n.id, n]));
    expect(after.get("scp_new_branch_1")?.path).toBe("ace.main_branch");
    expect(after.get("scp_mini")).toMatchObject({
      parentId: "scp_new_branch_1",
      path: "ace.main_branch.mini",
    });
    expect(p.moves.map((m) => m.nodeId).sort()).toEqual(["scp_mini", "scp_perf"]);
  });

  it("adding a middle level inserts one default node per parent", () => {
    const p = previewScopeLevelChange({
      nodes: chain,
      set: ACADEMORIX_SCOPE_TYPES,
      to: { enabled: ["academy", "organization", "region", "branch", "team"] },
      defaultName: (level, parent) => `${parent.name} ${level.label}`,
    });
    expect(p.blocked).toEqual([]);
    expect(p.created.map((c) => [c.parentId, c.name])).toEqual([
      ["scp_sport", "Elite Sport Region"],
      ["scp_aq", "Elite Aquatics Region"],
    ]);
    const after = new Map(p.after.map((n) => [n.id, n]));
    expect(after.get("scp_u10")?.path).toBe("elite.sport.elite_sport_region.downtown.u10");
    expect(validateScopeTree(p.after, resolveScopeLevels(ACADEMORIX_SCOPE_TYPES))).toEqual([]);
  });

  it("collapsing to academy → team moves teams to the root", () => {
    const p = previewScopeLevelChange({
      nodes: chain,
      set: ACADEMORIX_SCOPE_TYPES,
      to: ACADEMORIX_SCOPE_PRESETS.single,
    });
    expect(p.removed).toHaveLength(5);
    expect(p.after.filter((n) => n.type === "team").every((n) => n.parentId === "scp_elite")).toBe(
      true,
    );
    expect(new Set(p.after.map((n) => n.path)).size).toBe(p.after.length);
    expect(p.blocked).toEqual([]);
  });

  it("is a no-op when nothing changes", () => {
    const p = previewScopeLevelChange({
      nodes: chain,
      set: ACADEMORIX_SCOPE_TYPES,
      to: ACADEMORIX_SCOPE_PRESETS.chain,
    });
    expect(p.moves).toEqual([]);
    expect(p.created).toEqual([]);
    expect(p.removed).toEqual([]);
  });

  it("blocks a config that switches off the root or leaf", () => {
    const p = previewScopeLevelChange({
      nodes: single,
      set: ACADEMORIX_SCOPE_TYPES,
      to: { enabled: ["academy"] },
    });
    expect(p.blocked.join()).toMatch(/Team is always the bottom level/);
  });
});

describe("settings inheritance", () => {
  const defaults: ScopeCommercialSettings = {
    regionId: null,
    currency: "AED",
    locale: "en-AE",
    taxBps: 500,
    timezone: "Asia/Dubai",
    invoicingEntityId: null,
  };
  const own = {
    scp_aq: {
      regionId: "reg_ksa",
      currency: "SAR",
      locale: "ar-SA",
      taxBps: 1500,
      timezone: "Asia/Riyadh",
      invoicingEntityId: "ent_ksa",
    },
    scp_ry: { locale: "en-SA" },
    scp_sport: { invoicingEntityId: "ent_uae" },
    scp_ma: { invoicingEntityId: null },
  } as const;

  it("takes the nearest ancestor's value and says where it came from", () => {
    const s = resolveScopeSettings(chain, "scp_ry1", own, defaults);
    expect(s.currency).toEqual({ value: "SAR", from: "scp_aq", inherited: true });
    expect(s.locale).toEqual({ value: "en-SA", from: "scp_ry", inherited: true });
    expect(s.invoicingEntityId.value).toBe("ent_ksa");
  });

  it("uses the node's own value first, and the tenant default last", () => {
    const own2 = { ...own, scp_ry1: { taxBps: 0 } };
    const s = resolveScopeSettings(chain, "scp_ry1", own2, defaults);
    expect(s.taxBps).toEqual({ value: 0, from: "scp_ry1", inherited: false });
    const d = resolveScopeSettings(chain, "scp_u10", own, defaults);
    expect(d.currency).toEqual({ value: "AED", from: null, inherited: true });
    expect(d.invoicingEntityId).toEqual({ value: "ent_uae", from: "scp_sport", inherited: true });
  });

  it("treats an explicit null as a value, not as inherit", () => {
    const s = resolveScopeSettings(chain, "scp_swim", own, defaults);
    expect(s.invoicingEntityId).toEqual({ value: null, from: "scp_ma", inherited: true });
  });
});
