// Driver `eas` (Expo apps): the dry-run of the mobile builds, store submissions and updates, never running anything.
// Imported by packages/academorix/cli/src/core/runway/src/functions/explain.function.mjs (`node packages/academorix/cli/bin/academorix.mjs runway explain mobile --env <env>`).
//
//   production  release.yml, job mobile-build: expo-doctor, `eas build` (the unit's legacy.build.command), `eas submit`
//   preview     previews.yml, job mobile: the JS-only `eas update` on the branch pr-<N> (needs --pr)
//   staging     no GitHub workflow: the manual EAS workflow apps/academorix/mobile/.eas/workflows/staging.yml (run with `eas workflow:run`,
//               the EAS way; the release runbook apps/academorix/docs/src/internal/runbooks/mobile-release.md lists it as the manual OTA staging row)
// Each command is asserted to be written in the workflow (or, for staging, the runbook) it cites.
//
//   explain({ unit, doc, env, root, rootDoc, options: { pr } }) -> { driver, commands, notes, equivalentTo }
//   verifyEquivalence({ root, unit, doc, env, options }) -> { ok, problems }

import {
  envOf,
  fromTemplate,
  literal,
  proof,
  squish,
  readText,
  toResult,
  verifyPlan,
} from "./common.function.mjs";

const RELEASE = ".github/workflows/release.yml";
const PREVIEWS = ".github/workflows/previews.yml";
const RUNBOOK = "apps/academorix/docs/src/internal/runbooks/mobile-release.md";
const EAS_STAGING = "apps/academorix/mobile/.eas/workflows/staging.yml";

/** The public values previews.yml sets for the update, as [name, the workflow's text for the value]. */
const PREVIEW_ENV = [
  ["EXPO_PUBLIC_APP_ENV", "staging"],
  [
    "EXPO_PUBLIC_API_URL",
    "https://pr${{ github.event.pull_request.number }}-academorix-xt52.encr.app",
  ],
  [
    "EXPO_PUBLIC_CONSOLE_URL",
    "https://pr-${{ github.event.pull_request.number }}-academorix-console-preview.academorix.workers.dev",
  ],
  ["EXPO_PUBLIC_SITE_URL", "https://academorix-web-dev.academorix.workers.dev"],
];

export function plan({ unit, doc, env, root, options = {} }) {
  const e = envOf(doc, env);
  if (!e) throw new Error(`unit ${unit} has no environment ${env}`);
  const problems = [];
  const notes = [];
  const checks = [];
  const steps = [];
  const equivalentTo = [];
  const own = (doc.paths?.own ?? ["apps/academorix/mobile"])[0].replace(/\/+$/, "");

  if (env === "production") {
    const build = doc.legacy?.build?.command;
    const buildCommand =
      "cd apps/academorix/mobile && eas build --profile production --platform all --non-interactive --wait";
    if (build && squish(build) !== buildCommand)
      problems.push(`legacy.build.command differs from release.yml's EAS build: ${build}`);
    steps.push(
      literal("pnpm --filter @academorix/mobile doctor", [
        proof(RELEASE, "run: pnpm --filter @academorix/mobile doctor", "the expo-doctor step"),
      ]),
      literal(buildCommand, [
        proof(
          RELEASE,
          "working-directory: apps/academorix/mobile run: eas build --profile production --platform all --non-interactive --wait",
          "the EAS Build step",
        ),
      ]),
      literal(
        "cd apps/academorix/mobile && eas submit --profile production --platform all --latest --non-interactive",
        [
          proof(
            RELEASE,
            "working-directory: apps/academorix/mobile",
            "the EAS Submit step runs in apps/academorix/mobile",
          ),
          proof(
            RELEASE,
            "run: eas submit --profile production --platform all --latest --non-interactive",
            "the EAS Submit step",
          ),
        ],
      ),
    );
    checks.push(
      proof(RELEASE, "environment: mobile-production", "the job's GitHub Environment"),
      proof(
        RELEASE,
        "if: github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && inputs.mobile",
        "a release runs from workflow_dispatch on main with mobile ticked",
      ),
      proof(
        RELEASE,
        "uses: ./.github/workflows/approve-production.yml",
        "approve-production comes first",
      ),
    );
    notes.push(
      "release.yml (workflow_dispatch on main, mobile ticked) waits for approve-production, then runs these three in the GitHub Environment mobile-production with EXPO_TOKEN (name only)",
      "the same build can be started from the manual EAS workflow: cd apps/academorix/mobile && eas workflow:run .eas/workflows/production.yml (it also requires a green e2e run on the commit), or with packages/academorix/cli/src/core/scripts/mobile/mobile-release.sh",
    );
    checks.push(
      proof(
        RUNBOOK,
        "eas workflow:run .eas/workflows/production.yml",
        "the manual EAS production workflow",
      ),
      proof(
        "packages/academorix/cli/src/core/scripts/mobile/mobile-release.sh",
        "profile=${3:-production}",
        "the by-hand release script",
      ),
    );
    equivalentTo.push(
      { file: RELEASE, what: "job mobile-build: expo-doctor, EAS Build, EAS Submit" },
      { file: RUNBOOK, what: "the manual EAS workflow alternative" },
    );
  } else if (env === "preview") {
    if (!options.pr) throw Object.assign(new Error("preview needs --pr <n>"), { usage: true });
    const vars = {
      PR: options.pr,
      "github.event.pull_request.number": options.pr,
      "GITHUB_SHA::9": "<sha9>",
    };
    const envText = PREVIEW_ENV.map(
      ([name, value]) =>
        `${name}=${fromTemplate({ template: value, vars, file: PREVIEWS }).command}`,
    ).join(" ");
    const update = fromTemplate({
      template:
        'eas update --branch "pr-$PR" --message "PR #$PR at ${GITHUB_SHA::9}" --non-interactive --json',
      vars,
      file: PREVIEWS,
      what: "the EAS Update step",
      also: [
        proof(
          PREVIEWS,
          "working-directory: apps/academorix/mobile",
          "the update runs in apps/academorix/mobile",
        ),
        ...PREVIEW_ENV.map(([name, value]) =>
          proof(PREVIEWS, `${name}: ${value}`, `the ${name} value of the update`),
        ),
      ],
    });
    steps.push({
      command: `cd apps/academorix/mobile && ${envText} ${update.command}`,
      evidence: update.evidence,
    });
    notes.push(
      'previews.yml publishes a JS-only update; it is skipped ("needs a new build") when app.json, app.config.ts, eas.json, package.json, modules, plugins, ios or android changed, and when EXPO_TOKEN is unset in the preview Environment',
      "the Environment is preview; the piped output is also tee'd to a file and the update group read with jq (not shown)",
    );
    checks.push(
      proof(
        PREVIEWS,
        "mobile_native=$(has '^apps/academorix/mobile/(app\\.json|app\\.config\\.ts|eas\\.json|package\\.json|modules/|plugins/|ios/|android/)')",
        "the native-change guard",
      ),
    );
    equivalentTo.push({ file: PREVIEWS, what: "job mobile: the EAS Update step" });
  } else if (env === "staging") {
    steps.push(
      literal("cd apps/academorix/mobile && eas workflow:run .eas/workflows/staging.yml", [
        proof(
          RUNBOOK,
          "| OTA staging | `staging.yml` update jobs | exists (manual trigger) |",
          "the runbook's row for the manual staging workflow",
        ),
        proof(EAS_STAGING, "workflow_dispatch", "the EAS workflow is manual only"),
      ]),
    );
    notes.push(
      "no GitHub workflow runs staging: the EAS workflow builds `staging` for iOS and Android when no build exists for the runtime version (and sends iOS to TestFlight internal), otherwise publishes an EAS Update to the channel staging",
    );
    equivalentTo.push({ file: EAS_STAGING, what: "the manual EAS staging workflow" });
  } else {
    problems.push(`the eas driver knows no commands for ${env}`);
  }
  if (!readText(root, `${own}/eas.json`)) problems.push(`${own}/eas.json: not found`);
  return { driver: "eas", steps, notes, checks, problems, equivalentTo };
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
