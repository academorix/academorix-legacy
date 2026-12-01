// Academorix file contract:
// Purpose: the launch never waits on, and never fails over, a sign-out an earlier run left marked: the window opens first,
//          the pending end is settled beside it (bounded), and failed tries are counted so the marker can never loop.
// Boundary: pure flow over injected settle, keychain-marker, data-file, timer and warning ports. The count file holds a
//           number only (no token, no personal data); every warning is a fixed text, never a value or an error message.
// Runtime: Electron main process.
// Governing contract: CTO desktop launch fix (29 Nov, ACA-1201); README "Signing out"; functions/end-session.function.ts.

import type { EndResult } from "./end-session.function.ts";
import type { DataFilePort } from "./shell-state.function.ts";

/** The longest the launch's settle runs before it is counted as failed (the window is already open). */
export const SETTLE_TIMEOUT_MS = 10_000;
/** After this many failed launch settles in a row the marker is dropped (the server session expires on its own). */
export const MAX_SETTLE_FAILURES = 3;
/** The count file in the app's data folder: `{"failed":n}`, a number and nothing else. */
export const SETTLE_FAILURES_FILE = "settle-failures.json";

/**
 * What the launch's settle came to:
 * - `none`: nothing was marked;
 * - `settled`: the earlier sign-out was finished (ended or wiped);
 * - `failed` / `timeout`: it threw, or ran past the bound; counted, the marker stays for the next launch;
 * - `dropped`: that was the last allowed failure: the marker and token are wiped as far as the keychain lets;
 * - `skipped`: a dropped marker the keychain would not delete is still there; it is no longer settled.
 */
export type LaunchSettle = "none" | "settled" | "failed" | "timeout" | "dropped" | "skipped";

export type SettleResult = EndResult | { outcome: "none" };

export interface PendingEndPorts {
  /** Finishes a marked sign-out (settlePendingEnd over the keychain and the server call). */
  settle(): Promise<SettleResult>;
  /** The keychain's "to be ended" marker is there (false when it can't be read). */
  hasMarker(): Promise<boolean>;
  /** Forgets the token and the marker (keychain); may throw when the keychain refuses. */
  drop(): Promise<void>;
  files: DataFilePort;
  wait(ms: number): Promise<void>;
  /** A fixed text only: never a token, a path, a name or an error's message. */
  warn(message: string): void;
}

export interface PendingEnd {
  /** At launch, beside the window: bounded, never rejects, runs once (later calls answer the same promise). */
  launch(): Promise<LaunchSettle>;
  /** The page's settle before a sign-in, after the launch's: a dropped marker answers `none`; a success clears the count. */
  settle(): Promise<SettleResult>;
  /** A new sign-out by the person: its marker gets a fresh count. Never rejects. */
  reset(): Promise<void>;
}

/** The count in the file's text; anything unreadable counts as no failures yet. */
export function parseFailures(text: string | null): number {
  if (text === null) return 0;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return 0;
  }
  if (typeof value !== "object" || value === null) return 0;
  const failed: unknown = Reflect.get(value, "failed");
  if (typeof failed !== "number" || !Number.isInteger(failed) || failed < 0) return 0;
  return Math.min(failed, MAX_SETTLE_FAILURES);
}

type Attempt = { kind: "done"; result: SettleResult } | { kind: "failed" } | { kind: "timeout" };

export function pendingEnd(ports: PendingEndPorts): PendingEnd {
  const readFailures = async (): Promise<{ failed: number; present: boolean }> => {
    try {
      const text = await ports.files.read(SETTLE_FAILURES_FILE);
      return { failed: parseFailures(text), present: text !== null };
    } catch {
      return { failed: 0, present: false };
    }
  };
  const writeFailures = async (failed: number): Promise<void> => {
    try {
      await ports.files.write(SETTLE_FAILURES_FILE, JSON.stringify({ failed }));
    } catch {
      ports.warn("desktop: could not record a failed sign-out settle");
    }
  };
  const clearFailures = async (): Promise<void> => {
    try {
      await ports.files.remove(SETTLE_FAILURES_FILE);
    } catch {
      ports.warn("desktop: could not clear the sign-out settle count");
    }
  };

  /** One more failed try; the last allowed one drops the marker. */
  const fail = async (failed: number, kind: "failed" | "timeout"): Promise<LaunchSettle> => {
    const next = failed + 1;
    await writeFailures(next);
    if (next < MAX_SETTLE_FAILURES) {
      ports.warn(`desktop: pending sign-out not settled (${kind})`);
      return kind;
    }
    try {
      await ports.drop();
    } catch {
      ports.warn("desktop: the keychain kept the pending sign-out marker");
    }
    ports.warn(
      `desktop: pending sign-out dropped after ${MAX_SETTLE_FAILURES} failed tries; the server session expires on its own`,
    );
    return "dropped";
  };

  const runLaunch = async (): Promise<LaunchSettle> => {
    const { failed, present } = await readFailures();
    if (failed >= MAX_SETTLE_FAILURES) {
      if (await ports.hasMarker()) return "skipped";
      await clearFailures();
      return "none";
    }
    const attempt: Promise<Attempt> = ports.settle().then(
      (result): Attempt => ({ kind: "done", result }),
      (): Attempt => ({ kind: "failed" }),
    );
    const bound = ports.wait(SETTLE_TIMEOUT_MS).then((): Attempt => ({ kind: "timeout" }));
    const first = await Promise.race([attempt, bound]);
    if (first.kind === "done") {
      if (present) await clearFailures();
      return first.result.outcome === "none" ? "none" : "settled";
    }
    const outcome = await fail(failed, first.kind);
    if (first.kind === "timeout") {
      // It may still finish after the bound: a late success clears the count again.
      void attempt.then((late) => (late.kind === "done" ? clearFailures() : undefined));
    }
    return outcome;
  };

  let launched: Promise<LaunchSettle> | null = null;
  const launch = (): Promise<LaunchSettle> => {
    if (!launched) {
      launched = runLaunch().catch((): LaunchSettle => {
        ports.warn("desktop: pending sign-out check failed");
        return "failed";
      });
    }
    return launched;
  };

  return {
    launch,
    async settle() {
      await launch();
      if ((await readFailures()).failed >= MAX_SETTLE_FAILURES) return { outcome: "none" };
      const result = await ports.settle();
      await clearFailures();
      return result;
    },
    async reset() {
      await clearFailures();
    },
  };
}

/** The launch order: the window first, then the pending sign-out beside it (never in front of it). */
export function openThenSettle(openWindow: () => void, pending: PendingEnd): Promise<LaunchSettle> {
  openWindow();
  return pending.launch();
}

/** A value-free name for what went wrong: the error's class name, never its message (which can hold a path). */
export function errorKind(error: unknown): string {
  if (error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(error.name)) return error.name;
  return "unknown";
}

/**
 * Runs the app's start; when it rejects, the window still opens (if it is not open) and the failure is reported by
 * its kind only. Never rejects.
 */
export async function guardStart(ports: {
  start(): Promise<void>;
  rescue(): Promise<void>;
  report(kind: string): void;
}): Promise<void> {
  try {
    await ports.start();
    return;
  } catch (error) {
    ports.report(`start ${errorKind(error)}`);
  }
  try {
    await ports.rescue();
  } catch (error) {
    ports.report(`window ${errorKind(error)}`);
  }
}
