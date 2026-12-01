import { ApiError, networkError } from "@academorix/oversight-api";

import { openSecureStore, type SecureStore } from "../../../stores/data/store.store";
import {
  createMemorySecrets,
  createNodeSqliteHost,
  seededRandom,
  type NodeSqliteHost,
} from "../../data/testing/node-sqlite-host.function";
import { createOutbox, type Outbox, type OutboxDeps } from "../outbox.function";
import { createOutboxRepo, type OutboxRepo } from "../repo.function";
import type { OutboxItem } from "../../../types/outbox/types.type";

/*
 * TESTS ONLY: an outbox over a real store file (Node's SQLite), a clock the test moves, ids that
 * count, and a fake server that applies each idempotency key once and remembers the order it applied
 * them in, record by record. `restart()` closes everything and opens it again from the same file, as
 * the app does after it was killed.
 */

/** A small seeded generator (mulberry32): the same seed, the same run. */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What the fake server does with one send. */
export type Behaviour =
  | "ok"
  /** The request never reached it. */
  | "network"
  /** It applied the write and the answer was lost on the way back. */
  | "lost_ack"
  /** Resting: try later. */
  | "unavailable"
  /** Refused for good. */
  | "refuse"
  /** The session ended. */
  | "unauthenticated";

export interface FakeServer {
  /** Every key the server applied, once each, in the order it applied them. */
  readonly applied: string[];
  /** The order of first application, per record (item ids). */
  readonly perRecord: Map<string, string[]>;
  /** Sends that arrived with a key already applied (a replay, answered with the first result). */
  replays: number;
  /** Every send that reached `send`, by key. */
  readonly sendsByKey: Map<string, number>;
  behave: (item: OutboxItem) => Behaviour;
  send(item: OutboxItem): Promise<unknown>;
}

export function createFakeServer(behave: (item: OutboxItem) => Behaviour = () => "ok"): FakeServer {
  const applied: string[] = [];
  const appliedKeys = new Set<string>();
  const perRecord = new Map<string, string[]>();
  const sendsByKey = new Map<string, number>();
  const server: FakeServer = {
    applied,
    perRecord,
    replays: 0,
    sendsByKey,
    behave,
    async send(item) {
      sendsByKey.set(item.idempotencyKey, (sendsByKey.get(item.idempotencyKey) ?? 0) + 1);
      const how = server.behave(item);
      if (how === "network") throw networkError();
      // A key it already applied is answered with the first result, whatever else is going on.
      if (appliedKeys.has(item.idempotencyKey)) {
        server.replays += 1;
        if (how === "lost_ack") throw networkError();
        return { ok: true };
      }
      if (how === "unavailable") throw new ApiError("unavailable", "Resting.");
      if (how === "refuse")
        throw new ApiError("failed_precondition", "Refused.", [], "visit_closed");
      if (how === "unauthenticated") throw new ApiError("unauthenticated", "Sign in again.");
      appliedKeys.add(item.idempotencyKey);
      applied.push(item.idempotencyKey);
      perRecord.set(item.recordKey, [...(perRecord.get(item.recordKey) ?? []), item.id]);
      if (how === "lost_ack") throw networkError();
      return { ok: true };
    },
  };
  return server;
}

export interface Rig {
  host: NodeSqliteHost;
  clock: { now: number };
  server: FakeServer;
  outbox: Outbox;
  store: SecureStore;
  repo: OutboxRepo;
  /** Closes the outbox and the store and opens both again from the same file. */
  restart(): Promise<void>;
  close(): Promise<void>;
  /** Wraps the store's writes: `true` makes the next `remove` fail (the store refused it). */
  failNextRemove: { value: boolean };
  /**
   * The app dies now: every later write of this run's store fails, as if the process had stopped
   * at this line, until `restart()`.
   */
  crash(): void;
}

export async function makeRig(
  options: {
    seed?: number;
    server?: FakeServer;
    deps?: Partial<Pick<OutboxDeps, "backoff" | "onEvent">>;
  } = {},
): Promise<Rig> {
  const host = createNodeSqliteHost();
  const secrets = createMemorySecrets();
  const random = prng(options.seed ?? 1);
  const server = options.server ?? createFakeServer();
  const clock = { now: 1_000_000 };
  const failNextRemove = { value: false };
  const dead = { value: false };
  let ids = 0;
  const alive = () => {
    if (dead.value) throw new Error("the app has stopped");
  };

  const open = async () => {
    const store = await openSecureStore({
      host,
      secrets,
      random: seededRandom(options.seed ?? 1),
      ownerId: "off_test",
    });
    const base = createOutboxRepo(store.db);
    const repo: OutboxRepo = {
      ...base,
      async insert(item) {
        alive();
        return base.insert(item);
      },
      async update(item) {
        alive();
        return base.update(item);
      },
      async remove(id) {
        alive();
        if (failNextRemove.value) {
          failNextRemove.value = false;
          throw new Error("disk full");
        }
        return base.remove(id);
      },
    };
    const outbox = createOutbox({
      repo,
      send: (item) => server.send(item),
      now: () => clock.now,
      random,
      newId: () => `item_${(ids += 1)}`,
      newKey: () => `key_${ids}`,
      ...options.deps,
    });
    await outbox.init();
    return { store, repo, outbox };
  };

  let current = await open();
  const rig: Rig = {
    host,
    clock,
    server,
    failNextRemove,
    crash() {
      dead.value = true;
    },
    get outbox() {
      return current.outbox;
    },
    get store() {
      return current.store;
    },
    get repo() {
      return current.repo;
    },
    async restart() {
      current.outbox.dispose();
      await current.store.close();
      dead.value = false;
      current = await open();
    },
    async close() {
      current.outbox.dispose();
      await current.store.close();
      host.dispose();
    },
  };
  return rig;
}
