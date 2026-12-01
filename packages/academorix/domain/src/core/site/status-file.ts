/*
 * System status in the product (ACA-2938): the one link to the status page, and the reader side of
 * the edge's status file. Better Stack stays the one place incidents live; the product shows only a
 * small signal.
 *
 *   - STATUS_URL: the public status page. The "System status" item of the console's, the phone app's
 *     and Ops' help menus opens it (the landing and the help centre keep their own copy).
 *   - STATUS_FILE_PATH: where the edge answers the status file on the console's hosts, Ops and
 *     Oversight (workers/platform/edge/src/functions/status.ts). It is the edge's own answer, so it works while the API is
 *     down. The phone app reads it from the console's origin.
 *   - parseStatusFile / statusBanner / statusDismissKey: what a banner reads. A file this code cannot
 *     read is no banner, never an error; a banner the person closed stays closed for that report and
 *     state, and shows again when the state changes (an incident becomes maintenance, maintenance to
 *     come starts, another report opens).
 *
 * The shape is the edge's (workers/platform/edge/src/functions/status-feed.ts `StatusFile`); workers/platform/edge/src/__tests__/status.test.ts
 * keeps the two in step. No imports and erasable TypeScript only, so that test can load this file.
 */

/** The public status page (Better Stack). */
export const STATUS_URL = "https://status.academorix.com";

/** The status file's same-origin path on the console's hosts, Ops and Oversight. */
export const STATUS_FILE_PATH = "/_status.json";

/** How often an open app reads the status file again (the edge reads the feed once a minute). */
export const STATUS_REFRESH_MS = 60_000;

export type SystemState = "operational" | "incident" | "maintenance";
export type MaintenancePhase = "planned" | "running";

/** The status file (version 1). */
export interface StatusFile {
  readonly v: 1;
  readonly state: SystemState;
  readonly phase: MaintenancePhase | null;
  /** The report's title as the status page shows it (English, as posted); a banner need not show it. */
  readonly title: string | null;
  readonly start: string | null;
  readonly end: string | null;
  /** The report on the status page, or the status page itself. */
  readonly url: string;
  /** The report's public path (`incident/123`); null when operational. */
  readonly id: string | null;
  readonly checkedAt: string | null;
}

/** Only a link on the status page is ever opened from a banner. */
function onStatusPage(url: unknown): url is string {
  if (typeof url !== "string") return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.origin === STATUS_URL;
  } catch {
    return false;
  }
}

const str = (x: unknown): string | null => (typeof x === "string" && x.length > 0 ? x : null);

/** A status file from an answer's JSON, or null when it is not one (a banner then shows nothing). */
export function parseStatusFile(body: unknown): StatusFile | null {
  if (!body || typeof body !== "object") return null;
  const v = body as Record<string, unknown>;
  if (v.v !== 1) return null;
  if (v.state !== "operational" && v.state !== "incident" && v.state !== "maintenance") return null;
  const phase = v.phase === "planned" || v.phase === "running" ? v.phase : null;
  if (v.state === "maintenance" && phase === null) return null;
  return {
    v: 1,
    state: v.state,
    phase: v.state === "maintenance" ? phase : null,
    title: str(v.title)?.slice(0, 140) ?? null,
    start: str(v.start),
    end: str(v.end),
    url: onStatusPage(v.url) ? v.url : STATUS_URL,
    id: str(v.id),
    checkedAt: str(v.checkedAt),
  };
}

/** Which banner a status file asks for: one line, chosen by state (wording lives in the apps' keys). */
export type StatusBannerKind = "incident" | "maintenancePlanned" | "maintenanceRunning";

export interface StatusBanner {
  readonly kind: StatusBannerKind;
  /** Where "System status" in the banner goes. */
  readonly url: string;
  /** What closing it remembers (statusDismissKey). */
  readonly dismissKey: string;
}

/**
 * What closing the banner remembers: the report and the state it was in. The same report in another
 * state (maintenance to come → under way) is another key, so the banner shows again.
 */
export function statusDismissKey(file: StatusFile): string | null {
  if (file.state === "operational") return null;
  return `${file.state}:${file.phase ?? "-"}:${file.id ?? file.start ?? "-"}`;
}

/** The banner to show, or null: nothing open, or the person closed this one. */
export function statusBanner(
  file: StatusFile | null,
  dismissed: string | null | undefined,
): StatusBanner | null {
  if (!file || file.state === "operational") return null;
  const dismissKey = statusDismissKey(file);
  if (!dismissKey || dismissKey === dismissed) return null;
  const kind: StatusBannerKind =
    file.state === "incident"
      ? "incident"
      : file.phase === "planned"
        ? "maintenancePlanned"
        : "maintenanceRunning";
  return { kind, url: file.url, dismissKey };
}

/** The status file's address on an origin (the phone app passes the console's). */
export function statusFileUrl(origin: string): string | null {
  try {
    return new URL(STATUS_FILE_PATH, origin).toString();
  } catch {
    return null;
  }
}
