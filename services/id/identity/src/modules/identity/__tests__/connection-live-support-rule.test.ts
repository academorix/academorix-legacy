/**
 * A support grant that ends while an operator's sync socket is open (ACA-2769 g2), on fake time:
 * identity's check reads the grant from the Support Service uncached (`supportStands`), so after a
 * revoke or an expiry the next check answers "revoked", no operator frame is applied more than
 * 60 s after the grant ended, and the socket closes `signed_out`. A hung or failing support service
 * fails closed the same way (never `unavailable`), an operator's socket gets no outage grace, and
 * the member's own socket is untouched. Pure: the guard (lib/realtime/sync-socket.ts) and the rule
 * (connection-live-rule.ts), with the Support Service faked; the Encore path is
 * connection-live-support.test.ts.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ASK_TIMEOUT_MS,
  ConnectionGuard,
  REVALIDATE_MS,
  guardOptionsFor,
  serveGuarded,
  type ConnectionVerdict,
  type GuardedSocket,
  type SocketRefusal,
} from "../../../../../../platform/service-kit/realtime/sync-socket";
import {
  SUPPORT_READ_TIMEOUT_MS,
  judgeConnection,
  supportStands,
  type ConnectionFacts,
  type SupportContextRead,
} from "../actions/connection-live-rule";

const MEMBER = "usr_member";
const OPERATOR_SOCKET = { userID: MEMBER, actingFor: { sessionID: "ims_one" } };
const MEMBER_SOCKET = { userID: MEMBER, actingFor: null };

/** The other facts of a live member: only the support fact varies here. */
const live: ConnectionFacts = {
  account: true,
  support: null,
  key: null,
  session: true,
  stamped: false,
  member: true,
};

/**
 * The Support Service, faked: one grant judged live on the (fake) clock the way
 * support/internal.ts judges it (status and expiry), and every read counted.
 */
function supportService() {
  let status: "active" | "revoked" = "active";
  let expiresAt = Date.now() + 4 * 3_600_000;
  let mode: "ok" | "throw" | "hang" = "ok";
  let reads = 0;
  return {
    revoke: () => void (status = "revoked"),
    expireAt: (t: number) => void (expiresAt = t),
    set: (m: "ok" | "throw" | "hang") => void (mode = m),
    reads: () => reads,
    read: async (_id: string): Promise<SupportContextRead> => {
      reads++;
      if (mode === "throw") throw new Error("support down");
      if (mode === "hang") return new Promise<SupportContextRead>(() => undefined);
      const active = status === "active" && Date.now() < expiresAt;
      return { active, memberUserId: active ? MEMBER : null };
    },
  };
}

/** identity's `connectionLive` for one socket, as connection-live.ts answers it. */
function connectionLive(
  a: { userID: string; actingFor: { sessionID: string } | null },
  svc: ReturnType<typeof supportService>,
) {
  return async (): Promise<ConnectionVerdict> => {
    const support = await supportStands(a, svc.read);
    if (support === false) return "revoked";
    return judgeConnection({ ...live, support }) ? "revoked" : "live";
  };
}

/** A socket the test feeds frame by frame. */
function socket<In>() {
  const queue: In[] = [];
  const waiting: ((r: IteratorResult<In, undefined>) => void)[] = [];
  let closed = false;
  const refusals: SocketRefusal[] = [];
  let closedAt: number | null = null;
  const flush = () => {
    for (let w = waiting.shift(); w; w = waiting.shift()) {
      if (queue.length) w({ done: false, value: queue.shift()! });
      else if (closed) w({ done: true, value: undefined });
      else {
        waiting.unshift(w);
        return;
      }
    }
  };
  const s: GuardedSocket<In> = {
    frames: {
      [Symbol.asyncIterator]: () => ({
        next: () =>
          new Promise<IteratorResult<In, undefined>>((resolve) => {
            waiting.push(resolve);
            flush();
          }),
      }),
    },
    refuse: (code) => void refusals.push(code),
    close: () => {
      closedAt ??= Date.now();
      closed = true;
      flush();
    },
  };
  return {
    s,
    push: (f: In) => {
      queue.push(f);
      flush();
    },
    hangUp: () => {
      closed = true;
      flush();
    },
    refusals,
    closedAt: () => closedAt,
  };
}

/** Let pending promises and the frames loop settle (fake timers do not run microtasks). */
const settle = async () => {
  for (let i = 0; i < 100; i++) await Promise.resolve();
};

const T0 = new Date("2026-12-01T10:00:00Z").getTime();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});
afterEach(() => {
  vi.useRealTimers();
});

/**
 * An operator socket writing a frame every 7 s; `end` ends the grant at the first step at or after
 * `endAt`. Returns when the grant ended, the times frames were applied, how the socket ended and
 * when.
 */
async function operatorWrites(
  endAt: number,
  end: (svc: ReturnType<typeof supportService>) => void,
) {
  const svc = supportService();
  const guard = new ConnectionGuard(
    connectionLive(OPERATOR_SOCKET, svc),
    Date.now,
    guardOptionsFor(OPERATOR_SOCKET),
  );
  const sock = socket<number>();
  const applied: number[] = [];
  const done = serveGuarded(sock.s, guard, async () => void applied.push(Date.now()));
  let endedAt: number | null = null;
  for (let t = 0; t <= endAt - T0 + 3 * REVALIDATE_MS; t += 7_000) {
    if (endedAt === null && Date.now() >= endAt) {
      end(svc);
      endedAt = Date.now();
    }
    sock.push(t);
    await settle();
    await vi.advanceTimersByTimeAsync(7_000);
    await settle();
  }
  return {
    endedAt: endedAt!,
    applied,
    end: await done,
    refusals: sock.refusals,
    closedAt: sock.closedAt(),
  };
}

describe("support grant end on a sync socket (g2)", () => {
  it("revoke: no operator write later than 60 s after it; the socket closes signed_out", async () => {
    for (const offset of [0, 1_000, 14_000, 59_000, 61_000, 95_000]) {
      vi.setSystemTime(T0);
      const r = await operatorWrites(T0 + offset, (svc) => svc.revoke());
      expect(r.end).toBe("signed_out");
      expect(r.refusals).toEqual(["signed_out"]);
      for (const at of r.applied) expect(at).toBeLessThan(r.endedAt + REVALIDATE_MS);
      expect(r.closedAt! - r.endedAt).toBeLessThanOrEqual(REVALIDATE_MS);
    }
  });

  it("expiry (not revoke) behaves the same", async () => {
    for (const offset of [0, 30_000, 59_999, 120_000]) {
      vi.setSystemTime(T0);
      const expiresAt = T0 + offset;
      // The expiry is set up front: nothing happens at that moment but the clock passing it.
      const svc = supportService();
      svc.expireAt(expiresAt);
      const guard = new ConnectionGuard(
        connectionLive(OPERATOR_SOCKET, svc),
        Date.now,
        guardOptionsFor(OPERATOR_SOCKET),
      );
      const sock = socket<number>();
      const applied: number[] = [];
      const done = serveGuarded(sock.s, guard, async () => void applied.push(Date.now()));
      for (let t = 0; t < offset + 3 * REVALIDATE_MS; t += 5_000) {
        sock.push(t);
        await settle();
        await vi.advanceTimersByTimeAsync(5_000);
        await settle();
      }
      expect(await done).toBe("signed_out");
      expect(sock.refusals).toEqual(["signed_out"]);
      for (const at of applied) expect(at).toBeLessThan(expiresAt + REVALIDATE_MS);
      expect(sock.closedAt()! - expiresAt).toBeLessThanOrEqual(REVALIDATE_MS);
    }
  });

  it("every check reads support afresh (no cache between checks)", async () => {
    const svc = supportService();
    const guard = new ConnectionGuard(connectionLive(OPERATOR_SOCKET, svc), Date.now);
    expect(await guard.verify()).toBeNull();
    expect(svc.reads()).toBe(1);
    vi.advanceTimersByTime(REVALIDATE_MS);
    expect(await guard.verify()).toBeNull();
    expect(svc.reads()).toBe(2);
    svc.revoke();
    vi.advanceTimersByTime(REVALIDATE_MS);
    expect(await guard.verify()).toBe("signed_out");
    expect(svc.reads()).toBe(3);
  });

  it("a quiet operator socket closes signed_out within 60 s of the revoke", async () => {
    const svc = supportService();
    const guard = new ConnectionGuard(
      connectionLive(OPERATOR_SOCKET, svc),
      Date.now,
      guardOptionsFor(OPERATOR_SOCKET),
    );
    const sock = socket<number>();
    const done = serveGuarded(sock.s, guard, async () => undefined);
    sock.push(1);
    await settle();
    vi.advanceTimersByTime(20_000);
    svc.revoke();
    const revokedAt = Date.now();
    for (let i = 0; i < 70; i++) {
      vi.advanceTimersByTime(1_000);
      await settle();
    }
    expect(await done).toBe("signed_out");
    expect(sock.closedAt()! - revokedAt).toBeLessThanOrEqual(REVALIDATE_MS);
  });

  it("the member's own socket is untouched: support is never asked", async () => {
    const svc = supportService();
    svc.revoke();
    const guard = new ConnectionGuard(
      connectionLive(MEMBER_SOCKET, svc),
      Date.now,
      guardOptionsFor(MEMBER_SOCKET),
    );
    const sock = socket<number>();
    const applied: number[] = [];
    const done = serveGuarded(sock.s, guard, async (f) => void applied.push(f));
    for (let i = 0; i < 10; i++) {
      sock.push(i);
      await settle();
      vi.advanceTimersByTime(30_000);
      await settle();
    }
    expect(applied).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(sock.refusals).toEqual([]);
    expect(svc.reads()).toBe(0);
    sock.hangUp();
    expect(await done).toBe("closed");
  });

  it("a hung support service answers ended within SUPPORT_READ_TIMEOUT_MS: signed_out, not unavailable", async () => {
    expect(SUPPORT_READ_TIMEOUT_MS).toBeLessThan(ASK_TIMEOUT_MS);
    const svc = supportService();
    const guard = new ConnectionGuard(
      connectionLive(OPERATOR_SOCKET, svc),
      Date.now,
      guardOptionsFor(OPERATOR_SOCKET),
    );
    expect(await guard.verify()).toBeNull();
    svc.set("hang");
    vi.advanceTimersByTime(REVALIDATE_MS);
    const pending = guard.verify();
    vi.advanceTimersByTime(SUPPORT_READ_TIMEOUT_MS - 1);
    await settle();
    expect(guard.decided).toBeNull();
    vi.advanceTimersByTime(1);
    expect(await pending).toBe("signed_out");
  });

  it("a failing support service fails closed: signed_out", async () => {
    const svc = supportService();
    const guard = new ConnectionGuard(connectionLive(OPERATOR_SOCKET, svc), Date.now);
    expect(await guard.verify()).toBeNull();
    svc.set("throw");
    vi.advanceTimersByTime(REVALIDATE_MS);
    expect(await guard.verify()).toBe("signed_out");
  });

  it("an operator socket gets no outage grace; a member socket keeps it", async () => {
    let down = false;
    const ask = async (): Promise<ConnectionVerdict> => {
      if (down) throw new Error("identity down");
      return "live";
    };
    const op = new ConnectionGuard(ask, Date.now, guardOptionsFor(OPERATOR_SOCKET));
    const mem = new ConnectionGuard(ask, Date.now, guardOptionsFor(MEMBER_SOCKET));
    expect(await op.verify()).toBeNull();
    expect(await mem.verify()).toBeNull();
    down = true;
    vi.advanceTimersByTime(REVALIDATE_MS);
    expect(await op.verify()).toBe("unavailable");
    expect(await mem.verify()).toBeNull();
    expect(guardOptionsFor(OPERATOR_SOCKET)).toEqual({ outageGrace: false });
    expect(guardOptionsFor(MEMBER_SOCKET)).toEqual({ outageGrace: true });
    expect(guardOptionsFor({})).toEqual({ outageGrace: true });
  });
});

describe("supportStands", () => {
  it("not support access: null, and support is not asked", async () => {
    const svc = supportService();
    expect(await supportStands(MEMBER_SOCKET, svc.read)).toBeNull();
    expect(await supportStands({ userID: MEMBER }, svc.read)).toBeNull();
    expect(svc.reads()).toBe(0);
  });

  it("an active grant for this member stands; ended, or another member's, does not", async () => {
    const svc = supportService();
    expect(await supportStands(OPERATOR_SOCKET, svc.read)).toBe(true);
    expect(await supportStands({ ...OPERATOR_SOCKET, userID: "usr_other" }, svc.read)).toBe(false);
    svc.revoke();
    expect(await supportStands(OPERATOR_SOCKET, svc.read)).toBe(false);
  });

  it("an error or no answer in time is false (fails closed)", async () => {
    const svc = supportService();
    svc.set("throw");
    expect(await supportStands(OPERATOR_SOCKET, svc.read)).toBe(false);
    svc.set("hang");
    const pending = supportStands(OPERATOR_SOCKET, svc.read, 2_000);
    vi.advanceTimersByTime(2_000);
    expect(await pending).toBe(false);
  });
});
