import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { ACADEMORIX_PERMISSIONS, isAuthorityOnlyPermission } from "@academorix/iam";
import { describe, expect, it } from "vitest";

import { authAs, grant } from "../../../../../../platform/service-kit/testing";
import { OFFICIAL_ROLES } from "../../audit/functions/audit";
import {
  OVERSIGHT_ROUTE_PERMISSIONS,
  OVERSIGHT_ROUTE_ROLES,
  routePermissionRefusal,
  routeRefusal,
} from "../functions/route-guards";
import { newAuthorityId, officialAs } from "../../../__tests__/testing";

/* Default-deny principal guards (ACA-883, CTO decision of 26 Nov). */

/** The service's folder (services/oversight/oversight): its sources sit under src/ at any depth. */
const here = join(dirname(fileURLToPath(import.meta.url)), "../../../..");

/** The service's source files (relative to `here`), tests and test folders left out. */
function sourceFiles(dir = "src"): string[] {
  return readdirSync(join(here, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) return e.name === "__tests__" ? [] : sourceFiles(rel);
    return e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") ? [rel] : [];
  });
}

/** Every `export const name = api({ … })` of this service with its options block. */
function endpoints(): { name: string; options: string; file: string }[] {
  const out: { name: string; options: string; file: string }[] = [];
  for (const f of sourceFiles()) {
    const src = readFileSync(join(here, f), "utf8");
    for (const m of src.matchAll(/export const (\w+) = api(?:\.raw)?\(\s*(\{[\s\S]*?\})\s*,/g))
      out.push({ name: m[1]!, options: m[2]!, file: f });
  }
  return out;
}

const official = (role: string) => ({ principal: "authority" as const, authority: { role } });

/**
 * The role lists of the two answer writes in `OVERSIGHT_ROUTE_ROLES` before ACA-878 (this file's
 * route-guards.ts at bd814cb617). The split keys (CTO ruling 29 Nov) must serve exactly these roles.
 */
const PRE_878_ROUTE_ROLES = {
  setAnswerMediaSettings: ["head_of_licensing"],
  permitAnswerRecording: ["inspector"],
} as const satisfies Readonly<Record<keyof typeof OVERSIGHT_ROUTE_PERMISSIONS, readonly string[]>>;

describe("default-deny principal guards", () => {
  it("finds the service's endpoints", () => {
    const names = endpoints().map((e) => e.name);
    expect(names).toContain("getOversightFigures");
    expect(names).toContain("listAuditEntries");
  });

  it("every exposed endpoint is tagged authority, needs auth and is listed in the route table", () => {
    const problems: string[] = [];
    for (const e of endpoints()) {
      if (!/expose:\s*true/.test(e.options)) continue;
      if (!/auth:\s*true/.test(e.options)) problems.push(`${e.name}: not auth: true`);
      if (!/tags:\s*\[[^\]]*"authority"/.test(e.options))
        problems.push(`${e.name}: no authority tag`);
      const byRole = Object.hasOwn(OVERSIGHT_ROUTE_ROLES, e.name);
      const permission = Object.entries(OVERSIGHT_ROUTE_PERMISSIONS).find(
        ([r]) => r === e.name,
      )?.[1];
      if (byRole === (permission !== undefined))
        problems.push(`${e.name}: must be in exactly one of OVERSIGHT_ROUTE_ROLES / _PERMISSIONS`);
      const src = readFileSync(join(here, e.file), "utf8");
      if (byRole && !new RegExp(`officialFor\\("${e.name}"\\)`).test(src))
        problems.push(`${e.name}: does not call officialFor("${e.name}")`);
      if (
        permission &&
        !new RegExp(
          `officialHolding\\("${e.name}",\\s*"${permission.replace(/\./g, "\\.")}"\\)`,
        ).test(src)
      )
        problems.push(`${e.name}: does not call officialHolding("${e.name}", "${permission}")`);
    }
    expect(problems).toEqual([]);
  });

  it("the route table names only exposed endpoints and contract roles", () => {
    const exposed = new Set(
      endpoints()
        .filter((e) => /expose:\s*true/.test(e.options))
        .map((e) => e.name),
    );
    for (const [route, roles] of Object.entries(OVERSIGHT_ROUTE_ROLES)) {
      expect(exposed.has(route), route).toBe(true);
      for (const role of roles) expect(OFFICIAL_ROLES as readonly string[]).toContain(role);
    }
  });

  it("the permission table names exposed endpoints and authority-only catalogue keys", () => {
    const exposed = new Set(
      endpoints()
        .filter((e) => /expose:\s*true/.test(e.options))
        .map((e) => e.name),
    );
    for (const [route, permission] of Object.entries(OVERSIGHT_ROUTE_PERMISSIONS)) {
      expect(exposed.has(route), route).toBe(true);
      expect(ACADEMORIX_PERMISSIONS.keys).toContain(permission);
      expect(isAuthorityOnlyPermission(permission), permission).toBe(true);
    }
  });

  it("refuses a route that is not in the table, for every role", () => {
    for (const role of OFFICIAL_ROLES)
      expect(routeRefusal("issuePresenceChallenge", official(role))).toBe("not_found");
    expect(routeRefusal("toString", official("chairman"))).toBe("not_found");
  });

  it("refuses anyone who is not an authority principal", () => {
    expect(routeRefusal("getOversightFigures", { principal: "member" } as never)).toBe("not_found");
    expect(routeRefusal("getOversightFigures", { principal: undefined } as never)).toBe(
      "not_found",
    );
    expect(routeRefusal("getOversightFigures", { principal: "authority", authority: null })).toBe(
      "not_found",
    );
  });

  it("serves the figures to the roles with the overview or the wall, and nobody else", () => {
    for (const role of [
      "chairman",
      "head_of_licensing",
      "inspector",
      "safeguarding_lead",
      "analyst",
      "technical_director",
    ])
      expect(routeRefusal("getOversightFigures", official(role))).toBeNull();
    expect(routeRefusal("getOversightFigures", official("call_centre"))).toBe("missing_permission");
    expect(routeRefusal("getOversightFigures", official("auditor"))).toBe("missing_permission");
    expect(routeRefusal("getOversightFigures", official("mayor"))).toBe("missing_permission");
  });

  it("serves the map's tiles to the roles with the map section, and nobody else (ACA-890)", () => {
    const routes = [
      "getOversightMapTiles",
      "getOversightMapTileStyle",
      "getOversightMapTile",
      "getOversightMapTileSprite",
      "getOversightMapTileGlyphs",
    ];
    for (const route of routes) {
      for (const role of [
        "chairman",
        "head_of_licensing",
        "inspector",
        "safeguarding_lead",
        "analyst",
      ])
        expect(routeRefusal(route, official(role))).toBeNull();
      for (const role of ["technical_director", "call_centre", "auditor"])
        expect(routeRefusal(route, official(role))).toBe("missing_permission");
    }
  });

  it("serves the audit log to the chairman only (the auditor waits for a granted window)", () => {
    expect(routeRefusal("listAuditEntries", official("chairman"))).toBeNull();
    for (const role of OFFICIAL_ROLES.filter((r) => r !== "chairman"))
      expect(routeRefusal("listAuditEntries", official(role))).toBe("missing_permission");
  });

  it("gates the media setting and answer recording on one key each, never a role name (ACA-878)", () => {
    const A = newAuthorityId();
    expect(OVERSIGHT_ROUTE_PERMISSIONS).toEqual({
      setAnswerMediaSettings: "oversight.answers.settings",
      permitAnswerRecording: "oversight.answers.permit",
    });
    for (const route of ["setAnswerMediaSettings", "permitAnswerRecording"]) {
      expect(Object.hasOwn(OVERSIGHT_ROUTE_ROLES, route), route).toBe(false);
      expect(routePermissionRefusal(route, officialAs({ authorityID: A, role: "mayor" }))).toBe(
        "missing_permission",
      );
    }
    // Each role is refused the other's key.
    const head = officialAs({ authorityID: A, role: "head_of_licensing" });
    const inspector = officialAs({ authorityID: A, role: "inspector" });
    expect(routePermissionRefusal("setAnswerMediaSettings", head)).toBeNull();
    expect(routePermissionRefusal("permitAnswerRecording", head)).toBe("missing_permission");
    expect(routePermissionRefusal("permitAnswerRecording", inspector)).toBeNull();
    expect(routePermissionRefusal("setAnswerMediaSettings", inspector)).toBe("missing_permission");
  });

  it("the permission-gated routes serve exactly the roles they served before ACA-878", () => {
    const A = newAuthorityId();
    for (const [route, roles] of Object.entries(PRE_878_ROUTE_ROLES)) {
      const served = OFFICIAL_ROLES.filter(
        (role) => routePermissionRefusal(route, officialAs({ authorityID: A, role })) === null,
      );
      expect(served, route).toEqual([...roles]);
    }
    expect(Object.keys(OVERSIGHT_ROUTE_PERMISSIONS).sort()).toEqual(
      Object.keys(PRE_878_ROUTE_ROLES).sort(),
    );
  });

  it("an academy owner or admin is never served a permission-gated route", () => {
    for (const role of ["owner", "admin"]) {
      const member = authAs({ tenantID: "ten_x", grants: [grant(role, "root")] });
      for (const route of Object.keys(OVERSIGHT_ROUTE_PERMISSIONS))
        expect(routePermissionRefusal(route, member), `${role} ${route}`).toBe("not_found");
    }
    expect(
      routePermissionRefusal(
        "issuePresenceChallenge",
        officialAs({ authorityID: newAuthorityId() }),
      ),
    ).toBe("not_found");
  });
});
