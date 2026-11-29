import assert from "node:assert/strict";
import { test } from "node:test";

import type { MessageView } from "@academorix/api";

import {
  canActOn,
  canSaveEdit,
  composerRequest,
  listToggle,
  menuAction,
  messageMenuItems,
  QUICK_REACTIONS,
  reactionToggle,
  replyClearsComposer,
  shownReactions,
} from "../message-actions-model.ts";

/* ACA-449: the console's reply-with-quote, reactions, edit inside the window, pin and archive. */

const reaction = (emoji: string, count: number, mine: boolean) =>
  ({ emoji, count, mine, names: [] }) as unknown as MessageView["reactions"][number];

const message = (over: Partial<MessageView> = {}): MessageView =>
  ({
    id: "msg_1",
    threadId: "thr_1",
    body: "Which size?",
    canEdit: false,
    reactions: [],
    ...over,
  }) as unknown as MessageView;

const thread = { id: "thr_1" as never, pinned: false, archived: false };

test("canActOn: members act; an oversight read or a thread they can't post in only reads", () => {
  assert.equal(canActOn({ oversight: false, postBlocked: null }), true);
  assert.equal(canActOn({ oversight: true, postBlocked: null }), false);
  assert.equal(canActOn({ oversight: false, postBlocked: "Replies are off" }), false);
});

test("menu: reply first, edit only when the server says canEdit, then the quick reactions", () => {
  const plain = messageMenuItems(message());
  assert.deepEqual(
    plain.map((i) => i.id),
    ["reply", ...QUICK_REACTIONS.map((e) => `react:${e}`)],
  );
  const editable = messageMenuItems(message({ canEdit: true }));
  assert.deepEqual(
    editable.slice(0, 2).map((i) => i.id),
    ["reply", "edit"],
  );
});

test("menu: a quick reaction the caller already gave is marked theirs", () => {
  const items = messageMenuItems(
    message({ reactions: [reaction("👍", 2, true), reaction("❤️", 1, false)] }),
  );
  const mine = items.filter((i) => "mine" in i && i.mine).map((i) => ("emoji" in i ? i.emoji : ""));
  assert.deepEqual(mine, ["👍"]);
});

test("menuAction: reply, edit and react keys; anything else does nothing", () => {
  assert.deepEqual(menuAction("reply"), { kind: "reply" });
  assert.deepEqual(menuAction("edit"), { kind: "edit" });
  assert.deepEqual(menuAction("react:🙏"), { kind: "react", emoji: "🙏" });
  assert.equal(menuAction("react:"), null);
  assert.equal(menuAction("delete"), null); // staff can't delete: there is no such action
});

test("reactions: a menu emoji toggles the caller's own; chips show only live reactions", () => {
  const rs = [reaction("👍", 2, true), reaction("❤️", 1, false), reaction("😂", 0, false)];
  assert.deepEqual(reactionToggle(rs, "👍"), { emoji: "👍", on: false });
  assert.deepEqual(reactionToggle(rs, "❤️"), { emoji: "❤️", on: true });
  assert.deepEqual(reactionToggle(rs, "👏"), { emoji: "👏", on: true });
  assert.deepEqual(
    shownReactions(rs).map((r) => r.emoji),
    ["👍", "❤️"],
  );
});

test("reply with a quote: the send carries the answered message; a plain send does not", () => {
  const m = message({ id: "msg_9" as never });
  const draft = { threadId: "thr_1" as never, body: "Medium", attachments: [] as string[] };
  assert.deepEqual(composerRequest({ kind: "reply", m }, draft), {
    kind: "send",
    input: { threadId: "thr_1", body: "Medium", attachments: [], replyToMessageId: "msg_9" },
  });
  const plain = composerRequest(null, draft);
  assert.equal(plain.kind, "send");
  assert.equal("replyToMessageId" in plain.input, false);
});

test("a voice message sent while replying is a reply too", () => {
  const m = message({ id: "msg_9" as never });
  const r = composerRequest(
    { kind: "reply", m },
    {
      threadId: "thr_1" as never,
      body: "",
      attachments: ["voice-ref"],
    },
  );
  assert.deepEqual(r, {
    kind: "send",
    input: { threadId: "thr_1", body: "", attachments: ["voice-ref"], replyToMessageId: "msg_9" },
  });
});

test("edit inside the window: Send edits the caller's message, never posts a new one", () => {
  const m = message({ id: "msg_3" as never, canEdit: true, body: "Which size?" });
  const r = composerRequest(
    { kind: "edit", m },
    {
      threadId: "thr_1" as never,
      body: "Which size, please?",
      attachments: [],
      mentions: [],
    },
  );
  assert.deepEqual(r, { kind: "edit", input: { messageId: "msg_3", body: "Which size, please?" } });
});

test("edit: saved only with a changed, non-empty body and not while saving", () => {
  const mode = { kind: "edit" as const, m: { body: "Which size?" } };
  assert.equal(canSaveEdit(mode, { body: "Which size?", isEmpty: false, pending: false }), false);
  assert.equal(canSaveEdit(mode, { body: "", isEmpty: true, pending: false }), false);
  assert.equal(canSaveEdit(mode, { body: "Medium?", isEmpty: false, pending: true }), false);
  assert.equal(canSaveEdit(mode, { body: "Medium?", isEmpty: false, pending: false }), true);
});

test("opening a reply while editing drops the edit; from a reply or nothing it doesn't", () => {
  const m = message();
  assert.equal(replyClearsComposer({ kind: "edit", m }), true);
  assert.equal(replyClearsComposer({ kind: "reply", m }), false);
  assert.equal(replyClearsComposer(null), false);
});

test("pin and archive flip the caller's own mark", () => {
  assert.deepEqual(listToggle(thread, "pin"), { threadId: "thr_1", on: true });
  assert.deepEqual(listToggle({ ...thread, pinned: true }, "pin"), {
    threadId: "thr_1",
    on: false,
  });
  assert.deepEqual(listToggle(thread, "archive"), { threadId: "thr_1", on: true });
  assert.deepEqual(listToggle({ ...thread, archived: true }, "archive"), {
    threadId: "thr_1",
    on: false,
  });
  // Pinning never touches the archive mark, and the other way round.
  assert.equal(listToggle({ ...thread, archived: true }, "pin").on, true);
});
