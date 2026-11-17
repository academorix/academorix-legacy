import { describe, expect, it } from "vitest";

import { invalidationKeys } from "../endpoint-registry";
import { endpointSpecs } from "../generated/query-keys";
import { messagingKeys } from "./messaging";

/*
 * F15 (C6): the eleven messaging writes come from the generator. This pins what the live-refresh map and the
 * screens rely on: every write refreshes messages, the notification inbox (new-message badges) and the audit
 * log, in that order, and keeps its idempotency key; every read key stays under the "messages" root.
 */

const M = endpointSpecs.messaging;
const roots = (spec: Parameters<typeof invalidationKeys>[0]) =>
  invalidationKeys(spec).map((k) => k[0]);

describe("messaging", () => {
  it("every write refreshes messages, notifications and audit, and adds its idempotency key", () => {
    for (const w of [
      M.startThread,
      M.sendBroadcast,
      M.startGroup,
      M.sendMessage,
      M.replyPrivately,
      M.muteThread,
      M.hideMessage,
      M.reportMessage,
      M.reactToMessage,
      M.editMessage,
      M.pinThread,
      M.archiveThread,
    ]) {
      expect(roots(w)).toEqual(["messages", "notifications", "audit"]);
      expect(w.idempotent).toBe(true);
    }
  });

  it("messages are special-category: every write is marked sensitive", () => {
    for (const w of Object.values(M)) expect(w.sensitive).toBe(true);
  });

  it("the hand-written reads keep keys under the messages root", () => {
    expect(messagingKeys.inbox()).toEqual(["messages", "inbox", "mine", "all", ""]);
    expect(messagingKeys.inbox("oversight", "unread", "x")[0]).toBe("messages");
    expect(messagingKeys.thread("thr_1")).toEqual(["messages", "thread", "thr_1"]);
    for (const key of [
      messagingKeys.contacts("a"),
      messagingKeys.preview(["u1"]),
      messagingKeys.search("hello"),
    ])
      expect(key[0]).toBe("messages");
  });
});
