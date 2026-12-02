#!/usr/bin/env node
/*
 * Translation tracker (ACA-2354): `node scripts/tracker.mjs <command>`; state lives under /work/state/i18n-tracker
 * (override with --state DIR), so a restart, a crash or a usage limit loses at most the batch in flight.
 *   init <lang>               rows for every English key, the current catalogue copied to backup/ (once)
 *   sync <lang>               follow the English: changed text → waiting, new keys added, gone keys dropped
 *   next <lang> [--size 200]  the next waiting keys become batches/<lang>/NNNN.in.json (marked sent); picks the tool
 *   accept <lang> <batch>     checks batches/<lang>/NNNN.out.json (same keys, same ICU arguments) → returned
 *   recover <lang>            after a restart: sent rows with no out file go back to waiting
 *   advance <lang> <checked|reviewed|approved> <reviewer> [keys.json]   a person moves rows on (all keys when omitted)
 *   limit <codex|chatgpt> <ISO time>   park a tool until its limit resets
 *   report [lang]             counts per language and status
 * Files are written to a temp name and renamed, and every change is appended to journal.jsonl.
 */
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { readCatalogue } from "./catalogue-parts.mjs";

import {
  acceptBatch,
  advance,
  initRows,
  nextBatch,
  pickTool,
  recordLimit,
  recover,
  report,
  syncSource,
} from "../src/core/check/tracker.ts";

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const [, value] = args.splice(i, 2);
  return value;
};
const state = flag("state", "/work/state/i18n-tracker");
const size = Number(flag("size", "200"));
const [cmd, a, b, c, d] = args;
const now = new Date().toISOString();

const readJson = (p, fallback) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : fallback);
const writeAtomic = (p, text) => {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(`${p}.tmp`, text);
  renameSync(`${p}.tmp`, p);
};
const rowsPath = (lang) => join(state, `${lang}.jsonl`);
const loadRows = (lang) => {
  if (!existsSync(rowsPath(lang))) fail(`no tracker for ${lang}: run init first`);
  return readFileSync(rowsPath(lang), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
};
const saveRows = (lang, rows) =>
  writeAtomic(rowsPath(lang), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
const journal = (event) => {
  mkdirSync(state, { recursive: true });
  appendFileSync(join(state, "journal.jsonl"), JSON.stringify({ at: now, ...event }) + "\n");
};
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};
// A language's strings are its main file and its parts (scripts/catalogue-parts.mjs).
const source = () => readCatalogue(pkg, "en");
const batchFile = (lang, n, kind) =>
  join(state, "batches", lang, `${String(n).padStart(4, "0")}.${kind}.json`);
const batchNumbers = (lang, kind) => {
  const dir = join(state, "batches", lang);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(`.${kind}.json`))
    .map((f) => Number(f.slice(0, 4)));
};

if (cmd === "init") {
  if (existsSync(rowsPath(a))) fail(`${a} is already tracked (use sync)`);
  const backupPath = join(pkg, "assets", "lang", `${a}.json`);
  const backup = existsSync(backupPath) ? readCatalogue(pkg, a) : {};
  writeAtomic(join(state, "backup", `${a}.json`), JSON.stringify(backup, null, 2) + "\n");
  saveRows(a, initRows(source(), backup, now));
  journal({ cmd, lang: a });
  console.log(
    `${a}: ${Object.keys(source()).length} rows, backup of ${Object.keys(backup).length} strings kept`,
  );
} else if (cmd === "sync") {
  const r = syncSource(loadRows(a), source(), now);
  saveRows(a, r.rows);
  journal({ cmd, lang: a, reset: r.reset, added: r.added, dropped: r.dropped });
  console.log(`${a}: ${r.reset} back to waiting, ${r.added} added, ${r.dropped} dropped`);
} else if (cmd === "next") {
  const limits = readJson(join(state, "state.json"), {});
  const pick = pickTool(limits, now);
  if ("wait" in pick) {
    console.log(`both tools are parked; the earliest reset is ${pick.wait}`);
    process.exit(2);
  }
  const rows = loadRows(a);
  const batch = Math.max(0, ...rows.map((r) => r.batch ?? 0), ...batchNumbers(a, "in")) + 1;
  const r = nextBatch(rows, size, batch, pick.tool, now);
  if (r.keys.length === 0) {
    console.log(`${a}: nothing waiting`);
    process.exit(0);
  }
  const src = source();
  writeAtomic(
    batchFile(a, batch, "in"),
    JSON.stringify(Object.fromEntries(r.keys.map((k) => [k, src[k]])), null, 2) + "\n",
  );
  saveRows(a, r.rows);
  journal({ cmd, lang: a, batch, tool: pick.tool, keys: r.keys.length });
  console.log(
    `${a}: batch ${batch}, ${r.keys.length} keys, tool ${pick.tool}: ${batchFile(a, batch, "in")}`,
  );
} else if (cmd === "accept") {
  const n = Number(b);
  const returned = readJson(batchFile(a, n, "out"), null);
  if (!returned) fail(`no out file: ${batchFile(a, n, "out")}`);
  const r = acceptBatch(loadRows(a), source(), returned, n, now);
  saveRows(a, r.rows);
  journal({ cmd, lang: a, batch: n, accepted: r.accepted.length, rejected: r.rejected.length });
  for (const x of r.rejected.slice(0, 20)) console.log(`  rejected ${x.key}: ${x.error}`);
  console.log(
    `${a} batch ${n}: ${r.accepted.length} returned, ${r.rejected.length} rejected (they stay sent: fix and accept again, or recover)`,
  );
  if (r.rejected.length) process.exit(1);
} else if (cmd === "recover") {
  const r = recover(loadRows(a), new Set(batchNumbers(a, "out")), now);
  saveRows(a, r.rows);
  journal({ cmd, lang: a, reset: r.reset });
  console.log(`${a}: ${r.reset} sent rows without a returned file are waiting again`);
} else if (cmd === "advance") {
  const rows = loadRows(a);
  const keys = d ? JSON.parse(readFileSync(d, "utf8")) : rows.map((r) => r.key);
  const r = advance(rows, keys, b, c, now);
  saveRows(a, r.rows);
  journal({ cmd, lang: a, to: b, reviewer: c, moved: r.moved });
  console.log(`${a}: ${r.moved} rows are now ${b} (reviewer ${c})`);
} else if (cmd === "limit") {
  const limits = recordLimit(readJson(join(state, "state.json"), {}), a, b);
  writeAtomic(join(state, "state.json"), JSON.stringify(limits, null, 2) + "\n");
  journal({ cmd, tool: a, until: b });
  console.log(`${a} is parked until ${b}`);
} else if (cmd === "report") {
  const langs = a
    ? [a]
    : readdirSync(state)
        .filter((f) => f.endsWith(".jsonl") && f !== "journal.jsonl")
        .map((f) => f.slice(0, -6));
  for (const lang of langs) {
    const counts = report(loadRows(lang));
    console.log(
      `${lang.padEnd(8)} ${Object.entries(counts)
        .map(([s, n]) => `${s} ${n}`)
        .join(" · ")}`,
    );
  }
} else
  fail("usage: tracker.mjs init|sync|next|accept|recover|advance|limit|report (see the header)");
