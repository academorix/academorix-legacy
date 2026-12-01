/*
 * A long-lived socket keeps the access it opened with only while that access lasts (ACA-2769,
 * CTO 1 Dec). The authHandler reads the credential once, at the handshake; these two rules bound
 * what the connection can do after that:
 *
 *   lifetime    the connection ends after MAX_LIFETIME_MS (30 minutes), the way `/live/changes`,
 *               `/messaging/stream` and `/community/stream` end theirs: the server closes the
 *               stream with no error frame and the client reconnects after its usual backoff, so
 *               the credential, the membership and the grants are read afresh by the authHandler.
 *   revocation  before the connection is admitted, before every inbound frame (so before each
 *               write batch: a `sync2` / `update` frame is one batch) and once a minute while the
 *               socket is quiet, the owning service asks identity (`identity.connectionLive`, as
 *               the connection's member) whether the credential still stands: the session or API
 *               key is live, the account is not marked for deletion or erased, the membership in
 *               the socket's academy is active. A "live" answer is kept for at most
 *               REVALIDATE_MS (60 s) from the moment it was asked; a refusal is final.
 *   refusal     the frame is not applied. The client is sent `error` with the code `signed_out`
 *               (the credential was revoked: the client treats it as a sign-out and does not
 *               reconnect) or `unavailable` (identity could not answer: fails closed; the client
 *               reconnects, and the authHandler judges the credential again), then the stream
 *               closes.
 *
 * Pure (timers and an injected question to identity), so the rules are tested without Encore.
 */

/** A connection ends after this long (the same 30 minutes as live, messaging and community). */
export const MAX_LIFETIME_MS = 30 * 60_000;

/** How long identity's "still live" answer is trusted for one connection, at most. */
export const REVALIDATE_MS = 60_000;

/** identity's answer about the connection's credential (`unavailable`: it could not be asked). */
export type ConnectionVerdict = "live" | "revoked" | "unavailable";

/** The error code a refused connection is sent before it closes. */
export type SocketRefusal = "signed_out" | "unavailable";

/** How a guarded socket ended: refused, at its lifetime, or closed by the client / the hub. */
export type SocketEnd = SocketRefusal | "lifetime" | "closed";

/**
 * One connection's view of its credential: asks identity at most once per REVALIDATE_MS (one
 * question in flight at a time) and remembers a refusal for good.
 */
export class ConnectionGuard {
  private liveUntil = Number.NEGATIVE_INFINITY;
  private refused: SocketRefusal | null = null;
  private asking: Promise<SocketRefusal | null> | null = null;

  constructor(
    private readonly ask: () => Promise<ConnectionVerdict>,
    private readonly now: () => number = Date.now,
  ) {}

  /** Null while the credential stands; otherwise why the connection must end (final). */
  async verify(): Promise<SocketRefusal | null> {
    if (this.refused) return this.refused;
    if (this.now() < this.liveUntil) return null;
    this.asking ??= this.run().finally(() => {
      this.asking = null;
    });
    return this.asking;
  }

  /** The refusal already decided, if any (no question asked). */
  get decided(): SocketRefusal | null {
    return this.refused;
  }

  private async run(): Promise<SocketRefusal | null> {
    // The window counts from the question, never from the answer: a slow answer shortens it.
    const askedAt = this.now();
    let verdict: ConnectionVerdict;
    try {
      verdict = await this.ask();
    } catch {
      verdict = "unavailable";
    }
    if (this.refused) return this.refused;
    if (verdict === "live") {
      this.liveUntil = askedAt + REVALIDATE_MS;
      return null;
    }
    this.refused = verdict === "revoked" ? "signed_out" : "unavailable";
    return this.refused;
  }
}

/** The stream as the guard drives it. */
export interface GuardedSocket<In> {
  /** The inbound frames (the Encore stream itself). */
  frames: AsyncIterable<In>;
  /** Tell the client why it is refused (an `error` frame with this code). */
  refuse(code: SocketRefusal): void;
  /** Close the stream (must not throw). */
  close(): void;
}

export interface GuardOptions {
  /** Tests only: the lifetime cap (default MAX_LIFETIME_MS). */
  lifetimeMs?: number;
  /** Tests only: how often a quiet socket is re-checked (default REVALIDATE_MS). */
  quietCheckMs?: number;
}

export interface GuardedFrames<In> {
  /** The frames that passed the check, one at a time; ends when the socket ends. */
  frames: AsyncGenerator<In, void, undefined>;
  /** How it ended, once it has (null while open). */
  ended(): SocketEnd | null;
  /** Stop the timers (call in the handler's `finally`). */
  stop(): void;
}

/**
 * Wrap a socket's inbound frames with the lifetime cap and the revocation check. A frame is
 * yielded only after the guard said the credential stands; a refusal sends the code and closes.
 */
export function guardFrames<In>(
  socket: GuardedSocket<In>,
  guard: ConnectionGuard,
  opts: GuardOptions = {},
): GuardedFrames<In> {
  let end: SocketEnd | null = null;
  let wake: () => void = () => undefined;
  const stopped = new Promise<IteratorResult<In, undefined>>((resolve) => {
    wake = () => resolve({ done: true, value: undefined });
  });
  let lifetime: ReturnType<typeof setTimeout> | null = null;
  let quiet: ReturnType<typeof setInterval> | null = null;
  const stop = () => {
    if (lifetime) clearTimeout(lifetime);
    if (quiet) clearInterval(quiet);
    lifetime = null;
    quiet = null;
  };
  const finish = (why: SocketEnd) => {
    if (end) return;
    end = why;
    stop();
    if (why === "signed_out" || why === "unavailable") socket.refuse(why);
    if (why !== "closed") socket.close();
    wake();
  };
  lifetime = setTimeout(() => finish("lifetime"), opts.lifetimeMs ?? MAX_LIFETIME_MS);
  // A socket that sends nothing (or only reads) is still asked about once a minute.
  quiet = setInterval(() => {
    void guard.verify().then((why) => {
      if (why) finish(why);
    });
  }, opts.quietCheckMs ?? REVALIDATE_MS);

  async function* frames(): AsyncGenerator<In, void, undefined> {
    const it = socket.frames[Symbol.asyncIterator]();
    try {
      for (;;) {
        if (end) return;
        const next = it.next();
        // When the socket ends first, the pending read may still reject later: never unhandled.
        next.catch(() => undefined);
        const n = await Promise.race([next, stopped]);
        if (n.done || end) return;
        const why = await guard.verify();
        if (why) {
          finish(why);
          return;
        }
        if (end) return;
        yield n.value;
      }
    } finally {
      finish("closed");
    }
  }

  return { frames: frames(), ended: () => end, stop };
}

/** Run a socket's inbound loop under the guard: `handle` sees only frames that passed. */
export async function serveGuarded<In>(
  socket: GuardedSocket<In>,
  guard: ConnectionGuard,
  handle: (frame: In) => Promise<void>,
  opts: GuardOptions = {},
): Promise<SocketEnd> {
  const g = guardFrames(socket, guard, opts);
  try {
    for await (const f of g.frames) await handle(f);
  } finally {
    g.stop();
  }
  return g.ended() ?? "closed";
}
