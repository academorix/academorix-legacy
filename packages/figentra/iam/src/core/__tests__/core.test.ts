import { describe, expect, it } from "vitest";

import { defineConditions, intersects, type IamSubject } from "../conditions";
import { covers, grantStatus, type Grant } from "../grants";
import { createIam } from "../iam";
import { definePermissions } from "../permissions";
import { defineRole, defineRoles } from "../roles";

/*
 * The factory on a small, made-up catalog — so these tests pin the engine, not the
 * product's definitions (each product's own iam package tests those).
 */

const catalog = definePermissions({
  "notes.read": { group: "Notes", label: "Read notes" },
  "notes.write": { group: "Notes", label: "Write notes" },
  "notes.admin.purge": { group: "Notes", label: "Purge notes" },
  "files.read": { group: "Files", label: "Read files" },
  "secrets.read": { group: "Secrets", label: "Read secrets", restricted: true },
});

interface Subject extends IamSubject {
  teamIds?: readonly string[];
}

const conditions = defineConditions({
  "own-teams": {
    label: "their own teams",
    test: (s: Subject, o) => intersects(s.teamIds, o.ownerIds),
  },
  "own-records": {
    label: "their own records",
    test: (s: Subject, o) => (o.ownerIds ?? []).includes(s.id),
  },
});

const roles = defineRoles(catalog, conditions, {
  boss: { label: "Boss", permissions: ["*"] },
  deputy: { label: "Deputy", permissions: ["*"], except: ["notes.admin.purge"] },
  writer: {
    label: "Writer",
    permissions: ["notes.read", { permission: "notes.write", when: "own-teams" }],
  },
  keeper: { label: "Keeper", permissions: ["secrets.read"] },
});

const iam = createIam({ permissions: catalog, roles, conditions });

const NOW = new Date("2026-09-28T12:00:00Z");
const alice: Subject = { id: "alice", teamIds: ["team_a"] };
const obj = (scopePath: string, ownerIds: string[] = []) => ({
  type: "note",
  id: "n1",
  scopePath,
  ownerIds,
});

describe("definePermissions", () => {
  it("rejects keys that aren't dotted lower-case", () => {
    expect(() => definePermissions({ Notes: { group: "x", label: "x" } })).toThrow(/dotted/);
    expect(() => definePermissions({ notes: { group: "x", label: "x" } })).toThrow(/dotted/);
  });

  it("expands exact keys, prefixes and * — wildcards skip restricted keys", () => {
    expect(catalog.expand("notes.*")).toEqual(["notes.read", "notes.write", "notes.admin.purge"]);
    expect(catalog.expand("notes.admin.*")).toEqual(["notes.admin.purge"]);
    expect(catalog.expand("*")).not.toContain("secrets.read");
    expect(catalog.expand("secrets.read")).toEqual(["secrets.read"]);
    expect(() => catalog.expand("secrets.*")).toThrow(/matches no permission/);
    expect(() => catalog.expand("nope.read")).toThrow(/matches no permission/);
  });

  it("groups keys for display in definition order", () => {
    expect(catalog.groups().map((g) => [g.group, g.permissions.length])).toEqual([
      ["Notes", 3],
      ["Files", 1],
      ["Secrets", 1],
    ]);
    expect(catalog.info("notes.read")).toMatchObject({ key: "notes.read", label: "Read notes" });
  });
});

describe("defineRole", () => {
  it("records conditions per permission and lets an unconditional entry absorb them", () => {
    const r = defineRole(catalog, "mixed", {
      label: "Mixed",
      permissions: [
        { permission: "notes.write", when: "own-teams" },
        { permission: "notes.write", when: ["own-teams"] },
        { permission: "notes.read", when: "own-teams" },
        "notes.read",
      ],
    });
    expect(r.grants.get("notes.write")).toEqual([["own-teams"]]);
    expect(r.grants.get("notes.read")).toEqual([[]]);
  });

  it("applies except after expansion and rejects unknown keys", () => {
    expect(roles.deputy.grants.has("notes.admin.purge")).toBe(false);
    expect(roles.deputy.grants.has("notes.write")).toBe(true);
    expect(() =>
      defineRole(catalog, "bad", { label: "Bad", permissions: ["*"], except: ["x.y" as never] }),
    ).toThrow(/unknown permission/);
  });

  it("rejects an unknown condition in defineRoles", () => {
    expect(() =>
      defineRoles(catalog, conditions, {
        bad: { label: "Bad", permissions: [{ permission: "notes.read", when: "nope" as never }] },
      }),
    ).toThrow(/unknown condition/);
  });
});

describe("grants", () => {
  it("cover their node and its descendants only (ltree <@)", () => {
    expect(covers("acme", "acme")).toBe(true);
    expect(covers("acme", "acme.north.u12")).toBe(true);
    expect(covers("acme.north", "acme.northeast")).toBe(false);
    expect(covers("acme.north", "acme")).toBe(false);
  });

  it("have a status from startsAt / expiresAt (end exclusive)", () => {
    expect(grantStatus({}, NOW)).toBe("active");
    expect(grantStatus({ expiresAt: "2026-09-28T12:00:00Z" }, NOW)).toBe("expired");
    expect(grantStatus({ expiresAt: "2026-09-28T12:00:01Z" }, NOW)).toBe("active");
    expect(grantStatus({ startsAt: "2026-10-01T00:00:00Z" }, NOW)).toBe("scheduled");
  });
});

describe("resolvePermissions", () => {
  const grants: Grant<
    keyof typeof roles,
    (typeof catalog.keys)[number],
    keyof typeof conditions
  >[] = [
    { id: "g1", subjectId: "alice", role: "writer", scopePath: "acme.north" },
    { id: "g2", subjectId: "alice", permission: "files.read", scopePath: "acme.north.u12" },
    {
      id: "g3",
      subjectId: "alice",
      role: "boss",
      scopePath: "acme",
      expiresAt: "2026-01-01T00:00:00Z",
    },
    { id: "g4", subjectId: "bob", role: "boss", scopePath: "acme" },
  ];

  it("inherits down the tree, not up or sideways", () => {
    const team = iam.resolvePermissions(grants, "acme.north.u12", { now: NOW, subjectId: "alice" });
    expect(team.has("notes.read")).toBe(true);
    expect(team.has("files.read")).toBe(true);
    const branch = iam.resolvePermissions(grants, "acme.north", { now: NOW, subjectId: "alice" });
    expect(branch.has("files.read")).toBe(false);
    const sibling = iam.resolvePermissions(grants, "acme.south", { now: NOW, subjectId: "alice" });
    expect(sibling.list()).toEqual([]);
  });

  it("separates conditional permissions from unconditional ones", () => {
    const r = iam.resolvePermissions(grants, "acme.north", { now: NOW, subjectId: "alice" });
    expect(r.has("notes.write")).toBe(false);
    expect(r.mayHave("notes.write")).toBe(true);
    expect(r.conditional.get("notes.write")).toEqual([["own-teams"]]);
    expect(r.list()).toEqual(["notes.read", "notes.write"]);
  });

  it("ignores expired grants and other subjects' grants", () => {
    const r = iam.resolvePermissions(grants, "acme", { now: NOW, subjectId: "alice" });
    expect(r.has("notes.admin.purge")).toBe(false);
    const bob = iam.resolvePermissions(grants, "acme.south", { now: NOW, subjectId: "bob" });
    expect(bob.has("notes.admin.purge")).toBe(true);
  });

  it("with a null path answers 'anywhere'", () => {
    const r = iam.resolvePermissions(grants, null, { now: NOW, subjectId: "alice" });
    expect(r.has("files.read")).toBe(true);
    expect(r.has("notes.read")).toBe(true);
  });

  it("never gives a restricted permission through a wildcard", () => {
    const r = iam.resolvePermissions(grants, "acme", { now: NOW, subjectId: "bob" });
    expect(r.has("secrets.read")).toBe(false);
  });

  it("narrows a role by the grant's own conditions", () => {
    const narrowed = iam.resolvePermissions(
      [
        {
          id: "g",
          subjectId: "alice",
          role: "boss",
          scopePath: "acme",
          conditions: ["own-records"],
        },
      ],
      "acme",
      { now: NOW },
    );
    expect(narrowed.has("notes.read")).toBe(false);
    expect(narrowed.conditional.get("notes.read")).toEqual([["own-records"]]);
  });
});

describe("check and explain", () => {
  const grants: Grant<
    keyof typeof roles,
    (typeof catalog.keys)[number],
    keyof typeof conditions
  >[] = [{ id: "w", subjectId: "alice", role: "writer", scopePath: "acme.north" }];
  const auth = iam.authorizer(grants, { now: NOW });

  it("allows within scope when the condition holds", () => {
    expect(auth.check(alice, "notes.write", obj("acme.north.u12", ["team_a"]))).toBe(true);
    const e = auth.explain(alice, "notes.write", obj("acme.north.u12", ["team_a"]));
    expect(e.allowed).toBe(true);
    expect(e.decisive?.grant.id).toBe("w");
    expect(e.decisive?.conditions).toEqual(["own-teams"]);
    expect(e.summary).toBe("Allowed: Writer on acme.north, for their own teams.");
  });

  it("denies when the condition fails, and says which", () => {
    const e = auth.explain(alice, "notes.write", obj("acme.north.u12", ["team_b"]));
    expect(e.allowed).toBe(false);
    expect(e.evaluated[0]).toMatchObject({
      outcome: "condition-failed",
      conditions: ["own-teams"],
    });
    expect(e.summary).toBe("Denied: Writer allows this only for their own teams.");
  });

  it("denies a conditional permission when there is no object to test", () => {
    expect(auth.explain(alice, "notes.write", null).allowed).toBe(false);
    expect(auth.canAnywhere(alice, "notes.write")).toBe(false);
    expect(auth.canAnywhere(alice, "notes.write", { includeConditional: true })).toBe(true);
  });

  it("denies out of scope, missing permission, no grants and unknown relations", () => {
    expect(auth.explain(alice, "notes.read", obj("acme.south")).summary).toBe(
      "Denied: Writer on acme.north doesn't reach acme.south.",
    );
    expect(auth.explain(alice, "files.read", obj("acme.north")).summary).toBe(
      'Denied: Writer doesn\'t include "Read files".',
    );
    expect(auth.explain({ id: "carol" }, "notes.read", obj("acme")).summary).toBe(
      'Denied: no grants, so not "Read notes".',
    );
    expect(auth.explain(alice, "nope.read" as never, obj("acme")).summary).toBe(
      'Unknown permission "nope.read".',
    );
  });

  it("reports expiry and scheduled grants", () => {
    const g: typeof grants = [
      {
        id: "old",
        subjectId: "alice",
        role: "boss",
        scopePath: "acme",
        expiresAt: "2026-09-01T00:00:00Z",
      },
      {
        id: "new",
        subjectId: "alice",
        role: "boss",
        scopePath: "acme",
        startsAt: "2026-10-01T00:00:00Z",
      },
    ];
    const e = iam.explain(g, alice, "notes.read", obj("acme"), { now: NOW });
    expect(e.evaluated.map((x) => x.outcome)).toEqual(["expired", "scheduled"]);
    expect(e.summary).toBe("Denied: Boss expired on 2026-09-01.");
    expect(iam.check(g, alice, "notes.read", obj("acme"), { now: new Date("2026-10-02") })).toBe(
      true,
    );
  });

  it("prefers an unconditional grant as the decisive one", () => {
    const g: typeof grants = [
      { id: "w", subjectId: "alice", role: "writer", scopePath: "acme" },
      { id: "b", subjectId: "alice", role: "boss", scopePath: "acme" },
    ];
    expect(
      iam.explain(g, alice, "notes.write", obj("acme", ["team_a"]), { now: NOW }).decisive?.grant
        .id,
    ).toBe("b");
  });

  it("allows a direct single-permission grant", () => {
    const g: typeof grants = [
      { id: "p", subjectId: "alice", permission: "files.read", scopePath: "acme" },
    ];
    const e = iam.explain(g, alice, "files.read", obj("acme.x"), { now: NOW });
    expect(e.summary).toBe('Allowed: "Read files" on acme.');
  });

  it("treats an unknown role as nothing", () => {
    const g = [{ id: "x", subjectId: "alice", role: "ghost", scopePath: "acme" }] as never;
    expect(iam.explain(g, alice, "notes.read", obj("acme"), { now: NOW }).summary).toBe(
      'Denied: Unknown role "ghost".',
    );
  });
});

describe("role queries and validation", () => {
  it("lists roles holding a permission, in role order", () => {
    expect(iam.rolesWith("notes.read")).toEqual(["boss", "deputy", "writer"]);
    expect(iam.rolesWith("notes.write")).toEqual(["boss", "deputy"]);
    expect(iam.rolesWith("notes.write", { includeConditional: true })).toEqual([
      "boss",
      "deputy",
      "writer",
    ]);
    expect(iam.rolesWith("notes.read", { among: ["writer", "keeper"] })).toEqual(["writer"]);
    expect(iam.roleCan("keeper", "secrets.read")).toBe(true);
    expect(iam.roleCan("writer", "notes.write")).toBe(false);
    expect(iam.roleCan(null, "notes.read")).toBe(false);
  });

  it("validates grants before they're stored", () => {
    expect(
      iam.validateGrant({ id: "g", subjectId: "a", role: "boss", scopePath: "acme.north" }),
    ).toEqual([]);
    expect(
      iam.validateGrant({
        id: "g",
        subjectId: "",
        role: "ghost" as never,
        scopePath: "bad path",
        conditions: ["nope" as never],
        startsAt: "2026-10-02",
        expiresAt: "2026-10-01",
      }),
    ).toEqual([
      "A grant needs a subject.",
      "Choose a valid scope.",
      'Unknown role "ghost".',
      'Unknown condition "nope".',
      "The grant must end after it starts.",
    ]);
  });
});
