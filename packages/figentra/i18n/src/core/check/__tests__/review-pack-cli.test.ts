import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, describe, expect, it } from "vitest";

import { ACADEMORIX_LOCALES } from "../../definitions/locales";
import { REVIEW_COLUMNS, REVIEW_KINDS, reviewLocales } from "../review-pack";

/*
 * `scripts/review-pack.mjs` on the real tree (ACA-2753): it writes a pack for exactly the
 * languages the review records mark non-native, the rows come in the promised order, two runs give
 * the same bytes. Each run reads the product catalogues and the landing snapshot, a few seconds.
 */

const PKG = fileURLToPath(new URL("../../../../", import.meta.url));
const SCRIPT = join(PKG, "scripts", "review-pack.mjs");
const work = mkdtempSync(join(tmpdir(), "review-pack-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

const run = (out: string, ...args: string[]) =>
  spawnSync(process.execPath, [SCRIPT, "--out", out, ...args], { encoding: "utf8" });
const files = (dir: string) => readdirSync(dir).sort();
const read = (dir: string, name: string) => readFileSync(join(dir, name), "utf8");

/** A small RFC 4180 reader: quoted fields, doubled quotes, line breaks inside quotes. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  return rows;
}

const first = join(work, "first");
const second = join(work, "second");
const one = join(work, "one");
const stale = join(work, "stale");
const expected = reviewLocales(ACADEMORIX_LOCALES);

describe("scripts/review-pack.mjs on the real tree", () => {
  it("writes a pack for exactly the languages the records mark non-native, and a README", () => {
    const r = run(first);
    expect(r.status, r.stderr).toBe(0);
    expect(files(first)).toEqual([...expected.map((c) => `${c}.csv`), "README.md"].sort());
    // the records, not a list: the native languages and the pseudo-locales are out
    for (const code of ["en", "ar", "en-XA", "ar-XB"])
      expect(files(first)).not.toContain(`${code}.csv`);
    for (const code of expected)
      expect(ACADEMORIX_LOCALES.get(code).review, code).not.toBe("native");
    expect(expected.length).toBeGreaterThan(0);
  }, 180_000);

  it("writes the header and then legal, consent and hosting claims before ordinary text", () => {
    for (const code of expected) {
      const [header, ...rows] = parseCsv(read(first, `${code}.csv`));
      expect(header, code).toEqual([...REVIEW_COLUMNS]);
      expect(
        rows.every((r) => r.length === REVIEW_COLUMNS.length),
        code,
      ).toBe(true);
      const ranks = rows.map((r) => REVIEW_KINDS.findIndex((k) => k === r[4]));
      expect(ranks.includes(-1), `${code}: an unknown kind`).toBe(false);
      expect(ranks, code).toEqual([...ranks].sort((a, b) => a - b));
      expect(new Set(rows.map((r) => r[4])), code).toEqual(new Set(REVIEW_KINDS));
      expect(
        rows.every((r) => ["machine", "english_shown"].includes(r[5] ?? "")),
        code,
      ).toBe(true);
    }
    // Parses every language's pack in-process (one CSV per non-native language, the whole catalogue
    // and the landing each): over 5 s on a loaded box, so it gets the same allowance as its siblings.
  }, 60_000);

  it("covers every key of the English catalogue and the landing, with a place for each", () => {
    const en: Record<string, string> = JSON.parse(
      readFileSync(join(PKG, "assets", "lang", "en.json"), "utf8"),
    );
    const rows = parseCsv(read(first, "de.csv")).slice(1);
    const product = rows.filter((r) => !(r[0] ?? "").startsWith("landing:"));
    expect(product.map((r) => r[0]).sort()).toEqual(Object.keys(en).sort());
    expect(rows.some((r) => (r[0] ?? "").startsWith("landing:"))).toBe(true);
    expect(rows.every((r) => (r[3] ?? "") !== "")).toBe(true);
    for (const r of product.slice(0, 50)) expect(r[1]).toBe(en[r[0] ?? ""]);
  });

  it("gives the same bytes on a second run", () => {
    const r = run(second);
    expect(r.status, r.stderr).toBe(0);
    expect(files(second)).toEqual(files(first));
    for (const name of files(first))
      expect(read(second, name) === read(first, name), name).toBe(true);
  }, 180_000);

  it("writes one language with --lang, the same bytes as in a full run, and refuses a native one", () => {
    const [code] = expected;
    expect(code).toBeDefined();
    const r = run(one, "--lang", code ?? "");
    expect(r.status, r.stderr).toBe(0);
    expect(files(one)).toEqual([`${code}.csv`, "README.md"].sort());
    expect(read(one, `${code}.csv`) === read(first, `${code}.csv`)).toBe(true);
    const native = run(join(work, "native"), "--lang", "ar");
    expect(native.status).not.toBe(0);
    expect(native.stderr).toContain("gets no review pack");
  }, 180_000);

  it("removes the pack of a language that is no longer non-native, but not on a --lang run", () => {
    mkdirSync(stale, { recursive: true });
    writeFileSync(join(stale, "xx.csv"), "left over\n");
    writeFileSync(join(stale, "notes.txt"), "mine\n");
    const partial = run(stale, "--lang", expected[0] ?? "");
    expect(partial.status, partial.stderr).toBe(0);
    expect(files(stale)).toContain("xx.csv");
    const full = run(stale);
    expect(full.status, full.stderr).toBe(0);
    expect(files(stale)).not.toContain("xx.csv");
    expect(files(stale)).toContain("notes.txt");
  }, 240_000);
});
