import { describe, expect, it } from "vitest";

import {
  controlsWithoutTestId,
  emptiesWithoutDescription,
  hasOfflineGuard,
  physicalClasses,
  rawColours,
  readSource,
  smallButtonsUnder44,
  untitledLoads,
  usesSharedLoadStates,
} from "../contract";

/** Schedule and event screens (family, athlete, coach): audit flow A. */
const FILES = [
  "src/components/family/schedule-view.tsx",
  "src/app/events/[id].event.tsx",
  "src/components/event/event-detail.tsx",
  "src/components/event/session-booking-panel.tsx",
  "src/components/event/coach-panel.tsx",
  "src/components/event/family-panel.tsx",
  "src/components/family/rsvp-actions.tsx",
  "src/components/schedule/conflict-banner.tsx",
  "src/components/schedule/month-grid.tsx",
  "src/app/coach/(today)/schedule.tsx",
];
const LOADS = [
  "src/components/family/schedule-view.tsx",
  "src/app/events/[id].event.tsx",
  "src/components/event/event-detail.tsx",
  "src/app/coach/(today)/schedule.tsx",
];
// Writes that are not queued offline: bookings and coach actions. RSVP queues, so it is not listed.
const NOT_QUEUED_WRITES = [
  "src/components/event/session-booking-panel.tsx",
  "src/components/event/coach-panel.tsx",
];

describe("schedule: loading and error", () => {
  for (const f of LOADS)
    it(`${f} loads through the shared states, each with a title`, () => {
      const src = readSource(f);
      expect(usesSharedLoadStates(src)).toBe(true);
      expect(untitledLoads(src)).toEqual([]);
    });

  it("the coach week shows the offline banner above cached data", () => {
    expect(readSource("src/app/coach/(today)/schedule.tsx")).toMatch(/<OfflineBanner\b/);
  });
});

describe("schedule: empty states say what to do", () => {
  for (const f of FILES)
    it(`${f} has no Empty without a description`, () => {
      expect(emptiesWithoutDescription(readSource(f))).toEqual([]);
    });
});

describe("schedule: offline", () => {
  for (const f of NOT_QUEUED_WRITES)
    it(`${f} guards its non-queued writes with the shared line`, () => {
      expect(hasOfflineGuard(readSource(f))).toBe(true);
    });

  it("the family RSVP is queued offline, so it is not blocked", () => {
    expect(hasOfflineGuard(readSource("src/components/family/rsvp-actions.tsx"))).toBe(false);
  });
});

describe("schedule: 44 pt targets", () => {
  for (const f of FILES)
    it(`${f} has no small Button under 44 pt`, () => {
      expect(smallButtonsUnder44(readSource(f))).toEqual([]);
    });
});

describe("schedule: Arabic RTL and light/dark", () => {
  for (const f of FILES) {
    it(`${f} uses logical layout classes only`, () => {
      expect(physicalClasses(readSource(f))).toEqual([]);
    });
    it(`${f} uses colour tokens only`, () => {
      expect(rawColours(readSource(f))).toEqual([]);
    });
  }

  it("member-written event text is isolated for either direction", () => {
    for (const f of [
      "src/components/event/event-detail.tsx",
      "src/components/event/family-panel.tsx",
      "src/components/event/coach-panel.tsx",
    ])
      expect(readSource(f)).toMatch(/\bmemberText\(/);
  });
});

describe("schedule: Maestro can address the booking controls", () => {
  it("every Button and pressable in the schedule files has a testID", () => {
    for (const f of FILES) expect(controlsWithoutTestId(readSource(f)), f).toEqual([]);
  });
});
