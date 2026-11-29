import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  blocker,
  draftOf,
  hourText,
  isDirty,
  lastRunKind,
  reachesNewPeople,
  scheduleStatus,
  toggleInput,
  weekdayNames,
  whenParts,
  type ScheduleDraft,
  type ScheduleLike,
} from "../schedule-reports-model";

const existing: ScheduleLike = {
  id: "rsc_1",
  savedReportId: "srp_1",
  cadence: "monthly",
  weekday: 3,
  dayOfMonth: 15,
  hour: 9,
  recipientUserIds: ["usr_a", "usr_b"],
  attachCsv: true,
  active: false,
};

describe("draftOf", () => {
  it("opens a new schedule weekly on Monday at 07:00 for the saved report asked for", () => {
    assert.deepEqual(draftOf(undefined, "srp_9"), {
      savedReportId: "srp_9",
      cadence: "weekly",
      weekday: 1,
      dayOfMonth: 1,
      hour: 7,
      recipientUserIds: [],
      attachCsv: false,
      active: true,
    });
  });
  it("leaves the report empty when none was asked for, never the first one", () => {
    assert.equal(draftOf(undefined, null).savedReportId, "");
  });
  it("opens an existing schedule as it is, with its own copy of the recipients", () => {
    const d = draftOf(existing, "srp_other");
    assert.equal(d.savedReportId, "srp_1");
    assert.equal(d.cadence, "monthly");
    assert.equal(d.active, false);
    assert.notEqual(d.recipientUserIds, existing.recipientUserIds);
  });
});

describe("isDirty", () => {
  const base = draftOf(existing, null);
  it("is false for the same draft and for recipients picked in another order", () => {
    assert.equal(isDirty(base, draftOf(existing, null)), false);
    assert.equal(isDirty({ ...base, recipientUserIds: ["usr_b", "usr_a"] }, base), false);
  });
  it("is true after any change", () => {
    assert.equal(isDirty({ ...base, hour: 10 }, base), true);
    assert.equal(isDirty({ ...base, recipientUserIds: ["usr_a"] }, base), true);
    assert.equal(isDirty({ ...base, attachCsv: false }, base), true);
  });
});

describe("blocker", () => {
  const ok: ScheduleDraft = {
    savedReportId: "srp_1",
    cadence: "weekly",
    weekday: 1,
    dayOfMonth: 1,
    hour: 7,
    recipientUserIds: ["usr_a"],
    attachCsv: false,
    active: true,
  };
  it("lets a complete draft through", () => {
    assert.equal(blocker(ok, 20), null);
  });
  it("asks for the report first", () => {
    assert.equal(blocker({ ...ok, savedReportId: "" }, 20), "report");
  });
  it("checks the day for the cadence only", () => {
    assert.equal(blocker({ ...ok, weekday: 7 }, 20), "weekday");
    assert.equal(blocker({ ...ok, cadence: "monthly", weekday: 7, dayOfMonth: 28 }, 20), null);
    assert.equal(blocker({ ...ok, cadence: "monthly", dayOfMonth: 29 }, 20), "dayOfMonth");
    assert.equal(blocker({ ...ok, cadence: "monthly", dayOfMonth: 0 }, 20), "dayOfMonth");
  });
  it("keeps the hour to a whole hour of the day", () => {
    assert.equal(blocker({ ...ok, hour: 24 }, 20), "hour");
    assert.equal(blocker({ ...ok, hour: 7.5 }, 20), "hour");
    assert.equal(blocker({ ...ok, hour: 0 }, 20), null);
  });
  it("needs one recipient, no more than the limit, none twice", () => {
    assert.equal(blocker({ ...ok, recipientUserIds: [] }, 20), "recipients");
    assert.equal(blocker({ ...ok, recipientUserIds: ["a", "b", "c"] }, 2), "tooManyRecipients");
    assert.equal(blocker({ ...ok, recipientUserIds: ["a", "a"] }, 20), "duplicateRecipient");
  });
});

describe("weekdayNames, hourText and whenParts", () => {
  it("lists the week from Sunday", () => {
    const names = weekdayNames("en");
    assert.equal(names.length, 7);
    assert.equal(names[0], "Sunday");
    assert.equal(names[1], "Monday");
  });
  it("writes a whole hour as a clock time", () => {
    // en-GB writes the 24-hour form; en-US the 12-hour one (the narrow space varies by ICU).
    // The leading zero depends on the ICU build: the 24-hour form either way.
    assert.match(hourText(7, "en-GB"), /^0?7:00$/);
    assert.equal(hourText(18, "en-GB"), "18:00");
    assert.match(hourText(18, "en-US"), /^6:00\s?PM$/);
    assert.match(hourText(0, "en-US"), /^12:00\s?AM$/);
  });
  it("gives the pieces of the sentence", () => {
    const week = weekdayNames("en");
    assert.deepEqual(
      whenParts({ cadence: "weekly", weekday: 1, dayOfMonth: 1, hour: 7 }, week, "en-GB"),
      {
        cadence: "weekly",
        day: "Monday",
        time: hourText(7, "en-GB"),
      },
    );
    assert.deepEqual(
      whenParts({ cadence: "monthly", weekday: 1, dayOfMonth: 15, hour: 9 }, week, "en-GB"),
      {
        cadence: "monthly",
        day: "15",
        time: hourText(9, "en-GB"),
      },
    );
  });
});

describe("scheduleStatus", () => {
  it("carries the next send only for an active schedule", () => {
    assert.deepEqual(scheduleStatus({ active: true, nextRunAt: "2026-11-23T03:00:00Z" }), {
      kind: "active",
      nextRunAt: "2026-11-23T03:00:00Z",
    });
    assert.deepEqual(scheduleStatus({ active: false, nextRunAt: "2026-11-23T03:00:00Z" }), {
      kind: "paused",
      nextRunAt: null,
    });
  });
});

describe("lastRunKind", () => {
  it("tells never, sent and not sent apart", () => {
    assert.equal(lastRunKind({ lastRunAt: null, lastOutcome: null }), "never");
    assert.equal(lastRunKind({ lastRunAt: "2026-11-16T03:00:00Z", lastOutcome: "sent" }), "sent");
    assert.equal(
      lastRunKind({
        lastRunAt: "2026-11-16T03:00:00Z",
        lastOutcome: "waiting on the email provider",
      }),
      "held",
    );
  });
});

describe("toggleInput", () => {
  it("changes only the active flag", () => {
    const input = toggleInput(existing, true);
    assert.equal(input.active, true);
    assert.deepEqual({ ...input, active: false }, { ...draftOf(existing, null), id: "rsc_1" });
  });
});

describe("reachesNewPeople", () => {
  const draft = { active: true, recipientUserIds: ["a", "b"] };
  it("asks for a new active schedule", () => {
    assert.equal(reachesNewPeople(draft, undefined), "create");
  });
  it("asks when a paused schedule is turned on", () => {
    assert.equal(
      reachesNewPeople(draft, { active: false, recipientUserIds: ["a", "b"] }),
      "resume",
    );
  });
  it("asks when an active schedule gains a recipient", () => {
    assert.equal(reachesNewPeople(draft, { active: true, recipientUserIds: ["a"] }), "widen");
  });
  it("saves at once when pausing, when nobody is added, and when nobody is picked", () => {
    assert.equal(reachesNewPeople({ ...draft, active: false }, undefined), null);
    assert.equal(
      reachesNewPeople(
        { active: true, recipientUserIds: ["a"] },
        { active: true, recipientUserIds: ["b", "a"] },
      ),
      null,
    );
    assert.equal(reachesNewPeople({ active: true, recipientUserIds: [] }, undefined), null);
  });
});
