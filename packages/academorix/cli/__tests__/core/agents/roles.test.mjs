import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PROVENANCE,
  projectRole,
  readTierMap,
  roleStatuses,
  splitFrontmatter,
  strictYaml,
} from "../../../src/core/agents/functions/roles.function.mjs";
import { tempRepo } from "../../../src/testing/index.mjs";
import { MODELS, role } from "./fixtures.mjs";

const tiers = readTierMap(MODELS);

test("the copy names the real model and effort of the tier and drops the custom fields", () => {
  const out = projectRole(role("alpha"), "alpha.md", tiers);
  assert.ok(!out.error);
  const parts = splitFrontmatter(out.text);
  assert.equal(parts.fields.get("model"), "sonnet");
  assert.equal(parts.fields.get("effort"), "high");
  for (const dropped of ["band", "tier", "status"]) assert.ok(!parts.fields.has(dropped));
  assert.ok(out.text.includes(PROVENANCE));
});

test("an unknown tier, a missing description or an unquoted ': ' is an error, not a guess", () => {
  assert.match(projectRole(role("a", { tier: "gold" }), "a.md", tiers).error, /not in models.yaml/);
  assert.match(projectRole(role("a", { tier: null }), "a.md", tiers).error, /no tier/);
  assert.match(projectRole("---\nname: a\n---\nBody", "a.md", tiers).error, /no description/);
  assert.match(
    projectRole(role("a", { description: "Does a: badly" }), "a.md", tiers).error,
    /strict YAML/,
  );
  assert.equal(strictYaml("name: a\ndescription: x"), null);
});

test("a role named in the roster must be used or proposed: another word or no file fails", () => {
  const root = tempRepo({
    ".agents/agents/a.md": role("a"),
    ".agents/agents/b.md": role("b", { status: "draft" }),
    ".agents/agents/c.md": role("c", { status: "proposed" }),
    ".agents/roster.yml": `version: 1
roles:
  a: { file: agents/a.md }
  b: { file: agents/b.md }
  c: { file: agents/c.md }
  d: { file: agents/missing.md }
seats:
  - { id: s1, role: c, status: running }
`,
  });
  const by = Object.fromEntries(roleStatuses(root).map((r) => [r.role, r]));
  assert.equal(by.a.state, "ok");
  assert.equal(by.b.state, "bad-status");
  assert.equal(by.d.state, "no-file");
  assert.equal(by.c.state, "proposed-in-use");
  assert.deepEqual(by.c.seats, ["s1"]);
});
