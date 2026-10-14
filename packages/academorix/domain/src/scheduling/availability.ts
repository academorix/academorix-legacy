/**
 * Coach availability from synced staff calendars (Google Calendar API /
 * Microsoft Graph). We read **free/busy only** — a block has a start, an end
 * and nothing else. Titles, attendees and locations never enter the system;
 * `toFreeBusy` is the one door provider data comes through and it drops them.
 */
import type { Id, Iso } from "../ids";

export type CalendarProvider = "google" | "microsoft";

export const CALENDAR_PROVIDERS: readonly CalendarProvider[] = ["google", "microsoft"];

export const PROVIDER_LABEL: Readonly<Record<CalendarProvider, string>> = {
  google: "Google Calendar",
  microsoft: "Microsoft Outlook",
};

/** A busy interval on a staff member's own calendar. No title — by type. */
export interface FreeBusyBlock {
  staffId: Id<"staff">;
  start: Iso;
  end: Iso;
  provider: CalendarProvider;
}

/**
 * Normalises a provider free/busy response. Accepts anything with start/end,
 * keeps only the times, drops invalid or empty ranges, merges overlaps.
 */
export function toFreeBusy(
  staffId: Id<"staff">,
  provider: CalendarProvider,
  raw: readonly { start: string; end: string }[],
): FreeBusyBlock[] {
  const blocks = raw
    .map((r) => ({ start: Date.parse(r.start), end: Date.parse(r.end) }))
    .filter((r) => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start)
    .map((r) => ({
      staffId,
      provider,
      start: new Date(r.start).toISOString(),
      end: new Date(r.end).toISOString(),
    }));
  return mergeBusy(blocks);
}

/** Merges overlapping / touching blocks per staff member (sorted by start). */
export function mergeBusy(blocks: readonly FreeBusyBlock[]): FreeBusyBlock[] {
  const byStaff = new Map<string, FreeBusyBlock[]>();
  for (const b of blocks) byStaff.set(b.staffId, [...(byStaff.get(b.staffId) ?? []), b]);
  const out: FreeBusyBlock[] = [];
  for (const list of byStaff.values()) {
    const sorted = [...list].sort((a, b) => a.start.localeCompare(b.start));
    let cur: FreeBusyBlock | null = null;
    for (const b of sorted) {
      if (cur && b.start <= cur.end) {
        if (b.end > cur.end)
          cur = { staffId: cur.staffId, provider: cur.provider, start: cur.start, end: b.end };
      } else {
        if (cur) out.push(cur);
        cur = { staffId: b.staffId, provider: b.provider, start: b.start, end: b.end };
      }
    }
    if (cur) out.push(cur);
  }
  return out.sort((a, b) => a.start.localeCompare(b.start) || a.staffId.localeCompare(b.staffId));
}

/** Blocks for `staffId` overlapping [start, end). */
export function busyOverlapping(
  staffId: Id<"staff">,
  start: Iso,
  end: Iso,
  blocks: readonly FreeBusyBlock[],
): FreeBusyBlock[] {
  const s = new Date(start).toISOString();
  const e = new Date(end).toISOString();
  return blocks.filter((b) => b.staffId === staffId && b.start < e && s < b.end);
}

/** Free windows of at least `minMinutes` for `staffId` inside [from, to). */
export function freeWindows(
  staffId: Id<"staff">,
  from: Iso,
  to: Iso,
  blocks: readonly FreeBusyBlock[],
  minMinutes = 30,
): { start: Iso; end: Iso }[] {
  const out: { start: Iso; end: Iso }[] = [];
  let cursor = new Date(from).toISOString();
  const stop = new Date(to).toISOString();
  for (const b of mergeBusy(busyOverlapping(staffId, from, to, blocks))) {
    if (b.start > cursor) out.push({ start: cursor, end: b.start < stop ? b.start : stop });
    if (b.end > cursor) cursor = b.end;
  }
  if (cursor < stop) out.push({ start: cursor, end: stop });
  return out.filter((w) => (Date.parse(w.end) - Date.parse(w.start)) / 60_000 >= minMinutes);
}

// --- connections -----------------------------------------------------------------------

export type CalendarLinkStatus = "connected" | "needs_reauth" | "disconnected";

/** A staff member's link to their own calendar. OAuth tokens live server-side only. */
export interface CalendarLink {
  id: Id<"calendarLink">;
  staffId: Id<"staff">;
  provider: CalendarProvider;
  status: CalendarLinkStatus;
  /** Masked account, e.g. "o•••@gmail.com". */
  accountHint: string;
  connectedAt: Iso | null;
  lastSyncedAt: Iso | null;
  /** We write this coach's sessions into their calendar. */
  pushSessions: boolean;
  /** We read free/busy for availability. */
  readFreeBusy: boolean;
  /** Provider push channel (Google watch / Graph subscription) renewal due. */
  channelExpiresAt: Iso | null;
  error: string | null;
}

/** "omar.haddad@gmail.com" → "o•••@gmail.com". */
export function maskAccount(email: string): string {
  const [user = "", domain = ""] = email.split("@");
  if (!domain) return "•••";
  return `${user.charAt(0)}•••@${domain}`;
}

/** Push channels are renewed a day before they expire. */
export function channelNeedsRenewal(
  link: Pick<CalendarLink, "channelExpiresAt" | "status">,
  now: Date,
): boolean {
  if (link.status !== "connected" || !link.channelExpiresAt) return false;
  return Date.parse(link.channelExpiresAt) - now.getTime() < 86_400_000;
}
