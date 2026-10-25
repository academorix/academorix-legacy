/*
 * React Native's fetch has no timeout (Android's OkHttp client waits forever), so a request to a
 * cold or stuck backend left screens on their skeleton for good (MOB-028). Reads get a deadline
 * and fail like a network error, which the screen shows as an error with Try again. Writes are
 * left alone: AI, OCR and upload calls can legitimately take longer, and they show their own
 * pending state.
 */
export const READ_TIMEOUT_MS = 20_000;

export class RequestTimeoutError extends Error {
  constructor() {
    super("The request took too long");
    this.name = "RequestTimeoutError";
  }
}

export function timedFetch(inner: typeof fetch, ms = READ_TIMEOUT_MS): typeof fetch {
  return (input, init) => {
    const method = (init?.method ?? "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD") return inner(input, init);
    const controller = new AbortController();
    const outer = init?.signal;
    if (outer?.aborted) controller.abort();
    else outer?.addEventListener("abort", () => controller.abort(), { once: true });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, ms);
    return inner(input, { ...init, signal: controller.signal })
      .catch((e: unknown) => {
        throw timedOut ? new RequestTimeoutError() : e;
      })
      .finally(() => clearTimeout(timer));
  };
}
