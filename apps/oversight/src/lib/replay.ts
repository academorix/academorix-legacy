/*
 * "Already done": the server answers a write that carries a key it has seen with the FIRST answer and
 * the header `Idempotency-Replayed: true` (spec 7.4). The same intent was sent twice and done once: a
 * lost answer that was pressed again, a double click, a tab opened twice. The person must not read
 * "Saved" as if the second press had done something, so the app says "Already done".
 *
 * The transport hands the page nothing but the parsed body, so the header is read where the request
 * leaves the app: `observeReplays` wraps the `fetch` the HTTP adapter is given (`lib/backend.ts`, the
 * one file that builds the client) and tells the failure bus. No screen sees a header. Pure, with no
 * React and no globals (the node test runs this file as it is).
 */

export const REPLAY_HEADER = "Idempotency-Replayed";

interface HeadersLike {
  get(name: string): string | null;
}

/** Whether a response says its answer is a replay of an earlier write. */
export function isReplayedResponse(headers: HeadersLike | null | undefined): boolean {
  const value = headers?.get(REPLAY_HEADER);
  return typeof value === "string" && value.trim().toLowerCase() === "true";
}

type FetchLike<Args extends unknown[], Res extends { headers: HeadersLike }> = (
  ...args: Args
) => Promise<Res>;

/**
 * The same `fetch`, which also calls `onReplay` for each response that is a replay. The response is
 * returned untouched (its body is not read here), and an error of the call is the caller's.
 */
export function observeReplays<Args extends unknown[], Res extends { headers: HeadersLike }>(
  inner: FetchLike<Args, Res>,
  onReplay: () => void,
): FetchLike<Args, Res> {
  return async (...args) => {
    const res = await inner(...args);
    if (isReplayedResponse(res.headers)) onReplay();
    return res;
  };
}
