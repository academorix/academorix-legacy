/*
 * The recording core of every provider fake (Laravel's `Mail::fake()` / `Http::fake()`, in
 * TypeScript): it stores each "send" typed with the provider's own input, scripts failures
 * (`failNext`, `failWhen`) and asserts (`assertSent`, `assertNotSent`, `assertSentCount`,
 * `assertNothingSent`). A fake adds only what is provider-specific (the match shape, the error
 * type a real provider throws).
 *
 * Lifecycle: a fake registers its own restore with `onRestore`; a test file calls
 * `afterEach(restoreAllFakes)` once and every override it installed is undone.
 */

const restores = new Set<() => void>();

/** Register a fake's undo; it runs (once) on the next `restoreAllFakes`. */
export function onRestore(fn: () => void): void {
  restores.add(fn);
}

/** Undo every override installed since the last call (use in `afterEach`). */
export function restoreAllFakes(): void {
  const all = [...restores];
  restores.clear();
  for (const fn of all) fn();
}

interface Failure<M, E extends Error> {
  match: M | null;
  once: boolean;
  make: () => E;
}

export class FakeRecorder<I, M, E extends Error = Error> {
  private readonly records: I[] = [];
  private failures: Failure<M, E>[] = [];

  /**
   * @param label    provider name used in assertion messages ("sms", "stripe")
   * @param matcher  whether a record satisfies a match
   * @param makeError the error a real provider would throw for `reason`
   */
  constructor(
    readonly label: string,
    private readonly matcher: (record: I, match: M) => boolean,
    private readonly makeError: (reason: string) => E = (reason) =>
      new Error(`fake ${label}: ${reason}`) as E,
  ) {}

  /**
   * What a provider call does first: throw a scripted failure, else record the input. Returns
   * the 1-based sequence number of the record (a fake builds provider ids from it).
   */
  record(input: I): number {
    const i = this.failures.findIndex((f) => f.match === null || this.matcher(input, f.match));
    if (i >= 0) {
      const f = this.failures[i]!;
      if (f.once) this.failures.splice(i, 1);
      throw f.make();
    }
    this.records.push(input);
    return this.records.length;
  }

  sent(): readonly I[] {
    return this.records;
  }

  /** The next call (or the next one matching `match`) fails once, then the fake recovers. */
  failNext(reason = "UNKNOWN", match: M | null = null): void {
    this.failures.push({ match, once: true, make: () => this.makeError(reason) });
  }

  /** Every call matching `match` fails until `clearFailures`. */
  failWhen(match: M, reason = "UNKNOWN"): void {
    this.failures.push({ match, once: false, make: () => this.makeError(reason) });
  }

  clearFailures(): void {
    this.failures = [];
  }

  /** Forget the records and the scripted failures. */
  reset(): void {
    this.records.length = 0;
    this.failures = [];
  }

  private find(match: M): I[] {
    return this.records.filter((r) => this.matcher(r, match));
  }

  assertSent(match: M): void {
    if (!this.find(match).length)
      throw new Error(
        `expected a ${this.label} send matching ${JSON.stringify(match)}; ${this.records.length} sent`,
      );
  }

  assertNotSent(match: M): void {
    if (this.find(match).length)
      throw new Error(`unexpected ${this.label} send matching ${JSON.stringify(match)}`);
  }

  assertSentCount(n: number, match?: M): void {
    const got = match === undefined ? this.records.length : this.find(match).length;
    if (got !== n) throw new Error(`expected ${n} ${this.label} sends, ${got} sent`);
  }

  assertNothingSent(): void {
    if (this.records.length)
      throw new Error(`expected no ${this.label} sends, ${this.records.length} sent`);
  }
}
