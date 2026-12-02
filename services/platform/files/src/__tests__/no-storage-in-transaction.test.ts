import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * F34 pin: the storage (S3 or the fake, up to 60 s a call) is never talked to inside an open
 * database transaction in the video upload and purge modules. The source check finds every
 * storage call in those files and fails when one sits inside a transaction, the way a later edit
 * would put it back. Read, storage, write: three steps.
 *
 * A storage call is a method of the storage seam (`storage.createUpload(`, `.completedSize(`,
 * `.remove(` …) or one of the shared helpers that reach it (`removeVideoObjects(`,
 * `removeFromVideoBucket(`, `createLinksOrDropRow(` …): the skills clip and the match video talk
 * to the storage through those helpers, so a helper call inside a transaction counts the same.
 * A transaction is the callback of a `withTenant(` call, or the row builder handed to
 * `insertPendingUpload(` (it runs inside that function's advisory-lock transaction).
 */

const FILES = [
  "../modules/video/actions/video-upload.action.ts",
  "../modules/video/actions/skill-clip.action.ts",
  "../modules/video/actions/video-job-files.action.ts",
  "../modules/files/listeners/erasure.listener.ts",
];

/** Where the helpers above talk to the storage: they never open a transaction themselves. */
const HELPER_FILES = ["../modules/video/services/video-storage.service.ts"];

const STORAGE_CALLS = [
  /\bstorage\.\w+\(/g,
  /(?<!\bstorage|\bem)\.(?:completedSize|remove|createUpload|stageLocal|removeTenantObjects|countTenantObjects)\(/g,
  /(?<!function )\b(?:removeVideoObjects|removeFromVideoBucket|tryRemoveObjects|removePending|createLinksOrDropRow|completeStoredUpload)\(/g,
];

const TRANSACTIONS = /(?<!function )\b(?:withTenant|insertPendingUpload)\(/g;

/** The [start, end) ranges of every transaction call's argument list (paren matched). */
function transactionRanges(source: string): [number, number][] {
  const ranges: [number, number][] = [];
  for (const m of source.matchAll(TRANSACTIONS)) {
    const open = m.index! + m[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i++) {
      const c = source[i];
      if (c === "(") depth++;
      else if (c === ")" && --depth === 0) {
        ranges.push([open, i]);
        break;
      }
    }
  }
  return ranges;
}

/** Every storage call in `source`, and the ones that sit inside a transaction. */
function storageCalls(file: string, source: string): { calls: number; inside: string[] } {
  const ranges = transactionRanges(source);
  const inside: string[] = [];
  let calls = 0;
  for (const re of STORAGE_CALLS)
    for (const m of source.matchAll(re)) {
      calls++;
      if (ranges.some(([a, b]) => m.index! > a && m.index! < b))
        inside.push(`${file}:${source.slice(0, m.index).split("\n").length} ${m[0]}`);
    }
  return { calls, inside };
}

describe("the storage is never called inside a database transaction", () => {
  for (const file of FILES)
    it(`${file}`, () => {
      const source = readFileSync(join(__dirname, file), "utf8");
      expect(transactionRanges(source).length, "the file opens transactions").toBeGreaterThan(0);
      const { calls, inside } = storageCalls(file, source);
      expect(calls, "the file talks to the storage").toBeGreaterThan(0);
      expect(inside).toEqual([]);
    });

  for (const file of HELPER_FILES)
    it(`${file} never opens a transaction`, () => {
      const source = readFileSync(join(__dirname, file), "utf8");
      expect(source).not.toMatch(/\bwithTenant\(|\.transactional\(|\bgetOrm\(/);
    });

  it("the matcher sees a call placed inside a withTenant callback", () => {
    const bad = "await withTenant(orm, a, async (em) => {\n  await storage.remove(k, 1, 1);\n});";
    expect(storageCalls("bad.ts", bad).inside).toEqual(["bad.ts:2 storage.remove("]);
  });

  it("the matcher sees a helper call placed inside a withTenant callback", () => {
    const bad = "await withTenant(orm, a, async (em) => {\n  await removeVideoObjects(rows);\n});";
    expect(storageCalls("bad.ts", bad).inside).toEqual(["bad.ts:2 removeVideoObjects("]);
  });

  it("the matcher sees a storage call inside an insertPendingUpload row builder", () => {
    const bad =
      "await insertPendingUpload(a, o, p, async (em) => {\n  await storage.assertReady();\n  return row;\n});";
    expect(storageCalls("bad.ts", bad).inside).toEqual(["bad.ts:2 storage.assertReady("]);
  });

  it("the matcher passes the three steps: read, storage, write", () => {
    const good =
      "const rows = await withTenant(orm, a, (em) => find(em));\nconst left = await removeVideoObjects(rows);\nawait withTenant(orm, a, (em) => dropVideoRows(em, t, rows, left));";
    expect(storageCalls("good.ts", good)).toEqual({ calls: 1, inside: [] });
  });
});
