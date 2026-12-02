/**
 * @file An in-memory two-way socket for pure tests of `api.streamInOut` handlers (ACA-2769).
 *
 * No Encore import. The test pushes inbound frames and ends the connection from the client side
 * (`clientClose`); the handler's `send` and `close` are recorded. A server `close` ends the
 * inbound iteration like a real socket, unless the socket is `deaf`: then frames keep arriving
 * and a pending receive never settles (a client that ignores the close).
 */

/** The fake socket: the handler's half (`send`, `close`, iteration) plus the test's controls. */
export interface FakeSocket<In, Out> extends AsyncIterable<In> {
  /** Frames the handler sent, in order. */
  readonly sent: Out[];
  /** How many times the handler closed the socket. */
  readonly closes: number;
  /** Delivers one inbound frame from the client. */
  push(frame: In): void;
  /** The client closes: the inbound iteration ends once the queued frames are read. */
  clientClose(): void;
  /** The connection fails: the inbound iteration throws `error` once the queued frames are read. */
  clientError(error: unknown): void;
  /** The handler's send; throws once either side closed, like a real socket. */
  send(frame: Out): void;
  /** The handler's close. */
  close(): void;
}

/**
 * Makes a fake socket.
 *
 * @param opts - `deaf`: the server's close does not end the inbound iteration.
 * @returns The socket.
 */
export function fakeSocket<In = unknown, Out = unknown>(
  opts: { deaf?: boolean } = {},
): FakeSocket<In, Out> {
  const inbox: In[] = [];
  const sent: Out[] = [];
  let wake: (() => void) | null = null;
  let ended = false;
  let serverClosed = false;
  let closes = 0;
  let failure: { error: unknown } | null = null;
  const poke = () => {
    const w = wake;
    wake = null;
    w?.();
  };
  return {
    sent,
    get closes() {
      return closes;
    },
    push(frame) {
      inbox.push(frame);
      poke();
    },
    clientClose() {
      ended = true;
      poke();
    },
    clientError(error) {
      failure = { error };
      ended = true;
      poke();
    },
    send(frame) {
      if (ended || serverClosed) throw new Error("socket closed");
      sent.push(frame);
    },
    close() {
      closes++;
      serverClosed = true;
      if (!opts.deaf) ended = true;
      poke();
    },
    async *[Symbol.asyncIterator]() {
      for (;;) {
        if (inbox.length > 0) {
          yield inbox.shift() as In;
          continue;
        }
        if (ended) {
          if (failure) throw failure.error;
          return;
        }
        await new Promise<void>((resolve) => (wake = resolve));
      }
    },
  };
}
