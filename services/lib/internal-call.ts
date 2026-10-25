import { APIError, ErrCode } from "encore.dev/api";

/*
 * CON-034: on Encore Cloud a service-to-service call now and then fails inside the runtime
 * ("tcp connect error 127.0.0.1:<port> Connection refused") while the same port answered
 * milliseconds earlier — staging and production traces alike. The caller only sees `internal`.
 * For a READ that is safe to repeat, one quick retry turns that into a success.
 */

const TRANSIENT: ReadonlySet<string> = new Set([ErrCode.Internal, ErrCode.Unavailable]);

/** Run an internal read; on `internal` / `unavailable` wait `delayMs` and run it once more. */
export async function readWithRetry<T>(call: () => Promise<T>, delayMs = 50): Promise<T> {
  try {
    return await call();
  } catch (e) {
    if (!(e instanceof APIError) || !TRANSIENT.has(e.code)) throw e;
    await new Promise((r) => setTimeout(r, delayMs));
    return call();
  }
}
