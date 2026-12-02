#!/usr/bin/env node
/* ACA-2108 piece 2: the content import plans, refuses bad change sets and verifies what the dataset holds. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

import {
  canonical,
  FILE_NAME,
  fetchDocs,
  mismatches,
  readChangeSet,
  sha256,
  shortLine,
  summaryTable,
} from "../../src/core/scripts/ci/content-import.script.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const line = (o) => JSON.stringify(o);

test("a change set lists its documents", () => {
  const docs = readChangeSet(
    [
      line({ _id: "legal-terms", _type: "legal" }),
      line({ _id: "legal-terms-ar", _type: "legal", language: "ar" }),
      "",
    ].join("\n"),
    "apps/academorix/cms/seed/change-legal-v1.ndjson",
  );
  assert.deepEqual(
    docs.map((d) => d._id),
    ["legal-terms", "legal-terms-ar"],
  );
});

test("refused: a file that isn't a change set, drafts, system documents, duplicates, empty", () => {
  const ok = line({ _id: "a", _type: "legal" });
  assert.throws(() => readChangeSet(ok, "seed/landing.ndjson"), /not a seed change set/);
  assert.throws(() => readChangeSet(ok, "seed/change-../x.ndjson"), /not a seed change set/);
  for (const [id, type] of [
    ["drafts.a", "legal"],
    ["versions.rTwo.a", "legal"],
    ["system.group.x", "legal"],
    ["_.groups.x", "legal"],
    ["a", "system.group"],
    ["a", "sanity.imageAsset"],
    ["a", "sanity.fileAsset"],
  ])
    assert.throws(
      () => readChangeSet(line({ _id: id, _type: type }), "change-x.ndjson"),
      /draft, version or system/,
      `${id} / ${type}`,
    );
  // The file name must match as a whole string, not one line of it.
  assert.throws(() => readChangeSet(ok, "change-a.ndjson\nx"), /not a seed change set/);
  assert.throws(() => readChangeSet(`${ok}\n${ok}`, "change-x.ndjson"), /twice/);
  assert.throws(() => readChangeSet("\n", "change-x.ndjson"), /empty/);
  assert.throws(() => readChangeSet("{nope", "change-x.ndjson"), /not JSON/);
});

test("verify compares content, ignoring the fields Sanity writes itself", () => {
  const file = [
    { _id: "a", _type: "legal", title: "T", sections: [{ b: 1, a: 2 }] },
    { _id: "b", _type: "legal", title: "U" },
  ];
  const stored = [
    {
      _id: "a",
      _type: "legal",
      _rev: "r1",
      _updatedAt: "x",
      sections: [{ a: 2, b: 1 }],
      title: "T",
    },
    { _id: "b", _type: "legal", title: "old" },
  ];
  assert.deepEqual(mismatches(file, stored), ["b"]);
  assert.deepEqual(mismatches(file, stored.slice(0, 1)), ["b"]);
  assert.deepEqual(canonical({ _rev: 1, b: 1, a: 2 }), { a: 2, b: 1 });
});

test("fetchDocs reads the dataset by id with the token, 100 ids per call, and fails loudly", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, auth: init.headers.authorization });
    return new Response(JSON.stringify({ documents: [{ _id: "a" }] }), { status: 200 });
  };
  const ids = Array.from({ length: 150 }, (_, i) => `d${i}`);
  await fetchDocs(ids, { projectId: "p1", dataset: "production", token: "t", fetchImpl });
  assert.equal(calls.length, 2);
  assert.match(
    calls[0].url,
    /^https:\/\/p1\.api\.sanity\.io\/v2025-09-01\/data\/doc\/production\/d0,d1,/,
  );
  assert.equal(calls[0].auth, "Bearer t");
  await assert.rejects(
    fetchDocs(["a"], {
      projectId: "p",
      dataset: "production",
      token: "t",
      fetchImpl: async () => new Response("", { status: 403 }),
    }),
    /HTTP 403/,
  );
});

test("the workflow: main only, approval first, production environment, hosted, plan before import, verify after", () => {
  const wf = parse(readFileSync(join(repo, ".github", "workflows", "content-import.yml"), "utf8"));
  assert.deepEqual(Object.keys(wf.on), ["workflow_dispatch"]);
  const job = wf.jobs.import;
  assert.equal(job["runs-on"], "ubuntu-latest");
  assert.equal(job.environment, "production");
  assert.ok(job.needs.includes("approve-production"));
  assert.match(job.if, /needs\.approve-production\.result == 'success'/);
  assert.match(job.if, /github\.ref == 'refs\/heads\/main'/);
  assert.equal(wf.jobs["approve-production"].uses, "./.github/workflows/approve-production.yml");
  const runs = job.steps.map((s) => s.run ?? "").join("\n");
  const at = (re) => runs.search(re);
  assert.ok(at(/content-import plan/) >= 0 && at(/content-import plan/) < at(/dataset import/));
  assert.ok(at(/dataset import/) < at(/content-import verify/));
  assert.match(runs, /--replace/);
  assert.doesNotMatch(JSON.stringify(wf), /SANITY_WRITE_TOKEN[^}]*echo/);
});

test("the plan line for the approval issue groups languages and stays short", () => {
  const docs = [
    { _id: "legal-terms", _type: "legal" },
    { _id: "legal-terms-ar", _type: "legal", language: "ar" },
    { _id: "legal-terms-ru", _type: "legal", language: "ru" },
    { _id: "legal-dpa", _type: "legal" },
  ];
  assert.equal(shortLine(docs), "4 documents: legal-terms (en, ar, ru), legal-dpa (en)");
  const many = Array.from({ length: 80 }, (_, i) => ({ _id: `page-number-${i}`, _type: "page" }));
  const longLine = shortLine(many);
  assert.ok(
    longLine.length <= 300 && longLine.endsWith(", …") && longLine.startsWith("80 documents: "),
  );
  const table = summaryTable(docs, "change-legal-v1.ndjson", sha256("x"));
  assert.match(table, /4 documents will be \*\*replaced\*\*/);
  assert.match(table, /\| `legal-terms-ru` \| legal \| ru \|/);
});

test("the workflow: plan before the approval, its line on the issue, and the import checks the sha256", () => {
  const wf = parse(readFileSync(join(repo, ".github", "workflows", "content-import.yml"), "utf8"));
  const plan = wf.jobs.plan;
  assert.deepEqual(plan.needs, ["check"]);
  assert.equal(plan["runs-on"], "ubuntu-latest");
  assert.equal(plan.environment, undefined);
  assert.doesNotMatch(JSON.stringify(plan), /secrets\./);
  assert.ok(plan.steps.some((st) => /content-import summary/.test(st.run ?? "")));
  assert.ok(wf.jobs["approve-production"].needs.includes("plan"));
  assert.match(wf.jobs["approve-production"].with.what, /needs\.plan\.outputs\.short/);
  assert.match(wf.jobs["approve-production"].with.what, /#summary/);
  const imp = wf.jobs.import;
  assert.ok(imp.needs.includes("plan"));
  assert.match(imp.env.APPROVED_SHA256, /needs\.plan\.outputs\.sha256/);
  const runs = imp.steps.map((st) => st.run ?? "");
  const same = runs.findIndex((r) => /content-import same/.test(r));
  const imported = runs.findIndex((r) => /dataset import/.test(r));
  assert.ok(same >= 0 && same < imported, "the sha256 check runs before the import");
});

test("sha256 is of the raw bytes: a byte the UTF-8 decoder would replace still changes the hash", () => {
  const a = Buffer.from([0x7b, 0x7d, 0xff]);
  const b = Buffer.from([0x7b, 0x7d, 0xfe]);
  // Both decode to the same text ("{}" + U+FFFD), so a hash of the text could not tell them apart.
  assert.equal(a.toString("utf8"), b.toString("utf8"));
  assert.notEqual(sha256(a), sha256(b));
  assert.match(sha256(a), /^[0-9a-f]{64}$/);
});

test("the workflow: the file name check matches the whole string, and a re-run needs a fresh /approve", () => {
  const wf = parse(readFileSync(join(repo, ".github", "workflows", "content-import.yml"), "utf8"));
  const check = wf.jobs.check.steps.find((st) => /change-set file name/.test(st.name ?? ""));
  assert.equal(check.shell, "bash");
  assert.match(check.run, /\[\[ "\$FILE" =~ \$re \]\]/);
  assert.ok(check.run.includes(`re='${FILE_NAME.source}'`), "the same pattern as FILE_NAME");
  assert.doesNotMatch(check.run, /grep/);
  // The refusal never echoes the input (a newline in it could carry a workflow command).
  assert.doesNotMatch(check.run, /not a seed change set: \$FILE/);
  const steps = wf.jobs.import.steps;
  assert.match(steps[0].run ?? "", /GITHUB_RUN_ATTEMPT" = "1"/, "the re-run guard comes first");
});
