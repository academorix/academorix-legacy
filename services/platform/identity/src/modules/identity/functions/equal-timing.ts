/*
 * Equal answer time for the sign-in paths that otherwise do more work for an address with an account than for one
 * without (an email to send, a roster to ask): the time of the answer must not say whether an address is known.
 * Two shapes, one floor:
 *
 *   `raceToFloor`   slow work (an email) is raced against the floor and NOT waited for past it; the answer comes at
 *                   the floor whether the work finished at once (an unknown address) or is still running.
 *   `holdToFloor`   quick work (a few queries) is waited for, success or refusal alike, and the answer is held until
 *                   the floor, so a wrong code costs the same for an address with a live request and one without.
 *
 * Only WHEN an answer comes changes, never what it says. The floor is a security floor, not a tuning knob: it is
 * the one number every identity path shares (operator-sign-in.ts `requestOperatorSignIn` used its own copy first).
 */

/** Every equalised answer comes no sooner than this, whoever the address belongs to. */
export const ANSWER_FLOOR_MS = 700;

/**
 * A value-free word for a failed send, for the warning log: the error's own `code` (Better Auth puts it on `body`)
 * when it is a plain identifier, else the error's class name. Never the message: a mail provider's error text can
 * carry the recipient's full address.
 */
export function failureCode(e: unknown): string {
  const x = e as { code?: unknown; body?: { code?: unknown } } | null;
  const raw = x?.body?.code ?? x?.code;
  if (typeof raw === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(raw)) return raw;
  return e instanceof Error ? e.constructor.name : typeof e;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Wait until `floorMs` has passed since `started` (no wait when it already has). */
async function untilFloor(started: number, floorMs: number): Promise<void> {
  const left = floorMs - (Date.now() - started);
  if (left > 0) await sleep(left);
}

/**
 * Run slow `work`, never wait for it past the floor, and answer at the floor. `work` should handle its own failure
 * (a rejection is swallowed here so it cannot change the timing or become an unhandled rejection).
 */
export async function raceToFloor(
  work: Promise<unknown>,
  started: number = Date.now(),
  floorMs: number = ANSWER_FLOOR_MS,
): Promise<void> {
  const quiet = work.then(
    () => undefined,
    () => undefined,
  );
  await Promise.race([quiet, sleep(floorMs)]);
  await untilFloor(started, floorMs);
}

/**
 * Run quick `work` to its end, then hold the answer until the floor; a refusal is thrown after the same wait, so a
 * refusal and a success take the same time.
 */
export async function holdToFloor<T>(
  work: () => Promise<T>,
  started: number = Date.now(),
  floorMs: number = ANSWER_FLOOR_MS,
): Promise<T> {
  try {
    return await work();
  } finally {
    await untilFloor(started, floorMs);
  }
}
