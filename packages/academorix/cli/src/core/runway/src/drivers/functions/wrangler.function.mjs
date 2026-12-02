// Driver `wrangler` (Cloudflare Workers): the dry-run of what deploys a Worker unit, never running anything.
// Imported by packages/academorix/cli/src/core/runway/src/functions/explain.function.mjs (`node packages/academorix/cli/bin/academorix.mjs runway explain <unit> --env <env>`).
//
// Today a Worker is deployed by packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh, called by frontends.yml (dev, staging, staging-aws, prod) and
// previews.yml (preview). This driver prints that call for the unit and environment, the build/deploy lines inside the script for
// the target (for information, read from the script text), and asserts that each of them is really written in the workflow / script.
// A unit that deploys by hand (legacy.deploy.by: manual: pitch, oversight) prints its recorded command and nothing else.
//
//   explain({ unit, doc, env, root, rootDoc, options: { target, pr } }) -> { driver, commands, notes, equivalentTo }
//   verifyEquivalence({ root, unit, doc, env, options }) -> { ok, problems }

import { join } from "node:path";
import { existsSync } from "node:fs";

import {
  envOf,
  fromTemplate,
  literal,
  proof,
  readText,
  shellFunction,
  squish,
  substitute,
  toResult,
  verifyPlan,
  workflowNamed,
} from "./common.function.mjs";

const SCRIPT = "packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh";
// frontends.yml runs the script through the CLI command, so the equivalence evidence is that text
const CALL = "node packages/academorix/cli/bin/academorix.mjs deploy frontends";
const DEPLOY_WORKFLOW = ".github/workflows/frontends.yml";
const PREVIEW_WORKFLOW = ".github/workflows/previews.yml";
const TARGETS = ["all", "console", "web", "docs", "operator", "sites"];

/** The script's environment word for a unit environment (the script and frontends.yml call production `prod`). */
const SCRIPT_ENV = {
  dev: "dev",
  preview: "preview",
  staging: "staging",
  "staging-aws": "staging-aws",
  production: "prod",
};

/** The expression of frontends.yml's SCRIPT_ENV that yields each script environment. */
const WORKFLOW_ENV_EXPRESSION = {
  dev: "== 'dev' && 'dev'",
  staging: "'staging')",
  "staging-aws": "vars.STAGING_ENCORE_ENV == 'staging-aws' && 'staging-aws'",
  prod: "inputs.env == 'prod' && 'prod'",
};

/** The functions of the script a target runs, in order. */
const TARGET_FUNCTIONS = {
  console: ["deploy_console"],
  web: ["deploy_web", "web_ship"],
  docs: ["deploy_docs"],
  operator: ["deploy_operator"],
  sites: ["deploy_sites"],
};

/**
 * The step each target runs (28 Nov, frontends-deploy-independent): the script's target dispatch
 * calls `run_step <step>`, and its `step_work` maps the step to the target's deploy function, so
 * each Worker step runs on its own and reports its rc.
 */
const TARGET_STEPS = {
  console: "console",
  web: "landing",
  docs: '"help centre"',
  operator: "operator",
  sites: "sites",
};

/**
 * Lines of a function body that build or ship something (comments and echo lines left out). The functions branch on
 * `if [[ $mode == upload ]]` (previews upload a version and return): a preview keeps the lines before and inside that
 * block, every other environment the lines before and after it.
 */
function buildLines(body, preview) {
  const seen = new Set();
  const out = [];
  let state = "pre"; // pre | upload | post
  let indent = 0;
  for (const raw of body.replace(/\\\r?\n\s*/g, " ").split("\n")) {
    const lead = /^\s*/.exec(raw)[0].length;
    const line = raw.replace(/\s+/g, " ").trim();
    if (state === "pre" && /^if \[\[ \$mode == upload \]\]; then$/.test(line)) {
      state = "upload";
      indent = lead;
      continue;
    }
    if (state === "upload" && line === "fi" && lead === indent) {
      state = "post";
      continue;
    }
    if (state === "upload" ? !preview : state === "post" && preview) continue;
    if (!line || line.startsWith("#") || line.startsWith("echo ") || line.startsWith("trap "))
      continue;
    if (
      !/\b(pnpm|wrangler|opennextjs-cloudflare|build_workspace_deps|cf-cache-bindings|cache-bindings)\b/.test(
        line,
      )
    )
      continue;
    if (!seen.has(line)) {
      seen.add(line);
      out.push(line);
    }
  }
  return out;
}

/** What the script's `case "$env_name"` branch for `scriptEnv` sets: { wranglerEnv, infisicalEnv, api } (strings or null). */
function scriptBranch(script, scriptEnv) {
  const m = new RegExp(`\\n  ${scriptEnv}\\)([^]*?);;`).exec(script);
  if (!m) return null;
  const body = m[1];
  const take = (re) =>
    (re.exec(body)?.[1] ?? null)?.replace(/^"|"$/g, "").replace(/;$/, "") ?? null;
  return {
    wranglerEnv: take(/wrangler_env=(\([^)]*\))/),
    infisicalEnv: take(/infisical_env=(\S+?);/),
    api: take(/\bapi=("[^"]*"|\S+)/),
  };
}

/** The `"name": "<target>"` check against the unit's wrangler.jsonc (a name the script's `wrangler deploy` would resolve). */
function wranglerNameCheck(doc, target, root) {
  const dir = (doc.paths?.own ?? [])[0];
  if (!dir || !target) return { problems: [] };
  const file = `${dir.replace(/\/+$/, "")}/wrangler.jsonc`;
  const text = readText(root, file);
  if (text === null) return { problems: [`${file}: not found (the Worker's configuration)`] };
  return text.includes(`"name": "${target}"`)
    ? { problems: [] }
    : { problems: [`${file}: no Worker named ${target}`] };
}

/** A manual unit (pitch, oversight): the recorded command, checked against what the repository holds. */
function planManual({ doc, env, root }) {
  const e = envOf(doc, env);
  const deploy = doc.legacy?.deploy ?? doc.deploy ?? {};
  const command = deploy.manual;
  const problems = [];
  const checks = [];
  const notes = [
    "deployed by hand: no workflow starts it (a person runs the recorded command)",
    ...(e.trigger ? [`trigger: ${e.trigger}`] : []),
  ];
  const steps = [];
  if (!command) {
    problems.push("legacy.deploy.manual is empty: no recorded command");
  } else {
    const named = /--env\s+(\S+)/.exec(command)?.[1];
    const dir0 = (doc.paths?.own ?? [])[0]?.replace(/\/+$/, "");
    // Another environment's command is taken only when that environment's own trigger text writes it.
    const ownText = `wrangler deploy --env ${env}`;
    if (named && named !== env && (e.trigger ?? "").includes(ownText)) {
      steps.push(
        literal(command.replace(`--env ${named}`, `--env ${env}`), [
          proof(`${dir0}/runway.yaml`, ownText, `the ${env} environment's recorded trigger`),
        ]),
      );
      notes.push(
        `the recorded manual command is for --env ${named}; the ${env} environment's trigger writes the same command with --env ${env}`,
      );
    } else if (named && named !== env) {
      problems.push(
        `the recorded manual command deploys --env ${named}, and the unit records no command for ${env}`,
      );
    } else {
      steps.push(literal(command));
      const dir = (doc.paths?.own ?? [])[0]?.replace(/\/+$/, "");
      const filtered = /^pnpm --filter (\S+) (\S+)$/.exec(command);
      if (filtered && dir) {
        const pkgFile = join(dir, "package.json");
        const pkg = readText(root, pkgFile);
        let script = null;
        try {
          script = JSON.parse(pkg ?? "{}").scripts?.[filtered[2]];
        } catch {
          // reported below
        }
        if (!script)
          problems.push(`${pkgFile}: no script "${filtered[2]}" for the recorded command`);
        else notes.push(`the package script "${filtered[2]}" runs: ${script}`);
      }
      const cd = /^cd (\S+) && /.exec(command);
      if (cd && !existsSync(join(root, cd[1]))) problems.push(`${cd[1]}: folder not found`);
    }
    problems.push(...wranglerNameCheck(doc, e.target, root).problems);
  }
  return {
    driver: "wrangler",
    steps,
    notes,
    checks,
    problems,
    equivalentTo: command
      ? [
          {
            file: `${(doc.paths?.own ?? ["?"])[0]}/wrangler.jsonc`,
            what: "the Worker named by the recorded command",
          },
        ]
      : [],
  };
}

/** The plan: steps with evidence, notes, problems. */
export function plan({ unit, doc, env, root, options = {} }) {
  const e = envOf(doc, env);
  if (!e) throw new Error(`unit ${unit} has no environment ${env}`);
  const deploy = doc.legacy?.deploy ?? doc.deploy ?? {};
  if (deploy.by === "manual") return planManual({ doc, env, root });

  const scriptEnv = SCRIPT_ENV[env];
  const unitTarget = deploy.target;
  const target = options.target ?? unitTarget;
  const problems = [];
  const notes = [];
  const checks = [];
  const steps = [];

  if (!scriptEnv) {
    problems.push(
      `${SCRIPT} knows no environment for ${env} (it knows ${Object.keys(SCRIPT_ENV).join(", ")})`,
    );
    return { driver: "wrangler", steps, notes, checks, problems, equivalentTo: [] };
  }
  if (!target || !TARGETS.includes(target)) {
    problems.push(`target ${target ?? "(none)"} is not one of ${TARGETS.join(", ")}`);
    return { driver: "wrangler", steps, notes, checks, problems, equivalentTo: [] };
  }
  if (options.target && options.target !== unitTarget)
    notes.push(
      `--target ${options.target} replaces the unit's own target (${unitTarget}): the script then deploys more than this unit`,
    );
  if (target === "all")
    notes.push(
      "target all deploys console, operator, web and docs in turn (previews: console and web); sites is its own target",
    );

  const preview = env === "preview";
  const workflow = preview ? PREVIEW_WORKFLOW : DEPLOY_WORKFLOW;
  const workflowName = workflow.split("/").pop();
  problems.push(...workflowNamed(doc, workflowName));

  // The call the workflow makes.
  if (preview) {
    if (!options.pr) throw Object.assign(new Error("preview needs --pr <n>"), { usage: true });
    if (!["console", "web"].includes(target))
      problems.push(`previews.yml deploys console and web only, not ${target}`);
    steps.push(
      fromTemplate({
        template: `${CALL} preview ${target} --pr "$PR"`,
        vars: { PR: options.pr },
        file: workflow,
        what: `the ${target} preview step`,
      }),
    );
    notes.push(
      `previews.yml runs it in the GitHub Environment preview, with PR=${options.pr}; a Worker version is uploaded with alias pr-${options.pr}, never deployed to a route`,
    );
  } else {
    const targetText = target === "sites" ? "sites" : '"$TARGET_APPS"';
    const template = `${CALL} "$SCRIPT_ENV" ${targetText}`;
    const step = fromTemplate({
      template,
      vars: { SCRIPT_ENV: scriptEnv, TARGET_APPS: target },
      file: workflow,
      what: `the ${target === "sites" ? "academy websites" : "build and deploy"} step`,
      also: [proof(workflow, WORKFLOW_ENV_EXPRESSION[scriptEnv], `SCRIPT_ENV can be ${scriptEnv}`)],
    });
    steps.push(step);
    const text = readText(root, workflow);
    if (text !== null && !arrayOptionHas(text, target))
      problems.push(`${workflow}: no workflow_dispatch option lists the target ${target}`);
    if (scriptEnv === "prod")
      notes.push(
        "production runs only from workflow_dispatch env=prod on main, in the GitHub Environment production, after approve-production",
      );
    if (scriptEnv === "staging" || scriptEnv === "staging-aws")
      notes.push(
        `${scriptEnv === "staging" ? "staging" : "staging-aws"} is chosen by the repository variable STAGING_ENCORE_ENV (staging-aws only when it says so)`,
      );
    if (scriptEnv === "dev")
      notes.push(
        "dev runs from integrate/launch, only when the repository variable DEV_ENCORE_ENV is set",
      );
    if (target === "all" && scriptEnv === "staging")
      notes.push("with target all on staging the workflow then also runs the sites target");
  }

  // The script: the target's branch, the environment's branch and the lines for information.
  const script = readText(root, SCRIPT);
  if (script === null) {
    problems.push(`${SCRIPT}: not found`);
  } else {
    const branch = scriptBranch(script, scriptEnv);
    if (!branch) {
      problems.push(`${SCRIPT}: no environment branch for ${scriptEnv}`);
    } else {
      const expected = scriptEnv === "prod" ? "()" : `(--env ${scriptEnv})`;
      if (branch.wranglerEnv !== expected)
        problems.push(
          `${SCRIPT}: environment ${scriptEnv} sets wrangler_env=${branch.wranglerEnv}, the unit expects ${expected}`,
        );
      const encoreApp = /^ENCORE_APP=(\S+)/m.exec(script)?.[1];
      const api = substitute(branch.api ?? "", { pr: options.pr, ENCORE_APP: encoreApp });
      notes.push(
        `${SCRIPT} ${scriptEnv}: wrangler_env=${branch.wranglerEnv}, Infisical environment ${branch.infisicalEnv} (/ci, names only), API ${api}`,
      );
    }
    for (const t of target === "all" ? ["console", "operator", "web", "docs"] : [target]) {
      const stepName = TARGET_STEPS[t];
      checks.push(proof(SCRIPT, `${t}) run_step ${stepName}`, `the script's ${t} target`));
      checks.push(proof(SCRIPT, `${stepName}) deploy_${t}`, `the script's ${t} step`));
      const lines = [];
      for (const fn of TARGET_FUNCTIONS[t] ?? []) {
        const body = shellFunction(script, fn);
        if (body === null) problems.push(`${SCRIPT}: function ${fn} not found`);
        else lines.push(...buildLines(body, preview));
      }
      if (preview && t !== "console" && t !== "web") continue;
      for (const line of lines) notes.push(`inside ${SCRIPT} (${t}): ${line}`);
    }
  }
  problems.push(...wranglerNameCheck(doc, e.target, root).problems);
  if (e.state === "legacy")
    notes.push(`${env} is a legacy path${e.endsWhen ? `, ends when ${e.endsWhen}` : ""}`);

  return {
    driver: "wrangler",
    steps,
    notes,
    checks,
    problems,
    equivalentTo: [
      { file: workflow, what: `the step that runs ${SCRIPT} for ${scriptEnv}` },
      {
        file: SCRIPT,
        what: `the ${scriptEnv} environment branch and the ${target} deploy function`,
      },
    ],
  };
}

/** True when some `options: [a, b, ...]` list in the workflow text names `word`. */
function arrayOptionHas(text, word) {
  for (const m of squish(text).matchAll(/options: \[([^\]]*)\]/g))
    if (m[1].split(",").some((s) => s.trim() === word)) return true;
  return false;
}

export function explain(args) {
  return toResult(plan(args));
}

export function verifyEquivalence({ root, unit, doc, env, options = {} }) {
  let p;
  try {
    p = plan({ unit, doc, env, root, options: { pr: "7", ...options } });
  } catch (e) {
    return { ok: false, problems: [String(e.message)] };
  }
  return verifyPlan(root, p);
}
