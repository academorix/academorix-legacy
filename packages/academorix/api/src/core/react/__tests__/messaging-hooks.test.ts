import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { messagingKeys } from "../messaging";

/*
 * ACA-183: the messaging contacts and search reads and the plain writes are generated. Every key
 * sits under "messages", and a write refreshes messages, the notification inbox and the audit log.
 */

const E = endpointSpecs.messaging;
const src = readFileSync(new URL("../messaging.tsx", import.meta.url), "utf8");

describe("generated messaging hooks", () => {
  it("the reads sit under the messages root, each under its own name", () => {
    const reads = Object.values(E).filter((s) => s.method === "GET");
    expect(reads.length).toBe(3);
    const prefixes = reads.map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
    expect(new Set(prefixes).size).toBe(prefixes.length);
    for (const s of reads) expect(endpointKey(s, {})[0]).toBe("messages");
  });

  it("every write refreshes messages, notifications and the audit log", () => {
    const writes = Object.values(E).filter((s) => s.method !== "GET");
    expect(writes.length).toBe(12);
    for (const w of writes)
      expect(invalidationKeys(w)).toEqual([["messages"], ["notifications"], ["audit"]]);
  });

  it("messagingKeys reach the generated reads and the stream's inbox key", () => {
    expect(messagingKeys.search("hi")).toEqual(endpointKey(E.messageSearchFor, { q: "hi" }));
    expect(messagingKeys.contacts("")).toEqual(endpointKey(E.messageContactsFor, {}));
    expect(messagingKeys.inbox()[0]).toBe("messages");
    expect(messagingKeys.thread("thr_1")[0]).toBe("messages");
  });

  it("an open thread is never kept once unused and keeps its key under messages", () => {
    expect(E.messageThreadFor.specialCategory).toBe(true);
    expect(endpointKey(E.messageThreadFor, { threadId: "thr_1" })).toEqual([
      "messages",
      "thread",
      { threadId: "thr_1" },
    ]);
    // the stream's refetch of one thread reaches the generated read
    expect(messagingKeys.thread("thr_1")).toEqual(
      endpointKey(E.messageThreadFor, { threadId: "thr_1" }),
    );
  });

  it("the hand file keeps the stream-driven inbox and says why", () => {
    expect(src).toContain("Stays here, with its reason");
    // + the quick reactions, the crest reaction and the held-replies notice: no endpoint registry
    // entry yet (G7 in hand-written-hooks.registry.ts);
    // stale since the structure transplant b7bd9e3c13 merged development's hooks
    expect(src.match(/useQuery\(/g)?.length).toBe(5);
  });
});
