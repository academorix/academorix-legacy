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
 *               write batch: a `sync2` / `update` frame is one batch) and, while the socket is
 *               quiet, the moment the last answer runs out, the owning service asks identity
 *               (`identity.connectionLive`, as the connection's member) whether the credential
 *               still stands: the session or API key is live, the account is not marked for
 *               deletion or erased, the membership in the socket's academy is active. A "live"
 *               answer is kept for at most REVALIDATE_MS (60 s) from the moment it was asked; a
 *               refusal is final. An answer slower than ASK_TIMEOUT_MS counts as `unavailable`, so
 *               a frame held behind a slow question is never applied on facts read long before.
 *               The quiet check follows the answer's window rather than a fixed minute, so work a
 *               frame started without sending more frames (an Assistant agent turn writing as the
 *               member) is stopped within 60 s of a revocation, not up to two minutes after
 *               (ACA-2769 w1v).
 *   outage      when identity cannot answer (an error, `unavailable`, or no answer within
 *               ASK_TIMEOUT_MS), a connection whose last answer was "live" keeps working for at
 *               most OUTAGE_GRACE_MS (2 minutes) counted from the question that last answered
 *               "live" (CTO 1 Dec, g1). Repeated failures never move that point; only a new "live"
 *               does. While in the grace identity is asked again at most every OUTAGE_RETRY_MS, a
 *               question is never left waiting past the grace's end, and at the end the connection
 *               closes with `unavailable`. A connection that never had a "live" answer gets no
 *               grace. A "revoked" answer is final whenever it comes, grace or not. When identity
 *               answers "live" again, the normal 60 s window resumes. The grace never outlives the
 *               lifetime cap: that timer runs on regardless. A socket opened under support access
 *               (an operator acting for a member) gets NO grace (ACA-2769 g2): its grant can end at
 *               any moment and nothing else would stop it, so an identity outage closes it at once
 *               with `unavailable` (the operator reconnects through the authHandler).
 *   refusal     the frame is not applied. The client is sent `error` with the code `signed_out`
 *               (the credential was revoked: the client treats it as a sign-out and does not
 *               reconnect) or `unavailable` (identity could not answer and there is no grace left:
 *               fails closed; the client reconnects, and the authHandler judges the credential
 *               again), then the stream closes.
 *
 * Pure (timers and an injected question to identity), so the rules are tested without Encore.
 */

/** A connection ends after this long (the same 30 minutes as live, messaging and community). */
export const MAX_LIFETIME_MS = 30 * 60_000;

/** How long identity's "still live" answer is trusted for one connection, at most. */
export const REVALIDATE_MS = 60_000;

/** An answer from identity slower than this counts as `unavailable` (fails closed). */
export const ASK_TIMEOUT_MS = 15_000;

/**
 * While identity cannot answer, a connection whose last answer was "live" keeps working for at most
 * this long from the question that last answered "live" (then it closes with `unavailable`).
 */
export const OUTAGE_GRACE_MS = 2 * 60_000;

/** Inside the outage grace, identity is asked again at most this often. */
export const OUTAGE_RETRY_MS = 5_000;

/** The quiet check never re-arms with no delay (a guard against a tight timer loop). */
const QUIET_FLOOR_MS = 1_000;

/** How one connection's guard behaves beyond the defaults. */
export interface ConnectionGuardOptions {
  /**
   * Whether an identity outage is ridden out for OUTAGE_GRACE_MS (default true). False for a
   * socket opened under support access (`AuthData.actingFor`): fails closed at once (g2).
   */
  outageGrace?: boolean;
}

/**
 * The guard options for a socket opened with this AuthData: no outage grace under support access.
 *
 * @param a - The stream's AuthData (only its Acting-For Marker is read).
 * @returns The options to pass to `new ConnectionGuard`.
 */
export function guardOptionsFor(a: { actingFor?: unknown }): ConnectionGuardOptions {
  return { outageGrace: !a.actingFor };
}

/** identity's answer about the connection's credential (`unavailable`: it could not be asked). */
export type ConnectionVerdict = "live" | "revoked" | "unavailable";

/** The error code a refused connection is sent before it closes. */
export type SocketRefusal = "signed_out" | "unavailable";

/** How a guarded socket ended: refused, at its lifetime, or closed by the client / the hub. */
export type SocketEnd = SocketRefusal | "lifetime" | "closed";

/**
 * One connection's view of its credential: asks identity at most once per REVALIDATE_MS (one
 * question in flight at a time), rides out an identity outage for at most OUTAGE_GRACE_MS from
 * the last "live" question, and remembers a refusal for good.
 */
export class ConnectionGuard {
  private liveUntil = Number.NEGATIVE_INFINITY;
  /** When the question that last answered "live" was asked (the grace counts from here). */
  private lastLiveAt = Number.NEGATIVE_INFINITY;
  /** Inside an outage grace: no new question before this (never past the grace's end). */
  private holdUntil = Number.NEGATIVE_INFINITY;
  /** True from the first failed question after a "live" until the next "live". */
  private inOutage = false;
  private refused: SocketRefusal | null = null;
  private asking: Promise<SocketRefusal | null> | null = null;

  private readonly outageGrace: boolean;

  constructor(
    private readonly ask: () => Promise<ConnectionVerdict>,
    private readonly now: () => number = Date.now,
    opts: ConnectionGuardOptions = {},
  ) {
    this.outageGrace = opts.outageGrace ?? true;
  }

  /** Null while the credential stands; otherwise why the connection must end (final). */
  async verify(): Promise<SocketRefusal | null> {
    if (this.refused) return this.refused;
    const now = this.now();
    if (now < this.liveUntil || now < this.holdUntil) return null;
    this.asking ??= this.run().finally(() => {
      this.asking = null;
    });
    return this.asking;
  }

  /** The refusal already decided, if any (no question asked). */
  get decided(): SocketRefusal | null {
    return this.refused;
  }

  /**
   * Milliseconds until the live answer (or, in an outage, the grace's hold) stops being trusted: 0
   * once it has (or once refused), null before the first answer (the handshake's own check is the
   * only one so far).
   */
  recheckInMs(): number | null {
    if (this.refused) return 0;
    if (this.liveUntil === Number.NEGATIVE_INFINITY) return null;
    return Math.max(0, Math.max(this.liveUntil, this.holdUntil) - this.now());
  }

  /** The end of the outage grace: fixed by the last "live" question, never by a failure. */
  private get graceUntil(): number {
    return this.lastLiveAt + OUTAGE_GRACE_MS;
  }

  private async run(): Promise<SocketRefusal | null> {
    // The window counts from the question, never from the answer: a slow answer shortens it.
    const askedAt = this.now();
    // A frame waiting on this question is applied on the facts identity read after `askedAt`; an
    // answer that takes too long is not trusted (fails closed), so that gap stays small. Inside an
    // outage grace the wait also never runs past the grace's end.
    const budget = this.inOutage
      ? Math.min(ASK_TIMEOUT_MS, this.graceUntil - askedAt)
      : ASK_TIMEOUT_MS;
    let verdict: ConnectionVerdict;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (budget <= 0) {
      verdict = "unavailable";
    } else {
      const late = new Promise<ConnectionVerdict>((resolve) => {
        timer = setTimeout(() => resolve("unavailable"), budget);
      });
      try {
        verdict = await Promise.race([this.ask(), late]);
      } catch {
        verdict = "unavailable";
      } finally {
        clearTimeout(timer);
      }
    }
    if (this.refused) return this.refused;
    if (verdict === "live") {
      this.liveUntil = askedAt + REVALIDATE_MS;
      this.lastLiveAt = askedAt;
      this.holdUntil = Number.NEGATIVE_INFINITY;
      this.inOutage = false;
      return null;
    }
    // A revocation is final, grace or not.
    if (verdict === "revoked") {
      this.refused = "signed_out";
      return this.refused;
    }
    // Identity could not answer: only a connection that had a "live" answer, and only until two
    // minutes after the question that gave it (failures never move that point). Never under
    // support access (g2).
    const answeredAt = this.now();
    const graceUntil = this.graceUntil;
    if (this.outageGrace && answeredAt < graceUntil) {
      this.inOutage = true;
      this.holdUntil = Math.min(answeredAt + OUTAGE_RETRY_MS, graceUntil);
      return null;
    }
    this.refused = "unavailable";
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
  /**
   * Tests only: re-check a quiet socket on this fixed period instead of the moment the guard's
   * live answer runs out (the default).
   */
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
  let quiet: ReturnType<typeof setTimeout> | null = null;
  let halted = false;
  const stop = () => {
    halted = true;
    if (lifetime) clearTimeout(lifetime);
    if (quiet) clearTimeout(quiet);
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
  // A socket that sends nothing (or only reads, or runs work a frame started) is asked about again
  // the moment its last live answer runs out (ACA-2769 w1v: a fixed once-a-minute timer out of
  // phase with the answer's window let such a socket run up to two minutes past a revocation).
  // Before any answer, a minute after the handshake (whose authHandler was the first check).
  const armQuiet = () => {
    if (halted || end) return;
    const due = opts.quietCheckMs ?? guard.recheckInMs() ?? REVALIDATE_MS;
    const delay = due > 0 ? due : QUIET_FLOOR_MS;
    quiet = setTimeout(() => {
      quiet = null;
      void guard.verify().then((why) => {
        if (why) finish(why);
        else armQuiet();
      });
    }, delay);
  };
  armQuiet();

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
