/*
 * What a family holds, for the Holdings list. The total "left to use" is the server's own
 * `available` (never a sum of lots here); a lot that is not valid yet is listed apart and never
 * counted. Pure: `holdings-model.test.ts`.
 */

interface Lot {
  id: string;
  source: string;
  units: number;
  available: number;
  validFrom: string;
  expiresOn: string | null;
  isExpired: boolean;
  expiringSoon: boolean;
}

export interface HeldNow {
  id: string;
  source: string;
  left: number;
  of: number;
  expiresOn: string | null;
  soon: boolean;
}

export interface WaitingLot {
  id: string;
  source: string;
  units: number;
  validFrom: string;
}

const byExpiry = (a: HeldNow, b: HeldNow) =>
  a.expiresOn === b.expiresOn
    ? a.id.localeCompare(b.id)
    : a.expiresOn === null
      ? 1
      : b.expiresOn === null
        ? -1
        : a.expiresOn.localeCompare(b.expiresOn);

/** `today` is an ISO date (YYYY-MM-DD); a lot starting after it is waiting, not held. */
export function splitLots(
  lots: readonly Lot[],
  today: string,
): { held: HeldNow[]; waiting: WaitingLot[] } {
  const held: HeldNow[] = [];
  const waiting: WaitingLot[] = [];
  for (const l of lots) {
    if (l.isExpired || l.available <= 0) continue;
    if (l.validFrom > today) {
      waiting.push({ id: l.id, source: l.source, units: l.available, validFrom: l.validFrom });
      continue;
    }
    held.push({
      id: l.id,
      source: l.source,
      left: l.available,
      of: l.units,
      expiresOn: l.expiresOn,
      soon: l.expiringSoon,
    });
  }
  held.sort(byExpiry);
  waiting.sort((a, b) => a.validFrom.localeCompare(b.validFrom) || a.id.localeCompare(b.id));
  return { held, waiting };
}

/** The next lot to lapse among the lots usable now. */
export function nextToLapse(held: readonly HeldNow[]) {
  const first = held.find((l) => l.expiresOn !== null);
  return first?.expiresOn ? { on: first.expiresOn, units: first.left, source: first.source } : null;
}
