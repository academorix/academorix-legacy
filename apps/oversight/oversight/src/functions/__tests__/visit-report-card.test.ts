import assert from "node:assert/strict";
import { test } from "node:test";

import {
  integrityFactOf,
  REVIEW_SCAN_PAGES,
  reportAudienceOf,
  reviewFactsOf,
  reviewLookupOf,
  showsIntegrity,
  showsReview,
  showsTime,
  timeFactsOfTime,
  timeFactsOfTimeline,
} from "../visit-report-card.function.ts";

const person = (text: string) => /ahmed|sara/i.test(text);

test("the inspector and the office read the integrity line and the time; only the office reads the review", () => {
  const own = reportAudienceOf(true, { reviewVisits: false });
  const office = reportAudienceOf(false, { reviewVisits: true });
  const other = reportAudienceOf(false, { reviewVisits: false });
  assert.deepEqual(own, { inspector: true, reviewer: false });
  assert.equal(showsIntegrity(own), true);
  assert.equal(showsTime(own), true);
  assert.equal(showsReview(own), false);
  assert.equal(showsIntegrity(office), true);
  assert.equal(showsReview(office), true);
  assert.equal(showsIntegrity(other), false);
  assert.equal(showsTime(other), false);
  assert.equal(showsReview(other), false);
});

test("no integrity line is no fact; 'none' is one; a declaration carries its words", () => {
  assert.equal(integrityFactOf(undefined, person), null);
  assert.deepEqual(integrityFactOf({ offered: "none" }, person), { kind: "none" });
  assert.deepEqual(
    integrityFactOf(
      { offered: "declared", declaration: "  A coffee from the front desk.  " },
      person,
    ),
    { kind: "declared", declaration: "A coffee from the front desk." },
  );
});

test("a declaration with no words, or one that names a person, is never printed", () => {
  assert.deepEqual(integrityFactOf({ offered: "declared" }, person), {
    kind: "declared",
    declaration: null,
  });
  assert.deepEqual(integrityFactOf({ offered: "declared", declaration: "   " }, person), {
    kind: "declared",
    declaration: null,
  });
  assert.deepEqual(
    integrityFactOf({ offered: "declared", declaration: "A gift from Ahmed" }, person),
    { kind: "declared", declaration: null },
  );
});

test("the inspector's time carries the clock times; the office's carries the time out of sight", () => {
  assert.deepEqual(timeFactsOfTime({ onSiteSeconds: 3900, startedAt: "09:10", endedAt: "10:15" }), {
    onSiteSeconds: 3900,
    outOfAppSeconds: null,
    from: "09:10",
    to: "10:15",
  });
  assert.deepEqual(timeFactsOfTime({ onSiteSeconds: -5 }), {
    onSiteSeconds: 0,
    outOfAppSeconds: null,
    from: null,
    to: null,
  });
  assert.deepEqual(
    timeFactsOfTimeline({
      answers: 40,
      fastAnswers: 2,
      medianSecondsPerAnswer: 20,
      outOfAppSeconds: 120,
      onSiteSeconds: 2700,
    }),
    { onSiteSeconds: 2700, outOfAppSeconds: 120, from: null, to: null },
  );
});

const row = (inspectionId: string) => ({ inspectionId });

test("the review of a visit is found among the rows read, or the lookup says what to do next", () => {
  const rows = [row("i1"), row("i2")];
  assert.deepEqual(reviewLookupOf({ rows, inspectionId: "i2", hasMore: true, pages: 1 }), {
    state: "found",
    review: rows[1],
  });
  // Not there, and the last page has a cursor: read another page.
  assert.deepEqual(reviewLookupOf({ rows, inspectionId: "i9", hasMore: true, pages: 1 }), {
    state: "more",
  });
  // Not there and the queue is read to its end: the visit is not in it.
  assert.deepEqual(reviewLookupOf({ rows, inspectionId: "i9", hasMore: false, pages: 1 }), {
    state: "none",
  });
});

test("the lookup stops after the pages it may read and sends the person to the queue", () => {
  const rows = [row("i1")];
  assert.deepEqual(
    reviewLookupOf({ rows, inspectionId: "i9", hasMore: true, pages: REVIEW_SCAN_PAGES - 1 }),
    { state: "more" },
  );
  assert.deepEqual(
    reviewLookupOf({ rows, inspectionId: "i9", hasMore: true, pages: REVIEW_SCAN_PAGES }),
    { state: "unknown" },
  );
  assert.deepEqual(
    reviewLookupOf({ rows, inspectionId: "i9", hasMore: true, pages: 2, maxPages: 2 }),
    { state: "unknown" },
  );
  // A row on the last page it may read is still found.
  assert.equal(
    reviewLookupOf({ rows, inspectionId: "i1", hasMore: true, pages: REVIEW_SCAN_PAGES }).state,
    "found",
  );
});

test("a waiting review has its flags and no decision; a decided one has both", () => {
  assert.deepEqual(
    reviewFactsOf({ flags: ["fast_answers", "off_site_start"], state: "waiting" }, [
      "tamper_signal",
    ]),
    { flags: ["fast_answers", "off_site_start"], state: "waiting", decision: null },
  );
  assert.deepEqual(
    reviewFactsOf({ flags: ["random_sample"], state: "decided", decision: "accepted" }, []),
    { flags: ["random_sample"], state: "decided", decision: "accepted" },
  );
});

test("a decided review with no decision word says decided and nothing more", () => {
  assert.deepEqual(reviewFactsOf({ flags: [], state: "decided" }, []), {
    flags: [],
    state: "decided",
    decision: null,
  });
});

test("with no review row the timeline's flags are what the app saw, each once", () => {
  assert.deepEqual(
    reviewFactsOf(undefined, ["long_out_of_app", "long_out_of_app", "fast_answers"]),
    {
      flags: ["long_out_of_app", "fast_answers"],
      state: null,
      decision: null,
    },
  );
  assert.deepEqual(reviewFactsOf(undefined, []), { flags: [], state: null, decision: null });
});
