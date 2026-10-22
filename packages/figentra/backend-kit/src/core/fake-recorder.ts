/*
 * The shared half of every provider fake (provider-fakes brief): typed records, scripted
 * failures and Laravel-style assertions. A fake wraps it around its provider's `send`:
 * `takeFailure(input)` first, then `record(input)`.
 */
export function fakeRecorder<T, M, F>(kind: string, matches: (record: T, match: M) => boolean) {
  const records: T[] = [];
  const failures: { match: M | null; reason: F }[] = [];
  const find = (m: M) => records.filter((r) => matches(r, m));

  return {
    /** Stores the send; returns its 1-based position (for fake provider ids). */
    record(input: T) {
      records.push(input);
      return records.length;
    },
    /** The scripted failure for this send, if any (each one fires once). */
    takeFailure(input: T): F | null {
      const i = failures.findIndex((f) => f.match === null || matches(input, f.match));
      return i < 0 ? null : failures.splice(i, 1)[0]!.reason;
    },
    api: {
      sent: (): readonly T[] => records,
      /** The next send (or the next one matching `match`) fails with `reason`. */
      failNext(reason: F, match: M | null = null) {
        failures.push({ match, reason });
      },
      assertSent(m: M) {
        if (!find(m).length)
          throw new Error(`expected a ${kind} matching ${JSON.stringify(m)}, none sent`);
      },
      assertNotSent(m: M) {
        if (find(m).length) throw new Error(`unexpected ${kind} matching ${JSON.stringify(m)}`);
      },
      assertSentCount(n: number) {
        if (records.length !== n) throw new Error(`expected ${n} ${kind}, ${records.length} sent`);
      },
      assertNothingSent() {
        if (records.length) throw new Error(`expected no ${kind}, ${records.length} sent`);
      },
    },
  };
}

/** One call of a multi-method provider (Stripe, billing …): its method and first argument. */
export interface FakeCall {
  method: string;
  params: unknown;
}

export interface FakeCallMatch {
  method?: string;
  /** Each key must equal (JSON-wise) the same key of the call's params object. */
  params?: Record<string, unknown>;
}

const callMatches = (c: FakeCall, m: FakeCallMatch) =>
  (m.method === undefined || c.method === m.method) &&
  (m.params === undefined ||
    (typeof c.params === "object" &&
      c.params !== null &&
      Object.entries(m.params).every(
        ([k, v]) => JSON.stringify((c.params as Record<string, unknown>)[k]) === JSON.stringify(v),
      )));

type AnyFn = (...args: never[]) => unknown;
type MethodOf<P> = { [M in keyof P]: P[M] extends AnyFn ? M : never }[keyof P] & string;

/**
 * A recording fake around a provider object (every method async, first argument = its request):
 * each call is recorded, then answered by `base`; a scripted failure throws `toError(reason)` —
 * the same error the real adapter throws — and is not recorded.
 */
export function fakeCalls<P extends object, F>(
  kind: string,
  base: P,
  toError: (reason: F) => Error,
) {
  const rec = fakeRecorder<FakeCall, FakeCallMatch, F>(kind, callMatches);
  const impl: Record<string, unknown> = {};
  for (const [method, value] of Object.entries(base)) {
    impl[method] =
      typeof value === "function"
        ? async (...args: unknown[]) => {
            const call = { method, params: args[0] };
            const f = rec.takeFailure(call);
            if (f !== null) throw toError(f);
            rec.record(call);
            return (value as (...a: unknown[]) => unknown).apply(base, args);
          }
        : value;
  }
  return {
    impl: impl as P,
    ...rec.api,
    /** The typed requests of one method, in call order. */
    calls<K extends MethodOf<P>>(method: K) {
      return rec.api
        .sent()
        .filter((c) => c.method === method)
        .map((c) => c.params) as Parameters<Extract<P[K], AnyFn>>[0][];
    },
  };
}
