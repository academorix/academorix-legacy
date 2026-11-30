#!/usr/bin/env node
// Key-wise three-way merge for JSON objects: package.json files and the locale catalogues (goal 1, 18 Nov).
//
//   node packages/academorix/cli/bin/academorix.mjs merge drivers <base> <ours> <theirs> [-o <out>]   merge, print (or write) the result
//   node packages/academorix/cli/bin/academorix.mjs merge drivers --driver %O %A %B %P               git merge driver: writes the result to %A
//   node packages/academorix/cli/bin/academorix.mjs merge drivers --generated %O %A %B %P            git merge driver for generated files:
//                                                                        keeps ours, says to regenerate
//   node packages/academorix/cli/bin/academorix.mjs merge drivers --install                          register both drivers in this clone's
//                                                                        git config (attributes: .gitattributes)
//
// Rules, per key, recursing into objects present as objects on every side that has the key:
//   - unchanged on one side: the other side's value (an addition, a change or a deletion) wins;
//   - changed the same way on both sides: that value;
//   - changed differently on both sides (or deleted on one, changed on the other): a CONFLICT.
// Arrays and other values are compared whole. Key order: ours, with a key only theirs added placed right after
// the key it follows in theirs, so a sorted catalogue stays sorted. Output: ours' indentation and final newline.
//
// Exit 0 when clean; 1 with the conflicting key paths on stderr, the file then holding ours' value for each of
// them (git marks it conflicted); 2 on a usage or parse error.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ABSENT = Symbol("absent");

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const has = (o, k) => isObject(o) && Object.prototype.hasOwnProperty.call(o, k);
const at = (o, k) => (has(o, k) ? o[k] : ABSENT);

/** Deep equality of JSON values (key order does not count). */
export function same(a, b) {
  if (a === b) return true;
  if (a === ABSENT || b === ABSENT) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => same(x, b[i]));
  }
  if (isObject(a) && isObject(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => has(b, k) && same(a[k], b[k]));
  }
  return false;
}

/** Keys of ours in order, with keys only theirs has inserted after their predecessor in theirs. */
function orderedKeys(ours, theirs, keep) {
  const out = Object.keys(isObject(ours) ? ours : {});
  const t = Object.keys(isObject(theirs) ? theirs : {});
  t.forEach((k, i) => {
    if (out.includes(k) || !keep(k)) return;
    let j = i - 1;
    while (j >= 0 && !out.includes(t[j])) j--;
    out.splice(j < 0 ? 0 : out.indexOf(t[j]) + 1, 0, k);
  });
  return out;
}

/**
 * Three-way merge of JSON values. Returns `{ value, conflicts }`: `value` holds the merged result (ours' value
 * where a key conflicts; `ABSENT` never leaks out of the top level), `conflicts` the key paths in conflict.
 */
export function mergeJson(base, ours, theirs, path = []) {
  if (same(ours, theirs)) return { value: ours, conflicts: [] };
  if (same(base, ours)) return { value: theirs, conflicts: [] };
  if (same(base, theirs)) return { value: ours, conflicts: [] };
  if (!(isObject(ours) && isObject(theirs) && (base === ABSENT || isObject(base))))
    return { value: ours, conflicts: [path.join(".") || "(the whole file)"] };
  const conflicts = [];
  const merged = {};
  const keys = new Set([...Object.keys(ours), ...Object.keys(theirs)]);
  const values = new Map();
  for (const k of keys) {
    const r = mergeJson(at(base, k), at(ours, k), at(theirs, k), [...path, k]);
    conflicts.push(...r.conflicts);
    values.set(k, r.value);
  }
  const kept = (key) => values.get(key) !== ABSENT;
  for (const k of orderedKeys(ours, theirs, kept)) if (kept(k)) merged[k] = values.get(k);
  return { value: merged, conflicts };
}

/** The indentation ours uses (two spaces when it cannot tell) and whether it ends with a newline. */
export function styleOf(text) {
  const m = /^\{\s*\n([ \t]+)"/.exec(text);
  return { indent: m ? m[1] : "  ", newline: text.endsWith("\n") };
}

/** Merge three JSON texts; returns `{ text, conflicts }`, `text` written in ours' style. */
export function mergeTexts(baseText, oursText, theirsText) {
  const parse = (t, side) => {
    if (t.trim() === "") return side === "base" ? ABSENT : {};
    return JSON.parse(t);
  };
  const { value, conflicts } = mergeJson(
    parse(baseText, "base"),
    parse(oursText, "ours"),
    parse(theirsText, "theirs"),
  );
  const { indent, newline } = styleOf(oursText);
  return { text: JSON.stringify(value, null, indent) + (newline ? "\n" : ""), conflicts };
}

const read = (p) => {
  try {
    return readFileSync(p, "utf8");
  } catch {
    return ""; // git passes an empty file for a side that does not have it
  }
};

function main(argv) {
  const [mode, ...rest] = argv;
  if (mode === "--install") {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
    const self = "node packages/academorix/cli/bin/academorix.mjs merge drivers";
    const set = (k, v) => execFileSync("git", ["-C", root, "config", k, v]);
    set(
      "merge.json-keys.name",
      "key-wise JSON merge (packages/academorix/cli/src/core/scripts/merge/json-merge.script.mjs)",
    );
    set("merge.json-keys.driver", `${self} --driver %O %A %B %P`);
    set("merge.generated.name", "generated file: keep ours, then pnpm academorix merge regen");
    set("merge.generated.driver", `${self} --generated %O %A %B %P`);
    process.stdout.write("merge drivers json-keys and generated registered in this clone\n");
    return 0;
  }
  if (mode === "--generated") {
    const [, , , name] = rest;
    process.stderr.write(
      `generated file ${name ?? ""}: kept ours; run \`pnpm academorix merge regen\` before committing the merge\n`,
    );
    return 0;
  }
  if (mode === "--driver") {
    const [base, ours, theirs, name] = rest;
    if (!base || !ours || !theirs) return usage();
    try {
      const r = mergeTexts(read(base), read(ours), read(theirs));
      writeFileSync(ours, r.text);
      for (const c of r.conflicts)
        process.stderr.write(`json-merge: ${name ?? ours}: conflict at ${c}\n`);
      return r.conflicts.length ? 1 : 0;
    } catch (e) {
      process.stderr.write(`json-merge: ${name ?? ours}: ${e instanceof Error ? e.message : e}\n`);
      return 1; // leave ours untouched; git marks the file conflicted
    }
  }
  const files = argv.filter((a, i) => !a.startsWith("-") && argv[i - 1] !== "-o");
  const o = argv.indexOf("-o");
  if (files.length !== 3) return usage();
  try {
    const r = mergeTexts(read(files[0]), read(files[1]), read(files[2]));
    if (o >= 0) writeFileSync(argv[o + 1], r.text);
    else process.stdout.write(r.text);
    for (const c of r.conflicts) process.stderr.write(`json-merge: conflict at ${c}\n`);
    return r.conflicts.length ? 1 : 0;
  } catch (e) {
    process.stderr.write(`json-merge: ${e instanceof Error ? e.message : e}\n`);
    return 2;
  }
}

function usage() {
  process.stderr.write(
    "usage: json-merge.mjs <base> <ours> <theirs> [-o out] | --driver %O %A %B %P | --generated %O %A %B %P | --install\n",
  );
  return 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));
