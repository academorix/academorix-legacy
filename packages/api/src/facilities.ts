/**
 * Facilities & bookings (M11) — the API contract. Facilities are scheduling's
 * resources (venues, halls, courts, pitches, pools, lanes) plus hours, pricing,
 * public-booking rules, sub-divisions, blackouts and maintenance. Bookings are
 * internal holds and hires, checked by the same conflict engine as sessions; a
 * member's hire is billed through a commerce order.
 *
 * Permissions (`@academorix/iam`): `facilities.view` reads, `facilities.manage`
 * sets up, `facilities.book` holds / hires, `facilities.book_public` books in the
 * app (only where the academy turned public booking on).
 */
import type {
  BookingCheck,
  FacilityBlock,
  FacilityBlockKind,
  FacilityBooking,
  FacilityBookingKind,
  FacilityBookingStatus,
  FacilityPricing,
  FacilityProfile,
  FacilityQuote,
  GeoPoint,
  Id,
  Iso,
  IsoDate,
  PublicBookingRules,
  SchedulingResource,
  SubdivisionPlan,
  UtilisationRow,
  WeeklyHours,
} from "@academorix/domain";

interface Idempotent {
  idempotencyKey: string;
}

export interface FacilitySettings {
  /** Families may book lanes / courts in the app (each space still opts in). */
  publicBookingEnabled: boolean;
}

export interface FacilityView {
  resource: SchedulingResource;
  /** "Downtown Sports Park · Pitch 1". */
  label: string;
  branchName: string;
  /** The branch's zone — hours, blocks and prices are academy-local wall time there. */
  timeZone: string;
  /** Depth under the branch's venue (0 = venue). */
  depth: number;
  childIds: readonly Id<"resource">[];
  profile: FacilityProfile;
  /** Effective (inherited when the profile's own is null). */
  hours: WeeklyHours;
  hoursFrom: Id<"resource"> | null;
  pricing: FacilityPricing | null;
  pricingFrom: Id<"resource"> | null;
  /** Blocks from now on that touch this space (own, a parent's or a child's). */
  blocks: readonly FacilityBlock[];
  /** Live bookings from now on, on this space only. */
  upcomingBookings: number;
}

export interface FacilitiesList {
  facilities: readonly FacilityView[];
  settings: FacilitySettings;
  branches: readonly {
    scopeId: Id<"scope">;
    name: string;
    currency: string;
    timeZone: string;
    location: GeoPoint | null;
  }[];
  can: { manage: boolean; book: boolean };
}

export type BookingCustomerInput =
  | { kind: "internal"; label?: string }
  | { kind: "member"; userId: Id<"user"> }
  | { kind: "external"; name: string; email?: string | null; phone?: string | null };

export interface FacilityBookingDraft {
  resourceId: Id<"resource">;
  kind: FacilityBookingKind;
  title: string;
  start: Iso;
  end: Iso;
  headcount: number;
  customer: BookingCustomerInput;
}

export interface FacilityBookingPreview {
  check: BookingCheck;
  /** Hires only (null for holds and unpriced spaces). */
  quote: FacilityQuote | null;
  label: string;
}

export interface FacilityBookingView extends FacilityBooking {
  label: string;
  branchName: string;
  timeZone: string;
  orderNumber: string | null;
  /** The caller may cancel it now. */
  canCancel: boolean;
}

export interface FacilityBookingQuery {
  from: Iso;
  to: Iso;
  resourceId?: Id<"resource">;
  branchScopeId?: Id<"scope">;
  status?: FacilityBookingStatus;
  kind?: FacilityBookingKind;
}

/** One thing occupying a space on the day board. */
export interface OccupancyItem {
  id: string;
  kind: "session" | "hold" | "hire" | "blackout" | "maintenance";
  title: string;
  start: Iso;
  end: Iso;
  /** The space it was placed on (a parent booking shows on its children too). */
  resourceId: Id<"resource">;
  status?: FacilityBookingStatus;
}

export interface FacilityDay {
  date: IsoDate;
  timeZone: string;
  rows: readonly {
    facility: Pick<FacilityView, "label" | "depth"> & { resourceId: Id<"resource">; kind: string };
    /** Open spans that day (after hours; blocks are items). */
    open: readonly { start: Iso; end: Iso }[];
    items: readonly OccupancyItem[];
  }[];
}

export interface UtilisationReport {
  from: IsoDate;
  to: IsoDate;
  rows: readonly (UtilisationRow & { branchName: string })[];
  totals: {
    availableMinutes: number;
    usedMinutes: number;
    utilisation: number;
    hireRevenueMinor: number;
    hireCount: number;
  };
  /** Revenue totals per currency (branches bill in their own). */
  revenue: readonly { currency: string; amountMinor: number }[];
}

export interface FacilityBlockResult {
  block: FacilityBlock | null;
  /** Live bookings the block overlaps (cancelled when `cancelClashingBookings`). */
  clashingBookings: readonly FacilityBookingView[];
  /** Sessions the block overlaps — scheduling moves them; this only reports. */
  clashingSessions: readonly { id: Id<"event">; title: string; start: Iso; end: Iso }[];
}

// --- the app ------------------------------------------------------------------------------

export interface PublicFacilityView {
  resourceId: Id<"resource">;
  label: string;
  name: string;
  kind: SchedulingResource["kind"];
  branchName: string;
  timeZone: string;
  pricing: FacilityPricing;
  rules: PublicBookingRules;
}

export interface FacilitySlot {
  start: Iso;
  end: Iso;
  quote: FacilityQuote;
}

export interface FacilitiesApi {
  // console
  facilities(query?: { branchScopeId?: Id<"scope"> }): Promise<FacilitiesList>;
  updateFacility(
    input: Idempotent & {
      resourceId: Id<"resource">;
      version: number;
      name?: string;
      capacity?: number | null;
      openingHours?: WeeklyHours | null;
      pricing?: FacilityPricing | null;
      publicBooking?: PublicBookingRules;
      notes?: string | null;
    },
  ): Promise<FacilityView>;
  subdivideFacility(
    input: Idempotent & { resourceId: Id<"resource">; plan: SubdivisionPlan },
  ): Promise<readonly FacilityView[]>;
  /** `dryRun` reports clashes without writing; clashing live bookings refuse unless cancelled. */
  addFacilityBlock(
    input: Idempotent & {
      resourceId: Id<"resource">;
      kind: FacilityBlockKind;
      reason: string;
      start: Iso;
      end: Iso;
      dryRun?: boolean;
      cancelClashingBookings?: boolean;
    },
  ): Promise<FacilityBlockResult>;
  removeFacilityBlock(
    input: Idempotent & { blockId: Id<"facilityBlock"> },
  ): Promise<{ removed: Id<"facilityBlock"> }>;
  setFacilitySettings(input: Idempotent & FacilitySettings): Promise<FacilitySettings>;

  facilityBookings(query: FacilityBookingQuery): Promise<readonly FacilityBookingView[]>;
  previewFacilityBooking(draft: FacilityBookingDraft): Promise<FacilityBookingPreview>;
  createFacilityBooking(
    input: Idempotent & FacilityBookingDraft & { acknowledgeWarnings: boolean },
  ): Promise<FacilityBookingView>;
  cancelFacilityBooking(
    input: Idempotent & { bookingId: Id<"facilityBooking">; reason: string },
  ): Promise<FacilityBookingView>;
  facilityDay(query: { date: IsoDate; branchScopeId?: Id<"scope"> }): Promise<FacilityDay>;
  facilityUtilisation(query: {
    from: IsoDate;
    to: IsoDate;
    branchScopeId?: Id<"scope">;
  }): Promise<UtilisationReport>;

  // app (families, adult athletes)
  bookableFacilities(): Promise<{ enabled: boolean; facilities: readonly PublicFacilityView[] }>;
  facilityAvailability(query: {
    resourceId: Id<"resource">;
    date: IsoDate;
    minutes: number;
  }): Promise<readonly FacilitySlot[]>;
  /** A member hire: priced, billed through an order (pay it from Orders). */
  bookFacility(
    input: Idempotent & {
      resourceId: Id<"resource">;
      start: Iso;
      end: Iso;
      headcount: number;
      title?: string;
    },
  ): Promise<FacilityBookingView>;
  myFacilityBookings(): Promise<readonly FacilityBookingView[]>;
  cancelMyFacilityBooking(
    input: Idempotent & { bookingId: Id<"facilityBooking"> },
  ): Promise<FacilityBookingView>;
}
