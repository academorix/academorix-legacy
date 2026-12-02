import assert from "node:assert/strict";
import { test } from "node:test";
import {
  avatarRoleOf,
  canSend,
  mentionTargets,
  phonePane,
  selectedThread,
  threadAudience,
  unreadCount,
  whenWords,
} from "../messages-model.ts";

const now = new Date("2026-11-17T12:00:00.000Z");

test("whenWords: seconds, minutes, hours, yesterday, then the date", () => {
  assert.equal(whenWords("2026-11-17T11:59:50.000Z", now, "en"), "now");
  assert.equal(whenWords("2026-11-17T11:55:00.000Z", now, "en"), "5 minutes ago");
  assert.equal(whenWords("2026-11-17T09:00:00.000Z", now, "en"), "3 hours ago");
  assert.equal(whenWords("2026-11-16T12:00:00.000Z", now, "en"), "yesterday");
  assert.equal(whenWords("2026-11-01T12:00:00.000Z", now, "en"), "Nov 1, 2026");
  assert.equal(whenWords("nonsense", now, "en"), "");
});

test("avatarRoleOf: staff draw a coach, families their own", () => {
  assert.equal(avatarRoleOf("staff"), "coach");
  assert.equal(avatarRoleOf("guardian"), "guardian");
  assert.equal(avatarRoleOf("athlete"), "athlete");
});

const members = [
  { userId: "u1", name: "Sara Coach", kind: "staff", detail: "Head coach", copied: false },
  { userId: "u2", name: "Adam", kind: "athlete", detail: "U10", copied: false },
  { userId: "u3", name: "Omar", kind: "guardian", detail: "Adam's guardian", copied: true },
] as const;

test("threadAudience: marks the reader, lists the copied guardian, shows for a minor", () => {
  const a = threadAudience(
    { members, involvesMinor: true, oversight: false, postBlocked: null },
    "u1",
  );
  assert.equal(a.show, true);
  assert.deepEqual(
    a.people.map((p) => [p.userId, p.isMe]),
    [
      ["u1", true],
      ["u2", false],
      ["u3", false],
    ],
  );
  assert.deepEqual(
    a.copied.map((m) => m.userId),
    ["u3"],
  );
  assert.deepEqual(
    a.others.map((m) => m.userId),
    ["u2", "u3"],
  );
});

test("threadAudience: an oversight reader is nobody's member, everyone is an other", () => {
  const a = threadAudience(
    { members, involvesMinor: false, oversight: true, postBlocked: "read only" },
    undefined,
  );
  assert.equal(a.show, true);
  assert.equal(a.others.length, 3);
  assert.equal(
    threadAudience({ members, involvesMinor: false, oversight: false, postBlocked: null }, "u1")
      .show,
    false,
  );
});

test("mentionTargets: members only, not the sender, typed names count, once each", () => {
  assert.deepEqual(mentionTargets(["u2", "u9", "u1"], "hi @Adam", members, "u1"), ["u2"]);
  assert.deepEqual(mentionTargets([], "ping @omar and @Omar", members, "u1"), ["u3"]);
  assert.deepEqual(mentionTargets([], "no mention", members, "u1"), []);
});

test("phone: the list until a thread is chosen; wide screens open the first", () => {
  assert.equal(phonePane(true, null), "list");
  assert.equal(phonePane(true, "t1"), "thread");
  assert.equal(phonePane(false, null), "thread");
  assert.equal(selectedThread(true, null, "t1"), null);
  assert.equal(selectedThread(false, null, "t1"), "t1");
  assert.equal(selectedThread(false, "t2", "t1"), "t2");
});

test("canSend: needs content, waits for uploads and the send in flight", () => {
  assert.equal(canSend({ isEmpty: true, files: 0, uploading: false, sending: false }), false);
  assert.equal(canSend({ isEmpty: true, files: 1, uploading: false, sending: false }), true);
  assert.equal(canSend({ isEmpty: false, files: 0, uploading: true, sending: false }), false);
  assert.equal(canSend({ isEmpty: false, files: 0, uploading: false, sending: true }), false);
  assert.equal(canSend({ isEmpty: false, files: 0, uploading: false, sending: false }), true);
});

test("unreadCount ignores nonsense", () => {
  assert.equal(unreadCount(3), 3);
  assert.equal(unreadCount(-1), 0);
  assert.equal(unreadCount(Number.NaN), 0);
});
