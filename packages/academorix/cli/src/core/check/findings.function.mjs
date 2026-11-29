// One findings format for every repository check (platform foundations, F9).
//
// A check returns a list of findings; CI and agents read one shape whatever the check is:
//
//   { check, rule, severity, path, line, message, fix, fixable, blocking }
//
//   check     the check's id, e.g. "api-compat"
//   rule      the rule inside the check, e.g. "field-removed"
//   severity  "error" | "warn" | "info"
//   path      repository-relative file, or null
//   line      1-based line, or null
//   message   one sentence saying what is wrong
//   fix       one sentence saying what to do, or null
//   fixable   true when a command fixes it without a decision
//   blocking  false for every new check: it reports and never fails the run. The build lane
//             turns a check blocking, not the check's author.
//
// Output is deterministic: findings are sorted, and nothing here prints a date or a duration.

export const SEVERITIES = ["error", "warn", "info"];
export const FINDINGS_VERSION = 1;

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Build one finding; throws on a shape mistake so a check cannot emit a half-filled row. */
export function finding(input) {
  const {
    check,
    rule,
    severity = "warn",
    path = null,
    line = null,
    message,
    fix = null,
    fixable = false,
    blocking = false,
  } = input ?? {};
  if (typeof check !== "string" || check === "") throw new TypeError("finding: check is required");
  if (typeof rule !== "string" || rule === "") throw new TypeError("finding: rule is required");
  if (!SEVERITIES.includes(severity)) throw new TypeError(`finding: unknown severity ${severity}`);
  if (typeof message !== "string" || message === "")
    throw new TypeError("finding: message is required");
  if (path !== null && typeof path !== "string") throw new TypeError("finding: path is a string");
  if (line !== null && !(Number.isInteger(line) && line > 0))
    throw new TypeError("finding: line is a positive integer");
  return {
    check,
    rule,
    severity,
    path,
    line,
    message,
    fix: fix ?? null,
    fixable: Boolean(fixable),
    blocking: Boolean(blocking),
  };
}

/** Stable order: check, path, line, rule, message. */
export function sortFindings(list) {
  return [...list].sort(
    (a, b) =>
      byCodePoint(a.check, b.check) ||
      byCodePoint(a.path ?? "", b.path ?? "") ||
      (a.line ?? 0) - (b.line ?? 0) ||
      byCodePoint(a.rule, b.rule) ||
      byCodePoint(a.message, b.message),
  );
}

export function summarize(list) {
  const summary = { total: list.length, error: 0, warn: 0, info: 0, blocking: 0, fixable: 0 };
  for (const f of list) {
    summary[f.severity] += 1;
    if (f.blocking) summary.blocking += 1;
    if (f.fixable) summary.fixable += 1;
  }
  return summary;
}

/** The JSON document (`--format json`). */
export function toJson(list) {
  const findings = sortFindings(list);
  return (
    JSON.stringify({ version: FINDINGS_VERSION, summary: summarize(findings), findings }, null, 1) +
    "\n"
  );
}

/** Plain text, one finding per line, grouped by check. `limit` caps the lines per check. */
export function toText(list, { limit = Infinity } = {}) {
  const findings = sortFindings(list);
  if (!findings.length) return "no findings\n";
  const lines = [];
  let current = null;
  let shown = 0;
  let hidden = 0;
  const flush = () => {
    if (hidden) lines.push(`  … ${hidden} more (use --format json for all)`);
  };
  for (const f of findings) {
    if (f.check !== current) {
      flush();
      current = f.check;
      shown = 0;
      hidden = 0;
      const n = findings.filter((x) => x.check === current).length;
      lines.push(`${current}: ${n} finding${n === 1 ? "" : "s"}`);
    }
    if (shown >= limit) {
      hidden += 1;
      continue;
    }
    shown += 1;
    const where = f.path ? `${f.path}${f.line ? `:${f.line}` : ""}: ` : "";
    const flag = f.blocking ? " [blocking]" : "";
    lines.push(
      `  ${f.severity} ${f.rule}${flag}: ${where}${f.message}${f.fix ? ` Fix: ${f.fix}` : ""}`,
    );
  }
  flush();
  const s = summarize(findings);
  lines.push(
    `total ${s.total}: ${s.error} error, ${s.warn} warn, ${s.info} info; ${s.blocking} blocking`,
  );
  return lines.join("\n") + "\n";
}

/**
 * Print findings the way the command line asked and return the exit code.
 * Report-only by default: the exit code is 1 only when a finding is `blocking`, or with
 * `--strict` when there is any error-severity finding.
 */
export function report(
  list,
  { argv = process.argv.slice(2), write = (s) => process.stdout.write(s) } = {},
) {
  const i = argv.indexOf("--format");
  const format = i >= 0 ? argv[i + 1] : argv.find((a) => a.startsWith("--format="))?.slice(9);
  const limitArg = argv.find((a) => a.startsWith("--limit="));
  const limit = limitArg ? Number(limitArg.slice(8)) : 40;
  write(format === "json" ? toJson(list) : toText(list, { limit }));
  const s = summarize(list);
  if (s.blocking > 0) return 1;
  if (argv.includes("--strict") && s.error > 0) return 1;
  return 0;
}
