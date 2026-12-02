// Academorix file contract:
// Purpose: the cron gateway's decision for one call (ACA-3137): answer as if the route did not exist unless this is a self-hosted deployment (the ACADEMORIX_SELFHOST=1 marker), refuse when no gateway key is configured, compare the caller's key in constant time, allow only a cron name in the generated table, run it, and record one audit line (cron name + outcome) per call.
// Boundary: pure logic over injected inputs (the self-host marker, the configured key, the dispatch table, the audit sink, the clock); imports nothing from encore.dev, never reads a secret or the environment itself, never logs a key, a request or a cron's answer.
// Runtime: node (Encore service platform/cron-gateway)
// Governing contract: services/platform/cron-gateway/AGENTS.md
import { createHash, timingSafeEqual } from "node:crypto";

/** What happened to one gateway call. Written out (never computed): it reaches the audit line. */
export type CronGateOutcome =
  /** The cron's endpoint ran and answered. */
  | "ran"
  /** The cron's endpoint was called and threw. */
  | "failed"
  /** Not a self-hosted deployment (no ACADEMORIX_SELFHOST=1): the gateway answers like an unknown route, whatever the key. */
  | "no_selfhost_marker"
  /** No gateway key is configured in this environment: every call is refused. */
  | "disabled"
  /** The caller sent no key or the wrong key. */
  | "denied"
  /** The key was right but the name is no cron of the app. */
  | "unknown";

/** The one audit line of a call: the cron's name (or a placeholder) and the outcome. Nothing else. */
export interface CronAuditLine {
  cron: string;
  outcome: CronGateOutcome;
}

/** The answer of {@link runCronGate}: the cron ran (with its duration), or why it did not. */
export type CronGateResult =
  | { outcome: "ran"; cron: string; ms: number }
  | { outcome: "failed"; cron: string }
  | { outcome: "no_selfhost_marker" | "disabled" | "denied" | "unknown" };

/** What the gate works with, injected so it can be tested without Encore. */
export interface CronGateDeps {
  /**
   * Whether this deployment carries the self-host marker (`ACADEMORIX_SELFHOST=1`, read by the Encore side).
   * Without it (Encore Cloud) the gateway dispatches nothing, even with a configured and matching key.
   */
  selfHost: boolean;
  /** The configured gateway key (`readAppSecret(cronGatewayKey)`); undefined when unset. */
  configuredKey: string | undefined;
  /** Cron name -> the internal call of its endpoint (the generated `CRON_DISPATCH`). */
  table: Readonly<Record<string, () => Promise<unknown>>>;
  /** Records the call's audit line; called exactly once per call. */
  audit: (line: CronAuditLine) => void;
  /** Milliseconds clock for the duration (default `Date.now`). */
  now?: () => number;
}

/** The longest key the gate hashes; a longer header is refused as it is (a key is 32 to 128 characters). */
export const MAX_KEY_LENGTH = 1024;

/** The cron placeholder in an audit line when the name was not checked or is no cron of the app. */
export const UNCHECKED_CRON = "(unchecked)";

/** The exact value of `ACADEMORIX_SELFHOST` that marks a self-hosted deployment. */
export const SELFHOST_MARKER_VALUE = "1";

/** Whether an `ACADEMORIX_SELFHOST` value is the self-host marker: exactly `"1"`, nothing else. */
export function isSelfHostMarker(value: string | undefined): boolean {
  return value === SELFHOST_MARKER_VALUE;
}

/**
 * Whether `given` equals `expected`, in constant time. Both are hashed to SHA-256 first, so
 * `timingSafeEqual` always compares two 32-byte buffers: a key of another length is refused like any
 * other wrong key, without an early return that would tell its length.
 */
export function keysMatch(expected: string, given: string): boolean {
  const a = createHash("sha256").update(expected, "utf8").digest();
  const b = createHash("sha256").update(given, "utf8").digest();
  const same = timingSafeEqual(a, b);
  return same && Buffer.byteLength(expected, "utf8") === Buffer.byteLength(given, "utf8");
}

/**
 * Decides and runs one gateway call. Order: (0) no self-host marker -> `no_selfhost_marker`, always,
 * before any key is looked at (the caller gets `not_found`, like an unknown route: nothing about the key
 * is revealed); (1) no configured key -> `disabled`, whatever the caller sends; (2) a missing, oversized
 * or wrong key -> `denied`; (3) a name that is not an own key of the table -> `unknown`; (4) the cron's
 * endpoint runs -> `ran` or `failed`. Nothing is dispatched before step 4. The name is checked only after
 * the key, so a caller without the key learns nothing about which crons exist. Exactly one audit line per
 * call; it names the cron only once the name is known to be one (never the caller's free text), and never
 * the key or an error.
 */
export async function runCronGate(
  req: { name: string; key: string | undefined },
  deps: CronGateDeps,
): Promise<CronGateResult> {
  const now = deps.now ?? Date.now;
  if (deps.selfHost !== true) {
    deps.audit({ cron: UNCHECKED_CRON, outcome: "no_selfhost_marker" });
    return { outcome: "no_selfhost_marker" };
  }
  const configured = deps.configuredKey;
  if (configured === undefined || configured === "") {
    deps.audit({ cron: UNCHECKED_CRON, outcome: "disabled" });
    return { outcome: "disabled" };
  }
  const key = req.key ?? "";
  if (key === "" || key.length > MAX_KEY_LENGTH || !keysMatch(configured, key)) {
    deps.audit({ cron: UNCHECKED_CRON, outcome: "denied" });
    return { outcome: "denied" };
  }
  if (!Object.hasOwn(deps.table, req.name)) {
    deps.audit({ cron: UNCHECKED_CRON, outcome: "unknown" });
    return { outcome: "unknown" };
  }
  const cron = req.name;
  const run = deps.table[cron]!;
  const started = now();
  try {
    await run();
  } catch {
    deps.audit({ cron, outcome: "failed" });
    return { outcome: "failed", cron };
  }
  deps.audit({ cron, outcome: "ran" });
  return { outcome: "ran", cron, ms: Math.max(0, now() - started) };
}
