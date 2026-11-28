import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { OFFICIAL_ROLES } from "./audit";
import { OVERSIGHT_ROUTE_ROLES, routeRefusal } from "./route-guards";

/* Default-deny principal guards (ACA-883, CTO decision of 26 Nov). */

const here = dirname(fileURLToPath(import.meta.url));

/** Every `export const name = api({ … })` of this service with its options block. */
function endpoints(): { name: string; options: string; file: string }[] {
  const out: { name: string; options: string; file: string }[] = [];
  for (const f of readdirSync(here)) {
    if (!f.endsWith(".ts") || f.endsWith(".test.ts")) continue;
    const src = readFileSync(join(here, f), "utf8");
    for (const m of src.matchAll(/export const (\w+) = api(?:\.raw)?\(\s*(\{[\s\S]*?\})\s*,/g))
      out.push({ name: m[1]!, options: m[2]!, file: f });
  }
  return out;
}

const official = (role: string) => ({ principal: "authority" as const, authority: { role } });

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
      if (!(e.name in OVERSIGHT_ROUTE_ROLES))
        problems.push(`${e.name}: not in OVERSIGHT_ROUTE_ROLES`);
      if (
        !new RegExp(`officialFor\\("${e.name}"\\)`).test(readFileSync(join(here, e.file), "utf8"))
      )
        problems.push(`${e.name}: does not call officialFor("${e.name}")`);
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
});
