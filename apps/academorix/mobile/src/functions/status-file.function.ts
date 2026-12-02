import {
  parseStatusFile,
  STATUS_REFRESH_MS,
  statusBanner,
  statusLine,
  statusSecondary,
  type StatusAffected,
  type StatusFile,
  type StatusLine,
  type StatusSecondary,
} from "@academorix/domain";

/*
 * The phone's side of the status file (ACA-2938, promotion #10). The edge answers
 * `GET /_status.json` on the console's host from the status page's public feed, so it answers while
 * the API is down (workers/platform/edge/src/functions/status.ts); `@academorix/domain` status-file.ts reads its shape.
 * This file decides what the phone does with it, with no React Native in it so node tests it:
 *
 *   readStatusFile     one read: a network error, a non-200, a body that is not a status file, or a
 *                      file older than the edge's own stale limit is "unreadable" (null)
 *   statusView         what the app shows: nothing (operational, unreadable, closed by the person),
 *                      the existing MaintenanceScreen (maintenance under way), or the feedback banner
 *                      (an incident, or maintenance to come): the localised line first, the posted
 *                      title after it only in the screen's language (bb3, statusBannerWords)
 *   holdStatusFile     the file the app acts on after each read: a good read replaces it at once;
 *                      maintenance under way that is already showing is kept through up to
 *                      STATUS_HOLD_FAILED_READS failed reads in a row (r4, hold the last good state)
 *   startStatusPoller  reads while the app is in the foreground only, at most once a minute, and
 *                      stops in the background
 *
 * Never a false outage: anything this file cannot read shows exactly what the app showed before
 * the status file existed (nothing). The one exception only KEEPS a state: the maintenance screen
 * already on show stays through a short run of failed reads, so one dropped read in a window does
 * not flash the app back on; a failed read never creates a state.
 *
 * The banner's words (ACA-2938 bb3, CTO 1 Dec 2026; ui.md "System status banner"): the first line is
 * always the localised line for the report's stage (`status.banner.line.*`), in the person's language.
 * The title the operator posted (the owner-approved templates, apps/academorix/docs/src/internal/runbooks/status-page-templates.md)
 * follows as a muted second line only when the post carries the screen's language; otherwise it is
 * dropped and "Details on the status page" (`status.banner.details`) opens the post, beside
 * "System status".
 */

/** A file whose `checkedAt` is older than this is unreadable (workers/platform/edge/src/functions/status.ts STALE_MS). */
export const STATUS_STALE_MS = 15 * 60_000;

/** A read that has not answered after this long is unreadable. */
export const STATUS_READ_TIMEOUT_MS = 10_000;

/** The least time between two reads (the edge reads the feed once a minute). */
export const STATUS_MIN_INTERVAL_MS = STATUS_REFRESH_MS;

/** The `fetch` this file needs (the global one in the app, a stub in tests). */
export type StatusFetch = (
  url: string,
  init: { method: "GET"; headers: Record<string, string>; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** What the app shows for the status file. */
export type StatusView =
  | { readonly kind: "none" }
  | {
      /** The existing full-screen MaintenanceScreen, with the window's end when the file has one. */
      readonly kind: "maintenance";
      readonly until: string | null;
    }
  | {
      /** The feedback banner (BannerBar). */
      readonly kind: "banner";
      readonly state: "incident" | "maintenancePlanned";
      readonly tone: "warning" | "info";
      /** The report's title as posted on the status page; null when the file carries none. */
      readonly title: string | null;
      /** The localised first line's stage and window (domain `statusLine`). */
      readonly line: StatusLine;
      /** Where "System status" goes: the report on the status page, or the page. */
      readonly url: string;
      /** What closing the banner remembers (domain `statusDismissKey`). */
      readonly dismissKey: string;
    };

const NONE: StatusView = { kind: "none" };

/**
 * The file when it is fresh enough to act on, else null. An operational file is always fine (it
 * shows nothing). An incident or maintenance needs a `checkedAt` no older than STATUS_STALE_MS: a
 * file the edge stopped refreshing never keeps a banner or the maintenance screen up.
 */
export function freshStatusFile(file: StatusFile | null, now: number): StatusFile | null {
  if (!file) return null;
  if (file.state === "operational") return file;
  const at = file.checkedAt ? Date.parse(file.checkedAt) : Number.NaN;
  if (Number.isNaN(at) || now - at > STATUS_STALE_MS) return null;
  return file;
}

/**
 * What the app shows for a (fresh) status file and the key the person last closed.
 *
 *   null / operational              nothing (today's behaviour)
 *   maintenance, under way          the existing MaintenanceScreen (it cannot be closed)
 *   maintenance to come             the banner, info tone (the app keeps working until it starts)
 *   incident                        the banner, warning tone
 *   a banner the person closed      nothing, until the report or its state changes
 */
export function statusView(file: StatusFile | null, dismissed: string | null): StatusView {
  if (!file || file.state === "operational") return NONE;
  if (file.state === "maintenance" && file.phase === "running")
    return { kind: "maintenance", until: file.end };
  const banner = statusBanner(file, dismissed);
  const line = statusLine(file);
  if (!banner || !line) return NONE;
  const incident = banner.kind === "incident";
  return {
    kind: "banner",
    state: incident ? "incident" : "maintenancePlanned",
    tone: incident ? "warning" : "info",
    title: file.title,
    line,
    url: banner.url,
    dismissKey: banner.dismissKey,
  };
}

/** The catalogue keys the banner's words read; written out so each one stays checkable. */
export type StatusBannerKey =
  | "status.banner.line.investigating"
  | "status.banner.line.maintenanceSoon"
  | "status.banner.line.maintenanceRunning"
  | "status.banner.affected.all"
  | "status.banner.impact.maintenanceScheduled"
  | "status.banner.impact.maintenanceRunning";

/** What the words need: the translator and the person's date and time formats (lib/format). */
export interface StatusWordsDeps {
  /** The screen's language (the catalogue's tag: `en`, `ar`, `fr`, ...). */
  readonly language: string;
  readonly t: (key: StatusBannerKey, values?: Record<string, string>) => string;
  /** "Sun 6 Dec" in the person's time zone. */
  readonly date: (iso: string) => string;
  /** "02:00" in the person's time zone. */
  readonly time: (iso: string) => string;
}

/** The banner's words: the localised line, then the posted title or the link to the post. */
export interface StatusBannerWords {
  readonly line: string;
  readonly secondary: StatusSecondary;
}

/** The service's catalogue key (`status.banner.affected.*`). */
const AFFECTED_KEY: Record<StatusAffected, StatusBannerKey> = { all: "status.banner.affected.all" };

/** The localised first line; a maintenance window without its times says the state word instead. */
function lineWords(line: StatusLine, deps: StatusWordsDeps): string {
  const affected = deps.t(AFFECTED_KEY[line.affected]);
  if (line.stage === "investigating")
    return deps.t("status.banner.line.investigating", { affected });
  if (line.stage === "maintenanceSoon") {
    if (!line.start || !line.end) return deps.t("status.banner.impact.maintenanceScheduled");
    return deps.t("status.banner.line.maintenanceSoon", {
      date: deps.date(line.start),
      start: deps.time(line.start),
      end: deps.time(line.end),
      affected,
    });
  }
  if (!line.end) return deps.t("status.banner.impact.maintenanceRunning");
  return deps.t("status.banner.line.maintenanceRunning", { end: deps.time(line.end), affected });
}

/**
 * What the banner says (bb3): the localised line is always first; the posted title follows only when
 * the post carries the screen's language, else the banner links to the post (domain `statusSecondary`).
 */
export function statusBannerWords(
  view: Extract<StatusView, { kind: "banner" }>,
  deps: StatusWordsDeps,
): StatusBannerWords {
  return {
    line: lineWords(view.line, deps),
    secondary: statusSecondary({ title: view.title, url: view.url }, deps.language),
  };
}

/**
 * How many failed reads in a row keep maintenance under way on screen (about two minutes at one
 * read a minute). The next failed read falls back to today's behaviour (nothing).
 */
export const STATUS_HOLD_FAILED_READS = 2;

/** The file the app acts on, and how many failed reads in a row it has been kept through. */
export interface StatusHold {
  readonly file: StatusFile | null;
  readonly failedReads: number;
}

/** Nothing shown, no failed reads counted: where the app starts. */
export const STATUS_HOLD_EMPTY: StatusHold = { file: null, failedReads: 0 };

/** Whether the file shows the maintenance screen (maintenance under way). */
function isMaintenanceUnderWay(file: StatusFile | null): boolean {
  return file?.state === "maintenance" && file.phase === "running";
}

/**
 * The file the app acts on after one read (`read` null = a failed read).
 *
 *   a good read (any state)                 replaces what is shown at once; the count goes to 0
 *   a failed read, maintenance under way    kept, while the failed reads in a row stay within
 *     showing                               STATUS_HOLD_FAILED_READS
 *   a failed read past that                 nothing (today's behaviour); the count goes to 0
 *   a failed read, anything else showing    nothing (incidents and banners are never held)
 *   a failed read, nothing showing          nothing: a failed read never creates a state
 */
export function holdStatusFile(prev: StatusHold, read: StatusFile | null): StatusHold {
  if (read) return { file: read, failedReads: 0 };
  if (isMaintenanceUnderWay(prev.file) && prev.failedReads < STATUS_HOLD_FAILED_READS)
    return { file: prev.file, failedReads: prev.failedReads + 1 };
  return STATUS_HOLD_EMPTY;
}

/** One read of the status file. Every failure is null (unreadable), never a throw. */
export async function readStatusFile(deps: {
  fetch: StatusFetch;
  /** The status file's address on the console's origin; null reads nothing. */
  url: string | null;
  now: () => number;
  timeoutMs?: number;
}): Promise<StatusFile | null> {
  if (!deps.url) return null;
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), deps.timeoutMs ?? STATUS_READ_TIMEOUT_MS);
  try {
    const res = await deps.fetch(deps.url, {
      method: "GET",
      headers: { accept: "application/json", "cache-control": "no-cache" },
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!res.ok || res.status !== 200) return null;
    const body = await res.json();
    return freshStatusFile(parseStatusFile(body), deps.now());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** What the poller needs; the app passes AppState, the timers and `readStatusFile`. */
export interface StatusPollerDeps {
  read: () => Promise<StatusFile | null>;
  /** Every read's answer (null = unreadable). */
  onFile: (file: StatusFile | null) => void;
  /** Calls back with true when the app comes to the foreground, false when it leaves; returns unsubscribe. */
  subscribeForeground: (onChange: (foreground: boolean) => void) => () => void;
  /** Whether the app is in the foreground when the poller starts. */
  foreground: boolean;
  now: () => number;
  setTimer: (run: () => void, ms: number) => unknown;
  clearTimer: (timer: unknown) => void;
  /** Least time between reads; STATUS_MIN_INTERVAL_MS by default. */
  intervalMs?: number;
}

/**
 * Reads the status file while the app is in the foreground: at once when it starts or comes back
 * (unless the last read is under a minute old, then when the minute is up), then once a minute.
 * In the background it reads nothing and keeps no timer. Returns stop.
 */
export function startStatusPoller(deps: StatusPollerDeps): () => void {
  const interval = Math.max(deps.intervalMs ?? STATUS_MIN_INTERVAL_MS, STATUS_MIN_INTERVAL_MS);
  let foreground = deps.foreground;
  let stopped = false;
  let reading = false;
  let lastReadAt = Number.NEGATIVE_INFINITY;
  let timer: unknown = null;

  const cancel = () => {
    if (timer !== null) deps.clearTimer(timer);
    timer = null;
  };
  const schedule = (ms: number) => {
    cancel();
    timer = deps.setTimer(
      () => {
        timer = null;
        tick();
      },
      Math.max(0, ms),
    );
  };
  const tick = () => {
    if (stopped || !foreground || reading) return;
    const wait = lastReadAt + interval - deps.now();
    if (wait > 0) {
      schedule(wait);
      return;
    }
    reading = true;
    lastReadAt = deps.now();
    let answer: Promise<StatusFile | null>;
    try {
      answer = deps.read();
    } catch {
      answer = Promise.resolve(null);
    }
    void answer
      .catch(() => null)
      .then((file) => {
        if (!stopped) deps.onFile(file);
      })
      .finally(() => {
        reading = false;
        if (!stopped && foreground) schedule(lastReadAt + interval - deps.now());
      });
  };

  const unsubscribe = deps.subscribeForeground((next) => {
    if (stopped) return;
    foreground = next;
    if (next) tick();
    else cancel();
  });
  tick();

  return () => {
    stopped = true;
    cancel();
    unsubscribe();
  };
}
