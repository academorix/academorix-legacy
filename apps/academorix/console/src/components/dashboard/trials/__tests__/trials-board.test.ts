/*
 * The trials page against TrialsBoard (ACA-2646, wave 1 drift teams-trials.md): the head with its
 * line, one toolbar line with the team chip and the layout segment, the team band (team, places,
 * next trial session), columns on the surface ladder with count pills and a lock note while
 * dragging, and cards with a drag handle, a ••• menu and the "Next: …" line.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { defaultTeam, nextSlotFor, nextStepFor, placesTaken } from "../trials-model.ts";

const view = readFileSync(new URL("../trials-view.tsx", import.meta.url), "utf8");
const page = view.slice(
  view.indexOf("export function TrialsView"),
  view.indexOf("function TeamChip"),
);
const board = readFileSync(new URL("../trial-board.tsx", import.meta.url), "utf8");

const slot = (id: string, teamId: string, startsAt: string, past = false) => ({
  id,
  teamId,
  startsAt,
  past,
});

describe("the trials model", () => {
  const slots = [
    slot("s1", "u10", "2026-12-05T10:00:00Z"),
    slot("s2", "u12", "2026-11-29T10:00:00Z"),
    slot("s3", "u12", "2026-11-20T10:00:00Z", true),
  ];

  it("opens on the team with the soonest trial session, else the first team", () => {
    assert.equal(defaultTeam([{ id: "u10" }, { id: "u12" }], slots), "u12");
    assert.equal(defaultTeam([{ id: "u16" }], slots), "u16");
    assert.equal(defaultTeam([], slots), null);
  });

  it("finds a team's next trial session that has not started", () => {
    assert.equal(nextSlotFor(slots, "u12")?.id, "s2");
    assert.equal(nextSlotFor(slots, "u16"), null);
  });

  it("says what happens next by the card's stage", () => {
    assert.equal(
      nextStepFor({ status: "invited", registrationId: null }, "invited"),
      "markAttendance",
    );
    assert.equal(
      nextStepFor({ status: "attended", registrationId: null }, "attended"),
      "coachDecides",
    );
    assert.equal(nextStepFor({ status: "attended", registrationId: null }, "offer"), "convert");
    assert.equal(
      nextStepFor({ status: "attended", registrationId: "reg_1" }, "offer"),
      "openRequest",
    );
    assert.equal(
      nextStepFor({ status: "attended", registrationId: null }, "waitlist"),
      "awaitPlace",
    );
    assert.equal(nextStepFor({ status: "no_show", registrationId: null }, "decline"), "rebook");
    assert.equal(nextStepFor({ status: "attended", registrationId: null }, "decline"), "none");
  });

  it("counts places taken as enrolled plus held, never past capacity", () => {
    assert.equal(
      placesTaken({ capacity: 18, enrolled: 16, openOffers: 1, free: 1, waiting: 4 }),
      17,
    );
    assert.equal(
      placesTaken({ capacity: 10, enrolled: 10, openOffers: 2, free: 0, waiting: 0 }),
      10,
    );
  });
});

describe("the trials page", () => {
  it("has the head with its line, Invite and New trial session, and no KPI row", () => {
    assert.match(page, /<ResourcePageHeader/);
    assert.match(page, /console\.enrollment\.trials\.subLine/);
    assert.doesNotMatch(view, /KpiStrip|MetricKpi|<PageShell/);
  });

  it("puts search, the team chip and the layout segment on one line, and the team band under it", () => {
    assert.match(page, /role="search"/);
    assert.match(page, /<TeamChip/);
    assert.match(page, /<ViewSegment/);
    assert.match(page, /<TeamBand/);
    assert.match(view, /console\.enrollment\.trials\.band\.placesLine/);
    assert.match(view, /<TrialVideoLink slotId=\{next\.id\} \/>/);
  });

  it("puts the columns on the surface ladder with count pills and no empty-column words", () => {
    assert.match(board, /className=\{`\$\{STAGE_COLUMN\} transition-opacity`\}/);
    assert.match(board, /className=\{STAGE_COUNT\}/);
    assert.match(board, /className=\{STAGE_CARD\}/);
    assert.doesNotMatch(board, /ColumnIndicator/);
    assert.match(board, /className="sr-only">\{t\("console\.enrollment\.trials\.nobodyHere"\)/);
    assert.match(board, /console\.enrollment\.trials\.cantDropHere/);
  });

  it("gives each card a drag handle, a ••• menu with every move, and its next step", () => {
    assert.match(board, /<Kanban\.DragHandle/);
    assert.match(board, /console\.enrollment\.trials\.cardMenu/);
    assert.match(board, /console\.enrollment\.trials\.moveTo/);
    assert.match(board, /console\.enrollment\.trials\.nextLabel/);
    assert.match(board, /onMove=\{\(to\) => onMove\(c, to\)\}/);
  });
});
