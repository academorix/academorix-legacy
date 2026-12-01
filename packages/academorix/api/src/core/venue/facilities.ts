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
  DepositDecision,
  DepositStatus,
  FacilityBlock,
  FacilityBlockKind,
  FacilityBooking,
  FacilityBookingKind,
  FacilityBookingStatus,
  FacilityPricing,
  FacilityProfile,
  FacilityQuote,
  GeoPoint,
  HireSeriesRule,
  Id,
  Iso,
  IsoDate,
  PublicBookingRules,
  SchedulingResource,
  SubdivisionPlan,
  UtilisationRow,
  WeeklyHours,
} from "@academorix/domain";

import type { VenueLiveStatus, VenueModel } from "@academorix/venue";

import type { Idempotent } from "../idempotency";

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
  /** The refundable deposit this hire would carry, integer minor units (0 = none). */
  depositMinor: number;
}

/** A hire's refundable deposit as the caller sees it (row 2.34). */
export interface FacilityDeposit {
  amountMinor: number;
  currency: string;
  status: Exclude<DepositStatus, "none">;
  settledAt: Iso | null;
  /** Why it was kept (the hirer sees it). */
  note: string | null;
  /** The caller may release or keep it now (`facilities.manage`, after the hire ended). */
  canSettle: boolean;
}

export interface FacilityBookingView extends FacilityBooking {
  label: string;
  branchName: string;
  timeZone: string;
  orderNumber: string | null;
  /** The caller may cancel it now. */
  canCancel: boolean;
  /** Set on an occurrence of a recurring hire. */
  seriesId: Id<"hireSeries"> | null;
  /** The refundable deposit this booking carries (null = none). */
  deposit: FacilityDeposit | null;
}

// --- recurring hires (row 2.34) -------------------------------------------------------------------

export interface HireSeriesDraft {
  resourceId: Id<"resource">;
  title: string;
  headcount: number;
  /** A member (billed per occurrence) or an external hirer. */
  customer: Extract<BookingCustomerInput, { kind: "member" | "external" }>;
  rule: HireSeriesRule;
}

export interface HireSeriesOccurrencePreview {
  date: IsoDate;
  start: Iso;
  end: Iso;
  /** False when a session, block, booking or closed hours stops it. */
  bookable: boolean;
  needsAcknowledgement: boolean;
  reason: string | null;
  /** VAT excluded, integer minor units; null = the space has no price. */
  quoteMinor: number | null;
}

export interface HireSeriesPreview {
  label: string;
  timeZone: string;
  currency: string;
  occurrences: readonly HireSeriesOccurrencePreview[];
  bookable: number;
  clashes: number;
  totalMinor: number;
  /** Taken once with the first occurrence (0 = none). */
  depositMinor: number;
}

export interface HireSeriesView {
  id: Id<"hireSeries">;
  resourceId: Id<"resource">;
  label: string;
  branchName: string;
  timeZone: string;
  title: string;
  status: "active" | "cancelled";
  rule: HireSeriesRule;
  headcount: number;
  customer: {
    kind: "member" | "external";
    userId: Id<"user"> | null;
    name: string;
    email: string | null;
    phone: string | null;
    /** True once the retention job cleared an outside hirer's contact (ACA-749): show "hirer removed", never `name`. */
    removed: boolean;
  };
  depositMinor: number;
  currency: string;
  /** Dates left out when the series was made (they clashed). */
  skippedDates: readonly IsoDate[];
  createdAt: Iso;
  cancelledAt: Iso | null;
  cancelReason: string | null;
  version: number;
  occurrences: readonly FacilityBookingView[];
  /** Live occurrences that haven't started yet. */
  upcoming: number;
  totalMinor: number;
  /** The caller may skip an occurrence or cancel the series. */
  canManage: boolean;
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

// --- Venue in 3D: a venue's shape (ADR 0058) ---------------------------------------------------

/** not_set_up: no shape yet; draft: drawn, never published; published: live. */
export type VenueStatus = "not_set_up" | "draft" | "published";

export interface VenueSummary {
  venueId: Id<"resource">;
  name: string;
  status: VenueStatus;
  publishedVersion: number | null;
  draftVersion: number;
  /** Schedule spaces under the venue, and how many have a shape. */
  spaces: number;
  placed: number;
  /** The server's answer: may this person draw and publish it. */
  canManage: boolean;
  updatedAt: Iso | null;
}

export interface VenueScheduleSpace {
  id: Id<"resource">;
  name: string;
  kind: string;
  parentId: Id<"resource"> | null;
}

export interface VenueShape {
  venueId: Id<"resource">;
  name: string;
  status: VenueStatus;
  /** The published model, or the draft when it was asked for; null = not set up. Places only. */
  model: VenueModel | null;
  source: "published" | "draft" | null;
  publishedVersion: number | null;
  draftVersion: number;
  scheduleSpaces: VenueScheduleSpace[];
  /** Schedule spaces with no shape yet ("not placed yet"). */
  unplaced: Id<"resource">[];
  /** The model's failing checks; publishing waits until there are none. */
  failing: string[];
  canManage: boolean;
  updatedAt: Iso | null;
}

export interface VenueVersionRow {
  version: number;
  publishedAt: Iso;
  publishedByUserId: Id<"user">;
  note: string | null;
  restoredFrom: number | null;
  spaces: number;
  live: boolean;
}

/** A space of the published plan a manager can show in the virtual tour (its model id, never a schedule id). */
export interface VenueTourSpace {
  id: string;
  name: string;
  kind: string;
}

/**
 * The virtual tour of a venue on the academy's website (LV9, ACA-1496; flag `facilities.venueTour`): which spaces of
 * the published plan the website shows and whether the map pin is shown. Places only, never a person.
 */
export interface VenueTourShape {
  venueId: Id<"resource">;
  name: string;
  /** Shown on the academy's website. */
  published: boolean;
  /** The plan's space ids chosen, each once. */
  spaceIds: string[];
  showLocation: boolean;
  /** 0 while the venue has no tour yet. */
  version: number;
  /** A tour is built from the published plan: false while the venue has none. */
  venuePublished: boolean;
  /** The published plan's spaces to choose from. */
  spaces: VenueTourSpace[];
  /** Chosen ids a later plan removed: they drop out of the tour. */
  missing: string[];
  /** What the website shows (no schedule link, gate note, fixture name or, unless chosen, pin); null = nothing. */
  preview: VenueModel | null;
  canManage: boolean;
  updatedAt: Iso | null;
}

/**
 * A camera planned on a venue's published plan (LV13, ACA-1499; flag `facilities.cameraPlan`): where it would stand,
 * how it would look and the space it is meant for. Planning only: nothing records or connects, no person.
 */
export interface PlannedCameraShape {
  id: Id<"plannedCamera">;
  /** The academy's own name for it ("Pitch 1 north"). */
  name: string;
  /** The plan space it is meant for (a model space id, not a schedule id). */
  spaceId: string;
  /** That space's name in the published plan; null when a later plan removed it. */
  spaceName: string | null;
  /** Plan metres from the plan's left edge. */
  x: number;
  /** Plan metres from the plan's top edge. */
  y: number;
  heightM: number;
  /** Down from level, degrees. */
  tiltDeg: number;
  /** Clockwise from the plan's up, degrees. */
  headingDeg: number;
  /** The compass bearing it looks at (the plan's north applied); null without a published plan. */
  bearingDeg: number | null;
  /** N | NE | E | SE | S | SW | W | NW; null without a published plan. */
  compass: string | null;
  /** The lens's horizontal angle of view, degrees. */
  lensDeg: number;
  /** recorder | own_stream | phone: how its picture would travel once the camera is real. */
  feed: string;
  /** What it would be mounted on, or null. */
  mountedOn: string | null;
  /** Ground along its centre line, metres. */
  nearM: number;
  farM: number;
  /** Percent of its space this camera alone would see; null when the published plan no longer has the space. */
  coverage: number | null;
  /** Its spot is off the latest plan's drawing. */
  outsidePlot: boolean;
  version: number;
  updatedAt: Iso;
}

/** A space of the published plan with the planned cameras meant for it and their joint coverage. */
export interface CameraPlanSpace {
  id: string;
  name: string;
  kind: string;
  cameraIds: Id<"plannedCamera">[];
  /** Percent in view of at least one of them; null with none. */
  coverage: number | null;
}

/** The camera plan of a venue (LV13): the published plan's spaces, the planned cameras and what they would see. */
export interface VenueCameraPlanShape {
  venueId: Id<"resource">;
  name: string;
  /** Cameras are planned on the published plan: false while the venue has none. */
  venuePublished: boolean;
  /** The published plan's drawing (metres) and the compass bearing of its up; null while it has none. */
  plot: { width: number; depth: number; bearingDeg: number } | null;
  spaces: CameraPlanSpace[];
  cameras: PlannedCameraShape[];
  /** The most cameras one venue may plan. */
  limit: number;
  canManage: boolean;
}

/** What a person enters for a planned camera. */
export interface PlannedCameraInput {
  /** 1 to 60 characters; no email address or phone number. */
  name: string;
  /** A space id of the venue's published plan. */
  spaceId: string;
  /** Plan metres, on the plan's drawing. */
  x: number;
  y: number;
  /** 0.5 to 40 m. */
  heightM: number;
  /** 0 to 90 degrees down from level. */
  tiltDeg: number;
  /** 0 to below 360 degrees clockwise from the plan's up. */
  headingDeg: number;
  /** 20 to 170 degrees. */
  lensDeg: number;
  /** recorder | own_stream | phone */
  feed: string;
  /** At most 160 characters; empty or left out = none. */
  mountedOn?: string | null;
}

/** One drawn space's live state: counts and the name of what is on, never a person. */
export interface VenueLiveSpaceState {
  status: VenueLiveStatus;
  /** The session title, or "Hired" (a hire never names the hirer). */
  line?: string;
  /** Arrived of expected; null when the space is not counted. */
  count: { in: number; expected: number } | null;
  /** When the thing on now (or next) starts and ends; null when the space is free. */
  startsAt: Iso | null;
  endsAt: Iso | null;
  /** What is coming on this space after the moment, soonest first. */
  upcoming: {
    kind: "session" | "hire" | "hold" | "closed";
    line: string | null;
    startsAt: Iso;
    endsAt: Iso;
  }[];
}

/** What is on at a moment across a venue's drawn spaces (the live Venue page, L1 to L3). */
export interface VenueLiveShape {
  venueId: Id<"resource">;
  at: Iso;
  /** By the model's space id; a space not listed is free. */
  spaces: Record<string, VenueLiveSpaceState>;
  /** Model space ids whose floodlights are on. */
  lightsOn: string[];
  totals: { sessions: number; hires: number; clashes: number; expected: number; in: number };
  /** False until attendance check-ins are readable: "in" is then 0 and the page shows expected only. */
  checkInsCounted: boolean;
  timeZone: string;
  /** When the server computed it ("Updated 17:02"). */
  updatedAt: Iso;
}

/** One size or position the description did not state: the editor marks it "Check this" (E5). */
export interface VenueDraftGuess {
  /** A space id of the draft, or "plot" (the plot's size). */
  spaceId: string;
  /** width | depth | size | position | level | count | kind */
  field: string;
  reason: string;
}

export interface VenueDraftCheck {
  topic: string;
  level: "pass" | "warn" | "fail" | "info";
  spaceId: string | null;
  message: string;
}

/** The Assistant's draft of a venue from a description. Never saved by the call: the editor applies it when the person says so. */
export interface VenueDraft {
  model: VenueModel;
  guessed: VenueDraftGuess[];
  checks: VenueDraftCheck[];
  /** The first answer needed the one repair round. */
  repaired: boolean;
  aiGenerated: boolean;
}

export interface FacilitiesApi {
  // venue shape (Venue in 3D)
  venues(): Promise<{ venues: VenueSummary[] }>;
  venueModel(query: { venueId: Id<"resource">; draft?: boolean }): Promise<VenueShape>;
  venueVersions(query: { venueId: Id<"resource"> }): Promise<{ items: VenueVersionRow[] }>;
  saveVenueDraft(
    input: Idempotent & { venueId: Id<"resource">; draftVersion: number; model: VenueModel },
  ): Promise<VenueShape>;
  publishVenue(
    input: Idempotent & { venueId: Id<"resource">; draftVersion: number; note?: string },
  ): Promise<VenueShape>;
  restoreVenueVersion(
    input: Idempotent & { venueId: Id<"resource">; version: number; draftVersion?: number },
  ): Promise<VenueShape>;
  /**
   * The Assistant drafts a venue from a description (E5; `facilities.manage` at the venue; needs the academy's AI on).
   * Nothing is saved: the editor shows the draft and applies it to its in-memory model on "Use this draft".
   */
  draftVenueFromText(
    input: Idempotent & {
      venueId: Id<"resource">;
      /** 1 to 2000 characters. */
      text: string;
      plotHint?: { width: number; depth: number };
    },
  ): Promise<VenueDraft>;
  /**
   * The virtual tour of a venue on the academy's website (LV9): the choice, the spaces of the published plan and what
   * the website shows. `facilities.manage` at the venue; with the flag `facilities.venueTour` off it answers not_found.
   */
  venueTour(query: { venueId: Id<"resource"> }): Promise<VenueTourShape>;
  /** Set the tour (`facilities.manage` at the venue; `version` 0 for a venue with no tour yet; a stale one is aborted). */
  setVenueTour(
    input: Idempotent & {
      venueId: Id<"resource">;
      version: number;
      published: boolean;
      spaceIds: string[];
      showLocation: boolean;
    },
  ): Promise<VenueTourShape>;
  /**
   * The camera plan of a venue (LV13): the published plan's spaces, the planned cameras and how much of each space they
   * would see. `facilities.view` at the venue; with the flag `facilities.cameraPlan` off it answers not_found.
   */
  venueCameraPlan(query: { venueId: Id<"resource"> }): Promise<VenueCameraPlanShape>;
  /** Plan a camera on the published plan (`facilities.manage` at the venue; at most `limit` per venue, names unique). */
  addPlannedCamera(
    input: Idempotent & PlannedCameraInput & { venueId: Id<"resource"> },
  ): Promise<PlannedCameraShape>;
  /** Move, turn or change a planned camera (`facilities.manage`; a stale `version` is aborted). */
  updatePlannedCamera(
    input: Idempotent &
      PlannedCameraInput & {
        venueId: Id<"resource">;
        cameraId: Id<"plannedCamera">;
        version: number;
      },
  ): Promise<PlannedCameraShape>;
  /** Take a planned camera off the plan (`facilities.manage`; a stale `version` is aborted). */
  removePlannedCamera(
    input: Idempotent & {
      venueId: Id<"resource">;
      cameraId: Id<"plannedCamera">;
      version: number;
    },
  ): Promise<{ removed: true }>;
  /** What is on across the venue at `at` (an ISO moment; omit for now). `facilities.view` at the venue. */
  venueLive(query: { venueId: Id<"resource">; at?: Iso }): Promise<VenueLiveShape>;
  /**
   * The satellite base map for the venue maps (owner item E2): the style address to load, key included, only on an Academorix host
   * or localhost and only for a person who can see facilities; `available: false` otherwise (the map keeps its own style).
   */
  venueImagery(): Promise<{
    available: boolean;
    provider: "esri";
    styleUrl?: string;
    attribution?: string;
  }>;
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

  // recurring hires and deposits (row 2.34)
  facilityHireSeries(query?: {
    status?: "active" | "cancelled";
  }): Promise<readonly HireSeriesView[]>;
  previewFacilityHireSeries(draft: HireSeriesDraft): Promise<HireSeriesPreview>;
  /** One booking per date; `skipClashes` leaves out the dates that clash instead of refusing. */
  createFacilityHireSeries(
    input: Idempotent & HireSeriesDraft & { skipClashes: boolean; acknowledgeWarnings: boolean },
  ): Promise<HireSeriesView>;
  /** Cancel one date of the series (the hirer sees the reason). */
  skipFacilityHireOccurrence(
    input: Idempotent & {
      seriesId: Id<"hireSeries">;
      bookingId: Id<"facilityBooking">;
      reason: string;
    },
  ): Promise<HireSeriesView>;
  /** Cancel every date still to come; paid dates stay (refund them from the order). */
  cancelFacilityHireSeries(
    input: Idempotent & { seriesId: Id<"hireSeries">; reason: string },
  ): Promise<{ series: HireSeriesView; cancelled: number; leftPaid: number }>;
  /** Release (wallet refund of the deposit line) or keep a held deposit after the hire. */
  settleFacilityDeposit(
    input: Idempotent & {
      bookingId: Id<"facilityBooking">;
      decision: DepositDecision;
      reason: string;
    },
  ): Promise<FacilityBookingView>;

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
