/*
 * Waitlists — one queue per team (optionally tied to a registration window). Places free up
 * when an enrollment ends or an offer lapses; the next people in line get an offer with a
 * deadline. Capacity is the team's, further capped by the window's remaining registrations.
 */
import type { Id, Iso, IsoDate } from "../core/ids";
import type { Gender } from "../people/people";
import type { RegistrationWindow } from "../platform/tenancy";
import type { OfferId, RegistrationId, WaitlistEntryId } from "./ids";

export type WaitlistPriority = "sibling" | "returning" | "standard";

/** Lower sorts first. Siblings of enrolled athletes, then returning athletes, then everyone. */
export const WAITLIST_PRIORITY_RANK: Readonly<Record<WaitlistPriority, number>> = {
  sibling: 0,
  returning: 1,
  standard: 2,
};

export const WAITLIST_PRIORITY_LABELS: Readonly<Record<WaitlistPriority, string>> = {
  sibling: "Sibling",
  returning: "Returning",
  standard: "Standard",
};

export type WaitlistStatus = "waiting" | "offered" | "placed" | "declined" | "lapsed" | "removed";

export interface WaitlistEntry {
  id: WaitlistEntryId;
  teamId: Id<"team">;
  windowId: Id<"window"> | null;
  registrationId: RegistrationId | null;
  /** Set once the child has an athlete record (existing child, or accepted registration). */
  athleteId: Id<"athlete"> | null;
  child: { firstName: string; lastName: string; dateOfBirth: IsoDate; gender?: Gender };
  guardianUserId: Id<"user">;
  priority: WaitlistPriority;
  status: WaitlistStatus;
  joinedAt: Iso;
  /** The live offer while `offered`. */
  offerId: OfferId | null;
  note: string | null;
}

/** The queue order: priority, then who joined first (id breaks exact ties). */
export function waitlistOrder<
  E extends Pick<WaitlistEntry, "priority" | "joinedAt" | "id" | "status">,
>(entries: readonly E[]): E[] {
  return entries
    .filter((e) => e.status === "waiting")
    .sort(
      (a, b) =>
        WAITLIST_PRIORITY_RANK[a.priority] - WAITLIST_PRIORITY_RANK[b.priority] ||
        a.joinedAt.localeCompare(b.joinedAt) ||
        a.id.localeCompare(b.id),
    );
}

/** 1-based position among the waiting entries of the same queue; null once not waiting. */
export function waitlistPosition(
  entries: readonly Pick<WaitlistEntry, "priority" | "joinedAt" | "id" | "status">[],
  entryId: string,
): number | null {
  const i = waitlistOrder(entries).findIndex((e) => e.id === entryId);
  return i < 0 ? null : i + 1;
}

/** What still fits through a window: null = uncapped. Open offers already hold places. */
export function windowRemaining(
  w: Pick<RegistrationWindow, "capacity" | "registered"> | null,
): number | null {
  if (!w || w.capacity === null) return null;
  return Math.max(0, w.capacity - w.registered);
}

export interface PlaceCount {
  capacity: number;
  enrolled: number;
  /** Offers sent and not yet answered — each holds a place until it's decided or expires. */
  openOffers: number;
  /** Places left in the registration window (null = uncapped / no window). */
  windowRemaining: number | null;
}

/** Places that can be offered right now. */
export function freePlaces(p: PlaceCount): number {
  const team = p.capacity - p.enrolled - p.openOffers;
  const window =
    p.windowRemaining === null ? Number.POSITIVE_INFINITY : p.windowRemaining - p.openOffers;
  return Math.max(0, Math.min(team, window));
}

export interface AutoOfferPlan {
  entryId: WaitlistEntryId;
  expiresAt: Iso;
}

/**
 * The next people in line for the places that are free: the first `freePlaces` waiting
 * entries in queue order, each with the default acceptance deadline.
 */
export function planAutoOffers(
  entries: readonly WaitlistEntry[],
  places: PlaceCount,
  now: Date,
  ttlHours: number = DEFAULT_OFFER_TTL_HOURS,
): AutoOfferPlan[] {
  const free = freePlaces(places);
  if (free <= 0) return [];
  const expiresAt = new Date(now.getTime() + ttlHours * 3_600_000).toISOString();
  return waitlistOrder(entries)
    .slice(0, free)
    .map((e) => ({ entryId: e.id, expiresAt }));
}

/** Default time a family has to accept an offer. */
export const DEFAULT_OFFER_TTL_HOURS = 72;

/** Why this child can't join the queue, or null. */
export function checkJoinWaitlist(
  entries: readonly Pick<WaitlistEntry, "teamId" | "status" | "child" | "athleteId">[],
  input: {
    teamId: string;
    child: { firstName: string; lastName: string; dateOfBirth: IsoDate };
    athleteId: string | null;
  },
  alreadyOnTeam: boolean,
): string | null {
  if (alreadyOnTeam) return `${input.child.firstName} is already on this team`;
  const same = (e: (typeof entries)[number]) =>
    e.teamId === input.teamId &&
    (e.status === "waiting" || e.status === "offered") &&
    ((input.athleteId !== null && e.athleteId === input.athleteId) ||
      (e.child.firstName.trim().toLowerCase() === input.child.firstName.trim().toLowerCase() &&
        e.child.lastName.trim().toLowerCase() === input.child.lastName.trim().toLowerCase() &&
        e.child.dateOfBirth === input.child.dateOfBirth));
  if (entries.some(same)) return `${input.child.firstName} is already on this waitlist`;
  return null;
}
