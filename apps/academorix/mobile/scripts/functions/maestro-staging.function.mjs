/**
 * Static checks that keep the Maestro journeys runnable against staging (row 4.11, ACA-74).
 *
 * The staging runs (`apps/academorix/mobile/.eas/workflows/e2e.yml` and its GitHub fallback
 * `.github/workflows/mobile-e2e.yml`) install a Release build that talks to the staging API: no
 * Metro, no dev account list, no dev outbox. They pick every journey without the `android` or
 * `dev-only` tag. A journey they pick must sign in by typed e-mail, read each persona's address as
 * `EMAIL_X` with the `MAESTRO_EMAIL_X` fallback (the EAS `maestro` job cannot pass `-e`), and every
 * persona it needs must be passed and required by the workflows. A gap here is a red flow on the
 * first staging run that no app change can fix, so it is caught before the run instead.
 */

/** Tags the staging runs leave out (`--exclude-tags android,dev-only`). */
export const STAGING_EXCLUDED_TAGS = ["android", "dev-only"];

/** The bundle id of the Release build the staging runs install. */
export const STAGING_APP_ID = "app.academorix.mobile";

/** Subflows that only work with the dev client: Metro launcher and the dev account list. */
const DEV_ONLY_SUBFLOWS = ["sign-in-live.yaml", "launch-live.yaml"];

/** A persona address variable, `EMAIL_SARA`, but not `MAESTRO_EMAIL_SARA` or `STAFF_EMAIL`. */
const PERSONA = /(?<![A-Z_])EMAIL_([A-Z]+)\b/g;

/**
 * The lines of a flow without comments (whole-line `#` comments only; YAML values here never
 * start with `#`).
 *
 * @param {string} text a flow file
 * @returns {string[]}
 */
function codeLines(text) {
  return text.split("\n").filter((line) => !line.trimStart().startsWith("#"));
}

/**
 * The flow's tags from its config header (`tags: [journey, staff]`).
 *
 * @param {string} text a flow file
 * @returns {string[]} empty when the flow has no tags line
 */
export function flowTags(text) {
  const header = text.split(/^---$/m)[0] ?? "";
  const match = /^tags:\s*\[([^\]]*)\]/m.exec(header);
  if (!match) return [];
  return (match[1] ?? "")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

/**
 * Whether the staging runs pick this flow.
 *
 * @param {string} text a flow file
 * @returns {boolean}
 */
export function runsOnStaging(text) {
  return !flowTags(text).some((tag) => STAGING_EXCLUDED_TAGS.includes(tag));
}

/**
 * The personas a flow signs in as, from its `EMAIL_X` variables (comments left out).
 *
 * @param {string} text a flow file
 * @returns {string[]} sorted persona keys, e.g. `["SARA", "ZAIN"]`
 */
export function flowPersonas(text) {
  /** @type {Set<string>} */
  const found = new Set();
  for (const line of codeLines(text)) {
    for (const match of line.matchAll(PERSONA)) if (match[1]) found.add(match[1]);
  }
  return [...found].sort();
}

/**
 * Why a journey the staging runs pick cannot pass there.
 *
 * @param {string} name the flow's file name, for the messages
 * @param {string} text the flow file
 * @returns {string[]} empty when the journey is staging-ready (or not picked)
 */
export function journeyProblems(name, text) {
  if (!runsOnStaging(text)) return [];
  const problems = [];
  const lines = codeLines(text);
  const appId = /^appId:\s*(\S+)/m.exec(text)?.[1];
  if (appId !== STAGING_APP_ID) {
    problems.push(
      `${name}: appId ${appId ?? "(none)"} is not the staging build's ${STAGING_APP_ID}`,
    );
  }
  for (const subflow of DEV_ONLY_SUBFLOWS) {
    if (lines.some((line) => line.includes(subflow))) {
      problems.push(
        `${name}: runs ${subflow}, which needs the dev client; sign in through sign-in-persona.yaml or tag it dev-only`,
      );
    }
  }
  if (lines.some((line) => line.includes("${EMAIL}"))) {
    problems.push(
      `${name}: types \${EMAIL}, which no staging run passes; fall back to a persona's EMAIL_X`,
    );
  }
  for (const persona of flowPersonas(text)) {
    const fallback = `MAESTRO_EMAIL_${persona}`;
    const bare = lines.filter((line) => new RegExp(`(?<![A-Z_])EMAIL_${persona}\\b`).test(line));
    if (bare.some((line) => !line.includes(fallback))) {
      problems.push(
        `${name}: reads EMAIL_${persona} without the ${fallback} fallback the EAS job needs`,
      );
    }
  }
  return problems;
}

/**
 * Why the workflows cannot give the staging journeys the personas they sign in as.
 *
 * @param {string[]} personas every persona a staging journey needs
 * @param {{ github: string, vault: string, eas: string }} files the text of
 *   `.github/workflows/mobile-e2e.yml`, `.github/actions/vault-secrets/action.yml` and
 *   `apps/academorix/mobile/.eas/workflows/e2e.yml`
 * @returns {string[]} empty when every persona reaches both runs
 */
export function workflowProblems(personas, files) {
  const problems = [];
  const required = [...files.github.matchAll(/names="([^"]*)"/g)].map((m) =>
    (m[1] ?? "").split(/\s+/),
  );
  const vaultNames = /for name in ([^;]*); do/.exec(files.vault)?.[1]?.split(/\s+/) ?? [];
  for (const persona of personas) {
    const name = `EMAIL_${persona}`;
    if (!new RegExp(`-e ${name}=`).test(files.github)) {
      problems.push(`mobile-e2e.yml: the journeys step does not pass -e ${name}`);
    }
    if (!files.github.includes(`FALLBACK_${name}: \${{ secrets.${name} }}`)) {
      problems.push(`mobile-e2e.yml: no repository-secret fallback for ${name}`);
    }
    if (!required.some((names) => names.includes(name))) {
      problems.push(`mobile-e2e.yml: the full run does not require ${name} before it starts`);
    }
    if (!vaultNames.includes(name)) {
      problems.push(`vault-secrets: ${name} is not exported from Infisical /ci`);
    }
    if (!files.eas.includes(`MAESTRO_${name}`)) {
      problems.push(`e2e.yml: MAESTRO_${name} is not listed for the EAS preview environment`);
    }
  }
  const everyone = ["DEMO_PASSWORD", ...personas.map((p) => `EMAIL_${p}`)];
  if (!required.some((names) => everyone.every((name) => names.includes(name)))) {
    problems.push(
      `mobile-e2e.yml: no suite requires all of ${everyone.join(" ")} (the full run needs them all)`,
    );
  }
  return problems;
}

/**
 * Every staging problem of a journeys folder and its workflows.
 *
 * @param {{ name: string, text: string }[]} journeys the flow files of `.maestro/journeys`
 * @param {{ github: string, vault: string, eas: string }} files see {@link workflowProblems}
 * @returns {{ personas: string[], problems: string[] }}
 */
export function stagingProblems(journeys, files) {
  const staging = journeys.filter((journey) => runsOnStaging(journey.text));
  const personas = [...new Set(staging.flatMap((journey) => flowPersonas(journey.text)))].sort();
  const problems = [
    ...journeys.flatMap((journey) => journeyProblems(journey.name, journey.text)),
    ...workflowProblems(personas, files),
  ];
  return { personas, problems };
}
