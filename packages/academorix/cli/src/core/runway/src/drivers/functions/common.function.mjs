// Shared helpers of the driver dry-runs (packages/academorix/cli/src/core/runway/src/drivers/*.mjs). Imported by the drivers and by explain.mjs; not run by hand.
//
// A driver describes what it would run as STEPS: { command, evidence: [{ file, text, what }] }.
//   - `command` is the printed string, built from a TEMPLATE (the text as the workflow or script writes it, with its own
//     shell variables such as $SCRIPT_ENV) by `fromTemplate`, which substitutes the values the unit and the root file give;
//   - `evidence` lists text that must appear in a real file (after whitespace and line continuations are squished), so a later
//     edit of the workflow that drifts from the driver is found by `checkEvidence` (the drivers' verifyEquivalence).
// Nothing here runs a command, reads a secret or touches the network.

import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

/** The file's text, or null when it does not exist. */
export function readText(root, file) {
  const p = join(resolve(root), file);
  return existsSync(p) ? readFileSync(p, "utf8") : null;
}

/** Whitespace and shell line continuations collapsed, so a command written over several lines compares as one. */
export const squish = (text) =>
  String(text)
    .replace(/\\\r?\n\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// A value is printed without quotes when quoting adds nothing: plain words, or a <placeholder>.
const isSafe = (v) => /^[A-Za-z0-9._:/@%+=,-]+$/.test(v) || /^<[^<>\s]+(?: [^<>]+)*>$/.test(v);

/**
 * Replace the placeholders of `template` with `vars` (name -> string). Forms: `${{ name }}`, `"${name}"`, `"$name"`,
 * `${name}` and `$name` (not followed by a word character). A fully quoted `"$name"` loses its quotes when the value
 * is a plain word or a <placeholder>. Names with no value are left as they are (a runtime value such as $token).
 */
export function substitute(template, vars) {
  let out = template;
  const names = Object.keys(vars)
    .filter((k) => vars[k] !== undefined && vars[k] !== null)
    .sort((a, b) => b.length - a.length);
  for (const name of names) {
    const value = String(vars[name]);
    const n = escapeRegExp(name);
    out = out.replace(new RegExp(`\\$\\{\\{\\s*${n}\\s*\\}\\}`, "g"), () => value);
    out = out.replace(new RegExp(`"\\$\\{${n}\\}"`, "g"), () =>
      isSafe(value) ? value : `"${value}"`,
    );
    out = out.replace(new RegExp(`"\\$${n}(?![A-Za-z0-9_])"`, "g"), () =>
      isSafe(value) ? value : `"${value}"`,
    );
    out = out.replace(new RegExp(`\\$\\{${n}\\}`, "g"), () => value);
    out = out.replace(new RegExp(`\\$${n}(?![A-Za-z0-9_])`, "g"), () => value);
  }
  return out;
}

/**
 * A step whose command is the TEMPLATE with `vars` substituted. `file` is where the template is written; `cwd` adds a `cd` prefix;
 * `evidence` (default: the template itself in `file`) is a list of { file, text, what } that must be found; `also` adds more.
 */
export function fromTemplate({ template, vars = {}, file, what, cwd, evidence, also = [] }) {
  const command = substitute(template, vars);
  return {
    command: cwd ? `cd ${cwd} && ${command}` : command,
    evidence: [...(evidence ?? [{ file, text: template, what: what ?? "the command" }]), ...also],
  };
}

/** A step with a literal command and its own evidence. */
export const literal = (command, evidence = []) => ({ command, evidence });

/** `{ file, text, what }`. */
export const proof = (file, text, what) => ({ file, text, what });

/** The problems of a list of { file, text, what }: a missing file, or text that is not in it. */
export function checkEvidence(root, evidence) {
  const problems = [];
  const cache = new Map();
  const squished = (file) => {
    if (!cache.has(file)) {
      const t = readText(root, file);
      cache.set(file, t === null ? null : squish(t));
    }
    return cache.get(file);
  };
  for (const e of evidence) {
    const body = squished(e.file);
    if (body === null) {
      problems.push(`${e.file}: file not found (${e.what ?? e.text})`);
    } else if (!body.includes(squish(e.text))) {
      problems.push(`${e.file}: ${e.what ?? "text"} not found: ${squish(e.text)}`);
    }
  }
  return problems;
}

/** Every evidence entry of a plan: its steps' and its extra checks. */
export const allEvidence = (plan) => [
  ...plan.steps.flatMap((s) => s.evidence),
  ...(plan.checks ?? []),
];

/** The result shape every driver's `explain` returns. */
export function toResult(plan) {
  return {
    driver: plan.driver,
    commands: plan.steps.map((s) => s.command),
    notes: plan.notes ?? [],
    equivalentTo: plan.equivalentTo ?? [],
  };
}

/** Shared tail of every driver's verifyEquivalence: the plan's own problems plus the evidence check. */
export function verifyPlan(root, plan) {
  const problems = [...(plan.problems ?? []), ...checkEvidence(root, allEvidence(plan))];
  return { ok: problems.length === 0, problems };
}

/** The unit's environment record, or null. */
export const envOf = (doc, env) => doc?.environments?.[env] ?? null;

/** The workflows the unit says it deploys through (version 2: legacy.deploy). */
export const unitWorkflows = (doc) => (doc?.legacy?.deploy ?? doc?.deploy ?? {}).workflows ?? [];

/** A problem line when `workflow` (a file name under .github/workflows) is not one the unit names. */
export const workflowNamed = (doc, workflow) =>
  unitWorkflows(doc).includes(workflow)
    ? []
    : [`the unit's legacy.deploy.workflows does not name ${workflow}`];

/** The text of a shell function `name() { ... }` in a script, to its closing brace in column 0; null when absent. */
export function shellFunction(script, name) {
  const m = new RegExp(`^${escapeRegExp(name)}\\(\\) \\{`, "m").exec(script);
  if (!m) return null;
  const rest = script.slice(m.index);
  const end = /\n\}\n/.exec(rest);
  return end ? rest.slice(0, end.index + 2) : rest;
}

/** The names after `stack ` / `stacks ` in an environment target such as "stacks A, B, C", without a trailing ", ECR x" part. */
export function stackNames(target) {
  const m = /^stacks?\s+([^]*)$/.exec(String(target ?? "").trim());
  if (!m) return [];
  return m[1]
    .split(",")
    .map((s) => s.trim())
    .filter((s) => /^[A-Za-z][A-Za-z0-9-]*$/.test(s));
}
