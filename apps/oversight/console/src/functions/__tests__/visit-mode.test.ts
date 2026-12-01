import assert from "node:assert/strict";
import { test } from "node:test";

import type { OutboxItem } from "../outbox.function.ts";
import { durationParts, liveModeOf, minutesOf, PAUSE_REASONS } from "../visit-mode.function.ts";

const READ = 1_000_000;
const NOW = READ + 60_000;
const at = (ms: number) => new Date(ms).toISOString();

/** Only what the mode reads: the visit, the kind, the state, the order and the device's own time of the press. */
function waiting(
  kind: "start" | "pause" | "resume" | "close",
  atMs: number,
  seq: number,
  over: Record<string, unknown> = {},
): OutboxItem {
  const payload = kind === "pause" ? { kind: "pause", reason: "incident" } : { kind };
  return {
    id: `i${seq}`,
    inspectionId: "v1",
    kind,
    state: "queued",
    seq,
    capturedAt: at(atMs),
    payload,
    ...over,
  } as unknown as OutboxItem;
}

const active = { mode: "active" as const, onSiteSeconds: 600 };

test("an active visit's clock is the server's count plus the time since it was read", () => {
  const live = liveModeOf(active, [], "v1", READ, NOW);
  assert.equal(live.mode, "active");
  assert.equal(live.chip, "on_site");
  assert.equal(live.onSiteSeconds, 660);
  assert.equal(live.waiting, false);
});

test("a paused visit's clock stands still and says why", () => {
  const live = liveModeOf(
    { mode: "paused", onSiteSeconds: 600, pauseReason: "break" },
    [],
    "v1",
    READ,
    NOW,
  );
  assert.equal(live.chip, "paused");
  assert.equal(live.onSiteSeconds, 600);
  assert.equal(live.pauseReason, "break");
});

test("a pause waiting on the phone stops the clock at the press, not at the arrival of the call", () => {
  const live = liveModeOf(active, [waiting("pause", READ + 20_000, 1)], "v1", READ, NOW);
  assert.equal(live.mode, "paused");
  assert.equal(live.chip, "paused");
  assert.equal(live.onSiteSeconds, 620);
  assert.equal(live.pauseReason, "incident");
  assert.equal(live.waiting, true);
});

test("a resume after it starts the clock again from its own time", () => {
  const live = liveModeOf(
    active,
    [waiting("pause", READ + 20_000, 1), waiting("resume", READ + 40_000, 2)],
    "v1",
    READ,
    NOW,
  );
  assert.equal(live.mode, "active");
  assert.equal(live.chip, "on_site");
  // 600 + 20 until the pause, nothing while paused, then 20 from the resume to now.
  assert.equal(live.onSiteSeconds, 640);
  assert.equal("pauseReason" in live, false);
  assert.equal(live.waiting, true);
});

test("another visit's items, and items the read already shows, change nothing", () => {
  const other = waiting("pause", READ + 20_000, 1, { inspectionId: "v2" });
  assert.equal(liveModeOf(active, [other], "v1", READ, NOW).onSiteSeconds, 660);
  const seen = waiting("pause", READ + 20_000, 1, { state: "sent", sentAt: READ - 1 });
  assert.equal(liveModeOf(active, [seen], "v1", READ, NOW).mode, "active");
  // A pause sent AFTER the read is not in the read yet: it counts, and nothing is waiting any more.
  const later = waiting("pause", READ + 20_000, 1, { state: "sent", sentAt: READ + 1 });
  const live = liveModeOf(active, [later], "v1", READ, NOW);
  assert.equal(live.mode, "paused");
  assert.equal(live.waiting, false);
});

test("a visit not yet started begins at its start's own time", () => {
  const live = liveModeOf(undefined, [waiting("start", READ + 10_000, 1)], "v1", READ, NOW);
  assert.equal(live.mode, "active");
  assert.equal(live.onSiteSeconds, 50);
  assert.equal(liveModeOf(undefined, [], "v1", READ, NOW).chip, "not_started");
});

test("a close ends the visit and counts the time until it", () => {
  const live = liveModeOf(active, [waiting("close", READ + 30_000, 1)], "v1", READ, NOW);
  assert.equal(live.mode, "closed");
  assert.equal(live.chip, "closed");
  assert.equal(live.onSiteSeconds, 630);
});

test("a press timed after now (a wrong device clock) counts only until now", () => {
  const live = liveModeOf(active, [waiting("pause", NOW + 99_999, 1)], "v1", READ, NOW);
  assert.equal(live.mode, "paused");
  assert.equal(live.onSiteSeconds, 660);
});

test("seconds become whole hours and minutes, never negative", () => {
  assert.deepEqual(durationParts(3725), { hours: 1, minutes: 2 });
  assert.deepEqual(durationParts(3600), { hours: 1, minutes: 0 });
  assert.deepEqual(durationParts(59), { hours: 0, minutes: 0 });
  assert.deepEqual(durationParts(-5), { hours: 0, minutes: 0 });
  assert.equal(minutesOf(90), 2);
  assert.equal(minutesOf(29), 0);
  assert.equal(minutesOf(-10), 0);
});

test("a pause has four reasons, in the order the menu shows them", () => {
  assert.deepEqual([...PAUSE_REASONS], ["incident", "break", "office_call", "other"]);
});
