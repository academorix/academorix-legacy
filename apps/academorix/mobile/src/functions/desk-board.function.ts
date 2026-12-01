import type { ReceptionBoard, ReceptionSession } from "@academorix/api";
import type { ArrivalState } from "@academorix/domain";

import type { QueueEntry } from "./mutation-queue.function";

/*
 * The Desk board's pure rules (spec 054 tasks 9-11, row 15.50): grid columns, the 88 pt tile,
 * the optimistic tile state from pending queue entries, and what is kept on the device for today.
 * No React or native import here, so it is unit-testable in node.
 */

/** The smallest touch target of an athlete tile (points). */
export const DESK_TILE_MIN = 88;

/** Three columns on a tablet, two on a large phone, one on a phone. */
export function deskColumns(width: number): 1 | 2 | 3 {
  if (width >= 768) return 3;
  if (width >= 430) return 2;
  return 1;
}

/** Athletes with a desk check-in waiting in the queue for this session. */
export function queuedAthletes(entries: readonly QueueEntry[], eventId: string): Set<string> {
  const out = new Set<string>();
  for (const e of entries) {
    if (e.state !== "pending" || e.payload.kind !== "desk.checkIn") continue;
    if (e.payload.eventId !== eventId) continue;
    for (const id of e.payload.athleteIds) out.add(id);
  }
  return out;
}

/** The state a tile shows: a queued check-in counts as checked in until the server says more. */
export function tileState(server: ArrivalState, queued: boolean): ArrivalState {
  return queued && (server === "expected" || server === "arrived") ? "checked_in" : server;
}

/** A tile can be checked in while the athlete is expected or has arrived, and nothing is queued. */
export const canCheckIn = (server: ArrivalState, queued: boolean): boolean =>
  !queued && (server === "expected" || server === "arrived");

/** The athletes "Check in all present" covers for one session. */
export function checkInAllTargets(
  session: ReceptionSession,
  queued: ReadonlySet<string>,
): ReceptionSession["arrivals"][number]["athleteId"][] {
  return session.arrivals
    .filter((a) => canCheckIn(a.state, queued.has(a.athleteId)))
    .map((a) => a.athleteId);
}

// ——— Today's board on the device ————————————————————————————————————————————————

export const DESK_BOARD_PREFIX = "academorix.desk-board.v1:";

export const deskBoardKey = (tenantId: string, userId: string, date: string): string =>
  `${DESK_BOARD_PREFIX}${tenantId}:${userId}:${date}`;

/**
 * What is kept: the board without signed photo URLs and without the pickup list (pickup people
 * are special-category data and never stored on the device).
 */
export function boardForDevice(board: ReceptionBoard): ReceptionBoard {
  return {
    ...board,
    sessions: board.sessions.map((s) => ({
      ...s,
      arrivals: s.arrivals.map((a) => ({ ...a, photoUrl: null, pickupList: [] })),
    })),
  };
}

/** The stored board when it is today's; anything else (older day, malformed) is dropped. */
export function parseStoredBoard(raw: string | null, date: string): ReceptionBoard | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { date?: unknown; sessions?: unknown };
    if (v.date !== date || !Array.isArray(v.sessions)) return null;
    return v as unknown as ReceptionBoard;
  } catch {
    return null;
  }
}

/**
 * The picture a desk row may show (HIGH RISK, a child's photo). The reception board's arrival row
 * carries `photoUrl` but no photo-consent flag, and a photo is shown only with consent, so the row
 * shows the photo only when the server itself says the consent stands (`photoConsent === true`
 * on the row, a field the contract owes). Until then every row gets null and the drawn character
 * shows, which is why this takes the flag as an optional field and never trusts `photoUrl` alone.
 */
export function deskRowPhoto(row: {
  photoUrl: string | null;
  photoConsent?: boolean | undefined;
}): string | null {
  return row.photoConsent === true && row.photoUrl ? row.photoUrl : null;
}
