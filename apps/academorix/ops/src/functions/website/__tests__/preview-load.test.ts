import assert from "node:assert/strict";
import { test } from "node:test";

import {
  isInFuture,
  previewLoadKey,
  previewLoadState,
  previewLoaded,
  previewOutcomeOnAddress,
  previewTimedOut,
  type PreviewOutcome,
} from "../preview-load.function.ts";

/* ------------------------------------------------------------------------------------------ */
/* The preview's load state: the derived version behaves as the effect-driven one did          */
/* ------------------------------------------------------------------------------------------ */

type Ev = { t: "address"; src: string | null; attempt: number } | { t: "load" } | { t: "timeout" };

/**
 * The previous screen: one `state`, reset by an effect when (src, attempt) changed, set to "ready"
 * by the frame's load, and to "failed" by the clock only while still "loading". It is replayed here
 * so the new, derived state can be compared with it event by event.
 */
function oldMachine() {
  let state: "loading" | "ready" | "failed" = "loading";
  let at: { src: string | null; attempt: number } | null = null;
  return {
    apply(e: Ev) {
      if (e.t === "address") {
        if (at && at.src === e.src && at.attempt === e.attempt) return state; // deps unchanged
        at = { src: e.src, attempt: e.attempt };
        state = e.src ? "loading" : "failed";
      } else if (e.t === "load") {
        state = "ready";
      } else if (state === "loading") {
        state = "failed";
      }
      return state;
    },
  };
}

/** The new screen: an outcome tied to a load key; the state is derived from both. */
function newMachine() {
  let key: string | null = null;
  let outcome: PreviewOutcome = null;
  return {
    apply(e: Ev) {
      if (e.t === "address") {
        const next = previewLoadKey(e.src, e.attempt);
        outcome = previewOutcomeOnAddress(key, next, outcome);
        key = next;
      } else if (e.t === "load") {
        if (key !== null) outcome = previewLoaded(key);
      } else outcome = previewTimedOut(key, outcome);
      return previewLoadState(key, outcome);
    },
  };
}

test("preview load state: every event sequence ends in the same state as before", () => {
  const addresses: Ev[] = [
    { t: "address", src: "https://site.example/a?theme=light", attempt: 0 },
    { t: "address", src: "https://site.example/a?theme=light", attempt: 1 },
    { t: "address", src: "https://site.example/b?theme=light", attempt: 0 },
    { t: "address", src: null, attempt: 0 },
  ];
  // A frame exists, and its clock runs, only while there is an address; a load or a timeout with
  // none cannot happen, so those two events are skipped when the current address is null.
  const events: Ev[] = [...addresses, { t: "load" }, { t: "timeout" }];
  let sequences = 0;
  const walk = (prefix: Ev[], depth: number): void => {
    if (depth === 0) return;
    for (const e of events) {
      const seq = [...prefix, e];
      const before = oldMachine();
      const after = newMachine();
      let current: string | null = "unset";
      let valid = true;
      for (const step of seq) {
        if (step.t === "address") current = step.src;
        else if (current === null || current === "unset") valid = false;
        if (!valid) break;
        assert.equal(after.apply(step), before.apply(step), JSON.stringify(seq));
      }
      if (valid) {
        sequences += 1;
        walk(seq, depth - 1);
      }
    }
  };
  walk([], 6);
  assert.ok(sequences > 1000);
});

test("preview load state: no address fails, a new address or a retry loads again", () => {
  assert.equal(previewLoadState(null, null), "failed");
  assert.equal(previewLoadKey(null, 3), null);
  const k0 = previewLoadKey("https://x.example/", 0)!;
  const k1 = previewLoadKey("https://x.example/", 1)!;
  assert.equal(previewLoadState(k0, null), "loading");
  assert.equal(previewLoadState(k0, previewLoaded(k0)), "ready");
  assert.equal(previewLoadState(k1, previewLoaded(k0)), "loading");
  const failed = previewTimedOut(k0, null);
  assert.equal(previewLoadState(k0, failed), "failed");
  assert.equal(previewLoadState(k1, failed), "loading");
  // A load that finished is not failed by a late clock.
  assert.deepEqual(previewTimedOut(k0, previewLoaded(k0)), previewLoaded(k0));
});

test("isInFuture reads the instant against a given now, and treats no date as not in the future", () => {
  const now = Date.parse("2026-11-17T10:00:00Z");
  assert.equal(isInFuture("2026-11-17T10:00:01Z", now), true);
  assert.equal(isInFuture("2026-11-17T10:00:00Z", now), false);
  assert.equal(isInFuture("2026-11-16T10:00:00Z", now), false);
  assert.equal(isInFuture(null, now), false);
});
