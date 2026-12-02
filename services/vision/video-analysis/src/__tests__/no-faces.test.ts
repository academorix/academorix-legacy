// Academorix file contract:
// Purpose: proves by reading the stored shapes that video analysis keeps no face, crop, embedding, image or frame anywhere: not in a migration, an entity or a wire type.
// Boundary: pure source reading (no database, no Encore); the live columns are checked by migrations.test.ts; the strict result schema by the domain package's result-schema tests.
// Runtime: vitest
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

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
const FORBIDDEN_WORDS = new Set(
  "face faces facial embedding embeddings crop crops thumbnail thumbnails portrait portraits biometric biometrics image images pixel pixels snapshot snapshots frame frames photo photos".split(
    " ",
  ),
);

/** The words of a name: split on `_`, `-` and camelCase boundaries, lower-cased (`detectedFaceId` → detected, face, id). */
const wordsOf = (name: string): string[] =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());

/** True when any word of the name is a forbidden one (a face, crop, embedding, image or frame). */
/** Stems caught even inside a joined lower-case name (`faceembedding`, `trackimage`, `playercrop`). */
const FORBIDDEN_STEMS = [
  "embedding",
  "thumbnail",
  "portrait",
  "biometric",
  "facial",
  "crop",
  "image",
  "pixel",
  "snapshot",
];
/** Ordinary words that end in "face". */
const SAFE_FACE_WORDS = ["surface", "interface", "preface"];

const forbiddenName = (name: string): boolean => {
  if (wordsOf(name).some((w) => FORBIDDEN_WORDS.has(w))) return true;
  const lower = name.toLowerCase();
  if (FORBIDDEN_STEMS.some((stem) => lower.includes(stem))) return true;
  // "face" at the start or the end of a joined name, but not in surface / interface / preface.
  return (
    lower.startsWith("face") ||
    (lower.endsWith("face") && !SAFE_FACE_WORDS.some((w) => lower.endsWith(w)))
  );
};

const FORBIDDEN = { test: forbiddenName };

/** `file: [names allowed in it]`, each with its reason. */
const ALLOWED: Record<string, string[]> = {
  // The squad list of a batch job (athlete ids and shirt numbers, cleared when the job settles): a
  // "snapshot" of the roster, not of a picture.
  "../database/migrations/7_video_batch_jobs.up.sql": ["roster_snapshot"],
  "../database/entities/entities.ts": ["rosterSnapshot"],
  // The Vision search's TEXT vector (ADR 0080 decision 6): the hash of an event's description, a
  // coach's tag and note or a playlist title, never of an image, a frame or a face. Argued in the ADR;
  // migrations.test.ts checks it is the one vector column and search-embed.test.ts that only text is
  // ever embedded. No entity or wire shape carries it (search.ts writes and reads it by SQL).
  "../database/migrations/14_data_platform.up.sql": ["text_embedding"],
};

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
      /^\s+([a-z_][a-z0-9_]*)\s+(uuid|text|integer|bigint|smallint|boolean|double|timestamptz|jsonb?|bytea|real|numeric|vector)\b/i.exec(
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
  const migrations = files("../database/migrations", (n) => n.endsWith(".sql"));
  const shapes = [
    "../database/entities/entities.ts",
    "../modules/highlights/functions/highlight-entities.function.ts",
    "../modules/skills_challenges/functions/skills-entities.function.ts",
    "../modules/trial_day/functions/trial-entities.function.ts",
    "../modules/video_analysis/functions/wire.function.ts",
    "../modules/video_analysis/functions/highlight-wire.function.ts",
    "../modules/video_analysis/functions/skills-wire.function.ts",
    "../modules/video_analysis/functions/trial-wire.function.ts",
    "../modules/match_analysis/functions/operator-runs-wire.function.ts",
    // the Vision data platform (ADR 0080)
    "../modules/video_analysis/functions/platform-entities.ts",
    "../modules/video_analysis/functions/platform-wire.ts",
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

  it("the data platform's one text vector is the only exception, and an image vector would be caught", () => {
    const sql = read("../database/migrations/14_data_platform.up.sql");
    const named = sqlColumnNames(sql).filter((n) => FORBIDDEN.test(n));
    expect(named).toEqual(["text_embedding"]);
    expect(
      sqlColumnNames("CREATE TABLE t (\n  image_embedding vector(512) NOT NULL\n);").filter((n) =>
        FORBIDDEN.test(n),
      ),
    ).toEqual(["image_embedding"]);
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
    // The word may sit anywhere in the name, in snake_case or camelCase.
    const caught = (n: string) => FORBIDDEN.test(n);
    for (const name of [
      "detected_face_id",
      "player_crop",
      "track_image",
      "faceId",
      "playerCrop",
      "trackImage",
      "face_embedding",
      "thumbnail_url",
    ])
      expect({ name, caught: caught(name) }).toEqual({ name, caught: true });
    // Ordinary names pass ("surface" and "interface" are not "face").
    // Joined lower-case names are caught too.
    for (const name of ["faceembedding", "trackimage", "playercrop", "faceid", "playerface"])
      expect({ name, caught: caught(name) }).toEqual({ name, caught: true });
    for (const name of ["surface", "interface", "analysisFps", "shirt_number", "tMs", "created_at"])
      expect({ name, caught: caught(name) }).toEqual({ name, caught: false });
  });
});
