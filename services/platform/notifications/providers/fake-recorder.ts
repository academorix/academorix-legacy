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
