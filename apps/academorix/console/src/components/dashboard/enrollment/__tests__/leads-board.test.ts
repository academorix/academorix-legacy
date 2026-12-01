/*
 * The leads page against LeadsBoardP1 (ACA-2646, wave 1 drift enrollment-leads.md): the head with
 * its line, the four tiles, the views strip with live counts, one toolbar line, the five open
 * stage columns and the Closed column (Won and Lost drop boxes that link to their lists), and the
 * card's details (next step, owner, follow-up tag, ••• menu). No source cards above the board.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  activeTerm,
  closedInTerm,
  followUpTag,
  inView,
  offersWaiting,
  OPEN_STAGES,
  overdueCount,
  sortLeads,
  toLeadView,
  viewCounts,
  viewIsList,
  type LeadFacts,
} from "../leads-model.ts";

const view = readFileSync(new URL("../leads-view.tsx", import.meta.url), "utf8");
const page = view.slice(
  view.indexOf("export function LeadsView"),
  view.indexOf("function LeadBoard"),
);
const columns = readFileSync(new URL("../../crud/stage-columns.ts", import.meta.url), "utf8");

const lead = (over: Partial<LeadFacts>): LeadFacts => ({
  stage: "new",
  ownerUserId: null,
  followUpOn: null,
  followUp: "none",
  stageChangedAt: "2026-11-10T09:00:00Z",
  lastActivityAt: null,
  createdAt: "2026-11-01T09:00:00Z",
  ...over,
});

describe("the leads model", () => {
  const term = activeTerm([
    { status: "closed", startsOn: "2025-09-01", endsOn: "2026-06-30" },
    { status: "active", startsOn: "2026-09-01", endsOn: "2027-06-30" },
  ]);
  const leads = [
    lead({ stage: "new" }),
    lead({
      stage: "contacted",
      ownerUserId: "usr_1",
      followUp: "overdue",
      followUpOn: "2026-11-09",
    }),
    lead({ stage: "offer", ownerUserId: "usr_1" }),
    lead({ stage: "won", stageChangedAt: "2026-10-02T10:00:00Z" }),
    lead({ stage: "won", stageChangedAt: "2026-05-02T10:00:00Z" }),
    lead({ stage: "lost", stageChangedAt: "2026-11-02T10:00:00Z" }),
  ];

  it("takes the active season as the term, and none without one", () => {
    assert.deepEqual(term, { from: "2026-09-01", to: "2027-06-30" });
    assert.equal(activeTerm([]), null);
    assert.equal(activeTerm(undefined), null);
    assert.equal(closedInTerm(lead({ stageChangedAt: "2026-05-02T00:00:00Z" }), term), false);
    assert.equal(closedInTerm(lead({ stageChangedAt: "2026-05-02T00:00:00Z" }), null), true);
  });

  it("counts open, unassigned, won and lost this term", () => {
    assert.deepEqual(viewCounts(leads, term), { open: 3, unassigned: 1, won: 1, lost: 1 });
    assert.deepEqual(viewCounts(leads, null), { open: 3, unassigned: 1, won: 2, lost: 1 });
    assert.equal(inView(lead({ stage: "won" }), "open", term), false);
  });

  it("reads won and lost as lists, the others on the board", () => {
    assert.equal(viewIsList("won"), true);
    assert.equal(viewIsList("lost"), true);
    assert.equal(viewIsList("open"), false);
    assert.equal(toLeadView("unassigned"), "unassigned");
    assert.equal(toLeadView("everything"), undefined);
  });

  it("draws five open stages before the Closed column", () => {
    assert.deepEqual([...OPEN_STAGES], ["new", "contacted", "trial_booked", "trial_done", "offer"]);
  });

  it("words the follow-up as Overdue, Today, the day or none", () => {
    assert.deepEqual(followUpTag(lead({ followUp: "overdue" })), { kind: "overdue" });
    assert.deepEqual(followUpTag(lead({ followUp: "due" })), { kind: "today" });
    assert.deepEqual(followUpTag(lead({ followUp: "scheduled", followUpOn: "2026-11-16" })), {
      kind: "on",
      day: "2026-11-16",
    });
    assert.deepEqual(followUpTag(lead({})), { kind: "none" });
    assert.equal(overdueCount(leads), 1);
    assert.equal(offersWaiting(leads), 1);
  });

  it("sorts by the nearest follow-up (none last) or the newest, else keeps the server's order", () => {
    const a = lead({ followUpOn: "2026-11-20", createdAt: "2026-11-03T00:00:00Z" });
    const b = lead({ followUpOn: null, createdAt: "2026-11-05T00:00:00Z" });
    const c = lead({ followUpOn: "2026-11-12", createdAt: "2026-11-01T00:00:00Z" });
    assert.deepEqual(sortLeads([a, b, c], "followUp"), [c, a, b]);
    assert.deepEqual(sortLeads([a, b, c], "newest"), [b, a, c]);
    assert.deepEqual(sortLeads([a, b, c], "activity"), [a, b, c]);
  });
});

describe("the leads page against the board", () => {
  it("has the head with its line, Message and Add lead, inside the page gutter", () => {
    assert.match(page, /<ResourcePageHeader/);
    assert.match(page, /console\.enrollment\.board\.subLine/);
    assert.match(page, /console\.enrollment\.board\.addLead/);
    assert.match(page, /console\.enrollment\.board\.message/);
    assert.doesNotMatch(page, /<PageShell/);
  });

  it("draws follow-ups due, new leads, offers waiting and conversion; no source cards", () => {
    for (const key of [
      "console.analytics.list.followUpsDue",
      "console.analytics.list.newLeads",
      "console.enrollment.board.offersWaiting",
      "console.analytics.list.conversion",
    ])
      assert.ok(page.includes(key), key);
    assert.match(page, /console\.enrollment\.board\.overdueN/);
    assert.doesNotMatch(view, /function Attribution/);
    assert.doesNotMatch(page, /console\.analytics\.list\.openLeads/);
  });

  it("has the views strip with counts, and search, Filter, layout and sort on one line", () => {
    assert.match(page, /<ViewTabs/);
    assert.match(page, /count: counts\[v\]/);
    assert.match(page, /role="search"/);
    assert.match(page, /<FiltersPopover/);
    assert.match(page, /<ViewSegment<LeadsLayout>/);
    assert.match(page, /console\.enrollment\.board\.sort\.menu/);
  });

  it("ends the board with a Closed column of Won and Lost drop boxes linking to their lists", () => {
    assert.match(view, /function ClosedColumn/);
    assert.match(view, /useKanbanColumn\(kanban, "won"\)/);
    assert.match(view, /useKanbanColumn\(kanban, "lost"\)/);
    assert.match(view, /console\.enrollment\.board\.closed\.seeWon/);
    assert.match(view, /onPress=\{\(\) => onShow\(b\.id\)\}/);
  });

  it("gives each card its next step, owner or Unassigned, follow-up tag and ••• menu", () => {
    assert.match(view, /console\.enrollment\.board\.nextLabel/);
    assert.match(view, /console\.enrollment\.board\.unassigned/);
    assert.match(view, /<FollowUpTag lead=\{l\} \/>/);
    assert.match(view, /console\.enrollment\.board\.cardMenu/);
  });

  it("puts columns and cards on the surface ladder: no grey body, no empty-column words", () => {
    assert.match(columns, /bg-surface/);
    assert.match(columns, /bg-transparent/);
    assert.match(columns, /shadow-none/);
    assert.match(view, /className=\{STAGE_COLUMN\}/);
    assert.match(view, /className="sr-only">\{t\("console\.enrollment\.board\.noLeads"\)/);
    assert.doesNotMatch(view, /ColumnIndicator/);
  });
});
