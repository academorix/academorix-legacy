// `pnpm --filter @academorix/docs test`: the spoof matrix of the production publish gate (ACA-2683;
// CTO rulings 29 Nov 2026). An excused page passes only while git proves it again, and WHEN a
// commit entered main is read from main's first-parent history, never from a commit's own author or
// committer date. Each case is one the verifier's fixture (r2-gate.sh) tries; every one runs on a
// throwaway repository (scripts/git-fixture.mjs), never on this repository's history.
//
//   A untouched passes · B uncommitted edit · C edit after the ruling · D backdated commit straight
//   on main · D2 old branch edit fast-forwarded into main after the ruling · E, E2 --no-ff merges
//   (a late one, one dated back after main moved on) · F, F2 rename · G, G2 the list's own settings
//   edited by hand · H frontmatter-only edit · a shallow clone · the callers' default settings
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { gateIssues, LIVE_BEFORE, PRODUCTION_REF } from "../../src/functions/publish-gate.ts";
import {
  excuseStands,
  provesLive,
  RULING,
  readExcused,
  standingExcuses,
} from "../../src/functions/publish-git.mjs";
import { fixtureRepo } from "../git-fixture.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const REL = "pay/invoices/invoices.mdx";
const ENTRY = { path: REL, excusedOn: "2026-11-28", reason: "fixture" };
const LIVE = "Live text.\n";
const pending = { product: "pay", review: "pending" };

/** A fixture whose page was live on main from 20 Nov. */
function liveRepo() {
  const repo = fixtureRepo();
  repo.write(REL, LIVE);
  repo.commit("seed", "2026-11-20");
  return repo;
}
/** What `check-publish` and `next.config.mjs` ask: the entry alone, the settings the list carries. */
const stands = (repo, entry = ENTRY) => excuseStands(repo.content, entry);
/** The gate's answer for the page as the build runs it (no settings passed by hand). */
const gate = (repo, entry = ENTRY) =>
  gateIssues(pending, entry.path, excuseStands(repo.content, entry), [entry]);

test("the list carries the keys the gate reads, and they are the ruling's", () => {
  const list = readExcused();
  assert.deepEqual(Object.keys(list).sort(), ["$comment", "liveBefore", "pages", "productionRef"]);
  assert.equal(list.productionRef, RULING.productionRef);
  assert.equal(list.liveBefore, RULING.liveBefore);
  assert.equal(PRODUCTION_REF, RULING.productionRef);
  assert.equal(LIVE_BEFORE, RULING.liveBefore);
});

test("the callers work without passing the settings by hand (productionRef)", () => {
  const repo = liveRepo();
  // check-publish.mjs and next.config.mjs call these with no settings: the list's own are read.
  assert.equal(excuseStands(repo.content, ENTRY), true);
  assert.deepEqual(standingExcuses(repo.content, [ENTRY]), [REL]);
  // The key is productionRef: the old `ref` key reads nothing, so the gate fails closed.
  assert.equal(excuseStands(repo.content, ENTRY, { ref: "main", liveBefore: "2026-11-29" }), false);
  assert.equal(excuseStands(repo.content, ENTRY, null), false);
  const check = readFileSync(join(app, "scripts", "check-publish.mjs"), "utf8");
  assert.match(check, /excuseStands\(content, entry\)/);
  const next = readFileSync(join(app, "next.config.mjs"), "utf8");
  assert.match(
    next,
    /standingExcuses\(\s*join\(import\.meta\.dirname, "src", "content", "docs"\),?\s*\)/,
  );
});

test("A: an untouched excused page passes", () => {
  const repo = liveRepo();
  assert.equal(stands(repo), true);
  assert.deepEqual(gate(repo), []);
  assert.deepEqual(standingExcuses(repo.content, [ENTRY]), [REL]);
});

test("B: an uncommitted edit fails", () => {
  const repo = liveRepo();
  repo.write(REL, `${LIVE}edit\n`);
  assert.equal(stands(repo), false);
  assert.equal(gate(repo).length, 1);
});

test("C: an edit committed after the ruling fails", () => {
  const repo = liveRepo();
  repo.write(REL, `${LIVE}edit\n`);
  repo.commit("edit after the ruling", "2026-11-30");
  assert.equal(stands(repo), false);
  assert.match(gate(repo)[0], /no longer stands/);
});

test("D: a backdated commit made straight on main fails", () => {
  const repo = liveRepo();
  repo.write(REL, `${LIVE}edit\n`);
  repo.commit("backdated edit on main", "2026-11-27");
  // Its committer date (27 Nov) is before the ruling, but a commit made straight on main has no merge time.
  assert.equal(stands(repo), false);
  assert.equal(gate(repo).length, 1);
  assert.deepEqual(standingExcuses(repo.content, [ENTRY]), []);
});

test("D2: an old branch edit (28 Nov) fast-forwarded into main after the ruling fails", () => {
  const repo = liveRepo();
  repo.branchEdit("old-branch", REL, `${LIVE}branch edit\n`, "2026-11-28");
  repo.git(["merge", "-q", "--ff-only", "old-branch"]);
  assert.equal(stands(repo), false);
  assert.equal(gate(repo).length, 1);
});

test("E: a branch merged --no-ff after the ruling fails", () => {
  const repo = liveRepo();
  repo.branchEdit("old-branch", REL, `${LIVE}branch edit\n`, "2026-11-28");
  repo.merge("old-branch", "2026-12-02");
  assert.equal(stands(repo), false);
});

test("E2: a --no-ff merge dated back after main moved on fails", () => {
  const repo = liveRepo();
  repo.branchEdit("old-branch", REL, `${LIVE}branch edit\n`, "2026-11-28");
  repo.write("other.txt", "main moves on\n");
  repo.commit("main moves on", "2026-11-30");
  // The merge carries 27 Nov, but it entered main after the 30 Nov commit: its time is that one.
  repo.merge("old-branch", "2026-11-27");
  assert.equal(stands(repo), false);
  assert.equal(gate(repo).length, 1);
});

test("a merge into main before the ruling is what production held: it stands", () => {
  const repo = liveRepo();
  repo.branchEdit("cut-on-27", REL, `${LIVE}fixed\n`, "2026-11-27");
  repo.merge("cut-on-27", "2026-11-28");
  assert.equal(stands(repo), true);
  // The same branch merged after the ruling is a change after it.
  const late = liveRepo();
  late.branchEdit("cut-on-27", REL, `${LIVE}fixed\n`, "2026-11-27");
  late.merge("cut-on-27", "2026-11-29");
  assert.equal(stands(late), false, "a merge on the ruling's own day is not before it");
});

test("a plain commit stands only when a later merge before the ruling vouches for it", () => {
  const repo = liveRepo();
  repo.write(REL, `${LIVE}fixed on main\n`);
  repo.commit("direct on main", "2026-11-25");
  assert.equal(stands(repo), false, "nothing vouches for it yet");
  // main takes a merge on 26 Nov, made after the direct commit: the commit entered before it.
  repo.branchEdit("other", "other.txt", "x\n", "2026-11-26");
  repo.merge("other", "2026-11-26");
  assert.equal(stands(repo), true);
  // A plain edit AFTER that merge is vouched by nothing.
  repo.write(REL, `${LIVE}fixed on main\nagain\n`);
  repo.commit("direct again", "2026-11-27");
  assert.equal(stands(repo), false);
});

test("F: a backdated rename fails, with the old entry and with a hand entry for the new path", () => {
  const repo = liveRepo();
  const to = "pay/invoices/invoices-2.mdx";
  repo.git(["mv", join(repo.content, REL), join(repo.content, to)]);
  repo.commit("backdated rename", "2026-11-27");
  assert.equal(stands(repo), false, "F: the old path is gone");
  const byHand = { path: to, excusedOn: "2026-11-28", reason: "by hand" };
  assert.equal(stands(repo, byHand), false, "F2: the new path was never on main before");
  assert.deepEqual(standingExcuses(repo.content, [ENTRY, byHand]), []);
});

test("G: a hand-edited liveBefore or productionRef excuses nothing", () => {
  const repo = liveRepo();
  repo.write(REL, `${LIVE}late edit\n`);
  repo.commit("edit 5 Dec", "2026-12-05");
  const byHand = { path: REL, excusedOn: "2026-12-05", reason: "by hand" };
  // G: liveBefore moved to 6 Dec with an entry for 5 Dec.
  assert.equal(
    excuseStands(repo.content, byHand, { productionRef: "main", liveBefore: "2026-12-06" }),
    false,
  );
  // G2: productionRef switched to another branch.
  repo.git(["branch", "excuse-ref", "HEAD"]);
  assert.equal(
    excuseStands(repo.content, byHand, { productionRef: "excuse-ref", liveBefore: "2026-12-06" }),
    false,
  );
  assert.equal(
    excuseStands(repo.content, ENTRY, {
      productionRef: "excuse-ref",
      liveBefore: RULING.liveBefore,
    }),
    false,
  );
});

test("H: a frontmatter-only edit fails, whatever its updated day", () => {
  const repo = liveRepo();
  repo.write(REL, `---\nupdated: 2026-11-01\n---\n${LIVE}`);
  repo.commit("frontmatter edit", "2026-11-30");
  assert.equal(stands(repo), false);
});

test("a shallow clone proves nothing: its oldest commit is not the repository's first", () => {
  const repo = liveRepo();
  const clone = fixtureRepo();
  const shallow = join(clone.root, "shallow");
  const r = spawnSync("git", ["clone", "-q", "--depth", "1", `file://${repo.root}`, shallow], {
    encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr);
  const dir = join(shallow, "apps", "academorix", "docs", "src", "content", "docs");
  assert.equal(excuseStands(dir, ENTRY), false);
  assert.equal(provesLive(REL, { cwd: dir, ref: "main", liveBefore: "2026-11-29" }), false);
  assert.equal(stands(repo), true, "the full repository still proves it");
});

test("a missing production ref, or a page main never held, proves nothing", () => {
  const repo = liveRepo();
  repo.write("pay/new.mdx", "New.\n");
  repo.commit("new page", "2026-11-30");
  const hand = { path: "pay/new.mdx", excusedOn: "2026-11-28", reason: "by hand" };
  assert.equal(stands(repo, hand), false);
  assert.equal(
    provesLive(REL, { cwd: repo.root, ref: "no-such-ref", liveBefore: "2026-11-29" }),
    false,
  );
  assert.equal(stands(repo, { ...ENTRY, excusedOn: "2099-12-31" }), false, "a far excusedOn");
});
