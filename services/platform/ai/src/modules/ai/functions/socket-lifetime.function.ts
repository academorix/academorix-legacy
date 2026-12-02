/**
 * @file The 30-minute lifetime of the AI sockets `ai.stream` and `ai.step` (ACA-3065, ADR 0054).
 *
 * The presence, assistant-chat and studio / website sync sockets already end a connection
 * 30 minutes after it opens (ACA-2769, `#lib/realtime/lifetime`), so the caller is read again
 * from AuthData when the product reconnects. The two internal AI sockets get the same cap from the
 * same helper: counted from the open (a request frame or an admission still pending at the cap
 * ends the socket too), never extended by activity, closed the same way (a normal close, errors
 * swallowed), and a socket that ended first leaves no timer behind.
 *
 * The handlers' socket shells live here so they are tested with fake time and an in-memory socket
 * (no Encore import): `serveStreamSocket` (one request frame, one generation) and
 * `serveStepSocket` (one model step; a later frame or the product closing means "stop").
 */

import { framesWhile, lifetime, MAX_LIFETIME_MS, type Lifetime } from "#lib/realtime/lifetime";

export { MAX_LIFETIME_MS };

/**
 * The half of an Encore `api.streamInOut` socket the AI handlers use: the inbound frames, `send`
 * and `close` (both may return a promise).
 */
export interface AiSocket<In, Out> extends AsyncIterable<In> {
  /** Sends one frame; throws or rejects once the socket is closed. */
  send(frame: Out): unknown;
  /** Closes the socket. */
  close(): unknown;
}

/** One inbound frame: every AI socket frame names its kind in `t`. */
export interface AiFrame {
  t: string;
}

/**
 * Closes `s` the way the other capped sockets do (assistant chat, presence): a normal close, a
 * throw or rejection from an already closed socket swallowed.
 *
 * @param s - The socket.
 */
export function closeQuietly(s: { close(): unknown }): void {
  try {
    void Promise.resolve(s.close()).catch(() => undefined);
  } catch {
    // already closed by the client
  }
}

/** What `serveStreamSocket` hands the generation: a send that stops at the cap. */
export interface CappedSend<Out> {
  /** False once the cap fired: nothing more reaches the product. */
  readonly open: boolean;
  /**
   * Sends while the socket is open. After the cap it does nothing (the socket is closed), so the
   * generation runs to its end and is metered as usual without a send error being taken for a
   * provider failure. A send error before the cap still throws, as before.
   *
   * @param frame - The frame.
   */
  send(frame: Out): Promise<void>;
}

/**
 * The `ai.stream` socket: reads frames until the first of kind `kind`, runs `generate` for it
 * (one generation per socket), then closes. The socket closes `ms` after it opened whatever
 * happens: a request frame still awaited at the cap ends the socket without a generation, and a
 * generation still running at the cap sends nothing more.
 *
 * @param s - The socket.
 * @param kind - The request frame's `t` ("generate").
 * @param generate - The generation for the request, with the capped send.
 * @param ms - The lifetime; `MAX_LIFETIME_MS` everywhere except tests.
 */
export async function serveStreamSocket<In extends AiFrame, Out>(
  s: AiSocket<In, Out>,
  kind: string,
  generate: (req: In, out: CappedSend<Out>) => Promise<void>,
  ms: number = MAX_LIFETIME_MS,
): Promise<void> {
  // Started at the open, before the request frame is read (ACA-3065).
  const life = lifetime(() => closeQuietly(s), ms);
  const out: CappedSend<Out> = {
    get open() {
      return life.open;
    },
    async send(frame) {
      if (!life.open) return;
      await s.send(frame);
    },
  };
  try {
    for await (const req of framesWhile(s, life)) {
      if (req.t !== kind) continue;
      await generate(req, out);
      break; // one generation per stream
    }
  } finally {
    const capped = !life.open;
    life.end();
    // At the cap the socket is already closed once.
    if (!capped) closeQuietly(s);
  }
}

/** What `serveStepSocket` hands the step. */
export interface StepSession<Out> {
  /**
   * Sends one frame; false (and the step is stopped) once the socket is closed, by the product
   * or by the cap.
   */
  send(frame: Out): Promise<boolean>;
  /** Aborted when the product stops (a later frame, its close), the cap fires, or the socket ends. */
  readonly abort: AbortController;
  /** True once a send failed or the cap fired. */
  closed(): boolean;
}

/**
 * The `ai.step` socket: the first frame must be of kind `kind`; `run` runs the step for it.
 * Anything after the step frame, or the product closing its side, aborts the step. The socket
 * closes `ms` after it opened whatever happens: a step frame or an admission still pending at the
 * cap, or a provider call still running, is aborted (the step meters it as such) and nothing more
 * is sent.
 *
 * @param s - The socket.
 * @param kind - The step frame's `t` ("step").
 * @param run - The step for the request.
 * @param ms - The lifetime; `MAX_LIFETIME_MS` everywhere except tests.
 */
export async function serveStepSocket<In extends AiFrame, Out>(
  s: AiSocket<In, Out>,
  kind: string,
  run: (req: In, session: StepSession<Out>) => Promise<void>,
  ms: number = MAX_LIFETIME_MS,
): Promise<void> {
  const abort = new AbortController();
  let closed = false;
  // Started at the open, before the step frame is read (ACA-3065): the cap marks the socket
  // closed, ends the provider call and closes the socket.
  const life: Lifetime = lifetime(() => {
    closed = true;
    abort.abort();
    closeQuietly(s);
  }, ms);
  const session: StepSession<Out> = {
    abort,
    closed: () => closed,
    async send(frame) {
      if (closed) return false;
      try {
        await s.send(frame);
        return true;
      } catch {
        closed = true; // the product went away (Stop): end the provider call
        abort.abort();
        return false;
      }
    },
  };
  const it = framesWhile(s, life)[Symbol.asyncIterator]();
  try {
    const first = await it.next();
    if (first.done || first.value.t !== kind) return;
    const req = first.value;
    // Anything after the step frame, the product closing its side, or the cap means "stop".
    void (async () => {
      try {
        while (!(await it.next()).done) abort.abort();
      } catch {
        // dropped
      }
      abort.abort();
    })();
    await run(req, session);
  } finally {
    const capped = !life.open;
    life.end();
    abort.abort();
    if (!capped) closeQuietly(s);
  }
}
