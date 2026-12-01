/**
 * The rules of held-notice.ts (ACA-2889 follow-up: "N replies arrived while messaging was off"),
 * in plain Vitest: no Encore runtime, no database. Each test names the rule it holds, so reverting
 * a rule fails at least one test. The Encore suite inbound-dead-letter.test.ts holds the endpoint
 * against Postgres (the join to the replayed message, staff only, tenant isolation).
 */
import { describe, expect, it } from "vitest";

import {
  HELD_NOTICE_DAYS,
  HELD_NOTICE_THREADS,
  heldNotice,
  heldNoticeSince,
  type ReplayedReply,
} from "../functions/held-notice";

const NOW = new Date(Date.UTC(2026, 11, 1, 12, 0, 0));
const DAY = 24 * 60 * 60 * 1000;
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const row = (threadId: string, msAgo: number): ReplayedReply => ({
  threadId,
  replayedAt: ago(msAgo),
});

describe("held-notice rule 1: the count is the replayed held replies", () => {
  it("counts each replayed reply once and groups them by the thread it went into", () => {
    const n = heldNotice(
      [row("thr_a", 1_000), row("thr_a", 2_000), row("thr_b", 3_000)],
      new Set(["thr_a", "thr_b"]),
      NOW,
    );
    expect(n.count).toBe(3);
    expect(n.threads.map((t) => [t.threadId, t.count])).toEqual([
      ["thr_a", 2],
      ["thr_b", 1],
    ]);
  });

  it("nothing replayed: count 0, no threads, no identity", () => {
    expect(heldNotice([], new Set(["thr_a"]), NOW)).toEqual({
      count: 0,
      threads: [],
      replayedAt: null,
    });
  });
});

describe("held-notice rule 2: only the last 7 days count", () => {
  it("a reply replayed exactly 7 days ago counts; 1 ms earlier does not", () => {
    expect(HELD_NOTICE_DAYS).toBe(7);
    expect(heldNoticeSince(NOW)).toEqual(ago(7 * DAY));
    const n = heldNotice(
      [row("thr_a", 7 * DAY), row("thr_b", 7 * DAY + 1)],
      new Set(["thr_a", "thr_b"]),
      NOW,
    );
    expect(n.count).toBe(1);
    expect(n.threads.map((t) => t.threadId)).toEqual(["thr_a"]);
  });
});

describe("held-notice rule 3: only the viewer's own threads", () => {
  it("a reply in a thread the viewer is not a member of is neither counted nor linked", () => {
    const n = heldNotice(
      [row("thr_mine", 1_000), row("thr_other", 500)],
      new Set(["thr_mine"]),
      NOW,
    );
    expect(n).toEqual({
      count: 1,
      threads: [{ threadId: "thr_mine", count: 1, replayedAt: ago(1_000) }],
      replayedAt: ago(1_000),
    });
  });

  it("a viewer with no threads sees nothing (another branch's replies never reach them)", () => {
    expect(heldNotice([row("thr_other", 500)], new Set(), NOW).count).toBe(0);
  });
});

describe("held-notice rule 4: order, cap and identity", () => {
  it("threads newest replay first, ties by thread id", () => {
    const n = heldNotice(
      [row("thr_b", 5_000), row("thr_c", 1_000), row("thr_a", 5_000), row("thr_b", 9_000)],
      new Set(["thr_a", "thr_b", "thr_c"]),
      NOW,
    );
    expect(n.threads.map((t) => t.threadId)).toEqual(["thr_c", "thr_a", "thr_b"]);
    // A thread's time is its newest replay.
    expect(n.threads.find((t) => t.threadId === "thr_b")?.replayedAt).toEqual(ago(5_000));
  });

  it("links at most 20 threads, while the count keeps every reply", () => {
    expect(HELD_NOTICE_THREADS).toBe(20);
    const ids = Array.from({ length: 25 }, (_, i) => `thr_${String(i).padStart(2, "0")}`);
    const n = heldNotice(
      ids.map((id, i) => row(id, (i + 1) * 1_000)),
      new Set(ids),
      NOW,
    );
    expect(n.count).toBe(25);
    expect(n.threads).toHaveLength(20);
    expect(n.threads[0]?.threadId).toBe("thr_00");
  });

  it("the identity is the newest replay, so a new reopening is a new notice", () => {
    const n = heldNotice(
      [row("thr_a", 9_000), row("thr_b", 2_000)],
      new Set(["thr_a", "thr_b"]),
      NOW,
    );
    expect(n.replayedAt).toEqual(ago(2_000));
  });
});
