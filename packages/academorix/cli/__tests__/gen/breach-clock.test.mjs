/**
 * Tests for the breach incident clock (ACA-2559, Legal v2.2 T12): the deadlines (24-hour initial
 * notice, 48-hour update), zone handling, the printout, the option parser, and that the breach
 * procedure and runbooks in the repository state the same clock.
 *
 * Run: `node --test packages/academorix/cli/__tests__/gen/breach-clock.test.mjs` (`pnpm academorix test gen`).
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  CLOCK,
  DOC_RULES,
  breachClock,
  docDrift,
  duration,
  formatText,
  main,
  parseArgs,
  parseInstant,
  wallClock,
} from "../../src/core/scripts/deploy/breach-clock.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");
const HOUR = 3_600_000;
/** Friday 4 Dec 2026, 23:40 Gulf time: an out-of-hours awareness. */
const AWARE = "2026-12-04T23:40:00+04:00";

test("the clock is 1h contain, 12h decide, 24h notice, 48h update, 14d review", () => {
  assert.deepEqual(
    CLOCK.map((s) => [s.key, s.hours]),
    [
      ["contain", 1],
      ["decide", 12],
      ["notice", 24],
      ["update", 48],
      ["review", 336],
    ],
  );
  assert.equal(CLOCK.find((s) => s.key === "review")?.fromContained, true);
});

test("parseInstant accepts Z and offsets, refuses a time without a zone", () => {
  assert.equal(parseInstant("2026-12-04T19:40:00Z"), parseInstant(AWARE));
  assert.equal(parseInstant("2026-12-04T19:40Z"), Date.UTC(2026, 11, 4, 19, 40));
  assert.throws(
    () => parseInstant("2026-12-04T23:40:00", "aware"),
    /--aware must be an ISO 8601 time with a zone/,
  );
  assert.throws(() => parseInstant("2026-12-04", "aware"), /with a zone/);
  assert.throws(() => parseInstant("yesterday", "aware"), /with a zone/);
  assert.throws(() => parseInstant("2026-13-40T99:99:00Z", "aware"), /not a real time/);
});

test("deadlines are counted from awareness, shown in UTC and Gulf time", () => {
  const aware = parseInstant(AWARE);
  const rows = breachClock({ aware, now: aware + 2 * HOUR });
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  assert.equal(by.notice.due, aware + 24 * HOUR);
  assert.equal(by.notice.dueUtc, "2026-12-05 19:40 UTC");
  assert.equal(by.notice.dueGulf, "2026-12-05 23:40 GST");
  assert.equal(by.update.dueGulf, "2026-12-06 23:40 GST");
  assert.equal(by.contain.status, "overdue");
  assert.equal(by.contain.left, "1h 00m");
  assert.equal(by.notice.status, "due");
  assert.equal(by.notice.left, "22h 00m");
  assert.equal(by.review.status, "pending");
  assert.equal(by.review.due, null);
});

test("a deadline exactly at now is still due, a minute later it is overdue", () => {
  const aware = parseInstant(AWARE);
  const at = breachClock({ aware, now: aware + 24 * HOUR }).find((r) => r.key === "notice");
  assert.equal(at?.status, "due");
  const late = aware + 24 * HOUR + 60_000;
  const after = breachClock({ aware, now: late }).find((r) => r.key === "notice");
  assert.equal(after?.status, "overdue");
  assert.equal(after?.left, "0h 01m");
});

test("the review is 14 days after containment", () => {
  const aware = parseInstant(AWARE);
  const contained = aware + 5 * HOUR;
  const rows = breachClock({ aware, now: aware + 6 * HOUR, contained });
  const review = rows.find((r) => r.key === "review");
  assert.equal(review?.due, contained + 14 * 24 * HOUR);
  assert.equal(review?.left, "13d 23h 00m");
});

test("times before awareness are refused", () => {
  const aware = parseInstant(AWARE);
  assert.throws(() => breachClock({ aware, now: aware - 1 }), /--now is before --aware/);
  assert.throws(
    () => breachClock({ aware, now: aware, contained: aware - 1 }),
    /--contained is before --aware/,
  );
});

test("wallClock and duration format to the minute", () => {
  assert.equal(wallClock(Date.UTC(2026, 11, 31, 22, 5), 240), "2027-01-01 02:05");
  assert.equal(duration(0), "0h 00m");
  assert.equal(duration(-(25 * HOUR + 59_999)), "1d 1h 00m");
});

test("formatText names every deadline and flags an overdue one", () => {
  const aware = parseInstant(AWARE);
  const now = aware + 30 * HOUR;
  const text = formatText(breachClock({ aware, now }), { aware, now });
  assert.match(text, /Aware: 2026-12-04 19:40 UTC \/ 2026-12-04 23:40 GST/);
  assert.match(text, /^notice .*OVERDUE by 6h 00m .*Initial notice sent/m);
  assert.match(text, /^update .*due in 18h 00m/m);
  assert.match(text, /^review .*set --contained to date it .*pending/m);
});

test("parseArgs reads options and refuses unknown ones", () => {
  assert.deepEqual(parseArgs(["--aware", AWARE, "--format", "json"]), {
    format: "json",
    checkDocs: false,
    aware: AWARE,
  });
  assert.equal(parseArgs(["--check-docs"]).checkDocs, true);
  assert.throws(() => parseArgs(["--aware"]), /needs a value/);
  assert.throws(() => parseArgs(["--hours", "24"]), /unknown option/);
  assert.throws(() => parseArgs(["--format", "csv"]), /text or json/);
});

test("main prints the clock, json on request, and exits 2 on bad input", () => {
  const nowMs = parseInstant(AWARE) + HOUR;
  const text = main(["--aware", AWARE], { root, nowMs });
  assert.equal(text.code, 0);
  assert.match(text.out, /notice/);
  const args = ["--aware", AWARE, "--now", "2026-12-05T00:40:00+04:00", "--format", "json"];
  const json = main(args, { root, nowMs: 0 });
  assert.equal(json.code, 0);
  assert.equal(JSON.parse(json.out).rows.length, CLOCK.length);
  const bad = main(["--aware", "2026-12-04T23:40:00"], { root, nowMs });
  assert.equal(bad.code, 2);
  assert.match(bad.out, /with a zone/);
  assert.equal(main([], { root, nowMs }).code, 2);
});

test("docDrift catches a document that went back to the 48-hour notice", () => {
  const texts = Object.fromEntries(
    DOC_RULES.map((r) => [r.path, readFileSync(join(root, r.path), "utf8")]),
  );
  assert.deepEqual(
    docDrift((p) => texts[p] ?? null),
    [],
  );
  const reverted = {
    ...texts,
    "apps/academorix/docs/src/internal/runbooks/incident.md":
      "The notice to each affected academy is due within 48 hours of that time.",
  };
  const problems = docDrift((p) => reverted[p] ?? null);
  assert.ok(
    problems.some((m) =>
      m.startsWith("apps/academorix/docs/src/internal/runbooks/incident.md: does not state"),
    ),
  );
  assert.ok(
    problems.some((m) =>
      m.startsWith("apps/academorix/docs/src/internal/runbooks/incident.md: still states"),
    ),
  );
  assert.deepEqual(
    docDrift((p) =>
      p === "apps/academorix/docs/src/internal/runbooks/backups-and-restore.md" ? null : texts[p],
    ),
    ["apps/academorix/docs/src/internal/runbooks/backups-and-restore.md: missing"],
  );
});

test("the repository's procedure, runbooks and drill state the 24h / 48h clock", () => {
  const result = main(["--check-docs"], { root, nowMs: 0 });
  assert.equal(result.code, 0, result.out);
  const drillPath = join(root, "apps/academorix/docs/src/internal/runbooks/breach-drill.md");
  assert.ok(existsSync(drillPath), "the tabletop drill is documented");
  const drill = readFileSync(drillPath, "utf8");
  assert.match(drill, /Sent by T\+24/);
  assert.match(drill, /Sent by T\+48/);
});
