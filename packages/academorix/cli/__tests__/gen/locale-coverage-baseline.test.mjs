// node --test packages/academorix/cli/__tests__/gen/locale-coverage-baseline.test.mjs  (pnpm locales:baseline:test)
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import {
  BASELINE_PATH,
  BASELINE_VERSION,
  ROOT,
  baselineShapeProblems,
  buildBaseline,
  compareToBaseline,
  errorKey,
  ratchetProblems,
  readBaseline,
  readBaselineAt,
  render,
} from "../../src/core/scripts/deploy/locale-coverage-baseline.mjs";

const MISSING_FR = 'locales/fr.json: missing "console.a"';
const MISSING_ES = 'locales/es.json: missing "console.b"';
const HARD_CODED = (line) => `apps/academorix/console/src/x.tsx:${line} hard-coded text: "Save"`;

const doc = (errors) => buildBaseline({ previous: null, errors });

test("an error is known by its text; a place's line number is dropped, a catalogue line is kept", () => {
  assert.equal(
    errorKey(HARD_CODED(12)),
    'apps/academorix/console/src/x.tsx hard-coded text: "Save"',
  );
  assert.equal(errorKey(HARD_CODED(12)), errorKey(HARD_CODED(40)));
  assert.equal(errorKey(`  ${MISSING_FR}  `), MISSING_FR);
  assert.equal(
    errorKey('locales/ar.json: "k" uses {a}, the source uses {b}'),
    'locales/ar.json: "k" uses {a}, the source uses {b}',
  );
});

test("the same errors as the baseline pass, even when a known one moved within its file", () => {
  const baseline = doc([MISSING_FR, HARD_CODED(12)]);
  assert.deepEqual(ratchetProblems({ baseline, errors: [HARD_CODED(30), MISSING_FR] }), []);
});

test("an error the baseline does not hold fails, and so does a second copy of a known one", () => {
  const baseline = doc([MISSING_FR, HARD_CODED(12)]);
  const added = compareToBaseline({ baseline, errors: [MISSING_FR, MISSING_ES, HARD_CODED(12)] });
  assert.deepEqual(added.newErrors, [MISSING_ES]);
  const twice = compareToBaseline({ baseline, errors: [MISSING_FR, HARD_CODED(1), HARD_CODED(2)] });
  assert.deepEqual(twice.newErrors, ['apps/academorix/console/src/x.tsx hard-coded text: "Save"']);
  assert.deepEqual(
    ratchetProblems({ baseline, errors: [MISSING_FR, MISSING_ES, HARD_CODED(12)] }),
    [`new locale-coverage error (not in the baseline): ${MISSING_ES}`],
  );
});

test("with a zero baseline any error fails", () => {
  assert.equal(ratchetProblems({ baseline: doc([]), errors: [MISSING_FR] }).length, 1);
  assert.deepEqual(ratchetProblems({ baseline: doc([]), errors: [] }), []);
});

test("a fixed error is reported and does not fail", () => {
  const baseline = doc([MISSING_FR, MISSING_ES]);
  const r = compareToBaseline({ baseline, errors: [MISSING_FR] });
  assert.deepEqual(r.fixed, [MISSING_ES]);
  assert.deepEqual(r.newErrors, []);
  assert.equal(r.count, 1);
  assert.equal(r.baselineCount, 2);
  assert.deepEqual(ratchetProblems({ baseline, errors: [MISSING_FR] }), []);
});

test("the baseline only goes down: a count above the base revision's fails", () => {
  const base = doc([MISSING_FR]);
  const raised = doc([MISSING_FR, MISSING_ES]);
  const problems = ratchetProblems({ baseline: raised, errors: [MISSING_FR, MISSING_ES], base });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /rose from 1 to 2: the baseline only goes down/);
  assert.deepEqual(ratchetProblems({ baseline: base, errors: [MISSING_FR], base: raised }), []);
  assert.deepEqual(ratchetProblems({ baseline: base, errors: [MISSING_FR], base: null }), []);
});

test("a missing or self-contradicting baseline fails", () => {
  assert.match(ratchetProblems({ baseline: null, errors: [] })[0], /is missing/);
  const wrongCount = { ...doc([MISSING_FR]), count: 0 };
  assert.match(baselineShapeProblems(wrongCount)[0], /count 0 but 1 error texts/);
  const unsorted = { ...doc([]), count: 2, errors: [MISSING_FR, MISSING_ES] };
  assert.match(baselineShapeProblems(unsorted)[0], /not sorted/);
  assert.match(baselineShapeProblems({ ...doc([]), version: 9 })[0], /version 9/);
  assert.match(baselineShapeProblems({ ...doc([]), errors: [1] })[0], /list of texts/);
});

test("write lowers the baseline and refuses to add an error", () => {
  const previous = doc([MISSING_FR, MISSING_ES]);
  const lower = buildBaseline({ previous, errors: [MISSING_ES] });
  assert.deepEqual([lower.count, lower.errors], [1, [MISSING_ES]]);
  assert.throws(
    () => buildBaseline({ previous: lower, errors: [MISSING_ES, MISSING_FR] }),
    /refusing to raise the locale-coverage baseline \(1 new error\)/,
  );
  const first = buildBaseline({ previous: null, errors: [MISSING_FR, HARD_CODED(9), MISSING_ES] });
  assert.equal(first.version, BASELINE_VERSION);
  assert.deepEqual(baselineShapeProblems(first), []);
  assert.ok(render(first).endsWith("}\n"));
  assert.equal(
    render(first),
    render(buildBaseline({ previous: first, errors: [HARD_CODED(2), MISSING_ES, MISSING_FR] })),
  );
});

test("the base revision's baseline: read, absent (the change that adds it), or an error", () => {
  const seen = [];
  const show = (status, stdout, stderr) => (ref, path) => {
    seen.push(`${ref}:${path}`);
    return { status, stdout, stderr };
  };
  assert.deepEqual(readBaselineAt("HEAD^1", ROOT, show(0, render(doc([MISSING_FR])), "")).count, 1);
  assert.equal(seen[0], `HEAD^1:${BASELINE_PATH}`);
  assert.equal(
    readBaselineAt(
      "HEAD^1",
      ROOT,
      show(128, "", `fatal: path '${BASELINE_PATH}' does not exist in 'HEAD^1'`),
    ),
    null,
  );
  assert.equal(
    readBaselineAt(
      "HEAD^1",
      ROOT,
      show(128, "", `fatal: path '${BASELINE_PATH}' exists on disk, but not in 'HEAD^1'`),
    ),
    null,
  );
  assert.throws(
    () => readBaselineAt("nope", ROOT, show(128, "", "fatal: invalid object name 'nope'.")),
    /cannot read .* at nope: fatal: invalid object name/,
  );
});

test("the committed baseline is well formed", () => {
  const committed = readBaseline();
  assert.ok(committed, `${BASELINE_PATH} is committed`);
  assert.deepEqual(baselineShapeProblems(committed), []);
});

test("check.mjs --ratchet passes on the committed catalogues and baseline", () => {
  const r = spawnSync(process.execPath, ["packages/figentra/i18n/scripts/check.mjs", "--ratchet"], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  assert.equal(r.status, 0, `${r.stdout.slice(-2000)}\n${r.stderr.slice(-2000)}`);
  assert.match(r.stdout, /locale-coverage ratchet: \d+ error\(s\), baseline \d+, 0 new/);
});
