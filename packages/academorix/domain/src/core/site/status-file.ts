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
 *   - statusLine / statusSecondary: what a banner says (bb3, CTO 1 Dec 2026). The first line is
 *     always the localised line for the stage; the posted title follows only when the post carries
 *     the screen's language, otherwise "Details on the status page" links to the post.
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
  /** The report's title as posted (English or Arabic); a banner shows it only in its own language. */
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

// --- what the banner says (ACA-2938 bb3, CTO ruling 1 Dec 2026; ui.md "System status banner") -------

/**
 * The first line's stage while the status file is version 1 (state, phase and title only). An
 * incident reads as `investigating` and maintenance as its phase; the service is always `all` (the
 * status page name for a whole-product failure) until the file names the stage and the service.
 * Written out, never computed, so the keys `status.banner.line.*` stay checkable.
 */
export type StatusLineStage = "investigating" | "maintenanceSoon" | "maintenanceRunning";

/** The service the line names (`status.banner.affected.*`); version 1 names the whole product. */
export type StatusAffected = "all";

/** The first line of the banner: always the localised line for the stage, never the posted title. */
export interface StatusLine {
  readonly stage: StatusLineStage;
  readonly affected: StatusAffected;
  /** The window's start and end (maintenance), for `{date}`, `{start}` and `{end}`; null when absent. */
  readonly start: string | null;
  readonly end: string | null;
}

/** The localised line a status file asks for, or null when it asks for no banner (operational). */
export function statusLine(file: StatusFile | null): StatusLine | null {
  if (!file || file.state === "operational") return null;
  const stage: StatusLineStage =
    file.state === "incident"
      ? "investigating"
      : file.phase === "planned"
        ? "maintenanceSoon"
        : "maintenanceRunning";
  return { stage, affected: "all", start: file.start, end: file.end };
}

/**
 * The languages a posted title can carry: the status templates are approved in English and Arabic
 * only (apps/academorix/docs/src/internal/runbooks/status-page-templates.md), so a post is never in any other language.
 */
export type StatusTitleLanguage = "en" | "ar";

/** The product's name as the templates write it, Latin in both languages (the `{product}` lead). */
const PRODUCT_LATIN = /academorix/gi;
/** How Arabic running text writes the product (CTO ruling 1 Dec 2026, landing truth). */
export const PRODUCT_ARABIC = "أكاديموريكس";
const ARABIC_LETTER = /\p{Script=Arabic}/u;
const LATIN_LETTER = /\p{Script=Latin}/u;

/**
 * The language a posted title is written in: Arabic when its words are Arabic script, English when
 * they are Latin script, read without the product's name (the templates' `{product}` lead is Latin in
 * both). A title that mixes both scripts, or has no letters, carries no language the banner can show,
 * so it is null and the banner links to the post instead.
 */
export function statusTitleLanguage(title: string | null): StatusTitleLanguage | null {
  if (!title) return null;
  const words = title.replace(PRODUCT_LATIN, "");
  const arabic = ARABIC_LETTER.test(words);
  const latin = LATIN_LETTER.test(words);
  if (arabic && !latin) return "ar";
  if (latin && !arabic) return "en";
  return null;
}

/** The screen's language as the status templates know it (`ar-AE` is Arabic), or null for any other. */
function templateLanguage(language: string): StatusTitleLanguage | null {
  const primary = language.trim().toLowerCase().split(/[-_]/)[0];
  return primary === "en" || primary === "ar" ? primary : null;
}

/**
 * What follows the line: the posted title, or the link to the post.
 *
 *   title    the post carries the screen's language: "On the status page" and the title, muted, one
 *            line (an Arabic title writes the product أكاديموريكس, never the Latin name)
 *   details  it does not (an English post on an Arabic or French screen, a mixed or empty title):
 *            no title, and "Details on the status page" (`status.banner.details`) opens the post.
 *            The console puts the link in the title's slot; the phone beside "System status".
 */
export type StatusSecondary =
  | { readonly kind: "title"; readonly title: string; readonly lang: StatusTitleLanguage }
  | { readonly kind: "details"; readonly url: string };

/**
 * The posted title only when the post carries the screen's language, else the link to the post
 * (bb3). `language` is the screen's language tag (the catalogue's: `en`, `ar`, `fr`, ...).
 */
export function statusSecondary(
  post: { readonly title: string | null; readonly url: string },
  language: string,
): StatusSecondary {
  const lang = statusTitleLanguage(post.title);
  if (!post.title || !lang || lang !== templateLanguage(language))
    return { kind: "details", url: post.url };
  const title = lang === "ar" ? post.title.replace(PRODUCT_LATIN, PRODUCT_ARABIC) : post.title;
  return { kind: "title", title, lang };
}
