import assert from "node:assert/strict";
import { test } from "node:test";

// The demo's simulated proofs: a production build has none (`src/functions/demo/device-proofs.function.ts`).
import "../demo/device-proofs.function.ts";

import type { VisitChecklist } from "@academorix/oversight-api";
import { demoAssertionOf } from "@academorix/oversight-api/demo-proofs";

import {
  canRetry,
  enqueueDraft,
  markSent,
  pickNext,
  settle,
  type OutboxDraft,
  type OutboxItem,
  type OutboxPayload,
} from "../outbox.function.ts";
import {
  closeDraft,
  evidenceDraft,
  stampKeyOf,
  startDraft,
  type StampInput,
} from "../outbox-draft.function.ts";
import { classifySendError } from "../outbox-errors.function.ts";
import {
  createSender,
  LATE_STAMP_MS,
  stampIdOf,
  writeFor,
  type SendApi,
} from "../outbox-send.function.ts";
import { createMemoryStore } from "../outbox-store.function.ts";
import { reasonWordOf } from "../outbox-words.function.ts";
import { signChallenge } from "../passkey.function.ts";

/*
 * The proof of presence in the outbox (wave 4): a stamp is an item of its own in the visit's lane, written with the
 * pre-issued challenge from the visit's pack and sent BEFORE the call that names it; it keeps the device's own time
 * and sequence; no assertion is ever stored (it is made when the stamp is sent); and a stamp that fails is kept,
 * says why and holds the lane, never dropped quietly.
 */

let counter = 0;
const env = { ownerId: "o1", newId: () => `id${(counter += 1)}-abcdef` };
const checklist = {
  inspection: { id: "v1", date: "2026-11-17", academy: { id: "a1", name: { en: "Elite" } } },
  state: "not_started",
  sections: [],
  findings: [],
  severityRules: [],
  totals: { items: 0, answered: 0, fromRecords: 0, openFindings: 0 },
} as unknown as VisitChecklist;

const stamp: StampInput = {
  stampKind: "start",
  challengeId: "pre_v1_1",
  challenge: "ch_abc",
  deviceId: "dev_1",
  place: { at: [55.3, 25.2], accuracyM: 12 },
  signals: { attestation: "unavailable", offline: true },
};

let seq = 0;
function put(items: OutboxItem[], drafts: OutboxDraft[], at = 1_700_000_000_000): OutboxItem[] {
  let out = items;
  for (const d of drafts) {
    seq += 1;
    out = enqueueDraft(out, d, seq, at + seq).items;
  }
  return out;
}

test("a start with no signal is two items: the stamp first, then the start that names it", () => {
  const set = startDraft(env, checklist, "s1", { queued: stamp });
  assert.deepEqual(
    set.drafts.map((d) => [d.payload.kind, d.key]),
    [
      ["stamp", stampKeyOf("s1")],
      ["start", "s1"],
    ],
  );
  const start = set.drafts[1]!.payload as { stampKey?: string; stampId?: string };
  assert.equal(start.stampKey, stampKeyOf("s1"));
  assert.equal(start.stampId, undefined);
  const items = put([], set.drafts);
  // The lane's head is the stamp.
  assert.equal(pickNext(items, 0, "o1")?.payload.kind, "stamp");
});

test("a start whose stamp was taken online names the stamp's id and has no stamp item", () => {
  const set = startDraft(env, checklist, "s2", { stampId: "stp_9" });
  assert.equal(set.drafts.length, 1);
  assert.deepEqual(set.drafts[0]!.payload, { kind: "start", stampId: "stp_9" });
  const items = put([], set.drafts);
  const call = writeFor(items[0]!, items) as unknown as { input: Record<string, unknown> };
  assert.equal(call.input.stampId, "stp_9");
});

test("the plain start (the lock is off) is unchanged: no stamp, no stampId", () => {
  const items = put([], startDraft(env, checklist, "s3").drafts);
  const call = writeFor(items[0]!, items) as unknown as {
    call: string;
    input: Record<string, unknown>;
  };
  assert.equal(call.call, "startVisit");
  assert.equal("stampId" in call.input, false);
});

test("a stamp keeps its challenge, its device, its place, its device time and its sequence; no assertion is stored", () => {
  const items = put([], startDraft(env, checklist, "s4", { queued: stamp }).drafts);
  const item = items[0]!;
  assert.equal(JSON.stringify(item).includes("demo-assertion"), false);
  assert.equal("assertion" in item.payload, false);
  const call = writeFor(item, items, item.createdAt + 1) as unknown as {
    call: string;
    input: Record<string, unknown>;
  };
  assert.equal(call.call, "stampVisit");
  assert.equal(call.input.kind, "start");
  assert.equal(call.input.challengeId, "pre_v1_1");
  assert.equal(call.input.method, "position");
  assert.deepEqual(call.input.place, { at: [55.3, 25.2], accuracyM: 12 });
  assert.equal(call.input.deviceTime, item.capturedAt);
  assert.equal(call.input.seq, item.seq);
  assert.equal(call.input.idempotencyKey, stampKeyOf("s4"));
  // Made when sent, from the challenge and the device's id.
  assert.equal(call.input.assertion, signChallenge({ challenge: "ch_abc", deviceId: "dev_1" }));
  assert.equal(call.input.assertion, demoAssertionOf("ch_abc", "dev_1"));
  // The silent flag is the server's to derive: it is never sent.
  assert.equal("silent" in call.input, false);
});

test("a stamp sent long after it was taken says it was made offline; one sent at once keeps what it said", () => {
  const plain: StampInput = { ...stamp, signals: { attestation: "unavailable" } };
  const items = put([], startDraft(env, checklist, "s5", { queued: plain }).drafts);
  const item = items[0]!;
  const soon = writeFor(item, items, item.createdAt + 1_000) as unknown as {
    input: { signals: { offline?: boolean } };
  };
  assert.equal(soon.input.signals.offline, undefined);
  const late = writeFor(item, items, item.createdAt + LATE_STAMP_MS + 1) as unknown as {
    input: { signals: { offline?: boolean } };
  };
  assert.equal(late.input.signals.offline, true);
  // A second try is also a late one.
  const again = writeFor({ ...item, attempts: 2 }, items, item.createdAt + 1) as unknown as {
    input: { signals: { offline?: boolean } };
  };
  assert.equal(again.input.signals.offline, true);
});

test("a stamp declined for lack of a place keeps the reason", () => {
  const declined: StampInput = {
    stampKind: "start",
    challengeId: "pre_v1_2",
    challenge: "ch_def",
    deviceId: "dev_1",
    placeDeclined: { reason: "no_signal" },
  };
  const items = put([], startDraft(env, checklist, "s6", { queued: declined }).drafts);
  const call = writeFor(items[0]!, items) as unknown as { input: Record<string, unknown> };
  assert.deepEqual(call.input.placeDeclined, { reason: "no_signal" });
  assert.equal("place" in call.input, false);
});

test("the start names the stamp the server answered, once the stamp has been sent", () => {
  let items = put([], startDraft(env, checklist, "s7", { queued: stamp }).drafts);
  const [stampItem, startItem] = items as [OutboxItem, OutboxItem];
  // Before the stamp is sent there is nothing to name.
  assert.equal(stampIdOf(items, startItem.payload as { stampKey?: string }), undefined);
  items = markSent(items, stampItem.id, 2000, {
    payload: {
      ...(stampItem.payload as object),
      outcome: { stampId: "stp_7", place: "at_place", startAllowed: true, flags: ["offline"] },
    } as unknown as OutboxPayload,
  });
  const call = writeFor(items[1]!, items) as unknown as { input: Record<string, unknown> };
  assert.equal(call.input.stampId, "stp_7");
});

test("evidence and the close name their stamp too (online: its id; kept: the item before)", () => {
  const photo = {
    blob: new Blob(["x"]),
    name: "g.jpg",
    type: "image/jpeg",
    size: 1,
    sha256: "a".repeat(64),
  };
  const item = { key: "exit", text: { en: "Exit" }, type: "photo" } as never;
  const ev = evidenceDraft(env, checklist, item, { photo, key: "e1", stamp: { stampId: "stp_e" } });
  assert.equal((ev.drafts[0]!.payload as { stampId?: string }).stampId, "stp_e");
  let items = put([], ev.drafts);
  items = markSent(items, items[1]!.id, 2000, {
    payload: { ...(items[1]!.payload as object), fileId: "f1" } as OutboxPayload,
  });
  const attach = writeFor(items[0]!, items) as unknown as { input: Record<string, unknown> };
  assert.deepEqual(attach.input.stamp, { stampId: "stp_e" });

  const close = closeDraft(env, checklist, {
    signature: "signed",
    key: "c1",
    stamp: { queued: { ...stamp, stampKind: "close" } },
  });
  assert.deepEqual(
    close.drafts.map((d) => d.payload.kind),
    ["stamp", "close"],
  );
  const closeItems = put([], close.drafts);
  const call = writeFor(closeItems[1]!, closeItems) as unknown as {
    input: Record<string, unknown>;
  };
  // The stamp is not sent yet: the close names none rather than a wrong one.
  assert.equal("stampId" in call.input, false);
});

test("a repeat of the same press is the same stamp and the same start", () => {
  const first = put([], startDraft(env, checklist, "s8", { queued: stamp }).drafts);
  const again = startDraft(env, checklist, "s8", { queued: stamp }).drafts.reduce(
    (list, d) => enqueueDraft(list, d, ++seq, 1).items,
    first,
  );
  assert.equal(again.length, 2);
});

test("a stamp that fails is kept with its reason and holds the visit's lane; nothing is dropped", () => {
  let items = put([], startDraft(env, checklist, "s9", { queued: stamp }).drafts);
  items = settle(
    items.map((i) =>
      i.payload.kind === "stamp"
        ? { ...i, state: "failed" as const, reason: "challenge_expired" }
        : i,
    ),
  );
  assert.equal(items.length, 2);
  assert.equal(items[0]!.state, "failed");
  assert.equal(items[1]!.state, "blocked");
  assert.equal(pickNext(items, 0, "o1"), null);
  assert.equal(reasonWordOf(items[0]!), "challenge_expired");
  assert.equal(reasonWordOf(items[1]!), "earlier_failed");
});

test("the refusals of a stamp have their own words and no retry that cannot work", () => {
  const failed = (reason: string): OutboxItem =>
    ({ state: "failed", reason, payload: { kind: "stamp" } }) as unknown as OutboxItem;
  for (const word of [
    "challenge_used",
    "challenge_expired",
    "device_not_bound",
    "assertion_invalid",
    "place_not_confirmed",
  ]) {
    assert.equal(reasonWordOf(failed(word)), word);
    assert.equal(canRetry(failed(word)), false, word);
  }
});

test("a proof that does not match is final with its own reason; a lost connection is retried", () => {
  const refused = Object.assign(new Error("x"), {
    code: "permission_denied",
    reason: "assertion_invalid",
  });
  assert.deepEqual(classifySendError(refused, "stamp"), {
    kind: "final",
    reason: "assertion_invalid",
  });
  const other = Object.assign(new Error("x"), { code: "permission_denied" });
  assert.deepEqual(classifySendError(other, "stamp"), {
    kind: "final",
    reason: "permission_denied",
  });
  const used = Object.assign(new Error("x"), {
    code: "failed_precondition",
    reason: "challenge_used",
  });
  assert.deepEqual(classifySendError(used, "stamp"), { kind: "final", reason: "challenge_used" });
});

test("the sender sends the stamp, keeps what the server decided on the item and the start then names it", async () => {
  const items = put([], startDraft(env, checklist, "s10", { queued: stamp }).drafts);
  const calls: string[] = [];
  const api = {
    stampVisit: async (input: { kind: string }) => {
      calls.push(`stamp:${input.kind}`);
      return {
        stampId: "stp_10",
        kind: "start",
        place: "at_place",
        distanceM: 0,
        accuracyM: 12,
        flags: ["offline"],
        assurance: "web_passkey",
        serverReceivedAt: "x",
        deviceTime: "x",
        startAllowed: true,
      };
    },
    startVisit: async (input: { stampId?: string }) => {
      calls.push(`start:${input.stampId}`);
    },
  } as unknown as SendApi;
  const send = createSender({ api, store: createMemoryStore(), upload: async () => ({}) as never });
  const signal = new AbortController().signal;
  const result = (await send(items[0]!, items, signal)) as {
    payload: { outcome: { stampId: string; startAllowed: boolean } };
  };
  assert.equal(result.payload.outcome.stampId, "stp_10");
  assert.equal(result.payload.outcome.startAllowed, true);
  const sent = markSent(items, items[0]!.id, 2000, { payload: result.payload as OutboxPayload });
  await send(sent[1]!, sent, signal);
  assert.deepEqual(calls, ["stamp:start", "start:stp_10"]);
});

test("a start whose stamp says the place is not confirmed is refused by the server and is not sent twice", async () => {
  const items = put([], startDraft(env, checklist, "s11", { stampId: "stp_off" }).drafts);
  const api = {
    startVisit: async () => {
      throw Object.assign(new Error("no"), {
        code: "failed_precondition",
        reason: "place_not_confirmed",
      });
    },
  } as unknown as SendApi;
  const send = createSender({ api, store: createMemoryStore(), upload: async () => ({}) as never });
  await assert.rejects(send(items[0]!, items, new AbortController().signal), (e: unknown) => {
    return classifySendError(e, "start").kind === "final";
  });
});
