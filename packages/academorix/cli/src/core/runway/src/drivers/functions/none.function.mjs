// Driver `none` (kind `external`: the desktop shell, the Sanity studio): there is no driver, so there is nothing to print.
// Imported by packages/academorix/cli/src/core/runway/src/functions/explain.function.mjs. It names what really deploys the unit (a legacy workflow, or a command a person
// runs by hand) and asserts that the workflow file exists or that the package script the manual command names exists.
//
//   explain({ unit, doc, env, root, rootDoc, options }) -> { driver: "none", commands: [], notes, equivalentTo }
//   verifyEquivalence({ root, unit, doc, env, options }) -> { ok, problems }

import { join } from "node:path";

import { envOf, readText, verifyPlan } from "./common.function.mjs";

export function plan({ unit, doc, env, root }) {
  const e = envOf(doc, env);
  if (!e) throw new Error(`unit ${unit} has no environment ${env}`);
  const deploy = doc.legacy?.deploy ?? doc.deploy ?? {};
  const problems = [];
  const checks = [];
  const equivalentTo = [];
  const notes = [
    `external${doc.runtime ? ` (${doc.runtime})` : ""}: the tool plans and checks this unit and runs nothing for it`,
  ];
  if (e.trigger) notes.push(`trigger: ${e.trigger}`);
  if (e.target) notes.push(`target: ${e.target}`);

  if (deploy.by === "workflow") {
    for (const w of deploy.workflows ?? []) {
      const file = `.github/workflows/${w}`;
      notes.push(`deployed by the legacy workflow ${file}`);
      equivalentTo.push({ file, what: "the workflow that deploys this unit today" });
      if (readText(root, file) === null) problems.push(`${file}: file not found`);
    }
    if ((deploy.workflows ?? []).length === 0)
      problems.push("legacy.deploy.by is workflow but names no workflow");
  } else if (deploy.by === "manual") {
    notes.push(`deployed by hand: ${deploy.manual ?? "(no command recorded)"}`);
    const m = /^pnpm --filter (\S+) (\S+)$/.exec(deploy.manual ?? "");
    const dir = (doc.paths?.own ?? [])[0]?.replace(/\/+$/, "");
    if (m && dir) {
      const pkgFile = join(dir, "package.json");
      let script;
      try {
        script = JSON.parse(readText(root, pkgFile) ?? "{}").scripts?.[m[2]];
      } catch {
        // reported below
      }
      if (script) equivalentTo.push({ file: pkgFile, what: `the script "${m[2]}": ${script}` });
      else problems.push(`${pkgFile}: no script "${m[2]}" for the recorded command`);
    } else if (!deploy.manual) {
      problems.push("legacy.deploy.manual is empty: no recorded command");
    }
  } else {
    problems.push(
      `legacy.deploy.by is ${deploy.by ?? "missing"}: nothing names what deploys ${unit}`,
    );
  }
  return { driver: "none", steps: [], notes, checks, problems, equivalentTo };
}

export function explain(args) {
  const p = plan(args);
  return { driver: "none", commands: [], notes: p.notes, equivalentTo: p.equivalentTo };
}

export function verifyEquivalence({ root, unit, doc, env }) {
  let p;
  try {
    p = plan({ unit, doc, env, root });
  } catch (e) {
    return { ok: false, problems: [String(e.message)] };
  }
  return verifyPlan(root, p);
}
