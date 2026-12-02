#!/usr/bin/env node
/**
 * Breach incident clock (ACA-2559, Legal v2.2 T12; `apps/academorix/docs/src/internal/runbooks/breach-procedure.md` section 3).
 *
 * Prints the deadlines of the personal-data breach procedure for one "aware" time: contain within
 * 1 hour, decide by 12 hours, the initial notice to each affected academy by 24 hours, the update
 * by 48 hours (DPA v2.2 section 7), and the review 14 days after containment. Each deadline is
 * shown in UTC and in Gulf time (UTC+04:00, no daylight saving), with how long is left or how late
 * it is.
 *
 *   pnpm academorix deploy breach-clock --aware 2026-12-04T23:40:00+04:00
 *   node packages/academorix/cli/src/core/scripts/deploy/breach-clock.mjs --aware <ISO> [--now <ISO>] [--contained <ISO>]
 *     [--format json]
 *   node packages/academorix/cli/src/core/scripts/deploy/breach-clock.mjs --check-docs
 *
 * A time without a zone (`Z` or `±hh:mm`) is refused: the legal clock is never read in a guessed
 * zone. `docDrift` (`--check-docs`) also checks that the breach procedure and the runbooks state
 * this same clock, so a later edit cannot quietly put the 48-hour notice back. Reads no personal
 * data; prints only times.
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HOUR = 3_600_000;
const MINUTE = 60_000;

/** Gulf Standard Time offset in minutes (Asia/Dubai, Asia/Qatar: UTC+4, no daylight saving). */
export const GULF_OFFSET_MINUTES = 240;

/**
 * The procedure's deadlines counted from the aware time, in order. `hours` is the offset from
 * awareness; the review is counted from containment instead (`fromContained`).
 *
 * @type {ReadonlyArray<{ key: string, hours: number, label: string, fromContained?: boolean }>}
 */
export const CLOCK = Object.freeze([
  {
    key: "contain",
    hours: 1,
    label: "Contain, preserve evidence, open the record, tell both deciders",
  },
  {
    key: "decide",
    hours: 12,
    label: "Assess; deciders record breach or not; initial notice drafted",
  },
  {
    key: "notice",
    hours: 24,
    label: "Initial notice sent to each affected academy (DPA v2.2 s.7)",
  },
  {
    key: "update",
    hours: 48,
    label: "Update sent: nature, likely impact, categories, containment",
  },
  {
    key: "review",
    hours: 14 * 24,
    label: "Review of cause, fix, prevention and timing",
    fromContained: true,
  },
]);

/** Zone-qualified ISO 8601 date-time: `YYYY-MM-DDTHH:MM[:SS[.fff]]` then `Z` or `±HH:MM`. */
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Parses a zone-qualified ISO 8601 time to epoch milliseconds.
 *
 * @param {string} value - The time, such as `2026-12-04T23:40:00+04:00`.
 * @param {string} name - The option name, for the error message.
 * @returns {number} Milliseconds since the epoch.
 * @throws {Error} When the value has no zone or is not a real time.
 */
export function parseInstant(value, name = "time") {
  if (typeof value !== "string" || !ISO_WITH_ZONE.test(value)) {
    throw new Error(
      `--${name} must be an ISO 8601 time with a zone (Z or +04:00), got ${JSON.stringify(value)}`,
    );
  }
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) throw new Error(`--${name} is not a real time: ${value}`);
  return ms;
}

/**
 * Formats epoch milliseconds as `YYYY-MM-DD HH:MM` at a fixed offset.
 *
 * @param {number} ms - Milliseconds since the epoch.
 * @param {number} offsetMinutes - Minutes east of UTC.
 * @returns {string} The wall-clock time at that offset, to the minute.
 */
export function wallClock(ms, offsetMinutes) {
  return new Date(ms + offsetMinutes * MINUTE).toISOString().slice(0, 16).replace("T", " ");
}

/**
 * Formats a signed duration as `3h 05m`, or `2d 4h 00m` from one day up.
 *
 * @param {number} ms - A duration in milliseconds; the sign is ignored.
 * @returns {string} The duration, rounded down to the minute.
 */
export function duration(ms) {
  const total = Math.floor(Math.abs(ms) / MINUTE);
  const days = Math.floor(total / (24 * 60));
  const hours = Math.floor((total % (24 * 60)) / 60);
  const minutes = String(total % 60).padStart(2, "0");
  return days > 0 ? `${days}d ${hours}h ${minutes}m` : `${hours}h ${minutes}m`;
}

/**
 * Computes every deadline for one breach.
 *
 * @param {{ aware: number, now: number, contained?: number | null }} input - Epoch milliseconds.
 *   `contained` dates the review; without it the review has no due time yet.
 * @returns {Array<{ key: string, label: string, due: number | null, dueUtc: string | null,
 *   dueGulf: string | null, status: "due" | "overdue" | "pending", left: string | null }>}
 *   One row per `CLOCK` entry, in order.
 * @throws {Error} When `contained` or `now` is before `aware`.
 */
export function breachClock({ aware, now, contained = null }) {
  if (contained != null && contained < aware) throw new Error("--contained is before --aware");
  if (now < aware) throw new Error("--now is before --aware");
  return CLOCK.map((step) => {
    const start = step.fromContained ? contained : aware;
    if (start == null) {
      return {
        key: step.key,
        label: step.label,
        due: null,
        dueUtc: null,
        dueGulf: null,
        status: "pending",
        left: null,
      };
    }
    const due = start + step.hours * HOUR;
    return {
      key: step.key,
      label: step.label,
      due,
      dueUtc: `${wallClock(due, 0)} UTC`,
      dueGulf: `${wallClock(due, GULF_OFFSET_MINUTES)} GST`,
      status: now > due ? "overdue" : "due",
      left: duration(due - now),
    };
  });
}

/**
 * Renders the clock rows as plain text for the incident record.
 *
 * @param {ReturnType<typeof breachClock>} rows - The rows from `breachClock`.
 * @param {{ aware: number, now: number }} times - The aware and now times, for the header.
 * @returns {string} The printout, one line per deadline.
 */
export function formatText(rows, { aware, now }) {
  const lines = [
    `Breach clock (apps/academorix/docs/src/internal/runbooks/breach-procedure.md s.3)`,
    `Aware: ${wallClock(aware, 0)} UTC / ${wallClock(aware, GULF_OFFSET_MINUTES)} GST`,
    `Now:   ${wallClock(now, 0)} UTC / ${wallClock(now, GULF_OFFSET_MINUTES)} GST`,
    "",
  ];
  for (const r of rows) {
    const when = r.due == null ? "set --contained to date it" : `${r.dueUtc} / ${r.dueGulf}`;
    const state =
      r.status === "pending"
        ? "pending"
        : r.status === "overdue"
          ? `OVERDUE by ${r.left}`
          : `due in ${r.left}`;
    lines.push(`${r.key.padEnd(8)} ${when.padEnd(42)} ${state.padEnd(20)} ${r.label}`);
  }
  return lines.join("\n");
}

/**
 * The statements each document must and must not make, so that the written procedure and the
 * clock agree. `must` patterns are required; `mustNot` patterns are refused.
 */
export const DOC_RULES = Object.freeze([
  {
    path: "apps/academorix/docs/src/internal/runbooks/breach-procedure.md",
    must: [
      /within 24 hours of becoming aware/,
      /Within 48 hours of becoming aware/,
      /final report/i,
      /## 2a\. Escalation, 24\/7/,
    ],
    mustNot: [
      /\*\*within 48 hours of becoming aware\*\* \(DPA section\s+10\)/,
      /By 48 hours \| Notice sent/,
    ],
  },
  {
    path: "apps/academorix/docs/src/internal/runbooks/incident.md",
    must: [/initial notice to each affected academy is due within 24 hours/],
    mustNot: [/notice to each affected academy is due within 48 hours/],
  },
  {
    path: "apps/academorix/docs/src/internal/runbooks/ai-incidents.md",
    must: [/24-hour notice/],
    mustNot: [/sends the 48-hour notice/, /within 48 hours of becoming aware \(DPA section 10/],
  },
  {
    path: "apps/academorix/docs/src/internal/runbooks/backups-and-restore.md",
    must: [/within 24 hours/],
    mustNot: [/notice to the Academy within 48 hours/],
  },
]);

/**
 * Checks document texts against `DOC_RULES`.
 *
 * @param {(path: string) => string | null} read - Returns a document's text, or null when missing.
 * @returns {string[]} One message per broken rule; empty when every document states the clock.
 */
export function docDrift(read) {
  const problems = [];
  for (const rule of DOC_RULES) {
    const text = read(rule.path);
    if (text == null) {
      problems.push(`${rule.path}: missing`);
      continue;
    }
    for (const re of rule.must) {
      if (!re.test(text)) problems.push(`${rule.path}: does not state ${re}`);
    }
    for (const re of rule.mustNot) {
      if (re.test(text)) problems.push(`${rule.path}: still states ${re}`);
    }
  }
  return problems;
}

/**
 * Parses the command-line options.
 *
 * @param {string[]} argv - Arguments after the script name.
 * @returns {{ aware?: string, now?: string, contained?: string, format: "text" | "json",
 *   checkDocs: boolean }} The options; times stay strings until `parseInstant`.
 * @throws {Error} On an unknown option or a missing value.
 */
export function parseArgs(argv) {
  const out = { format: "text", checkDocs: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--check-docs") {
      out.checkDocs = true;
      continue;
    }
    if (!["--aware", "--now", "--contained", "--format"].includes(arg)) {
      throw new Error(`unknown option ${arg}`);
    }
    const value = argv[++i];
    if (value == null) throw new Error(`${arg} needs a value`);
    if (arg === "--format" && value !== "text" && value !== "json") {
      throw new Error("--format is text or json");
    }
    out[arg.slice(2)] = value;
  }
  return out;
}

/**
 * Runs the command line: prints the clock, or with `--check-docs` the document drift.
 *
 * @param {string[]} argv - Arguments after the script name.
 * @param {{ root: string, nowMs: number }} env - The repository root and the current time.
 * @returns {{ code: number, out: string }} Exit code and the text to print.
 */
export function main(argv, { root, nowMs }) {
  let opts;
  try {
    opts = parseArgs(argv);
    if (opts.checkDocs) {
      const problems = docDrift((p) => {
        try {
          return readFileSync(join(root, p), "utf8");
        } catch {
          return null;
        }
      });
      return problems.length
        ? { code: 1, out: problems.join("\n") }
        : { code: 0, out: "breach clock: the procedure and runbooks state the 24h / 48h clock" };
    }
    if (!opts.aware) throw new Error("--aware <ISO time with zone> is required");
    const aware = parseInstant(opts.aware, "aware");
    const now = opts.now ? parseInstant(opts.now, "now") : nowMs;
    const contained = opts.contained ? parseInstant(opts.contained, "contained") : null;
    const rows = breachClock({ aware, now, contained });
    return {
      code: 0,
      out:
        opts.format === "json"
          ? JSON.stringify({ aware, now, contained, rows }, null, 2)
          : formatText(rows, { aware, now }),
    };
  } catch (e) {
    return { code: 2, out: `breach-clock: ${e instanceof Error ? e.message : String(e)}` };
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
  const { code, out } = main(process.argv.slice(2), { root, nowMs: Date.now() });
  (code === 0 ? process.stdout : process.stderr).write(`${out}\n`);
  process.exitCode = code;
}
