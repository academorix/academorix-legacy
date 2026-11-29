/**
 * Utilisation: of the time a space was open (minus blackouts and maintenance), how
 * much was used — by sessions, internal holds and hires — and what hires earned.
 *
 * A space counts as used while it, a parent or any sub-division is in use (half of
 * Pitch 1 booked means Pitch 1 can't be sold whole). Overlaps are unioned, so two
 * swim squads sharing a pool never count the same hour twice.
 */
import type { Id, IsoDate } from "../core/ids";
import type { ScheduleSlot } from "../scheduling/conflicts";
import {
  describeResource,
  resourcesOverlap,
  type SchedulingResource,
} from "../scheduling/resources";
import { isLiveBooking, type FacilityBooking } from "./bookings";
import {
  effectiveHours,
  effectivePricing,
  isFacility,
  type FacilityBlock,
  type FacilityProfile,
} from "./facilities";
import {
  addDays,
  datesBetween,
  intersectSpans,
  mergeSpans,
  openSpans,
  spanMinutes,
  spanOf,
  subtractSpans,
  weekdayOf,
  type Span,
} from "./hours";
import { zonedWallToUtc } from "../scheduling/timezone";

export interface UtilisationRow {
  resourceId: Id<"resource">;
  name: string;
  kind: SchedulingResource["kind"];
  branchScopeId: Id<"scope">;
  parentId: Id<"resource"> | null;
  /** Open time in the range, after blocks. */
  availableMinutes: number;
  blockedMinutes: number;
  sessionMinutes: number;
  holdMinutes: number;
  hireMinutes: number;
  /** Union of all use (a minute used twice counts once). */
  usedMinutes: number;
  /** usedMinutes / availableMinutes, 0–1 (0 when never open). */
  utilisation: number;
  /** The same, inside the space's peak windows only (null without peak pricing). */
  peakUtilisation: number | null;
  /** Live hires that start in the range, by currency. */
  hireRevenueMinor: number;
  currency: string | null;
  hireCount: number;
}

export interface UtilisationInput {
  resources: readonly SchedulingResource[];
  profiles: readonly FacilityProfile[];
  blocks: readonly FacilityBlock[];
  bookings: readonly FacilityBooking[];
  sessions: readonly ScheduleSlot[];
  from: IsoDate;
  to: IsoDate;
  timeZone: string;
}

/** Peak spans of a space's pricing over [from, to], as instants. */
function peakSpans(input: UtilisationInput, resourceId: Id<"resource">): Span[] | null {
  const pricing = effectivePricing(resourceId, input.resources, input.profiles).pricing;
  if (!pricing || pricing.peakHourlyMinor === null || !pricing.peak.length) return null;
  const spans: Span[] = [];
  for (const date of datesBetween(input.from, input.to)) {
    const wd = weekdayOf(date);
    for (const w of pricing.peak) {
      if (!w.weekdays.includes(wd)) continue;
      const start = zonedWallToUtc(`${date}T${w.from}`, input.timeZone).getTime();
      const end =
        w.to === "24:00"
          ? zonedWallToUtc(`${addDays(date, 1)}T00:00`, input.timeZone).getTime()
          : zonedWallToUtc(`${date}T${w.to}`, input.timeZone).getTime();
      spans.push([start, end]);
    }
  }
  return mergeSpans(spans);
}

export function utilisationReport(input: UtilisationInput): UtilisationRow[] {
  const { resources, timeZone } = input;
  const rangeStart = zonedWallToUtc(`${input.from}T00:00`, timeZone).getTime();
  const rangeEnd = zonedWallToUtc(`${addDays(input.to, 1)}T00:00`, timeZone).getTime();
  const range: Span[] = [[rangeStart, rangeEnd]];
  const touches = (rid: Id<"resource">, ids: readonly Id<"resource">[]) =>
    ids.some((x) => resourcesOverlap(x, rid, resources));

  return resources.filter(isFacility).map((r): UtilisationRow => {
    const hours = effectiveHours(r.id, resources, input.profiles).hours;
    const open = intersectSpans(openSpans(hours, input.from, input.to, timeZone), range);
    const blocked = intersectSpans(
      input.blocks.filter((b) => touches(r.id, [b.resourceId])).map((b) => spanOf(b.start, b.end)),
      open,
    );
    const available = subtractSpans(open, blocked);
    const use = (slots: readonly { start: string; end: string }[]) =>
      intersectSpans(
        slots.map((s) => spanOf(s.start, s.end)),
        available,
      );

    const sessions = use(
      input.sessions.filter(
        (s) => s.status !== "cancelled" && s.status !== "skipped" && touches(r.id, s.resourceIds),
      ),
    );
    const mine = input.bookings.filter((b) => isLiveBooking(b) && touches(r.id, [b.resourceId]));
    const holds = use(mine.filter((b) => b.kind === "hold"));
    const hires = use(mine.filter((b) => b.kind === "hire"));
    const used = mergeSpans([...sessions, ...holds, ...hires]);
    const availableMinutes = spanMinutes(available);
    const usedMinutes = spanMinutes(used);

    const peak = peakSpans(input, r.id);
    const peakAvail = peak ? intersectSpans(available, peak) : null;
    const peakUsed = peak ? intersectSpans(used, peak) : null;

    // Revenue: this space's own hires that start in the range (not its parent's / children's).
    const ownHires = input.bookings.filter(
      (b) =>
        b.resourceId === r.id &&
        b.kind === "hire" &&
        isLiveBooking(b) &&
        Date.parse(b.start) >= rangeStart &&
        Date.parse(b.start) < rangeEnd,
    );
    const currency =
      ownHires.find((b) => b.quote)?.quote?.currency ??
      effectivePricing(r.id, resources, input.profiles).pricing?.currency ??
      null;

    return {
      resourceId: r.id,
      name: describeResource(r, resources),
      kind: r.kind,
      branchScopeId: r.branchScopeId,
      parentId: r.parentId,
      availableMinutes,
      blockedMinutes: spanMinutes(blocked),
      sessionMinutes: spanMinutes(sessions),
      holdMinutes: spanMinutes(holds),
      hireMinutes: spanMinutes(hires),
      usedMinutes,
      utilisation: availableMinutes ? usedMinutes / availableMinutes : 0,
      peakUtilisation:
        peakAvail && spanMinutes(peakAvail)
          ? spanMinutes(peakUsed ?? []) / spanMinutes(peakAvail)
          : null,
      hireRevenueMinor: ownHires.reduce((n, b) => n + (b.quote?.totalMinor ?? 0), 0),
      currency,
      hireCount: ownHires.length,
    };
  });
}

/** Totals across rows (minutes-weighted utilisation). */
export function utilisationTotals(rows: readonly UtilisationRow[]): {
  availableMinutes: number;
  usedMinutes: number;
  utilisation: number;
  hireRevenueMinor: number;
  hireCount: number;
} {
  const availableMinutes = rows.reduce((n, r) => n + r.availableMinutes, 0);
  const usedMinutes = rows.reduce((n, r) => n + r.usedMinutes, 0);
  return {
    availableMinutes,
    usedMinutes,
    utilisation: availableMinutes ? usedMinutes / availableMinutes : 0,
    hireRevenueMinor: rows.reduce((n, r) => n + r.hireRevenueMinor, 0),
    hireCount: rows.reduce((n, r) => n + r.hireCount, 0),
  };
}
