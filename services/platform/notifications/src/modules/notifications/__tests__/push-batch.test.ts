import { describe, expect, it } from "vitest";

import {
  EXPO_MESSAGES_PER_REQUEST,
  expoOutcome,
  expoRequestOutcomes,
  groupAnswer,
  packExpoRequests,
  planSendUnits,
  PUSH_GROUP_MAX,
  settleGroupFailure,
  type ExpoTicket,
  type SendUnit,
} from "../actions/push-batch";

/*
 * Pure (ACA-2249, w2): the grouped push send. A group of claimed pushes is one mark, one send
 * transaction and one Expo request per 100 messages, and still answers each row as one send each
 * did: emergency first, sent only when its own message was accepted, and a group cut off part-way
 * leaves each row in a state the claim / reaper already handles (nothing sent twice by the
 * dispatcher).
 */

const URGENT_MAX = 1;
interface Row {
  id: string;
  channel: string;
  priority: number;
}
const row = (id: string, channel: string, priority: number): Row => ({ id, channel, priority });
const ids = (units: SendUnit<Row>[]) =>
  units.map((u) => (u.kind === "one" ? u.row.id : u.rows.map((r) => r.id)));

describe("planSendUnits: which claimed rows go together", () => {
  it("a group dispatch sends its pushes together and every other row on its own, in claim order", () => {
    const claimed = [
      row("p1", "push", 0),
      row("p2", "push", 0),
      row("e1", "email", 1),
      row("p3", "push", 0),
      row("s1", "sms", 1),
    ];
    expect(ids(planSendUnits(claimed, { grouped: true, urgentMax: URGENT_MAX }))).toEqual([
      ["p1", "p2", "p3"],
      "e1",
      "s1",
    ]);
  });

  it("urgent pushes are never grouped with others, and the urgent group stays first", () => {
    const claimed = [
      row("u1", "push", 0),
      row("b1", "push", 8),
      row("u2", "push", 0),
      row("b2", "push", 5),
    ];
    expect(ids(planSendUnits(claimed, { grouped: true, urgentMax: URGENT_MAX }))).toEqual([
      ["u1", "u2"],
      ["b1", "b2"],
    ]);
  });

  it("a group holds at most `max` rows; the next ones open a new group behind it", () => {
    const claimed = Array.from({ length: 5 }, (_, i) => row(`p${i}`, "push", 0));
    expect(ids(planSendUnits(claimed, { grouped: true, urgentMax: URGENT_MAX, max: 2 }))).toEqual([
      ["p0", "p1"],
      ["p2", "p3"],
      ["p4"],
    ]);
    expect(PUSH_GROUP_MAX).toBeLessThanOrEqual(EXPO_MESSAGES_PER_REQUEST);
  });

  it("the lanes and a single notification keep one send per row", () => {
    const claimed = [row("p1", "push", 0), row("p2", "push", 0), row("e1", "email", 1)];
    expect(ids(planSendUnits(claimed, { grouped: false, urgentMax: URGENT_MAX }))).toEqual([
      "p1",
      "p2",
      "e1",
    ]);
  });

  it("every claimed row is in exactly one unit", () => {
    const claimed = Array.from({ length: 237 }, (_, i) =>
      row(`r${i}`, i % 3 ? "push" : "email", i % 5 ? 0 : 8),
    );
    const flat = ids(planSendUnits(claimed, { grouped: true, urgentMax: URGENT_MAX })).flat();
    expect(flat.sort()).toEqual(claimed.map((r) => r.id).sort());
  });
});

describe("packExpoRequests: at most 100 messages a request", () => {
  it("packs whole recipients in order, never splitting one across requests", () => {
    expect(packExpoRequests([1, 1, 1], 2)).toEqual([[0, 1], [2]]);
    expect(packExpoRequests([60, 30, 20, 100], 100)).toEqual([[0, 1], [2], [3]]);
  });

  it("a recipient with more devices than one request holds goes alone; none with no device", () => {
    expect(packExpoRequests([0, 150, 2, 0], 100)).toEqual([[1], [2]]);
  });

  it("1,200 single-device pushes take 12 requests", () => {
    const requests = packExpoRequests(Array.from({ length: 1_200 }, () => 1));
    expect(requests).toHaveLength(12);
    expect(requests.every((r) => r.length === EXPO_MESSAGES_PER_REQUEST)).toBe(true);
  });
});

const ok = (id: string): ExpoTicket => ({ status: "ok", id });
const err = (error: string): ExpoTicket => ({ status: "error", details: { error } });

describe("expoOutcome / expoRequestOutcomes: each row's answer from its own tickets", () => {
  it("one recipient: the mapping a request of one push always had", () => {
    expect(expoOutcome(["a"], [ok("t1")], 200)).toEqual({
      status: "sent",
      providerRef: "t1",
      deadTokens: [],
    });
    expect(expoOutcome(["a", "b"], [err("DeviceNotRegistered"), ok("t2")], 200)).toEqual({
      status: "sent",
      providerRef: "t2",
      deadTokens: ["a"],
    });
    expect(expoOutcome(["a"], [err("DeviceNotRegistered")], 200)).toEqual({
      status: "bounced",
      error: "expo:DeviceNotRegistered",
      deadTokens: ["a"],
    });
    expect(expoOutcome(["a"], [err("MessageRateExceeded")], 200)).toEqual({
      status: "failed",
      error: "expo:MessageRateExceeded",
      deadTokens: [],
    });
    expect(expoOutcome(["a"], [], 503)).toEqual({
      status: "failed",
      error: "expo:http_503",
      deadTokens: [],
    });
  });

  it("several recipients: tickets are mapped back in message order, a refused one fails alone", () => {
    const inputs = [{ tokens: ["a1", "a2"] }, { tokens: ["b"] }, { tokens: ["c"] }];
    const outs = expoRequestOutcomes(inputs, {
      httpStatus: 200,
      tickets: [err("DeviceNotRegistered"), ok("ta"), err("MessageTooBig"), ok("tc")],
    });
    expect(outs).toEqual([
      { status: "sent", providerRef: "ta", deadTokens: ["a1"] },
      { status: "failed", error: "expo:MessageTooBig", deadTokens: [] },
      { status: "sent", providerRef: "tc", deadTokens: [] },
    ]);
  });

  it("a row is never sent on another row's ticket (short ticket list)", () => {
    const outs = expoRequestOutcomes([{ tokens: ["a"] }, { tokens: ["b"] }], {
      httpStatus: 200,
      tickets: [ok("ta")],
    });
    expect(outs?.map((o) => o.status)).toEqual(["sent", "failed"]);
  });

  it("a whole request throttled (429) or failing (5xx): every row failed with back-pressure", () => {
    for (const httpStatus of [429, 503]) {
      const outs = expoRequestOutcomes([{ tokens: ["a"] }, { tokens: ["b"] }], {
        httpStatus,
        tickets: null,
      });
      expect(outs).toEqual([
        { status: "failed", error: `expo:http_${httpStatus}`, deadTokens: [] },
        { status: "failed", error: `expo:http_${httpStatus}`, deadTokens: [] },
      ]);
    }
  });

  it("a request refused as a whole (4xx, nothing sent) is sent again one recipient a request", () => {
    expect(
      expoRequestOutcomes([{ tokens: ["a"] }, { tokens: ["b"] }], {
        httpStatus: 400,
        tickets: null,
      }),
    ).toBeNull();
    // One recipient alone keeps its own answer, as before.
    expect(expoRequestOutcomes([{ tokens: ["a"] }], { httpStatus: 400, tickets: null })).toEqual([
      { status: "failed", error: "expo:http_400", deadTokens: [] },
    ]);
  });
});

describe("groupAnswer: the provider's pace sees one answer per request", () => {
  const pressure = (e: string | null | undefined) => Boolean(e && /429|TOO_MANY/.test(e));
  it("back-pressure wins, then sent, then the first", () => {
    expect(
      groupAnswer(
        [
          { status: "sent", providerRef: "x" },
          { status: "failed", error: "expo:http_429" },
        ],
        pressure,
      ),
    ).toEqual({ status: "failed", error: "expo:http_429" });
    expect(
      groupAnswer(
        [
          { status: "skipped", error: "no registered device" },
          { status: "sent", providerRef: "x" },
        ],
        pressure,
      ),
    ).toEqual({ status: "sent", providerRef: "x" });
    expect(groupAnswer([], pressure)).toBeNull();
  });
});

/**
 * The life of one claimed push row through a group send, as the database sees it, with the reaper's
 * and the next claim's rules applied (core.ts `claimDue`, `releaseInterruptedClaims`,
 * `reapInterruptedDeliveries`): how many times the provider is called for it in the end.
 */
type Db = { status: "queued" | "sending" | "sent" | "failed"; marked: boolean; resent: boolean };
function afterCrash(
  crashAt: "beforeMark" | "afterMark" | "afterProviderCall",
  priority: number,
): { calls: number; final: Db["status"] } {
  const rows = [{ id: "d1", prior: "queued" as const }];
  const db: Db = { status: "sending", marked: false, resent: false };
  let calls = 0;
  const marked = new Set<string>();
  const markCommitted = crashAt !== "beforeMark";
  if (markCommitted) {
    db.marked = true;
    marked.add("d1");
  }
  const reached = crashAt === "afterProviderCall";
  if (reached) calls += 1;
  const { release, leftSending } = settleGroupFailure(rows, marked, { markCommitted, reached });
  for (const r of release)
    if (db.status === "sending" && (!db.marked || r.unmark)) {
      db.status = r.prior;
      db.marked = false;
    }
  expect(release.length + leftSending.length).toBe(1);
  // The reaper: a marked `sending` emergency push goes back once (re-sent), anything else marked
  // is failed for a person; an unmarked `sending` row goes back to queued.
  if (db.status === "sending") {
    if (!db.marked) db.status = "queued";
    else if (priority === 0 && !db.resent) {
      db.status = "queued";
      db.resent = true;
    } else db.status = "failed";
  }
  // The next claim sends a queued row once.
  if (db.status === "queued") {
    calls += 1;
    db.status = "sent";
  }
  return { calls, final: db.status };
}

describe("settleGroupFailure: a group cut off part-way (crash states)", () => {
  const rows = [
    { id: "a", prior: "queued" as const },
    { id: "b", prior: "failed" as const },
    { id: "c", prior: "queued" as const },
  ];

  it("before the mark committed: every row back to its claimed-from status, nothing unmarked by force", () => {
    expect(settleGroupFailure(rows, new Set(), { markCommitted: false, reached: false })).toEqual({
      release: [
        { id: "a", prior: "queued", unmark: false },
        { id: "b", prior: "failed", unmark: false },
        { id: "c", prior: "queued", unmark: false },
      ],
      leftSending: [],
    });
  });

  it("after the mark, before the provider call: the marked rows back, marks cleared; a row taken back by another run is left to it", () => {
    expect(
      settleGroupFailure(rows, new Set(["a", "b"]), { markCommitted: true, reached: false }),
    ).toEqual({
      release: [
        { id: "a", prior: "queued", unmark: true },
        { id: "b", prior: "failed", unmark: true },
      ],
      leftSending: [],
    });
  });

  it("from the provider call on: nothing undone, every marked row left sending for the reaper", () => {
    expect(
      settleGroupFailure(rows, new Set(["a", "c"]), { markCommitted: true, reached: true }),
    ).toEqual({ release: [], leftSending: ["a", "c"] });
  });

  it("whatever the crash point, an emergency push reaches the provider at most twice (the reaper's one re-send) and ends sent", () => {
    expect(afterCrash("beforeMark", 0)).toEqual({ calls: 1, final: "sent" });
    expect(afterCrash("afterMark", 0)).toEqual({ calls: 1, final: "sent" });
    expect(afterCrash("afterProviderCall", 0)).toEqual({ calls: 2, final: "sent" });
  });

  it("any other push cut off after its provider call is failed for a person, never re-sent", () => {
    expect(afterCrash("beforeMark", 8)).toEqual({ calls: 1, final: "sent" });
    expect(afterCrash("afterMark", 8)).toEqual({ calls: 1, final: "sent" });
    expect(afterCrash("afterProviderCall", 8)).toEqual({ calls: 1, final: "failed" });
  });
});
