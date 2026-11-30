// `workflows: true` in a service declaration (G23; rows 14.15 and 14.22): the generator writes the durable
// workflow engine's two triggers into `workflow-triggers.ts`, as the hand-written tenancy and notifications
// services write them in their `events.ts` and `jobs.ts`:
//
//   WorkflowTickV1 + workflowTick    topic `<service>-workflow-tick` (internal job: only this service subscribes)
//   _workflowTick                    its subscription: a poke runs the engine now instead of at the next cron
//   runWorkflows                     POST /internal/<service>/workflows/tick (expose: false), the cron target
//   _workflows                       cron `<service>-workflows`, every minute by default: timers, retries,
//                                    crashed-worker leases and outbox leftovers
//
// The engine is the service's own `workflows()` in `./workflows.function` (packages/figentra/workflows); the generator
// never writes it. Pure: the folder half reads through the callbacks it is given.
import {
  DURATION,
  WORKFLOW_DEFAULTS,
  WORKFLOW_EXPORTS,
  WORKFLOW_KEYS,
  workflowNames,
} from "./registry.function.mjs";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isStr = (v) => typeof v === "string" && v !== "";

/** The options of `workflows` with the defaults filled in, or null when the service declares none. */
export function workflowOptions(w) {
  if (w === true) return { ...WORKFLOW_DEFAULTS };
  if (isObj(w)) return { ...WORKFLOW_DEFAULTS, ...w };
  return null;
}

/**
 * The declaration-level problems of `workflows`, as `[{ rule, path, message }]`: its shape, and every
 * export, Encore name or route of the triggers that something else in the declaration already uses.
 */
export function workflowProblems(d) {
  const out = [];
  const no = (rule, path, message) => out.push({ rule, path, message });
  const w = d.workflows;
  if (w === undefined) return out;
  if (w !== true && !isObj(w)) {
    no(
      "shape",
      "workflows",
      "workflows is true, or { title?, every?, maxConcurrency? } to change the cron's title and period or the poke's concurrency",
    );
    return out;
  }
  if (isObj(w)) {
    for (const k of Object.keys(w))
      if (!WORKFLOW_KEYS.includes(k))
        no("shape", `workflows.${k}`, `workflows.${k} cannot be declared`);
    if (w.title !== undefined && !isStr(w.title))
      no("shape", "workflows.title", "workflows.title is the cron job's title, a non-empty string");
    if (w.every !== undefined && !(typeof w.every === "string" && DURATION.test(w.every)))
      no("shape", "workflows.every", `workflows.every must be a duration such as "1m" or "5m"`);
    if (
      w.maxConcurrency !== undefined &&
      !(Number.isInteger(w.maxConcurrency) && w.maxConcurrency >= 1)
    )
      no(
        "shape",
        "workflows.maxConcurrency",
        "workflows.maxConcurrency must be a whole number, 1 or more",
      );
  }
  if (!isStr(d.name)) return out;
  const names = workflowNames(d.name);
  const exports = new Set(Object.values(WORKFLOW_EXPORTS));
  const g = isObj(d.generated) ? d.generated : {};
  for (const kind of ["topics", "subscriptions", "crons"])
    (Array.isArray(g[kind]) ? g[kind] : []).forEach((x, i) => {
      if (!isObj(x)) return;
      if (exports.has(x.export))
        no(
          "G23",
          `generated.${kind}.${i}.export`,
          `export ${x.export} is written by workflows: true (workflow-triggers.ts)`,
        );
      const own =
        kind === "topics"
          ? names.topic
          : kind === "subscriptions"
            ? names.subscription
            : names.cron;
      if (x.name === own)
        no(
          "G23",
          `generated.${kind}.${i}.name`,
          `${kind.slice(0, -1)} name ${x.name} is the workflow trigger that workflows: true writes`,
        );
    });
  (Array.isArray(d.endpoints) ? d.endpoints : []).forEach((e, i) => {
    if (!isObj(e)) return;
    if (exports.has(e.name))
      no(
        "G23",
        `endpoints.${i}.name`,
        `${e.name} is written by workflows: true (workflow-triggers.ts)`,
      );
    if (isObj(e.http) && e.http.method === "POST" && e.http.path === names.path)
      no(
        "G23",
        `endpoints.${i}.http.path`,
        `POST ${names.path} is the workflow sweeper that workflows: true writes`,
      );
  });
  (Array.isArray(d.handWritten?.endpoints) ? d.handWritten.endpoints : []).forEach((h, i) => {
    if (isObj(h) && exports.has(h.export))
      no(
        "G23",
        `handWritten.endpoints.${i}`,
        `${h.export} is written by workflows: true: delete the hand-written triggers (events.ts, jobs.ts) when the service declares them`,
      );
  });
  return out;
}

/** Escape a name for a regular expression. */
const re = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The folder-level problems of `workflows`: `files` is `[{ path, text, generated }]`, every `.ts` of the
 * service folder except tests (`generated` = it carries the GENERATED header). The triggers' file must be
 * generated or absent, and no other file may still declare a trigger (an export of the same name, or the
 * Encore topic, cron or path literal: Encore would refuse the duplicate).
 */
export function workflowFolderProblems(d, files, triggersPath) {
  const out = [];
  if (workflowOptions(d.workflows) === null || !isStr(d.name)) return out;
  const names = workflowNames(d.name);
  const literals = [names.topic, names.cron, names.path].map((n) => new RegExp(`["']${re(n)}["']`));
  const exportRe = new RegExp(
    `export\\s+(?:const|let|var|function|interface|type|class)\\s+(${Object.values(WORKFLOW_EXPORTS).map(re).join("|")})\\b`,
  );
  for (const f of files) {
    if (f.path === triggersPath) {
      if (!f.generated)
        out.push({
          path: "workflows",
          message: `${f.path} exists and is hand-written (no GENERATED header): workflows: true writes it`,
        });
      continue;
    }
    const ex = exportRe.exec(f.text)?.[1];
    if (ex)
      out.push({
        path: "workflows",
        message: `${f.path} still declares ${ex}, which workflows: true writes in workflow-triggers.ts: delete it there and import it from ./workflow-triggers`,
      });
    else if (literals.some((l) => l.test(f.text)))
      out.push({
        path: "workflows",
        message: `${f.path} still names a workflow trigger (${names.topic}, ${names.cron} or ${names.path}): Encore would refuse the duplicate; delete it there`,
      });
  }
  return out;
}
