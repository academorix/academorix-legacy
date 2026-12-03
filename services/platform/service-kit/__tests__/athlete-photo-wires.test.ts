/**
 * @file athlete-photo-wires.test.ts
 * @description ACA-3954 (CTO ruling 3 Dec, child data): a realistic photo of a child is never a
 * list or profile avatar. Lists and profiles draw the athlete's 3D character or initials; the
 * photo goes only to a surface where photo consent and the viewer's role allow it.
 *
 *   - per wire: each audited wire that feeds a list, an avatar or a read model sends (or stores)
 *     `photoUrl: null` and no longer reads a row's photo;
 *   - read models: every write clears a stored copy, whatever its path or version (safety's
 *     clear stands outside the snapshot-version branch; reports' one upsert writes null);
 *   - surface: no production service file assigns `photoUrl` anything but `null`, except the
 *     allowed photo surfaces below, each checked for its consent and role gate;
 *   - planted failures prove the scan still bites.
 *
 * A new wire that hands out an athlete's photo fails here and must be reviewed as a child-data
 * change (add it to ALLOWED only with the consent + role check named).
 * Purpose: keep child photos off list wires. Boundary: reads service source files only.
 * Runtime: plain vitest (no Encore runtime needed). Governing contract: Linear ACA-3954.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { describe, expect, it } from "vitest";

/** services/ */
const ROOT = resolve(__dirname, "../../..");

/** Production TypeScript under `dir`: no tests, no generated code, no ORM column definitions. */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory())
      return ["node_modules", ".encore", "encore.gen", "__tests__", "dist"].includes(e.name)
        ? []
        : sources(p);
    return e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") && !e.name.endsWith(".d.ts")
      ? [p]
      : [];
  });
}

const rel = (p: string) => relative(ROOT, p).split("\\").join("/");
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");

/**
 * Every `photoUrl` an object literal is given that is not `null`: `photoUrl: <expr>` whose value
 * is neither `null` nor a type (`string | null`), and the shorthand `{ photoUrl }`.
 */
function photoAssignments(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\bphotoUrl\??\s*:\s*([^\n]*)/g)) {
    const value = m[1]!.trim();
    if (/^(null|string)\b/.test(value)) continue;
    out.push(m[0]!.trim());
  }
  for (const m of text.matchAll(/[{,]\s*photoUrl\s*[,}]/g)) out.push(m[0]!.trim());
  return out;
}

/** The wires ACA-3954 audited that feed a list, an avatar or a read model: each sends null. */
const WIRES: { wire: string; file: string; marker: string }[] = [
  {
    wire: "people teamRoster",
    file: "academorix/people/src/modules/athletes/actions/internal.action.ts",
    marker: "rosterEntryWire(e, x)",
  },
  {
    wire: "people athleteSummaries",
    file: "academorix/people/src/modules/athletes/actions/internal.action.ts",
    marker: "athleteSummaryWire(x, enrolments)",
  },
  {
    wire: "people roster + summary shapes",
    file: "academorix/people/src/modules/athletes/functions/photo-free-wires.function.ts",
    marker: "photoUrl: null",
  },
  {
    wire: "people athleteWire (lists + profiles)",
    file: "academorix/people/src/modules/athletes/services/views.service.ts",
    marker: "photoUrl: null",
  },
  {
    wire: "reports syncAthlete (read model)",
    file: "academorix/reports/src/modules/read_models/actions/internal.action.ts",
    marker: "photoUrl: null",
  },
  {
    wire: "reports engine (store + athlete attendance)",
    file: "academorix/reports/src/modules/reports/services/engine.service.ts",
    marker: "name: a.name, photoUrl: null",
  },
  {
    wire: "safety read model + careContext",
    file: "care/safety/src/modules/read_model/actions/internal.action.ts",
    marker: "photoUrl: null",
  },
  {
    wire: "safety family children",
    file: "care/safety/src/modules/family_safety/actions/family.action.ts",
    marker: "photoUrl: null",
  },
  {
    wire: "safety coach session roster",
    file: "care/safety/src/modules/session_safety/actions/coach.action.ts",
    marker: "photoUrl: null",
  },
  {
    wire: "front desk arrivals board",
    file: "desk/front-desk/src/modules/front_desk/actions/reception.action.ts",
    marker: "photoUrl: null",
  },
  {
    wire: "scheduling session roster",
    file: "academorix/scheduling/src/modules/scheduling/actions/api.action.ts",
    marker: "photoUrl: null",
  },
];

/**
 * The allowed photo surfaces: not a list or an avatar, and gated on the server by consent and role.
 * The count is the number of non-null assignments the file may hold.
 */
const ALLOWED: Record<string, { count: number; why: string }> = {
  "academorix/people/src/modules/athletes/actions/shareable.action.ts": {
    count: 1,
    why:
      "Academorix ID shared record: person-registry calls it only for an approved link and " +
      "projects it to the fields the family granted (`photo` only when granted)",
  },
  "id/person-registry/src/modules/person_registry/actions/views.action.ts": {
    count: 1,
    why:
      "the requesting academy's shared-record view: needs person_links.view, an approved link " +
      "and the family's grant of the photo field (readShared); every read audited",
  },
};

describe("ACA-3954 athlete photo wires", () => {
  describe.each(WIRES)("$wire", ({ file, marker }) => {
    const text = read(file);
    it("sends no photo (null) and reads none from the row", () => {
      expect(text).toContain(marker);
      expect(photoAssignments(text)).toEqual([]);
    });
  });

  it("no production service file hands out a photoUrl outside the allowed surfaces", () => {
    const offenders: string[] = [];
    const allowedSeen: Record<string, number> = {};
    for (const p of sources(ROOT)) {
      const file = rel(p);
      if (file.includes("/database/entities/")) continue; // column definitions, not wires
      const hits = photoAssignments(readFileSync(p, "utf8"));
      if (!hits.length) continue;
      if (ALLOWED[file]) {
        allowedSeen[file] = hits.length;
        continue;
      }
      for (const h of hits) offenders.push(`${file}: ${h}`);
    }
    expect(offenders).toEqual([]);
    for (const [file, { count }] of Object.entries(ALLOWED))
      expect({ file, count: allowedSeen[file] ?? 0 }).toEqual({ file, count });
  });

  it("safety clears a stored copy on every snapshot, stale or unversioned too", () => {
    const text = read("care/safety/src/modules/read_model/actions/internal.action.ts");
    const fn = text.slice(
      text.indexOf("export async function upsertAthlete("),
      text.indexOf("export async function upsertTeam("),
    );
    const stale = fn.indexOf("A newer (or any versioned) snapshot already stands");
    // At the function's top level (two spaces), after the version branch: not inside it.
    const clear = fn.indexOf("\n  x.photoUrl = null;");
    expect(stale).toBeGreaterThan(-1);
    expect(clear).toBeGreaterThan(stale);
    expect(clear).toBeLessThan(fn.indexOf("if (req.guardians)"));
  });

  it("reports stores null on every athlete write (sync endpoint and athlete-registered)", () => {
    const text = read("academorix/reports/src/modules/read_models/actions/internal.action.ts");
    const fn = text.slice(
      text.indexOf("async function upsertAthlete("),
      text.indexOf("// --- apply: events"),
    );
    expect(fn).toContain("photoUrl: null");
    expect(fn).not.toContain("...data");
    expect(text).toContain("applyAthleteRegistered");
    expect(text.match(/\bupsertAthlete\(em,/g)?.length).toBe(2);
  });

  it("the allowed shared record is still projected to the family's granted fields", () => {
    const views = read("id/person-registry/src/modules/person_registry/actions/views.action.ts");
    expect(views).toContain("readShared(l, profile, now)");
    expect(views).toContain('"person_links.view"');
  });

  it("planted failures: the scan finds a read photo and a shorthand", () => {
    expect(photoAssignments("{ photoUrl: x.photoUrl ?? null, }")).toHaveLength(1);
    expect(photoAssignments("{ name, photoUrl }")).toHaveLength(1);
    expect(photoAssignments("photoUrl: r.mediaConsent ? r.photoUrl : null,")).toHaveLength(1);
    expect(photoAssignments("photoUrl: null,\n  photoUrl?: string | null;")).toEqual([]);
  });
});
