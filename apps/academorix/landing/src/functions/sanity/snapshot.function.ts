/**
 * Sanity reachability during `next build`.
 *
 * A static export reads Sanity for every page. A read that cannot reach it (a timeout, a dropped
 * connection, a 5xx) must not fail the build for every lane: at build time the loader serves the
 * bundled snapshot (`src/constants/marketing/content/local.constant.ts`, the same content it serves under
 * `SANITY_DISABLED=1`) and logs one line. The production deploy build (`ACADEMORIX_APP_ENV=production`) is the
 * exception: it fails, so the deploy is retried instead of shipping older copy. At runtime nothing changes: a
 * failed read throws and Next keeps serving the last good cached page. A query or token error (4xx) always throws.
 */

const BUILD_PHASE = "phase-production-build";

/** Whether this process is `next build`. */
export function isBuildPhase(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NEXT_PHASE === BUILD_PHASE;
}

/**
 * Whether this build may fall back to the snapshot: any `next build` except the production deploy build
 * (`ACADEMORIX_APP_ENV=production`, or the deploy workflow's `DEPLOY_TARGET=prod`). A production build with Sanity
 * down must fail and be retried, never ship snapshot copy that may be older than the dataset (prices, legal text,
 * new pages) behind a green deploy.
 */
export function mayServeSnapshot(env: NodeJS.ProcessEnv = process.env): boolean {
  const production = env.ACADEMORIX_APP_ENV === "production" || env.DEPLOY_TARGET === "prod";
  return isBuildPhase(env) && !production;
}

const NETWORK_CODES = new Set([
  "ETIMEDOUT",
  "ECONNRESET",
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
]);

interface Failure {
  name?: string;
  code?: number | string;
  message?: string;
  statusCode?: number;
  cause?: unknown;
}

/** A timeout, a network failure or a server error: Sanity could not answer. */
export function isUnreachable(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== "object" || depth > 3) return false;
  const e = error as Failure;
  if (typeof e.statusCode === "number") return e.statusCode >= 500;
  // DOMException TIMEOUT_ERR (23) / ABORT_ERR (20), AbortSignal.timeout's TimeoutError.
  if (e.name === "TimeoutError" || e.name === "AbortError") return true;
  if (e.code === 23 || e.code === 20) return true;
  if (typeof e.code === "string" && NETWORK_CODES.has(e.code)) return true;
  if (e.name === "TypeError" && /fetch failed|network/i.test(e.message ?? "")) return true;
  if (/timed? ?out|timeout|socket hang up/i.test(e.message ?? "")) return true;
  return isUnreachable(e.cause, depth + 1);
}

let announced = false;
/** Set by the first unreachable read of a build: the rest of that build does not try again. */
let tripped = false;

/** Forget that Sanity was unreachable (for the test; a build is one process and never resets). */
export function resetSnapshotState(): void {
  announced = false;
  tripped = false;
}

/**
 * Run a Sanity read. In `next build`, when Sanity is unreachable, answer `snapshot()` instead and
 * log one line per process; every other failure, and every failure at runtime, is rethrown.
 * After the first unreachable read the build stops asking (a build that cannot reach Sanity would
 * otherwise wait out the client's timeout once for every page and every language), so a build
 * with no network costs one timeout, not hundreds.
 */
export async function orSnapshot<T>(
  read: () => Promise<T>,
  snapshot: () => Promise<T> | T,
  building: boolean = mayServeSnapshot(),
): Promise<T> {
  if (building && tripped) return snapshot();
  try {
    return await read();
  } catch (error) {
    if (!building || !isUnreachable(error)) throw error;
    tripped = true;
    if (!announced) {
      announced = true;
      console.warn(
        "[sanity] unreachable during build; serving the bundled snapshot (" +
          (error instanceof Error ? error.name : "error") +
          ")",
      );
    }
    return snapshot();
  }
}
