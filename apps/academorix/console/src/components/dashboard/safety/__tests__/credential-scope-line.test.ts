import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  CREDENTIAL_SCOPE_LINE,
  credentialScopeLine,
  type LevelWord,
  type ScopeLineTranslate,
} from "../credentials-scope";

/*
 * ACA-3192 wave f5 (CTO 3 Dec): the Staff credentials board says "Showing staff of your branch's
 * teams" to a branch reader, and nothing to a root reader. Whether the board is narrowed is the
 * server's `scoped` (no client guess); the words come from the console's `care.safety` namespace
 * (en + ar), the level words from the academy's scope tree.
 */

const lang = (locale: string) =>
  JSON.parse(
    readFileSync(
      new URL(`../../../../../assets/lang/${locale}/care.safety.json`, import.meta.url),
      "utf8",
    ),
  ) as { credentials?: { scoped?: string } };

/** A `t` over one locale's namespace file, filling `{var}` placeholders. */
function tFor(locale: string): ScopeLineTranslate {
  return (key, vars) => {
    assert.equal(key, CREDENTIAL_SCOPE_LINE);
    const text = lang(locale).credentials?.scoped;
    assert.ok(text, `${locale}: credentials.scoped missing`);
    return text.replace(/\{(\w+)\}/g, (_, v: string) => vars[v as keyof typeof vars]);
  };
}

const EN_LEVELS: LevelWord = (level, opts) =>
  ({ branch: opts?.plural ? "Branches" : "Branch", team: opts?.plural ? "Teams" : "Team" })[
    level as "branch" | "team"
  ];
const AR_LEVELS: LevelWord = (level, opts) =>
  ({ branch: opts?.plural ? "فروع" : "فرع", team: opts?.plural ? "فرق" : "فريق" })[
    level as "branch" | "team"
  ];

describe("the credential board's scope line", () => {
  it("shows for a branch reader (the server says scoped=true)", () => {
    assert.equal(
      credentialScopeLine({ scoped: true }, tFor("en"), EN_LEVELS),
      "Showing staff of your branch's teams",
    );
    assert.equal(
      credentialScopeLine({ scoped: true }, tFor("ar"), AR_LEVELS),
      "يُعرض موظفو فرق فرعك",
    );
  });

  it("does not show for a root reader (scoped=false) or before the board loads", () => {
    for (const locale of ["en", "ar"]) {
      assert.equal(credentialScopeLine({ scoped: false }, tFor(locale), EN_LEVELS), null);
      assert.equal(credentialScopeLine(undefined, tFor(locale), EN_LEVELS), null);
    }
  });

  it("uses the academy's own level words, never a hard-coded 'branch'", () => {
    const campus: LevelWord = (level, opts) =>
      level === "branch" ? "Campus" : opts?.plural ? "Squads" : "Squad";
    assert.equal(
      credentialScopeLine({ scoped: true }, tFor("en"), campus),
      "Showing staff of your campus's squads",
    );
  });

  it("en and ar carry the same placeholders", () => {
    const vars = (s: string | undefined) =>
      [...(s ?? "").matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    assert.deepEqual(vars(lang("ar").credentials?.scoped), vars(lang("en").credentials?.scoped));
  });

  it("the view renders the line from the server's answer, not a role check", () => {
    const view = readFileSync(new URL("../credentials-view.tsx", import.meta.url), "utf8");
    assert.match(view, /credentialScopeLine\(q\.data, t, scopeLabel\)/);
    assert.doesNotMatch(view, /consoleRole|head_coach|branch_manager/);
  });
});
