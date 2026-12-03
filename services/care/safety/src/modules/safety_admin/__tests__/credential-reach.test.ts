import {
  CONSOLE_AREAS,
  CONSOLE_ROLE_KEYS,
  consoleAreaFor,
  consoleRoleCanOpen,
  resolvePermissions,
  type AcademorixGrant,
  type AcademorixPermission,
  type ConsoleArea,
} from "@academorix/iam";
import { describe, expect, it } from "vitest";

import {
  CREDENTIAL_READERS,
  credentialBoardLevel,
  credentialBoardScoped,
  mayReadCredentialBoard,
  staffReachFrom,
  type HoldsAt,
} from "../services/credential-reach.service";

/*
 * ACA-3192 (batch-48 review follow-up): the credential board's server rule, against the real iam
 * engine and role table, without a database. (1) The read is gated by the explicit
 * CREDENTIAL_READERS, and the console area table's rule for the page stays inside it (a UI-only
 * widening fails here, never widens the server read). (2) The rows are narrowed by node: a front
 * desk or branch manager granted on branch A sees branch A's staff only; office staff (no team)
 * are root readers only; a head coach sees their own teams.
 */

const ROOT = "acad";
const NORTH = "acad.north";
const SOUTH = "acad.south";
const TEAMS = new Map([
  ["team_n10", "acad.north.u10"],
  ["team_n12", "acad.north.u12"],
  ["team_s14", "acad.south.u14"],
]);
const STAFF = {
  north10: { teamIds: ["team_n10"] },
  north12: { teamIds: ["team_n12"] },
  south14: { teamIds: ["team_s14"] },
  office: { teamIds: [] },
  /** On a team whose node safety has not seen (no synced athlete yet). */
  unknownTeam: { teamIds: ["team_gone"] },
} as const;

/** `holds` for one role granted on one node, through the iam engine the server's `can` uses. */
function holdsFor(role: string, scopePath: string): HoldsAt {
  const grants = [{ id: "g1", subjectId: "usr_1", scopePath, role } as unknown as AcademorixGrant];
  return (p: AcademorixPermission, path: string | null) => resolvePermissions(grants, path).has(p);
}

/** The staff keys a reader with `role` on `scopePath` sees on the board. */
function seen(role: string, scopePath: string): string[] {
  const reach = staffReachFrom(holdsFor(role, scopePath), ROOT, CREDENTIAL_READERS, TEAMS);
  return Object.entries(STAFF)
    .filter(([, s]) => reach(s))
    .map(([k]) => k);
}

/** What the server's gate needs besides one of CREDENTIAL_READERS (`mayReadCredentialBoard`). */
const SERVER_ALSO_REQUIRES: readonly string[] = ["console.access"];
const CREDENTIALS = "/health/credentials";
const underCredentials = (path: string) =>
  path === CREDENTIALS || path.startsWith(`${CREDENTIALS}/`);

/**
 * Wave f7 (Lukas re-review): where an area table breaks parity with the server's gate. Every area
 * owning a path at or under /health/credentials, and the area each such path (and a page below it)
 * resolves to, must open only on CREDENTIAL_READERS (`anyOf`) and require nothing the server does
 * not (`allOf`), so a new, more specific area under the prefix is caught, not only the page itself.
 */
function parityProblems(
  areas: readonly ConsoleArea[],
  resolve?: (path: string) => ConsoleArea | null,
): string[] {
  const owning = areas.filter((a) => a.paths.some(underCredentials));
  const checked = new Set<ConsoleArea>(owning);
  const problems: string[] = [];
  if (resolve) {
    const probes = new Set([CREDENTIALS, `${CREDENTIALS}/new`]);
    for (const p of owning.flatMap((a) => a.paths.filter(underCredentials))) {
      const page = p.replace(/\*/g, "probe");
      probes.add(page);
      probes.add(`${page}/probe`);
    }
    for (const path of probes) {
      const area = resolve(path);
      if (area) checked.add(area);
      else problems.push(`${path}: no area`);
    }
  }
  const readers: readonly string[] = CREDENTIAL_READERS;
  for (const area of checked) {
    for (const p of area.anyOf) if (!readers.includes(p)) problems.push(`${area.id} anyOf ${p}`);
    for (const p of area.allOf ?? [])
      if (!SERVER_ALSO_REQUIRES.includes(p)) problems.push(`${area.id} allOf ${p}`);
  }
  return problems;
}

describe("the credential board's gate: explicit CREDENTIAL_READERS", () => {
  it("every console area at or under /health/credentials opens on CREDENTIAL_READERS only (parity)", () => {
    expect(parityProblems(CONSOLE_AREAS, consoleAreaFor)).toEqual([]);
  });

  it("the parity check catches a wider anyOf, an allOf and a new, more specific area", () => {
    const page: ConsoleArea = {
      id: "credentials",
      what: "staff credentials",
      paths: [CREDENTIALS],
      anyOf: ["safety.manage", "reception.checkin"],
    };
    expect(parityProblems([page])).toEqual([]);
    expect(
      parityProblems([{ ...page, anyOf: [...page.anyOf, "medical.clearance.manage"] }]),
    ).toEqual(["credentials anyOf medical.clearance.manage"]);
    expect(parityProblems([{ ...page, allOf: ["console.workspace"] }])).toEqual([
      "credentials allOf console.workspace",
    ]);
    expect(parityProblems([{ ...page, allOf: ["console.access"] }])).toEqual([]);
    const exportArea: ConsoleArea = {
      id: "credentials-export",
      what: "the credential export",
      paths: [`${CREDENTIALS}/export`],
      anyOf: ["audit.view"],
    };
    expect(parityProblems([page, exportArea])).toEqual(["credentials-export anyOf audit.view"]);
    // A sibling prefix is not under the page.
    expect(parityProblems([page, { ...exportArea, paths: ["/health/credentialsx"] }])).toEqual([]);
  });

  it("role by role, the console opens every credentials path exactly when the server reads", () => {
    const paths = [
      CREDENTIALS,
      `${CREDENTIALS}/new`,
      ...CONSOLE_AREAS.flatMap((a) => a.paths.filter(underCredentials)),
    ];
    for (const role of CONSOLE_ROLE_KEYS)
      for (const path of paths)
        expect(consoleRoleCanOpen(role, path), `${role} ${path}`).toBe(
          mayReadCredentialBoard(holdsFor(role, ROOT)),
        );
  });

  it.each([
    ["owner", ROOT, true],
    ["admin", ROOT, true],
    ["branch_manager", NORTH, true],
    ["front_desk", NORTH, true],
    ["head_coach", "acad.north.u10", true],
    ["coach", "acad.north.u10", false],
    ["finance", ROOT, false],
    ["medical", ROOT, false],
    ["dsl", ROOT, false],
    ["guardian", ROOT, false],
  ] as const)("%s on %s reads the board: %s", (role, node, reads) => {
    expect(mayReadCredentialBoard(holdsFor(role, node))).toBe(reads);
  });
});

describe("whose rows a reader gets (by node)", () => {
  it("root readers (owner, admin, the academy's front desk) see every staff member", () => {
    for (const role of ["owner", "admin", "front_desk"])
      expect(seen(role, ROOT), role).toEqual(Object.keys(STAFF));
  });

  it("a branch-A front desk sees branch A's staff only: not branch B, not office staff", () => {
    expect(seen("front_desk", NORTH)).toEqual(["north10", "north12"]);
    expect(seen("front_desk", SOUTH)).toEqual(["south14"]);
  });

  it("a branch manager sees their branch's staff only", () => {
    expect(seen("branch_manager", NORTH)).toEqual(["north10", "north12"]);
    expect(seen("branch_manager", SOUTH)).toEqual(["south14"]);
  });

  it("a head coach sees their own team's staff only", () => {
    expect(seen("head_coach", "acad.north.u10")).toEqual(["north10"]);
  });

  it("office staff and staff on an unknown team are root readers only (fail closed)", () => {
    for (const [role, node] of [
      ["front_desk", NORTH],
      ["branch_manager", SOUTH],
      ["head_coach", "acad.north.u10"],
    ] as const) {
      const s = seen(role, node);
      expect(s).not.toContain("office");
      expect(s).not.toContain("unknownTeam");
    }
  });

  it("a write reach of safety.manage only: a branch manager writes on their branch, a front desk nowhere", () => {
    const writes = (role: string, node: string) =>
      staffReachFrom(holdsFor(role, node), ROOT, ["safety.manage"], TEAMS);
    expect(writes("branch_manager", NORTH)(STAFF.north10)).toBe(true);
    expect(writes("branch_manager", NORTH)(STAFF.south14)).toBe(false);
    expect(writes("front_desk", ROOT)(STAFF.north10)).toBe(false);
  });
});

describe("the board's scoped flag (wave f5: the console's branch line follows it)", () => {
  const scoped = (role: string, node: string, root: string | null = ROOT) =>
    credentialBoardScoped(holdsFor(role, node), root, CREDENTIAL_READERS);

  it("root readers (owner, admin, the academy's front desk) get scoped=false", () => {
    for (const role of ["owner", "admin", "front_desk"])
      expect(scoped(role, ROOT), role).toBe(false);
  });

  it("branch readers (front desk, branch manager on a branch) and a head coach get scoped=true", () => {
    expect(scoped("front_desk", NORTH)).toBe(true);
    expect(scoped("branch_manager", SOUTH)).toBe(true);
    expect(scoped("head_coach", "acad.north.u10")).toBe(true);
  });

  it("agrees with the rows: scoped=false exactly when every staff member comes back", () => {
    for (const [role, node] of [
      ["owner", ROOT],
      ["front_desk", ROOT],
      ["front_desk", NORTH],
      ["branch_manager", SOUTH],
      ["head_coach", "acad.north.u10"],
    ] as const)
      expect(seen(role, node).length === Object.keys(STAFF).length, `${role}@${node}`).toBe(
        !scoped(role, node),
      );
  });

  it("fails closed: with no academy root known, even an owner's board is scoped", () => {
    expect(scoped("owner", ROOT, null)).toBe(true);
  });
});

describe("the board's level (wave f6: the console's line follows it)", () => {
  /** The server's answer for one role granted on one node (its only granted path). */
  const level = (role: string, node: string, root: string | null = ROOT) =>
    credentialBoardLevel(holdsFor(role, node), root, CREDENTIAL_READERS, [node], TEAMS);

  it("root readers (owner, admin, the academy's front desk) get academy and no path: no line", () => {
    for (const role of ["owner", "admin", "front_desk"])
      expect(level(role, ROOT), role).toEqual({ scope: "academy", scopePath: null });
  });

  it("node readers (front desk, branch manager on a branch) get node and their branch's path", () => {
    expect(level("front_desk", NORTH)).toEqual({ scope: "node", scopePath: NORTH });
    expect(level("branch_manager", SOUTH)).toEqual({ scope: "node", scopePath: SOUTH });
  });

  it("a head coach on a team gets team and no path", () => {
    expect(level("head_coach", "acad.north.u10")).toEqual({ scope: "team", scopePath: null });
  });

  it("agrees with the rows: academy exactly when every staff member comes back", () => {
    for (const [role, node] of [
      ["owner", ROOT],
      ["front_desk", ROOT],
      ["front_desk", NORTH],
      ["branch_manager", SOUTH],
      ["head_coach", "acad.north.u10"],
    ] as const)
      expect(seen(role, node).length === Object.keys(STAFF).length, `${role}@${node}`).toBe(
        level(role, node).scope === "academy",
      );
  });

  it("a granted node with no reader permission on it does not make a coach a node reader", () => {
    const holds: HoldsAt = (p, path) =>
      resolvePermissions(
        [
          { id: "g1", subjectId: "usr_1", scopePath: NORTH, role: "coach" },
          { id: "g2", subjectId: "usr_1", scopePath: "acad.north.u10", role: "head_coach" },
        ] as unknown as AcademorixGrant[],
        path,
      ).has(p);
    expect(
      credentialBoardLevel(holds, ROOT, CREDENTIAL_READERS, [NORTH, "acad.north.u10"], TEAMS),
    ).toEqual({ scope: "team", scopePath: null });
  });

  it("node readers on two levels get the shallowest node", () => {
    const holds: HoldsAt = (p, path) =>
      resolvePermissions(
        [
          { id: "g1", subjectId: "usr_1", scopePath: "acad.north.u10", role: "front_desk" },
          { id: "g2", subjectId: "usr_1", scopePath: SOUTH, role: "branch_manager" },
        ] as unknown as AcademorixGrant[],
        path,
      ).has(p);
    const teams = new Map([...TEAMS, ["team_n10b", "acad.north.u10.b"]]);
    expect(
      credentialBoardLevel(holds, ROOT, CREDENTIAL_READERS, ["acad.north.u10", SOUTH], teams),
    ).toEqual({ scope: "node", scopePath: SOUTH });
  });

  it("fails closed: with no academy root known, the board is narrowed (never academy)", () => {
    expect(level("owner", ROOT, null).scope).not.toBe("academy");
    expect(level("head_coach", "acad.north.u10", null)).toEqual({ scope: "team", scopePath: null });
  });
});
