/**
 * Seed dry run (ACA-2546 step 4): what importing the seed would do to the live dataset, without
 * touching it. It reads two things from disk and writes nothing to Sanity, ever:
 *
 * - the seed, as `./seed.ts` writes it (`seed/*.ndjson`: the landing's code defaults, English, plus
 *   the Arabic and Russian documents built from `content/ar` and `content/ru`, the twelve on-demand
 *   languages, the translation metadata and the library). Run `pnpm --filter @academorix/cms seed`
 *   first; it only writes files;
 * - the dataset, as an export a human made with a read token (`sanity dataset export production
 *   export.tar.gz`, the `.tar.gz` as it comes or its `data.ndjson`), or any NDJSON snapshot of it.
 *
 * Every seed document is then one of:
 *
 *   create   the dataset has no document of that `_id` (published or draft): `--missing` adds it;
 *   same     the dataset's document equals the seed's (system fields aside): nothing to import;
 *   replace  the dataset's document differs and was last edited on or before the cut-off (25 Oct
 *            2026, the day the dataset was last edited before the redesign): `--replace` updates it;
 *   keep     the dataset's document (or its draft) was edited AFTER the cut-off: an editor changed
 *            it, so the seed never overwrites it. It is listed with the fields that differ, for a
 *            person to merge by hand in the Studio.
 *
 * Dataset documents of a seeded type that the seed does not carry are listed as `dataset only`
 * (left alone; `./seed.ts` names the stale ones to delete).
 *
 *   pnpm --filter @academorix/cms seed:diff --export ~/export.tar.gz
 *   pnpm --filter @academorix/cms seed:diff --export data.ndjson --cutoff 2026-10-25 --plan out/
 *
 * `--plan <dir>` also writes the import plan there: `plan-create.ndjson` (import with `--missing`),
 * `plan-replace.ndjson` (import with `--replace`; only documents not edited after the cut-off) and
 * `plan-keep.txt` (the documents a person merges). Without it the run prints the diff and writes
 * nothing. The import itself is run by Lukas or the CTO with a Sanity write token, never by an agent
 * (Sanity writes are blocked until the Growth plan).
 *
 * Exit code: 0 when the diff was computed (whatever it says), 1 on a usage or read error.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";

/** A Sanity document as NDJSON carries it. */
export interface SanityDoc {
  _id: string;
  _type: string;
  _updatedAt?: string;
  [field: string]: unknown;
}

/** What the import would do to one seed document. */
export type SeedAction = "create" | "same" | "replace" | "keep";

/** One line of the diff. */
export interface SeedDiffEntry {
  id: string;
  type: string;
  action: SeedAction;
  /** Top-level fields that differ (replace, keep). */
  fields: string[];
  /** When the dataset's copy (or its draft) was last edited. */
  updatedAt?: string;
  /** The dataset has a draft of this document. */
  hasDraft: boolean;
}

/** Fields Sanity writes itself: never part of the comparison. */
const SYSTEM_FIELDS = new Set(["_rev", "_createdAt", "_updatedAt", "_system"]);

/** The default cut-off: the live dataset was last edited on 25 Oct 2026 (ACA-2546). */
export const DEFAULT_CUTOFF = "2026-10-25";

/** Parse NDJSON text into documents (blank lines skipped). */
export function parseNdjson(text: string): SanityDoc[] {
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as SanityDoc);
}

/** The `data.ndjson` inside a `sanity dataset export` archive (a gzipped tar). */
export function ndjsonFromExport(archive: Buffer): string {
  const tar = gunzipSync(archive);
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    const name = header.subarray(0, 100).toString("utf8").replace(/\0.*$/s, "");
    if (!name) break;
    const prefix = header.subarray(345, 500).toString("utf8").replace(/\0.*$/s, "");
    const size = Number.parseInt(header.subarray(124, 136).toString("utf8").trim() || "0", 8);
    const path = prefix ? `${prefix}/${name}` : name;
    const body = offset + 512;
    if (path === "data.ndjson" || path.endsWith("/data.ndjson"))
      return tar.subarray(body, body + size).toString("utf8");
    offset = body + Math.ceil(size / 512) * 512;
  }
  throw new Error("no data.ndjson in the export archive");
}

/** `value` without Sanity's system fields, keys sorted, for a stable comparison. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      if (SYSTEM_FIELDS.has(key)) continue;
      out[key] = canonical((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

/** The top-level fields whose values differ between two documents (system fields aside). */
export function changedFields(seed: SanityDoc, live: SanityDoc): string[] {
  const keys = new Set([...Object.keys(seed), ...Object.keys(live)]);
  return [...keys]
    .filter((k) => !SYSTEM_FIELDS.has(k))
    .filter((k) => JSON.stringify(canonical(seed[k])) !== JSON.stringify(canonical(live[k])))
    .sort();
}

/** Whether `updatedAt` falls after the cut-off day (UTC), i.e. an editor changed the document. */
export function editedAfter(updatedAt: string | undefined, cutoffDay: string): boolean {
  if (!updatedAt) return false;
  const end = Date.parse(`${cutoffDay}T23:59:59.999Z`);
  const at = Date.parse(updatedAt);
  return Number.isFinite(at) && at > end;
}

/** The later of two ISO times (either may be missing). */
const later = (a?: string, b?: string): string | undefined =>
  !a ? b : !b ? a : Date.parse(a) >= Date.parse(b) ? a : b;

/**
 * The diff of `seed` against `live`: one entry per seed document, in seed order. A document whose
 * published copy or draft was edited after `cutoffDay` is never replaced (`keep`).
 */
export function diffSeed(
  seed: readonly SanityDoc[],
  live: readonly SanityDoc[],
  cutoffDay: string = DEFAULT_CUTOFF,
): SeedDiffEntry[] {
  const byId = new Map(live.map((d) => [d._id, d]));
  return seed.map((doc) => {
    const published = byId.get(doc._id);
    const draft = byId.get(`drafts.${doc._id}`);
    const current = published ?? draft;
    const updatedAt = later(published?._updatedAt, draft?._updatedAt);
    const base = { id: doc._id, type: doc._type, updatedAt, hasDraft: Boolean(draft) };
    if (!current) return { ...base, action: "create", fields: [] };
    const fields = changedFields(doc, current);
    if (editedAfter(updatedAt, cutoffDay))
      return { ...base, action: fields.length || draft ? "keep" : "same", fields };
    return { ...base, action: fields.length ? "replace" : "same", fields };
  });
}

/** Dataset documents of a type the seed carries that the seed has no `_id` for. */
export function datasetOnly(seed: readonly SanityDoc[], live: readonly SanityDoc[]): SanityDoc[] {
  const ids = new Set(seed.map((d) => d._id));
  const types = new Set(seed.map((d) => d._type));
  return live.filter(
    (d) => types.has(d._type) && !ids.has(d._id.replace(/^drafts\./, "")) && !ids.has(d._id),
  );
}

/* ----------------------------------------------------------------------------------- the run */

interface Args {
  exportFile?: string;
  seedDir: string;
  cutoff: string;
  planDir?: string;
}

function parseArgs(argv: readonly string[]): Args {
  const value = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  return {
    exportFile: value("--export"),
    seedDir: value("--seed") ?? resolve(import.meta.dirname, "..", "seed"),
    cutoff: value("--cutoff") ?? DEFAULT_CUTOFF,
    planDir: value("--plan"),
  };
}

/** Every seed document in `dir`, deduplicated by `_id` (the last file that carries one wins). */
function readSeed(dir: string): SanityDoc[] {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".ndjson") && !f.startsWith("plan-"))
    .sort();
  const byId = new Map<string, SanityDoc>();
  for (const file of files)
    for (const doc of parseNdjson(readFileSync(resolve(dir, file), "utf8"))) byId.set(doc._id, doc);
  return [...byId.values()];
}

function readLive(file: string): SanityDoc[] {
  const raw = readFileSync(file);
  return parseNdjson(file.endsWith(".ndjson") ? raw.toString("utf8") : ndjsonFromExport(raw));
}

function main(): number {
  const args = parseArgs(process.argv.slice(2));
  if (!args.exportFile || !/^\d{4}-\d{2}-\d{2}$/.test(args.cutoff)) {
    console.error(
      "usage: seed-diff --export <export.tar.gz | data.ndjson> [--seed <dir>] [--cutoff YYYY-MM-DD] [--plan <dir>]",
    );
    return 1;
  }
  let seed: SanityDoc[];
  let live: SanityDoc[];
  try {
    seed = readSeed(args.seedDir);
    live = readLive(args.exportFile);
  } catch (error) {
    console.error(`seed-diff: ${error instanceof Error ? error.message : String(error)}`);
    console.error("Run `pnpm --filter @academorix/cms seed` first; it writes seed/*.ndjson.");
    return 1;
  }
  if (seed.length === 0) {
    console.error(`seed-diff: no seed documents in ${args.seedDir}; run the seed first.`);
    return 1;
  }

  const entries = diffSeed(seed, live, args.cutoff);
  const count = (a: SeedAction) => entries.filter((e) => e.action === a).length;
  const only = datasetOnly(seed, live);

  console.log(
    `Seed dry run against ${live.length} dataset documents (cut-off ${args.cutoff}; nothing is written to Sanity):`,
  );
  console.log(
    `  create ${count("create")} · replace ${count("replace")} · keep ${count("keep")} (edited after the cut-off) · same ${count("same")} · dataset only ${only.length}`,
  );
  for (const e of entries.filter((x) => x.action === "keep"))
    console.log(
      `  keep     ${e.id} (${e.type}) edited ${e.updatedAt}${e.hasDraft ? ", has a draft" : ""}: ${e.fields.join(", ") || "draft only"}`,
    );
  for (const e of entries.filter((x) => x.action === "replace"))
    console.log(`  replace  ${e.id} (${e.type}): ${e.fields.join(", ")}`);
  for (const e of entries.filter((x) => x.action === "create"))
    console.log(`  create   ${e.id} (${e.type})`);
  for (const d of only) console.log(`  dataset only  ${d._id} (${d._type}), left alone`);

  if (args.planDir) {
    const byId = new Map(seed.map((d) => [d._id, d]));
    const pick = (a: SeedAction) =>
      entries
        .filter((e) => e.action === a)
        .map((e) => JSON.stringify(byId.get(e.id)))
        .join("\n");
    mkdirSync(args.planDir, { recursive: true });
    writeFileSync(resolve(args.planDir, "plan-create.ndjson"), `${pick("create")}\n`);
    writeFileSync(resolve(args.planDir, "plan-replace.ndjson"), `${pick("replace")}\n`);
    writeFileSync(
      resolve(args.planDir, "plan-keep.txt"),
      entries
        .filter((e) => e.action === "keep")
        .map((e) => `${e.id}\t${e.type}\t${e.updatedAt ?? ""}\t${e.fields.join(",")}`)
        .join("\n") + "\n",
    );
    console.log(
      `Wrote the import plan to ${args.planDir}: plan-create.ndjson (--missing), plan-replace.ndjson (--replace), plan-keep.txt (merge by hand).`,
    );
  }
  return 0;
}

process.exitCode = main();
