import assert from "node:assert/strict";
import { test } from "node:test";

import {
  academyIds,
  EMPTY_DRAFT,
  noticeRequest,
  sendReady,
  TEXTS,
  timesFor,
  withKind,
} from "../status-notice.ts";

/* ACA-2938: Ops > Status email, the page's pure part. */

test("an incident text needs the incident and the next update", () => {
  const d = { ...EMPTY_DRAFT, ref: "inc_01ABC", nextUpdate: "2026-12-01T10:30" };
  const req = noticeRequest(d);
  assert.ok(req);
  assert.equal(req.kind, "incident");
  assert.equal(req.text, "investigating");
  assert.equal(req.allAcademies, true);
  assert.equal(req.academies, undefined);
  assert.ok(req.nextUpdateAt?.endsWith("Z"));
  assert.equal(noticeRequest({ ...d, nextUpdate: "" }), null);
  assert.equal(noticeRequest({ ...d, ref: "" }), null);
});

test("resolved asks since when; scheduled asks the window; completed asks no time", () => {
  assert.deepEqual(timesFor("resolved"), ["normalSince"]);
  assert.deepEqual(timesFor("scheduled"), ["window"]);
  assert.deepEqual(timesFor("completed"), []);
  const m = { ...withKind(EMPTY_DRAFT, "maintenance"), ref: "maintenance/1140656" };
  assert.equal(m.text, "scheduled");
  assert.equal(noticeRequest(m), null);
  const w = noticeRequest({
    ...m,
    startsAt: "2026-12-07T01:00",
    endsAt: "2026-12-07T03:00",
    othersKeepWorking: true,
  });
  assert.equal(w?.othersKeepWorking, true);
  assert.ok(w?.startsAt && w.endsAt);
  const done = noticeRequest({ ...m, text: "completed" });
  assert.equal(done?.startsAt, undefined);
});

test("a kind offers only its own texts", () => {
  assert.equal(noticeRequest({ ...EMPTY_DRAFT, ref: "inc_1", text: "completed" }), null);
  assert.deepEqual(TEXTS.maintenance, ["scheduled", "completed"]);
  assert.equal(withKind({ ...EMPTY_DRAFT, ref: "inc_1" }, "incident").ref, "");
});

test("named academies: cleaned, deduplicated, at least one", () => {
  assert.deepEqual(academyIds(" ten_1, ten_2\nten_1  ten_3 "), ["ten_1", "ten_2", "ten_3"]);
  const base = { ...EMPTY_DRAFT, ref: "inc_1", nextUpdate: "2026-12-01T10:30", all: false };
  assert.equal(noticeRequest({ ...base, academies: " , " }), null);
  assert.deepEqual(noticeRequest({ ...base, academies: "ten_9" })?.academies, ["ten_9"]);
});

test("a send needs a reason (10 to 500) and where the owner approved it", () => {
  assert.equal(sendReady("Sign-in down for all", "FIG-88 30 Nov"), true);
  assert.equal(sendReady("short", "FIG-88"), false);
  assert.equal(sendReady("Sign-in down for all", "  "), false);
});
