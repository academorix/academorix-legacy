// Academorix file contract:
// Purpose: proves the athletes preparation helper fills a missing last name from the guardian's and a missing gender from the team name, leaves undecidable rows empty and reports their line numbers, and prints counts and line numbers only.
// Boundary: made-up rows only (letters-only names, example.test addresses) in a throwaway folder under the OS temp directory.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/runbooks/oryx-import-rehearsal.md (gaps G1 and G2)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  checkOutputPath,
  genderFromTeam,
  insideGitWorkTree,
  parseCsv,
  prepare,
  toCsv,
} from "../../src/core/scripts/deploy/oryx-prepare-athletes.script.mjs";

const HEAD = "first_name,last_name,date_of_birth,gender,guardian_last_name,team";

test("the team name decides gender only when it says so", () => {
  assert.equal(genderFromTeam("U10 Boys"), "male");
  assert.equal(genderFromTeam("Girls U12"), "female");
  assert.equal(genderFromTeam("Women Open"), "female");
  assert.equal(genderFromTeam("U10 Blue"), null);
  assert.equal(genderFromTeam("Boys and Girls mixed"), null);
  assert.equal(genderFromTeam(""), null);
});

test("a missing last name comes from the guardian, a missing gender from the team; the rest is reported by line", () => {
  const rows = parseCsv(
    [
      HEAD,
      "Aamir,,2015-01-01,,Famax,U10 Boys",
      "Basma,Famay,2015-02-02,,Famay,U10 Girls",
      "Cyrus,,2015-03-03,,,U10 Blue",
      "Dalia,Famaz,2015-04-04,female,Famaz,U10 Blue",
    ].join("\n"),
  );
  const { rows: out, report } = prepare(rows);
  assert.deepEqual(out[1].slice(0, 5), ["Aamir", "Famax", "2015-01-01", "male", "Famax"]);
  assert.equal(out[2][3], "female");
  assert.deepEqual(out[3].slice(1, 4), ["", "2015-03-03", ""]);
  assert.equal(out[4][3], "female");
  assert.deepEqual(report, {
    filledLastName: 1,
    filledGender: 2,
    needLastName: [4],
    needGender: [4],
    tooWide: [],
    missingRequired: [],
    missingHelpers: [],
  });
});

test("quoted cells with commas and quotes survive a round trip", () => {
  const rows = parseCsv('a,b\n"x, y","say ""hi"""\n');
  assert.deepEqual(rows[1], ["x, y", 'say "hi"']);
  assert.equal(toCsv(rows), 'a,b\n"x, y","say ""hi"""');
});

test("the script writes the prepared file and prints counts and line numbers, never a cell", () => {
  const dir = mkdtempSync(join(tmpdir(), "oryx-prep-"));
  try {
    writeFileSync(
      join(dir, "in.csv"),
      `${HEAD}\nSecretfirst,,2015-01-01,,Secretfamily,U10 Boys\nOther,,2015-02-02,,,U10 Blue\n`,
    );
    const stdout = execFileSync(
      "node",
      [
        fileURLToPath(
          new URL(
            "../../src/core/scripts/deploy/oryx-prepare-athletes.script.mjs",
            import.meta.url,
          ),
        ),
        "--in",
        join(dir, "in.csv"),
        "--out",
        join(dir, "out.csv"),
      ],
      { encoding: "utf8" },
    );
    assert.match(
      stdout,
      /rows: 2; last name filled from the guardian: 1; gender filled from the team name: 1/,
    );
    assert.match(stdout, /still need a last name \(lines\): 3/);
    assert.doesNotMatch(stdout, /Secret/);
    assert.match(
      readFileSync(join(dir, "out.csv"), "utf8"),
      /Secretfirst,Secretfamily,2015-01-01,male/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const SCRIPT = fileURLToPath(
  new URL("../../src/core/scripts/deploy/oryx-prepare-athletes.script.mjs", import.meta.url),
);
const runScript = (args) => {
  try {
    return {
      status: 0,
      out: execFileSync("node", [SCRIPT, ...args], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }),
    };
  } catch (e) {
    return { status: e.status, out: `${e.stdout ?? ""}${e.stderr ?? ""}` };
  }
};

test("X4 (a): it refuses an output that is the input or already exists, and writes a new one readable by the owner alone", () => {
  const dir = mkdtempSync(join(tmpdir(), "oryx-x4-"));
  try {
    const input = join(dir, "export.csv");
    writeFileSync(input, "first_name,last_name,gender,team\nAamir,Famax,,U10 Boys\n");
    const same = runScript(["--in", input, "--out", input]);
    assert.equal(same.status, 1);
    assert.match(same.out, /output is the input/);
    assert.match(readFileSync(input, "utf8"), /Aamir/);
    const existing = join(dir, "exists.csv");
    writeFileSync(existing, "keep me");
    assert.equal(runScript(["--in", input, "--out", existing]).status, 1);
    assert.equal(readFileSync(existing, "utf8"), "keep me");
    const fresh = join(dir, "fresh.csv");
    assert.equal(runScript(["--in", input, "--out", fresh]).status, 0);
    assert.equal(statSync(fresh).mode & 0o777, 0o600);
    assert.match(readFileSync(fresh, "utf8"), /male/);
    // A second run into the same name is refused, so a rerun can never replace an earlier output.
    assert.equal(runScript(["--in", input, "--out", fresh]).status, 1);
    assert.equal(
      checkOutputPath(input, join(dir, "nofolder", "x.csv")),
      "the output folder does not exist",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("X4 (b): it refuses an output path inside a git work tree", () => {
  const dir = mkdtempSync(join(tmpdir(), "oryx-x4-"));
  try {
    mkdirSync(join(dir, "repo", ".git"), { recursive: true });
    mkdirSync(join(dir, "repo", "sub"), { recursive: true });
    mkdirSync(join(dir, "own"), { recursive: true });
    const input = join(dir, "own", "export.csv");
    writeFileSync(input, "first_name,last_name,gender\nA,B,male\n");
    assert.equal(insideGitWorkTree(join(dir, "repo", "sub")), true);
    assert.equal(insideGitWorkTree(join(dir, "own")), false);
    const out = runScript(["--in", input, "--out", join(dir, "repo", "sub", "out.csv")]);
    assert.equal(out.status, 1);
    assert.match(out.out, /inside a git work tree/);
    assert.equal(runScript(["--in", input, "--out", join(dir, "own", "out.csv")]).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("X4 (c): it never drops a cell silently: a row with more cells than the header stops the run with the count and the file lines, and writes nothing", () => {
  const dir = mkdtempSync(join(tmpdir(), "oryx-x4-"));
  try {
    const input = join(dir, "export.csv");
    // Line 3 holds a quoted cell with a line break, so the wide row after it starts on line 4.
    writeFileSync(
      input,
      'first_name,last_name,team\nA,B,U10\n"C\nD",E,U10\nF,G,U10,SECRETEXTRA\nH,I,U10,x,y\n',
    );
    const out = runScript(["--in", input, "--out", join(dir, "out.csv")]);
    assert.equal(out.status, 1);
    assert.match(
      out.out,
      /2 rows have more cells than the header, 3 cells would be lost; nothing was written/,
    );
    assert.match(out.out, /File lines: 5, 6/);
    assert.doesNotMatch(out.out, /SECRETEXTRA/);
    assert.throws(() => statSync(join(dir, "out.csv")));
    const lines = [];
    parseCsv('a,b\n1,2\n"x\ny",3\n4,5\n', lines);
    assert.deepEqual(lines, [1, 2, 3, 5]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("follow-ups: a header it cannot find stops the run, a byte-order mark and spelling of a header are read, and a stray or unterminated quote stops it", () => {
  const dir = mkdtempSync(join(tmpdir(), "oryx-fu-"));
  try {
    const run = (name, text) => {
      const input = join(dir, `${name}.csv`);
      writeFileSync(input, text);
      return runScript(["--in", input, "--out", join(dir, `${name}-out.csv`)]);
    };
    // No column named gender or last_name: say so, write nothing, do not report "none".
    const missing = run("missing", "first_name,Surname,team\nA,B,U10\n");
    assert.equal(missing.status, 1);
    assert.match(missing.out, /no column named last_name or gender/);
    assert.throws(() => statSync(join(dir, "missing-out.csv")));
    // A byte-order mark in front of the first header and "Last Name" / "Gender" with capitals and a space are read.
    const ok = run("ok", "\uFEFFlast_name,Gender,guardian_last_name,Team\n,,Nasser,U10 Boys\n");
    assert.equal(ok.status, 0);
    assert.match(
      readFileSync(join(dir, "ok-out.csv"), "utf8"),
      /^last_name,Gender,guardian_last_name,Team\nNasser,male,Nasser,U10 Boys\n$/,
    );
    const spaced = run("spaced", "Last Name,gender\n,\n");
    assert.equal(spaced.status, 0);
    // A quote in the middle of an unquoted cell, and a quote left open at the end, are errors with the line.
    const stray = run("stray", 'last_name,gender,note\nA,male,5" nails\nB,female,x\n');
    assert.equal(stray.status, 1);
    assert.match(stray.out, /1 quote problem\(s\).*File lines: 2 \(stray quote\)/);
    assert.throws(() => statSync(join(dir, "stray-out.csv")));
    const open = run("open", 'last_name,gender,note\nA,male,"never closed\nB,female,x\n');
    assert.equal(open.status, 1);
    assert.match(open.out, /\(unterminated quote\)/);
    const problems = [];
    parseCsv('a,b\n1,"x\n', null, problems);
    assert.deepEqual(problems, [{ line: 3, kind: "unterminated quote" }]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
