#!/usr/bin/env node
/*
 * ACA-2108 piece 2: the CI import of one seed change set into the production Sanity dataset
 * (.github/workflows/content-import.yml). Never run by hand: a write to the live site's content store
 * is a deploy (owner rule: everything through the runway and CI).
 *
 *   node packages/academorix/cli/bin/academorix.mjs ci content-import plan <file.ndjson>     prints every document id and type the
 *                                                            import will replace; refuses a bad file
 *   node packages/academorix/cli/bin/academorix.mjs ci content-import summary <file.ndjson>  BEFORE the approval: writes sha256, count and a short
 *                                                            line to $GITHUB_OUTPUT and the full list to
 *                                                            $GITHUB_STEP_SUMMARY, so the owner sees what he approves
 *   node packages/academorix/cli/bin/academorix.mjs ci content-import same <file> <sha256>   in the import job: fails unless the file written again
 *                                                            from the same commit is byte for byte the approved one
 *   node packages/academorix/cli/bin/academorix.mjs ci content-import verify <file.ndjson>   after the import: fetches each id from the
 *                                                            dataset and fails unless it matches the file
 *
 * Environment (verify): SANITY_AUTH_TOKEN (the job's secret, never printed), SANITY_PROJECT_ID,
 * SANITY_DATASET. The file must be a change set the seed wrote (apps/academorix/cms/seed/change-*.ndjson).
 */
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";

/** A change-set file name, matched against the WHOLE string (the workflow's check uses the same source). */
export const FILE_NAME = /^change-[a-z0-9][a-z0-9.-]*\.ndjson$/;
const API_VERSION = "2025-09-01";
/** Fields Sanity sets on write; never part of the comparison. */
const SYSTEM = new Set(["_rev", "_createdAt", "_updatedAt", "_system"]);
/**
 * Ids the import never writes: drafts, release versions (`versions.<release>.<id>`), Sanity's own system
 * documents (`_.…`, `system.…`). ACA-2150: a seed change set holds published documents only.
 */
export const REFUSED_ID_PREFIXES = ["drafts.", "versions.", "system.", "_."];
/** Types the import never writes: Sanity's own (`system.…`, `sanity.…` such as `sanity.imageAsset`). */
export const REFUSED_TYPE_PREFIXES = ["system.", "sanity."];

/** The documents of an ndjson change set; throws on anything the import must not do. */
export function readChangeSet(text, name) {
  if (!FILE_NAME.test(basename(name))) throw new Error(`not a seed change set: ${basename(name)}`);
  const docs = [];
  const seen = new Set();
  text.split("\n").forEach((line, i) => {
    if (!line.trim()) return;
    let d;
    try {
      d = JSON.parse(line);
    } catch {
      throw new Error(`line ${i + 1}: not JSON`);
    }
    if (typeof d._id !== "string" || !d._id) throw new Error(`line ${i + 1}: no _id`);
    if (typeof d._type !== "string" || !d._type) throw new Error(`line ${i + 1}: no _type`);
    if (
      REFUSED_ID_PREFIXES.some((p) => d._id.startsWith(p)) ||
      REFUSED_TYPE_PREFIXES.some((p) => d._type.startsWith(p))
    )
      throw new Error(`line ${i + 1}: ${d._id} is a draft, version or system document`);
    if (seen.has(d._id)) throw new Error(`line ${i + 1}: ${d._id} twice`);
    seen.add(d._id);
    docs.push(d);
  });
  if (!docs.length) throw new Error("the change set is empty");
  return docs;
}

/** sha256 of the file's raw bytes (a Buffer); never of decoded text, so a byte the decoder changes still counts. */
export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** One line for the approval issue: "N documents: id (en, ar), …", at most `max` characters. */
export function shortLine(docs, max = 300) {
  const groups = new Map();
  for (const d of docs) {
    const base =
      d.language && d._id.endsWith(`-${d.language}`)
        ? d._id.slice(0, -d.language.length - 1)
        : d._id;
    if (!groups.has(base)) groups.set(base, []);
    groups.get(base).push(d.language ?? "en");
  }
  const head = `${docs.length} documents: `;
  let line = head;
  const parts = [...groups].map(([id, langs]) => `${id} (${langs.join(", ")})`);
  for (const [i, part] of parts.entries()) {
    const next = `${line}${i ? ", " : ""}${part}`;
    if (next.length > max - 6) return `${line}, …`;
    line = next;
  }
  return line;
}

/** The full list as a Markdown table for the run summary. */
export function summaryTable(docs, file, hash) {
  const rows = docs.map((d) => `| \`${d._id}\` | ${d._type} | ${d.language ?? "en"} |`);
  return [
    `### Sanity import plan: ${file}`,
    "",
    `${docs.length} documents will be **replaced** in the production dataset (Studio edits to them since the last import are discarded). sha256 \`${hash}\`.`,
    "",
    "| id | type | language |",
    "| --- | --- | --- |",
    ...rows,
    "",
  ].join("\n");
}

/** A document without the fields Sanity writes itself, keys sorted, for comparison. */
export function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .filter((k) => !SYSTEM.has(k))
        .sort()
        .map((k) => [k, canonical(value[k])]),
    );
  return value;
}

/** The ids whose stored document differs from the file (missing ones included). */
export function mismatches(expected, stored) {
  const byId = new Map(stored.map((d) => [d._id, d]));
  return expected
    .filter(
      (d) => JSON.stringify(canonical(byId.get(d._id) ?? null)) !== JSON.stringify(canonical(d)),
    )
    .map((d) => d._id);
}

/** Fetch documents by id from the dataset (Sanity HTTP API, `doc` endpoint, 100 ids per call). */
export async function fetchDocs(ids, { projectId, dataset, token, fetchImpl = fetch }) {
  const out = [];
  for (let i = 0; i < ids.length; i += 100) {
    const part = ids
      .slice(i, i + 100)
      .map(encodeURIComponent)
      .join(",");
    const res = await fetchImpl(
      `https://${projectId}.api.sanity.io/v${API_VERSION}/data/doc/${dataset}/${part}`,
      { headers: { authorization: `Bearer ${token}` } },
    );
    if (!res.ok) throw new Error(`Sanity answered HTTP ${res.status}`);
    out.push(...((await res.json()).documents ?? []));
  }
  return out;
}

async function main([cmd, file, expectedSha]) {
  // ACA-2150: hash the raw bytes; parse the decoded text.
  const bytes = readFileSync(file);
  const docs = readChangeSet(bytes.toString("utf8"), file);
  if (cmd === "summary") {
    const hash = sha256(bytes);
    const out = process.env.GITHUB_OUTPUT;
    const line = shortLine(docs).replace(/[\r\n]/g, " ");
    if (out) appendFileSync(out, `sha256=${hash}\ncount=${docs.length}\nshort=${line}\n`);
    if (process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, summaryTable(docs, basename(file), hash));
    console.log(`${basename(file)} sha256 ${hash}: ${line}`);
    return 0;
  }
  if (cmd === "same") {
    const hash = sha256(bytes);
    if (!/^[0-9a-f]{64}$/.test(expectedSha ?? ""))
      throw new Error("no approved sha256 to compare with");
    if (hash !== expectedSha) {
      console.log(
        `::error::${basename(file)} is not the approved change set (approved ${expectedSha}, now ${hash})`,
      );
      return 1;
    }
    console.log(`${basename(file)} is the approved change set (sha256 ${hash})`);
    return 0;
  }
  if (cmd === "plan") {
    console.log(`${basename(file)}: ${docs.length} documents will be REPLACED in the dataset:`);
    for (const d of docs)
      console.log(`  ${d._id}  (${d._type}${d.language ? `, ${d.language}` : ""})`);
    return 0;
  }
  if (cmd === "verify") {
    const token = process.env.SANITY_AUTH_TOKEN ?? "";
    if (!token) throw new Error("SANITY_AUTH_TOKEN is not set");
    const stored = await fetchDocs(
      docs.map((d) => d._id),
      {
        projectId: process.env.SANITY_PROJECT_ID || "8h1qe8ww",
        dataset: process.env.SANITY_DATASET || "production",
        token,
      },
    );
    const bad = mismatches(docs, stored);
    if (bad.length) {
      for (const id of bad)
        console.log(`::error::${id}: the dataset does not hold the imported document`);
      return 1;
    }
    console.log(`verified: all ${docs.length} documents in the dataset match ${basename(file)}`);
    return 0;
  }
  throw new Error(
    "usage: content-import.mjs plan|summary|verify <change-set.ndjson> | same <file> <sha256>",
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.log(`::error::${e.message}`);
      process.exit(1);
    },
  );
