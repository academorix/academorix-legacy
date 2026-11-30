import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  acceptBatch,
  advance,
  hashOf,
  initRows,
  nextBatch,
  pickTool,
  recordLimit,
  recover,
  report,
  syncSource,
} from "../tracker";

const NOW = "2026-11-25T18:00:00.000Z";
const en = {
  a: "Hello",
  b: "{count, plural, one {# athlete} other {# athletes}}",
  c: "Save {name}",
};

describe("tracker rows", () => {
  it("starts every key waiting with the source hash and the old translation's hash", () => {
    const rows = initRows(en, { a: "مرحبا" }, NOW);
    expect(rows.map((r) => r.status)).toEqual(["waiting", "waiting", "waiting"]);
    expect(rows[0]).toMatchObject({ key: "a", srcHash: hashOf("Hello"), old: hashOf("مرحبا") });
    expect(rows[1]?.old).toBeUndefined();
  });

  it("sends the first waiting keys as one numbered batch and nothing twice", () => {
    const rows = initRows(en, {}, NOW);
    const one = nextBatch(rows, 2, 1, "codex", NOW);
    expect(one.keys).toEqual(["a", "b"]);
    expect(one.rows.filter((r) => r.status === "sent")).toHaveLength(2);
    expect(nextBatch(one.rows, 2, 2, "codex", NOW).keys).toEqual(["c"]);
  });

  it("returns only a batch whose keys are filled and keep the English's ICU arguments", () => {
    const sent = nextBatch(initRows(en, {}, NOW), 3, 1, "codex", NOW).rows;
    const r = acceptBatch(
      sent,
      en,
      {
        a: "مرحبا",
        b: "{count, plural, one {# رياضي} other {# رياضيين}}",
        c: "احفظ {nom}",
        z: "stray",
      },
      1,
      NOW,
    );
    expect(r.accepted).toEqual(["a", "b"]);
    expect(r.rejected.map((x) => x.key).sort()).toEqual(["c", "z"]);
    expect(r.rejected.find((x) => x.key === "c")?.error).toMatch(/ICU arguments differ/);
    expect(report(r.rows)).toMatchObject({ returned: 2, sent: 1 });
  });

  it("puts sent rows with no returned file back to waiting after a restart", () => {
    const sent = nextBatch(initRows(en, {}, NOW), 3, 7, "chatgpt", NOW).rows;
    expect(recover(sent, new Set([7]), NOW).reset).toBe(0);
    const r = recover(sent, new Set(), NOW);
    expect(r.reset).toBe(3);
    expect(r.rows.every((x) => x.status === "waiting" && x.batch === undefined)).toBe(true);
  });

  it("follows a changed English text, a new key and a removed key", () => {
    const done = acceptBatch(
      nextBatch(initRows(en, {}, NOW), 1, 1, "codex", NOW).rows,
      en,
      { a: "x" },
      1,
      NOW,
    ).rows;
    const r = syncSource(done, { a: "Hello there", b: en.b, d: "New" }, NOW);
    expect(r).toMatchObject({ reset: 1, added: 1, dropped: 1 });
    expect(r.rows.find((x) => x.key === "a")?.status).toBe("waiting");
  });

  it("lets a person move rows on one step at a time, never skipping", () => {
    const returned = acceptBatch(
      nextBatch(initRows({ a: "Hello" }, {}, NOW), 1, 1, "codex", NOW).rows,
      { a: "Hello" },
      { a: "مرحبا" },
      1,
      NOW,
    ).rows;
    expect(advance(returned, ["a"], "approved", "Dina", NOW).moved).toBe(0);
    const checked = advance(returned, ["a"], "checked", "Dina", NOW).rows;
    const reviewed = advance(checked, ["a"], "reviewed", "Dina", NOW).rows;
    const approved = advance(reviewed, ["a"], "approved", "Dina", NOW);
    expect(approved.rows[0]).toMatchObject({ status: "approved", reviewer: "Dina" });
  });
});

describe("tool limits", () => {
  it("uses Codex, then ChatGPT when Codex is parked, then waits for the earliest reset", () => {
    expect(pickTool({}, NOW)).toEqual({ tool: "codex" });
    const codexOut = recordLimit({}, "codex", "2026-11-25T19:10:00.000Z");
    expect(pickTool(codexOut, NOW)).toEqual({ tool: "chatgpt" });
    const bothOut = recordLimit(codexOut, "chatgpt", "2026-11-25T20:00:00.000Z");
    expect(pickTool(bothOut, NOW)).toEqual({ wait: "2026-11-25T19:10:00.000Z" });
    expect(pickTool(bothOut, "2026-11-25T19:11:00.000Z")).toEqual({ tool: "codex" });
  });
});

describe("tracker.mjs survives a restart", () => {
  it("keeps the batch it sent, and the next run resumes from the files", () => {
    const dir = mkdtempSync(join(tmpdir(), "tracker-"));
    try {
      const run = (...a: string[]) =>
        execFileSync("node", ["scripts/tracker.mjs", "--state", dir, ...a], {
          encoding: "utf8",
          cwd: join(__dirname, "..", "..", "..", ".."),
        });
      expect(run("init", "ar")).toMatch(/ar: \d+ rows/);
      expect(run("next", "ar", "--size", "5")).toMatch(/batch 1, 5 keys, tool codex/);
      // the session dies here: nothing was returned. A fresh run recovers, then sends the same keys again.
      expect(run("recover", "ar")).toMatch(/5 sent rows without a returned file/);
      const first = JSON.parse(readFileSync(join(dir, "batches", "ar", "0001.in.json"), "utf8"));
      expect(run("next", "ar", "--size", "5")).toMatch(/batch 2, 5 keys/);
      const again = JSON.parse(readFileSync(join(dir, "batches", "ar", "0002.in.json"), "utf8"));
      expect(Object.keys(again)).toEqual(Object.keys(first));
      writeFileSync(
        join(dir, "batches", "ar", "0002.out.json"),
        JSON.stringify(Object.fromEntries(Object.keys(again).map((k) => [k, again[k]]))),
      );
      expect(run("accept", "ar", "2")).toMatch(/5 returned, 0 rejected/);
      expect(run("report", "ar")).toMatch(/returned 5/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
