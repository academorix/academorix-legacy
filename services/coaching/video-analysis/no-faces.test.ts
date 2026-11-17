// Academorix file contract:
// Purpose: proves by reading the stored shapes that video analysis keeps no face, crop, embedding, image or frame anywhere: not in a migration, an entity or a wire type.
// Boundary: pure source reading (no database, no Encore); the live columns are checked by migrations.test.ts; the strict result schema by the domain package's result-schema tests.
// Runtime: vitest
// Governing contract: docs/adr/0041-video-analysis-pipeline.md

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/*
 * DPIA section 6 and AGENTS.md "No faces, no frames": identity is a shirt number read by OCR and a
 * coach's confirmation. No face recognition, crops, embeddings or images are stored or sent:
 * this test reads every migration, every entity file and every wire file of the service and
 * refuses a column or a property that names one. A new column that needs one of these words has
 * to be argued in review, so it is added to `ALLOWED` here with a reason.
 */

const here = dirname(fileURLToPath(import.meta.url));
const FORBIDDEN =
  /\b(face|faces|facial|embedding|embeddings|crop|crops|thumbnail|thumbnails|portrait|biometric|biometrics|imageData|imageUrl|image|images|frameData|frameUrl|framePixels|pixels|snapshot)\w*\b/i;

/** `file: [names allowed in it]`, each with its reason. Empty on purpose. */
const ALLOWED: Record<string, string[]> = {};

const stripSqlComments = (s: string) => s.replace(/--[^\n]*/g, "");
const stripTsComments = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

const files = (dir: string, ok: (n: string) => boolean) =>
  readdirSync(join(here, dir))
    .filter(ok)
    .map((n) => join(dir, n));

const read = (rel: string) => readFileSync(join(here, rel), "utf8");

/** Words in column definitions of a migration (`  name type ...`). */
function sqlColumnNames(sql: string): string[] {
  const out: string[] = [];
  for (const line of stripSqlComments(sql).split("\n")) {
    const m =
      /^\s+([a-z_][a-z0-9_]*)\s+(uuid|text|integer|bigint|smallint|boolean|double|timestamptz|jsonb?|bytea|real|numeric)\b/i.exec(
        line,
      );
    if (m) out.push(m[1]!);
    const add = /ADD COLUMN\s+(?:IF NOT EXISTS\s+)?([a-z_][a-z0-9_]*)/gi;
    for (const a of line.matchAll(add)) out.push(a[1]!);
  }
  return out;
}

/** Property names declared in a TS source (`name: type`, `name?: type`, `name: p.…`). */
function tsPropertyNames(src: string): string[] {
  return [...stripTsComments(src).matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\??\s*:/gm)].map(
    (m) => m[1]!,
  );
}

describe("no face, crop, embedding, image or frame is stored or sent", () => {
  const migrations = files("migrations", (n) => n.endsWith(".sql"));
  const shapes = [
    "entities.ts",
    "highlight-entities.ts",
    "skills-entities.ts",
    "trial-entities.ts",
    "wire.ts",
    "highlight-wire.ts",
    "skills-wire.ts",
    "trial-wire.ts",
    "operator-runs-wire.ts",
  ];

  it("reads every migration (so a new one is covered)", () => {
    expect(migrations.length).toBeGreaterThanOrEqual(9);
    expect(migrations.some((m) => m.endsWith("9_video_event_edits.up.sql"))).toBe(true);
  });

  it("no migration column is named after a face, crop, embedding, image or frame", () => {
    for (const m of migrations) {
      const bad = sqlColumnNames(read(m)).filter(
        (n) => FORBIDDEN.test(n) && !(ALLOWED[m] ?? []).includes(n),
      );
      expect({ migration: m, bad }).toEqual({ migration: m, bad: [] });
    }
  });

  it("no migration declares a binary column", () => {
    for (const m of migrations)
      expect({ m, bytea: /\bbytea\b/i.test(stripSqlComments(read(m))) }).toEqual({
        m,
        bytea: false,
      });
  });

  it("no entity or wire property is named after a face, crop, embedding, image or frame", () => {
    for (const f of shapes) {
      const bad = tsPropertyNames(read(f)).filter(
        (n) => FORBIDDEN.test(n) && !(ALLOWED[f] ?? []).includes(n),
      );
      expect({ file: f, bad }).toEqual({ file: f, bad: [] });
    }
  });

  it("the checker sees what it should: a face column and a crop property would be caught", () => {
    expect(
      sqlColumnNames("CREATE TABLE t (\n  face_embedding double precision NOT NULL\n);").filter(
        (n) => FORBIDDEN.test(n),
      ),
    ).toEqual(["face_embedding"]);
    expect(
      tsPropertyNames("export interface X {\n  crop: string;\n  faceId?: string;\n}").filter((n) =>
        FORBIDDEN.test(n),
      ),
    ).toEqual(["crop", "faceId"]);
    expect(sqlColumnNames("-- face_id uuid\nALTER TABLE t ADD COLUMN imageBlob bytea;")).toEqual([
      "imageBlob",
    ]);
  });
});
