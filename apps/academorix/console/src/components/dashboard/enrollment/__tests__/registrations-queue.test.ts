/*
 * The registrations page against RegistrationReview (ACA-2646, wave 1 drift
 * enrollment-registrations.md): a review queue (search, To review / Waitlisted / Decided with
 * counts, newest first, "N of N") beside the open request (answers, checks, consents, place on a
 * team, a sticky foot with what accepting does, Decline and Accept). No KPI row, no table, no
 * Export CSV key cap; the head carries Registration form and Register athlete.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  afterDecision,
  matchesQueueSearch,
  oldestToReview,
  openRequestId,
  queueRows,
  requestAge,
  shownRequestId,
  tabCounts,
  tabOf,
  type QueueRow,
} from "../registrations-model.ts";

const view = readFileSync(new URL("../registrations-view.tsx", import.meta.url), "utf8");
const page = view.slice(
  view.indexOf("export function RegistrationsView"),
  view.indexOf("function QueueItem"),
);
const pane = view.slice(view.indexOf("function LoadedReview"), view.indexOf("function AnswerList"));

const row = (over: Partial<QueueRow>): QueueRow => ({
  id: "reg_1",
  status: "submitted",
  submittedAt: "2026-11-25T09:00:00Z",
  child: { firstName: "Rania", lastName: "Saeed" },
  guardian: { firstName: "Huda", lastName: "Saeed" },
  preferredTeamName: "U12 Girls",
  resultTeamName: null,
  ...over,
});

const NOW = Date.parse("2026-11-28T09:00:00Z");

describe("the registrations queue model", () => {
  const rows = [
    row({ id: "a", status: "submitted", submittedAt: "2026-11-28T08:00:00Z" }),
    row({ id: "b", status: "in_review", submittedAt: "2026-11-25T09:00:00Z" }),
    row({ id: "c", status: "waitlisted" }),
    row({ id: "d", status: "accepted" }),
    row({ id: "e", status: "declined" }),
    row({ id: "f", status: "withdrawn" }),
  ];

  it("puts open requests to review, the waitlist apart, and every decided one together", () => {
    assert.equal(tabOf("submitted"), "review");
    assert.equal(tabOf("in_review"), "review");
    assert.equal(tabOf("waitlisted"), "waitlisted");
    assert.equal(tabOf("accepted"), "decided");
    assert.equal(tabOf("withdrawn"), "decided");
    assert.deepEqual(tabCounts(rows), { review: 2, waitlisted: 1, decided: 3 });
  });

  it("lists a tab newest first and searches the child, the guardian and the team", () => {
    assert.deepEqual(
      queueRows(rows, "review", "").map((r) => r.id),
      ["a", "b"],
    );
    assert.equal(matchesQueueSearch(row({}), "huda"), true);
    assert.equal(matchesQueueSearch(row({}), "u12"), true);
    assert.equal(matchesQueueSearch(row({}), "rania saeed"), true);
    assert.equal(matchesQueueSearch(row({}), "ziad"), false);
    assert.deepEqual(queueRows(rows, "decided", "nobody"), []);
  });

  it("says how long a request has waited in its largest whole unit", () => {
    assert.deepEqual(requestAge("2026-11-28T08:59:30Z", NOW), { unit: "minute", value: 1 });
    assert.deepEqual(requestAge("2026-11-28T08:00:00Z", NOW), { unit: "hour", value: 1 });
    assert.deepEqual(requestAge("2026-11-25T09:00:00Z", NOW), { unit: "day", value: 3 });
    assert.deepEqual(oldestToReview(rows, NOW), { unit: "day", value: 3 });
    assert.equal(oldestToReview([row({ status: "accepted" })], NOW), null);
  });

  it("opens the request the address names, else the first in the queue", () => {
    assert.equal(openRequestId("/enrollment/registrations/reg_9"), "reg_9");
    assert.equal(openRequestId("/enrollment/registrations"), null);
    assert.equal(openRequestId("/enrollment/registrations/"), null);
    const visible = queueRows(rows, "review", "");
    assert.equal(shownRequestId(visible, rows, null), "a");
    assert.equal(shownRequestId(visible, rows, "d"), "d");
    assert.equal(shownRequestId(visible, rows, "gone"), "a");
    assert.equal(shownRequestId([], rows, null), null);
  });

  it("moves to the next request after a decision, else the one before", () => {
    const visible = [{ id: "a" }, { id: "b" }, { id: "c" }];
    assert.equal(afterDecision(visible, "a"), "b");
    assert.equal(afterDecision(visible, "c"), "b");
    assert.equal(afterDecision([{ id: "a" }], "a"), null);
  });
});

describe("the registrations page", () => {
  it("has the head's line with the oldest request, Registration form and Register athlete", () => {
    assert.match(page, /console\.enrollment\.registrations\.waitingReviewOldest/);
    assert.match(page, /console\.enrollment\.registrations\.registrationForm/);
    assert.match(page, /console\.athletes\.register\.title/);
    assert.doesNotMatch(view, /ResourceKpis|ResourceTable|csvFilename/);
  });

  it("draws the queue: search, the three tabs with counts, newest first and N of N", () => {
    assert.match(page, /<SearchField/);
    assert.match(page, /<PageTabs<QueueTab>/);
    assert.match(page, /count: counts\[id\]/);
    assert.match(page, /console\.enrollment\.registrations\.queue\.newestFirst/);
    assert.match(page, /console\.enrollment\.registrations\.queue\.shownOf/);
    assert.match(view, /console\.enrollment\.registrations\.queue\.line/);
  });

  it("shows the open request beside the queue on a wide window, the drawer below it", () => {
    assert.match(page, /lg:grid-cols-\[minmax\(0,21rem\)_minmax\(0,1fr\)\]/);
    assert.match(page, /mode="pane"/);
    assert.match(view, /if \(wide\) return null;/);
    assert.match(view, /mode="drawer"/);
  });

  it("gives the pane its pager, answers, consents, teams and a foot that says what accepting does", () => {
    assert.match(pane, /<RecordPagerControl/);
    assert.match(pane, /console\.enrollment\.registrations\.answersTitle/);
    assert.match(pane, /console\.enrollment\.registrations\.consents/);
    assert.match(pane, /console\.enrollment\.registrations\.placeOnTeam/);
    assert.match(pane, /console\.enrollment\.registrations\.consequence\.accept/);
    assert.match(pane, /sticky bottom-0/);
    assert.match(pane, /shortcut="primary"/);
    assert.match(pane, /console\.enrollment\.registrations\.compare/);
  });

  it("never shows the family's health answers in the review", () => {
    assert.doesNotMatch(view, /value: r\.child\.medicalNotes\s*[,}]/);
    assert.doesNotMatch(view, /\{r\.child\.medicalNotes\}/);
    assert.match(pane, /console\.enrollment\.registrations\.healthHidden/);
  });
});
