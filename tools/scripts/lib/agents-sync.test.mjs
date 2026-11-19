import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { run } from "../checks/agents-sync.mjs";
import { apply } from "../agents-sync.mjs";
import { PROVENANCE, plan, projectRole, readTierMap, splitFrontmatter } from "./agents-sync.mjs";

const MODELS = `tiers: [economy, standard, frontier]
claude:
  economy: { model: haiku, effort: medium }
  standard: { model: sonnet, effort: high }
  frontier: { model: opus, effort: high }
`;
const role = (name, extra = "", tier = "standard", status = "used") =>
  `---\nname: ${name}\ndescription: Does ${name}: carefully.\nband: builder\ntier: ${tier}\ntools: Read, Grep\nstatus: ${status}\n${extra}---\n\n# ${name}\n\nBody.\n`;

function tree(files) {
  const root = mkdtempSync(join(tmpdir(), "agents-sync-"));
  mkdirSync(join(root, ".agents/agents"), { recursive: true });
  writeFileSync(join(root, ".agents/models.yaml"), MODELS);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

test("the copy names the real model and effort of the tier and drops the custom fields", () => {
  const map = readTierMap(MODELS);
  const { text } = projectRole(role("alpha", "", "frontier"), "alpha.md", map);
  const fm = splitFrontmatter(text);
  assert.equal(fm.fields.get("model"), "opus");
  assert.equal(fm.fields.get("effort"), "high");
  assert.equal(fm.fields.get("description"), "Does alpha: carefully.");
  for (const dropped of ["band", "tier", "status"]) assert.equal(fm.fields.has(dropped), false);
  assert.ok(fm.body.startsWith(PROVENANCE));
  assert.ok(fm.body.includes("# alpha"));
});

test("an unknown tier or a missing description is an error, not a guess", () => {
  const map = readTierMap(MODELS);
  assert.match(projectRole(role("a", "", "ultra"), "a.md", map).error, /ultra/);
  assert.match(
    projectRole("---\nname: a\ntier: standard\n---\n", "a.md", map).error,
    /description/,
  );
});

test("only roles with status used and a tier are planned; old roles and proposed ones are left out", () => {
  const root = tree({
    ".agents/agents/alpha.md": role("alpha"),
    ".agents/agents/beta.md": role("beta", "", "standard", "proposed"),
    ".agents/agents/old.md": "---\nname: old\ndescription: x\nmodel: opus\n---\nbody\n",
    ".agents/agents/README.md": "# readme\n",
  });
  try {
    assert.deepEqual(
      plan(root).map((e) => [e.file, e.state]),
      [["alpha.md", "missing"]],
    );
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("write, then same; an edited copy is drift; a hand-written file is kept unless adopted", async () => {
  const root = tree({
    ".agents/agents/alpha.md": role("alpha"),
    ".agents/agents/gamma.md": role("gamma"),
    ".claude/agents/gamma.md": "---\nname: gamma\ndescription: by hand\n---\nmine\n",
  });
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
    assert.deepEqual(
      plan(root).map((e) => e.state),
      ["same", "clash"],
    );

    writeFileSync(
      join(root, ".claude/agents/alpha.md"),
      readFileSync(join(root, ".claude/agents/alpha.md"), "utf8") + "edited\n",
    );
    const findings = await run({ root });
    assert.deepEqual(
      findings.filter((f) => f.severity === "error").map((f) => [f.rule, f.path]),
      [["drift", ".claude/agents/alpha.md"]],
    );
    assert.ok(findings.some((f) => f.rule === "hand-written" && f.severity === "info"));

    assert.deepEqual(apply(plan(root), { rootDir: root, adopt: ["gamma"] }).sort(), [
      "alpha.md",
      "gamma.md",
    ]);
    assert.deepEqual(
      plan(root).map((e) => e.state),
      ["same", "same"],
    );
    assert.equal((await run({ root })).filter((f) => f.severity === "error").length, 0);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("a copy whose source is gone is an orphan error", async () => {
  const root = tree({
    ".agents/agents/alpha.md": role("alpha"),
  });
  try {
    apply(plan(root), { rootDir: root });
    rmSync(join(root, ".agents/agents/alpha.md"));
    assert.deepEqual(
      (await run({ root })).map((f) => f.rule),
      ["orphan"],
    );
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("before the switch-over the check on the real tree reports information only", async () => {
  const here = new URL("../../..", import.meta.url).pathname;
  const findings = await run({ root: here });
  assert.equal(findings.filter((f) => f.severity === "error").length, 0);
});
