import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  CREDENTIAL_SCOPE_LINES,
  credentialScopeLine,
  type LevelOfPath,
  type LevelWord,
  type ScopeLineTranslate,
} from "../credentials-scope";

/*
 * ACA-3192 (CTO 3 Dec, wave f6): the Staff credentials board's line splits by the level the
 * server returns (`scope`): a node reader (a branch manager or front desk on a branch) reads
 * "Showing staff of your {level} teams" with the academy's own level word, a team reader (a head
 * coach) "Showing staff of your teams", a root reader nothing. The words come from the console's
 * `care.safety` namespace (en + ar written, the other 13 filled), the level words from the
 * academy's scope tree; never a hard-coded "branch" and never a client role guess.
 */

type Lines = { credentials?: { scopedNode?: string; scopedTeam?: string; scoped?: string } };
const langDir = new URL("../../../../../assets/lang/", import.meta.url);
const lang = (locale: string) =>
  JSON.parse(readFileSync(new URL(`${locale}/care.safety.json`, langDir), "utf8")) as Lines;

/** A `t` over one locale's namespace file, filling `{var}` placeholders. */
function tFor(locale: string): ScopeLineTranslate {
  return (key, vars) => {
    const leaf = key === CREDENTIAL_SCOPE_LINES.node ? "scopedNode" : "scopedTeam";
    assert.ok(Object.values(CREDENTIAL_SCOPE_LINES).includes(key));
    const text = lang(locale).credentials?.[leaf];
    assert.ok(text, `${locale}: credentials.${leaf} missing`);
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
/** The academy's tree: Downtown is a branch node. */
const TREE: LevelOfPath = (path) => (path === "acad.downtown" ? "branch" : null);

const node = { scope: "node", scopePath: "acad.downtown" } as const;
const team = { scope: "team", scopePath: null } as const;
const academy = { scope: "academy", scopePath: null } as const;

describe("the credential board's scope line, by the server's level", () => {
  it("a node reader (branch manager, front desk on a branch) reads their level's teams", () => {
    assert.equal(
      credentialScopeLine(node, tFor("en"), EN_LEVELS, TREE),
      "Showing staff of your branch teams",
    );
    assert.equal(credentialScopeLine(node, tFor("ar"), AR_LEVELS, TREE), "يُعرض موظفو فرق فرعك");
  });

  it("a team reader (head coach) reads their teams, with no level word", () => {
    assert.equal(
      credentialScopeLine(team, tFor("en"), EN_LEVELS, TREE),
      "Showing staff of your teams",
    );
    assert.equal(credentialScopeLine(team, tFor("ar"), AR_LEVELS, TREE), "يُعرض موظفو فرقك");
  });

  it("a root reader (scope academy) gets no line, nor does a board still loading", () => {
    for (const locale of ["en", "ar"]) {
      assert.equal(credentialScopeLine(academy, tFor(locale), EN_LEVELS, TREE), null);
      assert.equal(credentialScopeLine(undefined, tFor(locale), EN_LEVELS, TREE), null);
    }
  });

  it("uses the academy's own level words, never a hard-coded 'branch'", () => {
    const campus: LevelWord = (level, opts) =>
      level === "branch" ? "Campus" : opts?.plural ? "Squads" : "Squad";
    assert.equal(
      credentialScopeLine(node, tFor("en"), campus, TREE),
      "Showing staff of your campus squads",
    );
    const region: LevelOfPath = () => "region";
    const words: LevelWord = (level, opts) =>
      level === "region" ? "Region" : opts?.plural ? "Teams" : "Team";
    assert.equal(
      credentialScopeLine(node, tFor("en"), words, region),
      "Showing staff of your region teams",
    );
  });

  it("a node the academy's tree does not know reads the team line (no guessed level word)", () => {
    const unknown: LevelOfPath = () => null;
    assert.equal(
      credentialScopeLine(node, tFor("en"), EN_LEVELS, unknown),
      "Showing staff of your teams",
    );
    assert.equal(
      credentialScopeLine({ scope: "node", scopePath: null }, tFor("en"), EN_LEVELS, TREE),
      "Showing staff of your teams",
    );
  });

  it("every locale has both lines with the right placeholders, and the old line is gone", () => {
    const vars = (s: string | undefined) =>
      [...(s ?? "").matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    const locales = readdirSync(langDir).filter((d) => {
      try {
        return !!lang(d).credentials;
      } catch {
        return false;
      }
    });
    assert.equal(locales.length, 15);
    for (const locale of locales) {
      const c = lang(locale).credentials;
      assert.deepEqual(vars(c?.scopedNode), ["level", "teams"], `${locale} node`);
      assert.deepEqual(vars(c?.scopedTeam), ["teams"], `${locale} team`);
      assert.equal(c?.scoped, undefined, `${locale} old line`);
    }
  });

  it("the view renders the line from the server's answer, not a role check", () => {
    const view = readFileSync(new URL("../credentials-view.tsx", import.meta.url), "utf8");
    assert.match(view, /credentialScopeLine\(\s*q\.data,\s*t,\s*scopeLabel,/);
    assert.doesNotMatch(view, /consoleRole|head_coach|branch_manager|"branch"/);
  });
});
