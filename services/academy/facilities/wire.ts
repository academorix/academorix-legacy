// The wire types of the facilities service: what the console and the app send and read. Plain
// strings, numbers and nested objects only (Encore carries them as JSON). Moved out of api.ts, which
// the generator writes (service.declaration.ts); no field changed.
import type { Header } from "encore.dev/api";

export interface PeakWindowWire {
  weekdays: number[];
  from: string;
  to: string;
}
export interface PricingWire {
  currency: string;
  hourlyMinor: number;
  peakHourlyMinor: number | null;
  peak: PeakWindowWire[];
  /** A refundable deposit taken with a hire (once for a recurring hire); absent or 0 = none. */
  depositMinor?: number;
}
export interface PublicRulesWire {
  enabled: boolean;
  slotMinutes: number;
  minMinutes: number;
  maxMinutes: number;
  horizonDays: number;
  cancelHours: number;
}
export interface IntervalWire {
  open: string;
  close: string;
}
export interface QuoteWire {
  currency: string;
  lines: { band: string; minutes: number; hourlyMinor: number; amountMinor: number }[];
  minutes: number;
  totalMinor: number;
}
export interface ResourceWire {
  id: string;
  kind: string;
  name: string;
  branchScopeId: string;
  parentId: string | null;
  capacity: number | null;
  shared: boolean;
  staffId: string | null;
  sportKeys: string[];
  order: number;
}
export interface BlockWire {
  id: string;
  resourceId: string;
  kind: string;
  reason: string;
  start: string;
  end: string;
  createdByUserId: string;
  createdAt: string;
}
export interface FacilityViewWire {
  resource: ResourceWire;
  label: string;
  branchName: string;
  timeZone: string;
  depth: number;
  childIds: string[];
  profile: {
    resourceId: string;
    openingHours: IntervalWire[][] | null;
    pricing: PricingWire | null;
    publicBooking: PublicRulesWire;
    notes: string | null;
    version: number;
  };
  hours: IntervalWire[][];
  hoursFrom: string | null;
  pricing: PricingWire | null;
  pricingFrom: string | null;
  blocks: BlockWire[];
  upcomingBookings: number;
}
export interface BookingViewWire {
  id: string;
  resourceId: string;
  kind: string;
  status: string;
  title: string;
  start: string;
  end: string;
  headcount: number;
  customer: {
    kind: string;
    label?: string;
    userId?: string;
    name?: string;
    email?: string | null;
    phone?: string | null;
  };
  quote: QuoteWire | null;
  orderId: string | null;
  source: string;
  createdByUserId: string;
  createdAt: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  version: number;
  label: string;
  branchName: string;
  timeZone: string;
  orderNumber: string | null;
  canCancel: boolean;
  /** Set on an occurrence of a recurring hire. */
  seriesId: string | null;
  /** The refundable deposit this booking carries (null = none). */
  deposit: DepositWire | null;
}
export interface DepositWire {
  amountMinor: number;
  currency: string;
  /** pending | held | released | kept */
  status: string;
  settledAt: string | null;
  /** Why it was kept. */
  note: string | null;
  /** The caller may release or keep it now (`facilities.manage`, after the hire ended). */
  canSettle: boolean;
}
export interface BookingCheckWire {
  issues: { kind: string; severity: string; message: string; withId?: string }[];
  blocked: boolean;
  needsAcknowledgement: boolean;
  reason: string | null;
}
export interface CustomerInput {
  kind: string;
  label?: string;
  userId?: string;
  name?: string;
  email?: string | null;
  phone?: string | null;
}
export interface BookingDraftWire {
  resourceId: string;
  kind: string;
  title: string;
  start: string;
  end: string;
  headcount: number;
  customer: CustomerInput;
}

export interface UpdateFacilityRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  resourceId: string;
  version: number;
  name?: string;
  capacity?: number | null;
  openingHours?: IntervalWire[][] | null;
  pricing?: PricingWire | null;
  publicBooking?: PublicRulesWire;
  notes?: string | null;
}
