import { describe, expect, it } from "vitest";

import { DEFAULT_BACKOFF } from "../outbox.function";
import { createFakeServer, makeRig, prng, type Behaviour, type Rig } from "../testing/kit.function";
import type { OutboxItem } from "../../../types/outbox/types.type";

/*
 * PROPERTY TESTS of the outbox (ACA-1327): many seeded runs of random work against a server that
 * loses requests, loses answers, rests, ends the session and refuses, while the app is killed and
 * started again from its store file at random points (between sends and in the middle of one).
 * After every run the queue is drained and these hold:
 *
 *   no duplicate     every item's key was applied by the server exactly once; a key the outbox saw
 *                    taken is never sent again by the same run of the app
 *   nothing lost     every item not discarded by the official was applied, and the store is empty
 *   order            per record, the server applied the items in the order they were made
 *   blocked          a refused item holds its record's later items until it is retried or dropped
 *
 * Seeded (`prng`): a failure names its seed and replays the same way.
 */

const RECORDS = 4;
const STEPS = 70;
const RUNS = 150;
/** Each property runs RUNS seeded scenarios over a real store file: give it the time. */
const TIMEOUT_MS = 120_000;

interface Run {
  seed: number;
  withRefusals: boolean;
  withCrashes: boolean;
}

async function scenario({ seed, withRefusals, withCrashes }: Run) {
  const rand = prng(seed * 7919 + 17);
  const violations: string[] = [];
  /** Keys this run of the app saw the server take: never sent again until a restart. */
  let takenThisRun = new Set<string>();
  let rig: Rig | null = null;
  let drained = false;

  const server = createFakeServer((item: OutboxItem): Behaviour => {
    if (takenThisRun.has(item.idempotencyKey))
      violations.push(`sent ${item.idempotencyKey} again after the server took it (seed ${seed})`);
    if (drained) return "ok";
    const x = rand();
    if (x < 0.45) return "ok";
    if (x < 0.6) return "network";
    if (x < 0.72) return "lost_ack";
    if (x < 0.84) return "unavailable";
    if (x < 0.88) return "unauthenticated";
    if (withRefusals && x < 0.94) return "refuse";
    if (withCrashes && x < 1) {
      // The server applies it, and the app dies before it can note the answer.
      rig?.crash();
      return "lost_ack";
    }
    return "ok";
  });

  rig = await makeRig({ seed, server });
  const r = rig;
  // The outbox forgets an item the moment the server took it: what the server applied and the
  // outbox no longer holds is "taken" for this run.
  const noteTaken = () => {
    const held = new Set(r.outbox.snapshot().items.map((i) => i.idempotencyKey));
    for (const key of server.applied) if (!held.has(key)) takenThisRun.add(key);
  };

  const made: OutboxItem[] = [];
  const discarded = new Set<string>();
  const restart = async () => {
    await r.restart();
    takenThisRun = new Set();
  };

  try {
    for (let step = 0; step < STEPS; step += 1) {
      const x = rand();
      if (x < 0.4) {
        const record = `visit:${Math.floor(rand() * RECORDS)}`;
        made.push(
          await r.outbox.enqueue({
            recordKey: record,
            call: "submitItemAnswer",
            input: { inspectionId: record, itemKey: `item_${step}`, value: step },
          }),
        );
      } else if (x < 0.7) {
        const report = await r.outbox.flush();
        noteTaken();
        // The store went away mid-send: the app is gone, and starts again.
        if (report.stopped === "storage") await restart();
      } else if (x < 0.8) {
        r.clock.now += Math.floor(rand() * 10 * 60_000);
      } else if (x < 0.88) {
        await restart();
      } else if (x < 0.92) {
        r.failNextRemove.value = true;
      } else {
        r.outbox.resume();
      }
      // A refused item is held for the official; in the middle of a run, look at the hold.
      for (const failed of r.outbox.snapshot().items.filter((i) => i.state === "failed")) {
        const later = made.filter(
          (m) =>
            m.recordKey === failed.recordKey &&
            m.seq > failed.seq &&
            !discarded.has(m.idempotencyKey),
        );
        for (const m of later)
          if (server.applied.includes(m.idempotencyKey))
            violations.push(
              `${m.id} was applied while ${failed.id} of its record was refused (seed ${seed})`,
            );
      }
    }

    // Drain: the network is good again, the official signs in again, and decides what was refused.
    drained = true;
    // The disk is well again too (a failed write in the drain is the store's, not the outbox's).
    r.failNextRemove.value = false;
    for (let round = 0; round < 50 && r.outbox.snapshot().pending > 0; round += 1) {
      r.outbox.resume();
      for (const failed of r.outbox.snapshot().items.filter((i) => i.state === "failed")) {
        if (rand() < 0.5) await r.outbox.retry(failed.id);
        else {
          await r.outbox.discard(failed.id);
          discarded.add(failed.idempotencyKey);
        }
      }
      r.clock.now += DEFAULT_BACKOFF.maxMs + 1;
      const report = await r.outbox.flush();
      noteTaken();
      if (report.stopped === "storage") await restart();
    }

    const applied = server.applied;
    if (new Set(applied).size !== applied.length)
      violations.push(`a key applied twice (seed ${seed})`);
    for (const m of made) {
      const n = applied.filter((k) => k === m.idempotencyKey).length;
      if (discarded.has(m.idempotencyKey)) {
        if (n !== 0) violations.push(`${m.id} was discarded after it was applied (seed ${seed})`);
      } else if (n !== 1) violations.push(`${m.id} applied ${n} times (seed ${seed})`);
    }
    if (r.outbox.snapshot().pending !== 0)
      violations.push(`the outbox did not drain (seed ${seed})`);
    if ((await r.repo.list()).length !== 0)
      violations.push(`the store still holds items (seed ${seed})`);
    for (let rec = 0; rec < RECORDS; rec += 1) {
      const key = `visit:${rec}`;
      const expected = made
        .filter((m) => m.recordKey === key && !discarded.has(m.idempotencyKey))
        .map((m) => m.id);
      const got = server.perRecord.get(key) ?? [];
      if (JSON.stringify(got) !== JSON.stringify(expected))
        violations.push(
          `record ${key} applied ${got.join(",")}; made ${expected.join(",")} (seed ${seed})`,
        );
    }
    return { violations, made: made.length, replays: server.replays };
  } finally {
    await r.close();
  }
}

const seeds = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);

describe("outbox properties", () => {
  it(
    "applies every item once, in order per record, while requests and answers are lost and the app restarts",
    async () => {
      let made = 0;
      let replays = 0;
      for (const seed of seeds(1, RUNS)) {
        const run = await scenario({ seed, withRefusals: false, withCrashes: false });
        expect(run.violations).toEqual([]);
        made += run.made;
        replays += run.replays;
      }
      // The runs did real work, and lost answers were replayed by key rather than applied again.
      expect(made).toBeGreaterThan(RUNS * 20);
      expect(replays).toBeGreaterThan(0);
    },
    TIMEOUT_MS,
  );

  it(
    "survives being killed in the middle of a send: the store's item goes again with its key",
    async () => {
      let replays = 0;
      for (const seed of seeds(101, RUNS)) {
        const run = await scenario({ seed, withRefusals: false, withCrashes: true });
        expect(run.violations).toEqual([]);
        replays += run.replays;
      }
      expect(replays).toBeGreaterThan(0);
    },
    TIMEOUT_MS,
  );

  it(
    "holds a record behind a refused item and loses nothing else, whatever the official decides",
    async () => {
      for (const seed of seeds(201, RUNS)) {
        const run = await scenario({ seed, withRefusals: true, withCrashes: true });
        expect(run.violations).toEqual([]);
      }
    },
    TIMEOUT_MS,
  );
});
