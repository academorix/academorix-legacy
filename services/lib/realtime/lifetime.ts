/**
 * @file The lifetime cap of an exposed two-way socket (`api.streamInOut`), ACA-2769.
 *
 * `live/changes`, `messaging/stream` and `community/stream` already end a connection after
 * 30 minutes so the caller is re-read from AuthData on reconnect. The two-way streams
 * (`websiteSync`, `studioSync`, `assistantChat`, `presence`) do the same through this helper: a
 * removed member, a deleted account or an ended operator session stops writing (and, on presence,
 * stops seeing who views a record) within the window.
 *
 * The cap closes the socket the same way those streams do (a normal close). The clients already
 * reconnect on it: `Reconnector` in `@academorix/collaboration` (presence, Live Boards, the website
 * draft) reopens after a short backoff and re-joins / re-syncs; the Assistant's paused turn
 * reconnects on the person's next answer. Pure: no Encore import, so it is tested with fake time.
 */

/** How long one socket may stay open: 30 minutes, the same as live, messaging and community. */
export const MAX_LIFETIME_MS = 30 * 60_000;

/** One connection's cap: open until the timer fires or `end` runs, whichever comes first. */
export interface Lifetime {
  /** False once the cap fired or `end` ran. */
  readonly open: boolean;
  /** Resolves when the connection's life ends (the cap fired or `end` ran). */
  readonly ended: Promise<void>;
  /**
   * Ends the life without closing the socket and clears the timer. Idempotent; every handler
   * calls it in `finally`, so a client that closes first leaves no timer behind.
   */
  end(): void;
}

/**
 * Starts the cap for one connection.
 *
 * @param close - Closes the socket when the cap fires (the handler's own close, errors swallowed).
 * @param ms - The lifetime; `MAX_LIFETIME_MS` everywhere except tests.
 * @returns The connection's `Lifetime`.
 */
export function lifetime(close: () => void, ms: number = MAX_LIFETIME_MS): Lifetime {
  let finish: () => void = () => undefined;
  const ended = new Promise<void>((resolve) => (finish = resolve));
  let open = true;
  const stop = () => {
    if (!open) return;
    open = false;
    clearTimeout(timer);
    finish();
  };
  const timer = setTimeout(() => {
    if (!open) return;
    stop();
    try {
      close();
    } catch {
      // already closed by the client
    }
  }, ms);
  return {
    get open() {
      return open;
    },
    ended,
    end: stop,
  };
}

/**
 * The inbound frames of `frames` while `life` is open: iteration ends when the client closes,
 * when the stream ends with an error (the error is thrown to the caller), or when the cap fires.
 * After the cap no further frame is handed out, even from a client that ignores the close, and a
 * receive that never settles does not keep the handler (and its hub entry) alive.
 *
 * @param frames - The socket (`api.streamInOut`'s stream) or any async iterable of frames.
 * @param life - The connection's `Lifetime`.
 * @returns The frames, in order, until one of the ends above.
 */
export async function* framesWhile<T>(
  frames: AsyncIterable<T>,
  life: Lifetime,
): AsyncGenerator<T, void, undefined> {
  const it = frames[Symbol.asyncIterator]();
  const ended = life.ended.then(() => null);
  try {
    while (life.open) {
      const r = await Promise.race([it.next(), ended]);
      if (r === null || r.done || !life.open) return;
      yield r.value;
    }
  } finally {
    // Not awaited: after the cap a pending receive may never settle on a closed socket.
    void Promise.resolve(it.return?.()).catch(() => undefined);
  }
}
