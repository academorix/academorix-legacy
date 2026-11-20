import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { run } from "../checks/agents-sync.mjs";
import { apply } from "../agents-sync.mjs";
import {
  PROVENANCE,
  plan,
  problems,
  projectRole,
  readTierMap,
  splitFrontmatter,
  strictYaml,
} from "./agents-sync.mjs";

const MODELS = `tiers: [economy, standard, frontier]
claude:
  economy: { model: haiku, effort: medium }
  standard: { model: sonnet, effort: high }
  frontier: { model: opus, effort: high }
`;
const role = (name, { tier = "standard", status = "used", description } = {}) =>
  `---\nname: ${name}\ndescription: ${description ?? `"Does ${name}: carefully."`}\nband: builder\n${tier ? `tier: ${tier}\n` : ""}tools: Read, Grep\nstatus: ${status}\n---\n\n# ${name}\n\nBody.\n`;

function tree(files, { handWritten = [], roster = "" } = {}) {
  const root = mkdtempSync(join(tmpdir(), "agents-sync-"));
  mkdirSync(join(root, ".agents/agents"), { recursive: true });
  writeFileSync(join(root, ".agents/models.yaml"), MODELS);
  writeFileSync(
    join(root, ".agents/roster.yml"),
    `version: 1\ncopy:\n  hand_written: [${handWritten.join(", ")}]\n${roster}`,
  );
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}
const states = (root) => plan(root).map((e) => e.state);
const errors = async (root) => (await run({ root })).filter((f) => f.severity === "error");
const cleanup = (root) => rmSync(root, { recursive: true });

test("the copy names the real model and effort of the tier and drops the custom fields", () => {
  const map = readTierMap(MODELS);
  const { text } = projectRole(role("alpha", { tier: "frontier" }), "alpha.md", map);
  const fm = splitFrontmatter(text);
  assert.equal(fm.fields.get("model"), "opus");
  assert.equal(fm.fields.get("effort"), "high");
  assert.equal(fm.fields.get("description"), '"Does alpha: carefully."');
  for (const dropped of ["band", "tier", "status"]) assert.equal(fm.fields.has(dropped), false);
  assert.ok(fm.body.startsWith(PROVENANCE));
  assert.equal(strictYaml(fm.raw), null);
});

test("an unknown tier, a missing description or an unquoted ': ' is an error, not a guess", () => {
  const map = readTierMap(MODELS);
  assert.match(projectRole(role("a", { tier: "ultra" }), "a.md", map).error, /ultra/);
  assert.match(
    projectRole("---\nname: a\ntier: standard\n---\n", "a.md", map).error,
    /description/,
  );
  const unquoted = role("a", { description: "Does a: carefully." });
  assert.match(projectRole(unquoted, "a.md", map).error, /strict YAML/);
});

test("a used role without a tier fails; proposed roles and old roles without a status are left out", async () => {
  const root = tree({
    ".agents/agents/alpha.md": role("alpha"),
    ".agents/agents/notier.md": role("notier", { tier: "" }),
    ".agents/agents/beta.md": role("beta", { status: "proposed" }),
    ".agents/agents/old.md": "---\nname: old\ndescription: x\nmodel: opus\n---\nbody\n",
    ".agents/agents/README.md": "# readme\n",
  });
  try {
    assert.deepEqual(
      plan(root).map((e) => [e.file, e.state]),
      [
        ["alpha.md", "missing"],
        ["notier.md", "error"],
      ],
    );
    const errs = await errors(root);
    assert.deepEqual(
      errs.map((f) => [f.rule, f.blocking]),
      [["bad-source", true]],
    );
    assert.match(errs[0].message, /no tier/);
  } finally {
    cleanup(root);
  }
});

test("write, then same; an edited copy is blocking drift; a listed hand-written file is kept unless adopted", async () => {
  const root = tree(
    {
      ".agents/agents/alpha.md": role("alpha"),
      ".agents/agents/gamma.md": role("gamma"),
      ".claude/agents/gamma.md": "---\nname: gamma\ndescription: by hand\n---\nmine\n",
    },
    { handWritten: ["gamma"] },
  );
  try {
    const first = plan(root);
    assert.deepEqual(
      first.map((e) => e.state),
      ["missing", "clash"],
    );
    assert.deepEqual(apply(first, { rootDir: root }), ["alpha.md"]);
    assert.equal(
      readFileSync(join(root, ".claude/agents/gamma.md"), "utf8").includes("mine"),
      true,
    );
    assert.deepEqual(states(root), ["same", "clash"]);
    assert.equal((await errors(root)).length, 0);

    const alpha = join(root, ".claude/agents/alpha.md");
    writeFileSync(alpha, `${readFileSync(alpha, "utf8")}edited\n`);
    const findings = await run({ root });
    assert.deepEqual(
      findings.filter((f) => f.severity === "error").map((f) => [f.rule, f.path, f.blocking]),
      [["drift", ".claude/agents/alpha.md", true]],
    );
    assert.ok(findings.some((f) => f.rule === "hand-written" && f.severity === "info"));

    assert.deepEqual(apply(plan(root), { rootDir: root, adopt: ["gamma"] }).sort(), [
      "alpha.md",
      "gamma.md",
    ]);
    assert.deepEqual(states(root), ["same", "same"]);
    assert.equal((await errors(root)).length, 0);
  } finally {
    cleanup(root);
  }
});

test("once a copy exists a deleted copy fails, and before the first copy it is information only", async () => {
  const root = tree({
    ".agents/agents/alpha.md": role("alpha"),
    ".agents/agents/beta.md": role("beta"),
  });
  try {
    assert.equal((await errors(root)).length, 0);
    assert.equal(problems(plan(root)).length, 0);
    apply(plan(root), { rootDir: root });
    assert.equal((await errors(root)).length, 0);
    rmSync(join(root, ".claude/agents/beta.md"));
    const errs = await errors(root);
    assert.deepEqual(
      errs.map((f) => [f.rule, f.path, f.blocking]),
      [["missing", ".claude/agents/beta.md", true]],
    );
  } finally {
    cleanup(root);
  }
});

test("a copy whose provenance line was stripped fails unless it is listed as hand-written", async () => {
  const files = {
    ".agents/agents/alpha.md": role("alpha"),
    ".agents/agents/beta.md": role("beta"),
  };
  for (const listed of [false, true]) {
    const root = tree(files, { handWritten: listed ? ["beta"] : [] });
    try {
      apply(plan(root), { rootDir: root });
      const beta = join(root, ".claude/agents/beta.md");
      writeFileSync(
        beta,
        readFileSync(beta, "utf8")
          .split("\n")
          .filter((l) => !l.includes(PROVENANCE))
          .join("\n"),
      );
      const errs = await errors(root);
      if (listed) assert.equal(errs.length, 0);
      else
        assert.deepEqual(
          errs.map((f) => [f.rule, f.blocking]),
          [["unlisted", true]],
        );
    } finally {
      cleanup(root);
    }
  }
});

test("a copy whose source is gone is a blocking orphan", async () => {
  const root = tree({ ".agents/agents/alpha.md": role("alpha") });
  try {
    apply(plan(root), { rootDir: root });
    rmSync(join(root, ".agents/agents/alpha.md"));
    const errs = await errors(root);
    assert.deepEqual(
      errs.map((f) => [f.rule, f.blocking]),
      [["orphan", true]],
    );
  } finally {
    cleanup(root);
  }
});

test("when the yaml package cannot be loaded the check fails and is blocking, it does not skip", async () => {
  const root = tree({ ".agents/agents/alpha.md": role("alpha") });
  try {
    const findings = await run({
      root,
      load: async () => {
        throw new Error("Cannot find package 'yaml'");
      },
    });
    assert.deepEqual(
      findings.map((f) => [f.rule, f.severity, f.blocking]),
      [["yaml-missing", "error", true]],
    );
  } finally {
    cleanup(root);
  }
});

test("on the real tree every used role copies as strict YAML, and nothing fails before the switch-over", async () => {
  const here = new URL("../../..", import.meta.url).pathname;
  const entries = plan(here);
  assert.ok(entries.length >= 13);
  assert.deepEqual(
    entries.filter((e) => e.state === "error"),
    [],
  );
  assert.equal((await run({ root: here })).filter((f) => f.severity === "error").length, 0);
});

const ROSTER_ROLES = (seatStatus = "running") => `roles:
  alpha: { band: builder, file: agents/alpha.md }
  beta: { band: deputy, file: agents/beta.md }
seats:
  - { id: seat-a, role: alpha, status: running }
  - { id: seat-b, role: beta, status: ${seatStatus} }
`;
const rolesFindings = async (root) =>
  (await run({ root })).filter((f) => f.rule === "role-status" || f.rule === "proposed-in-use");

test("a role named in the roster must be used or proposed: another word, no status or no file fails", async () => {
  for (const [betaFile, expected] of [
    [role("beta", { status: "unused" }), /status "unused"/],
    [role("beta", { status: "" }).replace("status: \n", ""), /status missing/],
    [null, /no role file/],
  ]) {
    const root = tree(
      {
        ".agents/agents/alpha.md": role("alpha"),
        ...(betaFile ? { ".agents/agents/beta.md": betaFile } : {}),
      },
      { roster: ROSTER_ROLES() },
    );
    try {
      const found = await rolesFindings(root);
      assert.deepEqual(
        found.map((f) => [f.rule, f.severity, f.blocking]),
        [["role-status", "error", true]],
      );
      assert.match(found[0].message, expected);
      assert.ok(found[0].message.includes("beta"));
    } finally {
      cleanup(root);
    }
  }
});

test("a proposed role named by a running seat is a warning that names the seat, not an error", async () => {
  const files = {
    ".agents/agents/alpha.md": role("alpha"),
    ".agents/agents/beta.md": role("beta", { status: "proposed" }),
  };
  const root = tree(files, { roster: ROSTER_ROLES("running") });
  try {
    const found = await rolesFindings(root);
    assert.deepEqual(
      found.map((f) => [f.rule, f.severity, f.blocking]),
      [["proposed-in-use", "warn", false]],
    );
    assert.ok(found[0].message.includes("seat-b"));
    assert.ok(!found[0].message.includes("seat-a"));
    assert.equal((await errors(root)).length, 0);
  } finally {
    cleanup(root);
  }
  const quiet = tree(files, { roster: ROSTER_ROLES("stopped") });
  try {
    assert.deepEqual(await rolesFindings(quiet), []);
  } finally {
    cleanup(quiet);
  }
});

test("on the real roster every role is used or proposed and quality-deputy is the warning naming its seat", async () => {
  const here = new URL("../../..", import.meta.url).pathname;
  const found = await rolesFindings(here);
  assert.deepEqual(
    found.map((f) => [f.rule, f.severity]),
    [["proposed-in-use", "warn"]],
  );
  assert.ok(found[0].message.includes("quality-deputy") && found[0].message.includes("reading"));
});
