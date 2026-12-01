/*
 * The calendar against the Calendar board (ACA-2646, wave 1 drift schedule-calendar.md): 24-hour
 * times through the person's clock, blocks with the time range and the place, the zone as a city
 * and its short name, the week's range as the heading, the clash count in the range bar, Day /
 * Week / Month / List as the segment with "By facility" and the map as chips, and today's date
 * and the now line in the accent with no grey weekend columns.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { formatClock, zoneLabel } from "../time.ts";

const page = readFileSync(new URL("../schedule-page.tsx", import.meta.url), "utf8");
const board = readFileSync(new URL("../agenda-board.tsx", import.meta.url), "utf8");
const styles = readFileSync(
  new URL(
    "../../../../../../../../packages/figentra/theming/assets/css/roles.css",
    import.meta.url,
  ),
  "utf8",
);

describe("calendar times and zone", () => {
  it("writes the time of day on the 24-hour clock by default", () => {
    assert.equal(formatClock("2026-11-13T12:30:00Z", "Asia/Dubai"), "16:30");
  });

  it("names the zone by its city and short name, never the IANA id alone", () => {
    const label = zoneLabel("Asia/Dubai", new Date("2026-11-13T12:00:00Z"));
    assert.match(label, /^Dubai \(.+\)$/);
    assert.doesNotMatch(label, /Asia\//);
    assert.equal(zoneLabel("America/New_York").startsWith("New York"), true);
  });
});

describe("the calendar page", () => {
  it("keeps the segment to Day, Week, Month and List, with By facility and Map as chips", () => {
    assert.match(page, /const WIDE_VIEWS = \["day", "week", "month", "list"\] as const;/);
    assert.match(page, /console\.ops\.schedule\.byFacility/);
    assert.match(page, /aria-pressed=\{view === "map"\}/);
  });

  it("shows the clash count in the range bar and the week as its range", () => {
    assert.match(page, /console\.ops\.schedule\.clashes/);
    assert.match(page, /formatDayRange\(/);
    assert.doesNotMatch(page, /console\.ops\.schedule\.withConflicts/);
    assert.match(page, /zoneLabel\(data\.timeZone\)/);
  });

  it("draws a block with its time range and place", () => {
    assert.match(board, /console\.ops\.schedule\.fromTo/);
    assert.match(board, /to: formatClock\(session\.end, timeZone\)/);
  });

  it("marks today and now in the accent and leaves weekend columns on the surface", () => {
    assert.match(styles, /--agenda-current-time-color: var\(--accent\)/);
    assert.match(styles, /\.agenda__day-column\[data-weekend\],/);
    assert.match(
      styles,
      /background-color: var\(--accent\);\n\s*color: var\(--accent-foreground\);/,
    );
    assert.doesNotMatch(styles, /background-color: var\(--danger-soft\);/);
  });
});
