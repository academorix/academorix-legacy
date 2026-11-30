import { describe, expect, it } from "vitest";

import { matchQueueKey, wipeMatchQueues } from "../match-queue-store.function";

/* Sign-out leaves no Match Day queue (athlete ids, injury flags) for the next person. */

const memory = (entries: Record<string, string>) => {
  const store = new Map(Object.entries(entries));
  return {
    store,
    getAllKeys: async () => [...store.keys()],
    removeMany: async (keys: string[]) => {
      for (const k of keys) store.delete(k);
    },
  };
};

describe("match queue store", () => {
  it("drops every fixture's queue and nothing else", async () => {
    const s = memory({
      [matchQueueKey("fxt_1")]: '{"items":[{"kind":"injury_flag","athleteId":"ath_1"}]}',
      [matchQueueKey("fxt_2")]: "{}",
      "academorix.persona.usr_1": "coach",
    });
    expect(await wipeMatchQueues(s)).toBe(2);
    expect([...s.store.keys()]).toEqual(["academorix.persona.usr_1"]);
    expect(await wipeMatchQueues(s)).toBe(0);
  });
});
