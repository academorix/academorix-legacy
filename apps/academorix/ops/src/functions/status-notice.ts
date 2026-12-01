/*
 * Ops > Status email (ACA-2938), the page's pure part: the choices the form offers and the request it
 * sends. The words themselves are the owner-approved status texts, filled by the support service
 * (services/platform/support/src/modules/support/actions/status-notice-rule.ts); the page shows the server's preview and never
 * writes or edits a word. Nothing here decides: the server checks every rule again.
 */

/** The roster capability that sends a status email (the incident responders). */
export const STATUS_NOTICE_CAPABILITY = "support";

export type NoticeKind = "incident" | "maintenance";
export type NoticeText =
  | "investigating"
  | "identified"
  | "monitoring"
  | "resolved"
  | "scheduled"
  | "completed";

export const TEXTS: Readonly<Record<NoticeKind, readonly NoticeText[]>> = {
  incident: ["investigating", "identified", "monitoring", "resolved"],
  maintenance: ["scheduled", "completed"],
};

/** `{affected}`: the approved status page names (the server holds the words). */
export const AFFECTED = [
  "all",
  "signIn",
  "console",
  "academyWebsites",
  "payments",
  "notifications",
  "app",
] as const;
export type Affected = (typeof AFFECTED)[number];

/** Only an incident of these severities is emailed (SEV1 critical, SEV2 major). */
export const EMAIL_SEVERITIES: readonly string[] = ["critical", "major"];

export interface NoticeDraft {
  kind: NoticeKind;
  /** The incident id, or the maintenance reference. */
  ref: string;
  text: NoticeText;
  affected: Affected;
  /** `datetime-local` values (this browser's zone). */
  nextUpdate: string;
  normalSince: string;
  startsAt: string;
  endsAt: string;
  othersKeepWorking: boolean;
  all: boolean;
  /** Academy ids, separated by commas, spaces or new lines. */
  academies: string;
}

export const EMPTY_DRAFT: NoticeDraft = {
  kind: "incident",
  ref: "",
  text: "investigating",
  affected: "all",
  nextUpdate: "",
  normalSince: "",
  startsAt: "",
  endsAt: "",
  othersKeepWorking: false,
  all: true,
  academies: "",
};

/** The request the server previews and sends (`StatusNoticeRequest`). */
export interface NoticeRequest {
  kind: NoticeKind;
  ref: string;
  text: NoticeText;
  affected: Affected;
  nextUpdateAt?: string;
  normalSince?: string;
  startsAt?: string;
  endsAt?: string;
  othersKeepWorking?: boolean;
  allAcademies: boolean;
  academies?: string[];
}

/** A `datetime-local` value as ISO, or null. */
export function isoOf(local: string): string | null {
  if (!local) return null;
  const t = new Date(local).getTime();
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/** The academy ids typed, cleaned and deduplicated. */
export const academyIds = (raw: string): string[] => [
  ...new Set(
    raw
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean),
  ),
];

/** A new kind starts on its first text. */
export function withKind(d: NoticeDraft, kind: NoticeKind): NoticeDraft {
  return { ...d, kind, ref: "", text: TEXTS[kind][0]! };
}

/** Which time fields the chosen text needs. */
export function timesFor(text: NoticeText): readonly ("nextUpdate" | "normalSince" | "window")[] {
  switch (text) {
    case "investigating":
    case "identified":
    case "monitoring":
      return ["nextUpdate"];
    case "resolved":
      return ["normalSince"];
    case "scheduled":
      return ["window"];
    case "completed":
      return [];
  }
}

/**
 * The request for a draft, or null while something it needs is missing (the preview button stays
 * off). The server checks the times and the reference again.
 */
export function noticeRequest(d: NoticeDraft): NoticeRequest | null {
  const ref = d.ref.trim();
  if (ref.length < 3) return null;
  if (!TEXTS[d.kind].includes(d.text)) return null;
  const req: NoticeRequest = {
    kind: d.kind,
    ref,
    text: d.text,
    affected: d.affected,
    allAcademies: d.all,
  };
  if (!d.all) {
    const ids = academyIds(d.academies);
    if (ids.length === 0) return null;
    req.academies = ids;
  }
  for (const need of timesFor(d.text)) {
    if (need === "nextUpdate") {
      const v = isoOf(d.nextUpdate);
      if (!v) return null;
      req.nextUpdateAt = v;
    } else if (need === "normalSince") {
      const v = isoOf(d.normalSince);
      if (!v) return null;
      req.normalSince = v;
    } else {
      const s = isoOf(d.startsAt);
      const e = isoOf(d.endsAt);
      if (!s || !e) return null;
      req.startsAt = s;
      req.endsAt = e;
      req.othersKeepWorking = d.othersKeepWorking;
    }
  }
  return req;
}

/** Whether a reason and the owner's approval are long enough to send. */
export const sendReady = (reason: string, approval: string): boolean =>
  reason.trim().length >= 10 &&
  reason.trim().length <= 500 &&
  approval.trim().length >= 3 &&
  approval.trim().length <= 200;
