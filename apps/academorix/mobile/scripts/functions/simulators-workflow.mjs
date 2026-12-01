/**
 * Static checks that keep `.eas/workflows/simulators.yml` inside the Expo Starter simulator caps
 * (ACA-288): the cloud simulators bill per minute beyond 60 free minutes a month, a session ends
 * at 115 minutes, and the plan runs 2 macOS jobs at once. The schedule is weekly (CTO cost change,
 * 1 Dec 2026), and each run ends with an estimate of its minutes and cost. Nothing here starts a
 * simulator; it reads the workflow text the way the file is written (two-space job keys under
 * `jobs:`).
 */

/** Expo's hard session limit, in minutes. A session cap must stay under it. */
export const EXPO_SESSION_LIMIT_MINUTES = 115;

/** Triggers that would run the paid simulators on every change. */
const PER_CHANGE_TRIGGERS = [
  "push",
  "pull_request",
  "pull_request_labeled",
  "pull_request_comment",
];

/**
 * The workflow's `on:` block keys (`workflow_dispatch`, `schedule`, …).
 *
 * @param {string} text the workflow file
 * @returns {string[]}
 */
export function workflowTriggers(text) {
  const block = /^on:\n((?: {2}.*\n|\s*\n)*)/m.exec(text)?.[1] ?? "";
  return [...block.matchAll(/^ {2}([a-z_]+):/gm)].map((m) => m[1] ?? "");
}

/**
 * The `cron:` lines of the workflow's `on.schedule`.
 *
 * @param {string} text the workflow file
 * @returns {string[]}
 */
export function scheduleCrons(text) {
  const block = /^ {2}schedule:\n((?: {4}.*\n)*)/m.exec(text)?.[1] ?? "";
  return [...block.matchAll(/^ {4}- cron: "([^"]*)"$/gm)].map((m) => m[1] ?? "");
}

/**
 * Whether a cron runs once a week: a fixed minute and hour, every day of the month and every
 * month, on ONE day of the week (`30 1 * * 1`). A range or list of days (`1-5`) is nightly.
 *
 * @param {string} cron five cron fields
 * @returns {boolean}
 */
export function isWeeklyCron(cron) {
  const fields = cron.trim().split(/\s+/);
  if (fields.length !== 5) return false;
  const [minute, hour, day, month, weekday] = fields;
  return (
    /^\d{1,2}$/.test(minute ?? "") &&
    /^\d{1,2}$/.test(hour ?? "") &&
    day === "*" &&
    month === "*" &&
    /^([0-7]|sun|mon|tue|wed|thu|fri|sat)$/i.test(weekday ?? "")
  );
}

/**
 * The jobs of a workflow, each as its id and its own text.
 *
 * @param {string} text the workflow file
 * @returns {{ id: string, text: string }[]}
 */
export function workflowJobs(text) {
  const body = text.split(/^jobs:\n/m)[1] ?? "";
  /** @type {{ id: string, text: string }[]} */
  const jobs = [];
  for (const line of body.split("\n")) {
    const head = /^ {2}([a-z0-9_]+):\s*$/.exec(line);
    if (head?.[1]) jobs.push({ id: head[1], text: "" });
    else if (jobs.length) jobs[jobs.length - 1].text += `${line}\n`;
  }
  return jobs;
}

/**
 * Why the simulators workflow could run over the plan's caps or lose its minute log.
 *
 * @param {string} text the workflow file
 * @param {(path: string) => boolean} flowExists whether a `flow_path` exists (project-relative)
 * @returns {string[]} empty when the workflow keeps every cap
 */
export function simulatorsWorkflowProblems(text, flowExists) {
  const problems = [];
  const triggers = workflowTriggers(text);
  for (const trigger of triggers.filter((t) => PER_CHANGE_TRIGGERS.includes(t))) {
    problems.push(`on.${trigger}: the simulators must not run on every change`);
  }
  const crons = scheduleCrons(text);
  if (!triggers.includes("schedule") || crons.length === 0) {
    problems.push("on.schedule: the weekly run is missing");
  } else if (crons.length > 1 || !crons.every(isWeeklyCron)) {
    problems.push(`on.schedule: one weekly cron only (${crons.join(", ")}); no nightly run`);
  }
  if (!triggers.includes("workflow_call")) {
    problems.push("on.workflow_call: preview.yml cannot call it after a preview build");
  }
  if (!/^concurrency:\n {2}group: \S+\n {2}cancel_in_progress: false$/m.test(text)) {
    problems.push("concurrency: one run at a time (a fixed group, cancel_in_progress: false)");
  }
  const jobs = workflowJobs(text);
  const sessions = jobs.filter((job) => /^ {4}type: maestro$/m.test(job.text));
  if (sessions.length === 0) problems.push("jobs: no maestro session");
  for (const job of sessions) {
    const cap = Number(/^ {6}SIM_SESSION_CAP_MINUTES: "?(\d+)"?$/m.exec(job.text)?.[1] ?? NaN);
    if (!(cap > 0 && cap < EXPO_SESSION_LIMIT_MINUTES)) {
      problems.push(
        `${job.id}: SIM_SESSION_CAP_MINUTES must be set under ${EXPO_SESSION_LIMIT_MINUTES}`,
      );
    }
    if (!/before_maestro_tests:[\s\S]*SIM_SESSION_CAP_MINUTES[\s\S]*nohup/.test(job.text)) {
      problems.push(`${job.id}: no watchdog that ends the session at the cap`);
    }
    if (
      !/after_maestro_tests:\n {8}- name: Minutes used\n {10}if: \$\{\{ always\(\) \}\}/.test(
        job.text,
      )
    ) {
      problems.push(`${job.id}: no "Minutes used" step that always runs`);
    }
    if (!/\[simulators\] [a-z]+ session: \$\(\(/.test(job.text)) {
      problems.push(`${job.id}: the minutes used are not printed`);
    }
    const flow = /^ {6}flow_path: (\S+)$/m.exec(job.text)?.[1];
    if (!flow || !flowExists(flow))
      problems.push(`${job.id}: flow_path ${flow ?? "(none)"} is missing`);
  }
  const estimate = jobs.find((job) => job.text.includes("[simulators] estimated run:"));
  const waitsFor = /^ {4}after: \[([^\]]*)\]$/m.exec(estimate?.text ?? "")?.[1] ?? "";
  const waited = waitsFor.split(",").map((id) => id.trim());
  if (!estimate || !estimate.text.includes("[simulators] estimated cost:")) {
    problems.push("jobs: no end-of-run estimate of the minutes and cost");
  } else {
    for (const job of sessions.filter((session) => !waited.includes(session.id))) {
      problems.push(
        `${estimate.id}: does not wait for ${job.id} (after:), so its minutes are missed`,
      );
    }
  }
  const macos = jobs.filter((job) => /^ {4}runs_on: macos-/m.test(job.text));
  for (const job of macos.filter((j) => /^ {4}runs_on: macos-large$/m.test(j.text))) {
    problems.push(`${job.id}: macos-large is a paid resource class; use macos-medium`);
  }
  const parallelMac = macos.filter((job) => !/^ {4}(needs|after): \[/m.test(job.text));
  if (parallelMac.length > 1) {
    problems.push(
      `jobs: ${parallelMac.map((j) => j.id).join(", ")} start at once on macOS (the plan runs 2)`,
    );
  }
  return problems;
}
