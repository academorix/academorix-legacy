import type { Id, IsoDate } from "@academorix/domain";
import { keepPreviousData, useQuery } from "@tanstack/react-query";

import type {
  FacilityBookingDraft,
  FacilityBookingQuery,
  HireSeriesDraft,
} from "../venue/facilities";
import { endpointKeys } from "../generated/query-keys";
import {
  useFacilitiesFor,
  useFacilityAvailabilityFor,
  useFacilityDayFor,
  useFacilityHireSeriesFor,
  useVenueModelFor,
  useVenueVersionsFor,
} from "../generated/hooks/facilities";
import { useApi } from "./api-context";
import { useIdempotentWrite } from "./idempotent-write";

/*
 * Facilities & bookings (M11). Every key sits under "facilities"; a booking write also
 * refreshes "schedule" (the agenda sees bookings as conflicts) and commerce ("admin",
 * "commerce", "orders") because a member hire creates an order.
 *
 * Generated (ACA-183): eleven reads and sixteen writes come from `generated/hooks/facilities.ts`
 * (`pnpm gen:hooks`; resource "facilities" in services/endpoints.json, the "facilities" domain of
 * hooks.config.json). Each read is keyed ["facilities", <name>, params]; a write refreshes
 * "facilities", and still the schedule, admin, commerce, orders and audit roots it refreshed
 * before. This file keeps the names and arguments screens import (a day, a branch id, a venue id
 * and a `draft` flag stay separate arguments behind a one-line wrapper).
 *
 * Stays here, with its reason:
 *   - `useFacilityBookingPreview`, `useFacilityHireSeriesPreview`: POST reads (a draft is the body),
 *     which the registry counts as writes.
 *   - `useVenueImagery`: never kept once unused (`gcTime: 0`, the address holds a key), which is
 *     not special-category data.
 *   - `useVenueLive`: polls every 5 s while the tab shows, keeps the last state and runs offline
 *     (`networkMode: "always"`), options a generated read does not take.
 */

export {
  useAddFacilityBlockMutation as useAddFacilityBlock,
  useBookFacilityMutation as useBookFacility,
  useBookableFacilities,
  useCancelFacilityBookingMutation as useCancelFacilityBooking,
  useCancelFacilityHireSeriesMutation as useCancelFacilityHireSeries,
  useCancelMyFacilityBookingMutation as useCancelMyFacilityBooking,
  useCreateFacilityBookingMutation as useCreateFacilityBooking,
  useCreateFacilityHireSeriesMutation as useCreateFacilityHireSeries,
  useFacilityBookings,
  useFacilityUtilisation,
  useMyFacilityBookings,
  usePublishVenueMutation as usePublishVenue,
  useRemoveFacilityBlockMutation as useRemoveFacilityBlock,
  useRestoreVenueVersionMutation as useRestoreVenueVersion,
  useSaveVenueDraftMutation as useSaveVenueDraft,
  useSetFacilitySettingsMutation as useSetFacilitySettings,
  useSettleFacilityDepositMutation as useSettleFacilityDeposit,
  useSkipFacilityHireOccurrenceMutation as useSkipFacilityHireOccurrence,
  useSubdivideFacilityMutation as useSubdivideFacility,
  useUpdateFacilityMutation as useUpdateFacility,
  useVenues,
} from "../generated/hooks/facilities";

// --- console ----------------------------------------------------------------------------------
export const useFacilities = (branchScopeId?: Id<"scope">) =>
  useFacilitiesFor(branchScopeId ? { branchScopeId } : {});
export const useFacilityDay = (date: IsoDate, branchScopeId?: Id<"scope">) =>
  useFacilityDayFor(branchScopeId ? { date, branchScopeId } : { date });

// --- app --------------------------------------------------------------------------------------
export const useFacilityAvailability = (
  resourceId: Id<"resource"> | null,
  date: IsoDate,
  minutes: number,
) => useFacilityAvailabilityFor(resourceId ? { resourceId, date, minutes } : null);

// --- recurring hires and deposits (row 2.34) ------------------------------------------------------
export const useFacilityHireSeries = (status?: "active" | "cancelled") =>
  useFacilityHireSeriesFor(status ? { status } : {});

// --- Venue in 3D: a venue's shape (ADR 0058) ----------------------------------------------------

/** One venue's shape: the live (published) model, or the draft for a manager who asks for it. */
export const useVenueModel = (venueId: Id<"resource"> | null, opts: { draft?: boolean } = {}) =>
  useVenueModelFor(venueId ? { venueId, draft: Boolean(opts.draft) } : null);
export const useVenueVersions = (venueId: Id<"resource"> | null) =>
  useVenueVersionsFor(venueId ? { venueId } : null);

export const facilityKeys = {
  list: (branchScopeId?: string) =>
    endpointKeys.facilities.facilitiesFor(branchScopeId ? { branchScopeId } : {}),
  bookings: (q: FacilityBookingQuery) => endpointKeys.facilities.facilityBookings(q),
  preview: (d: FacilityBookingDraft | null) => ["facilities", "preview", d] as const,
  day: (date: string, branchScopeId?: string) =>
    endpointKeys.facilities.facilityDayFor(branchScopeId ? { date, branchScopeId } : { date }),
  utilisation: (q: { from: string; to: string; branchScopeId?: string }) =>
    endpointKeys.facilities.facilityUtilisation(q),
  bookable: endpointKeys.facilities.bookableFacilities(),
  availability: (resourceId: string, date: string, minutes: number) =>
    endpointKeys.facilities.facilityAvailabilityFor({ resourceId, date, minutes }),
  mine: endpointKeys.facilities.myFacilityBookings(),
  series: (status?: string) =>
    endpointKeys.facilities.facilityHireSeriesFor(status ? { status } : {}),
  seriesPreview: (d: HireSeriesDraft | null) => ["facilities", "seriesPreview", d] as const,
  venues: endpointKeys.facilities.venues(),
  venueModel: (venueId: string, draft: boolean) =>
    endpointKeys.facilities.venueModelFor({ venueId, draft }),
  venueVersions: (venueId: string) => endpointKeys.facilities.venueVersionsFor({ venueId }),
  venueTour: (venueId: string) => ["facilities", "venues", venueId, "tour"] as const,
  venueLive: (venueId: string, at: string) =>
    ["facilities", "venues", venueId, "live", at] as const,
  imagery: ["facilities", "map", "imagery"] as const,
};

/** Live check while a booking drawer is open (no write). */
export const useFacilityBookingPreview = (draft: FacilityBookingDraft | null) => {
  const api = useApi();
  return useQuery({
    queryKey: facilityKeys.preview(draft),
    queryFn: () => api.previewFacilityBooking(draft!),
    enabled: !!draft,
    placeholderData: keepPreviousData,
  });
};
/** Live check of every date while the recurring-hire drawer is open (no write). */
export const useFacilityHireSeriesPreview = (draft: HireSeriesDraft | null) => {
  const api = useApi();
  return useQuery({
    queryKey: facilityKeys.seriesPreview(draft),
    queryFn: () => api.previewFacilityHireSeries(draft!),
    enabled: !!draft,
    placeholderData: keepPreviousData,
  });
};
/** The satellite base map (E2): the style to load, or `available: false`. Never kept (`gcTime: 0`): the address holds the key. */
export const useVenueImagery = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: facilityKeys.imagery,
    queryFn: () => api.venueImagery(),
    enabled: opts.enabled !== false,
    gcTime: 0,
    staleTime: 10 * 60_000,
  });
};
/**
 * What is on across a venue's spaces at a moment (the live Venue page): "now" polls every 5 s (L1) while the
 * page is visible (React Query's `refetchIntervalInBackground` is off, so a hidden tab does not poll); a change
 * of a session, booking, block, check-in or shape also refreshes it through the app's record-changed stream; a
 * moment of the day is fetched once. Keeps the last state while the next arrives or a refetch fails (L3).
 *
 * `networkMode: "always"`: with the default ("online") a poll made while the browser is offline is paused, not
 * failed, so `isError` never turned true and the stale banner never showed. "always" lets the request run and
 * fail, so `isError` becomes true with the last data kept (after the app's two quick retries). `isPaused` /
 * `fetchStatus` are returned unchanged by `useQuery` for any screen that wants them.
 */
export const VENUE_LIVE_POLL_MS = 5_000;
export const useVenueLive = (
  venueId: Id<"resource"> | null,
  at: string | "now" = "now",
  opts: { enabled?: boolean } = {},
) => {
  const api = useApi();
  return useQuery({
    queryKey: facilityKeys.venueLive(venueId ?? "", at),
    queryFn: () => api.venueLive({ venueId: venueId!, ...(at === "now" ? {} : { at }) }),
    enabled: Boolean(venueId) && opts.enabled !== false,
    refetchInterval: at === "now" ? VENUE_LIVE_POLL_MS : false,
    refetchIntervalInBackground: false,
    networkMode: "always",
    placeholderData: (prev) => (prev && prev.venueId === venueId ? prev : undefined),
  });
};
/**
 * The Assistant drafts a venue from a description (E5). Saves nothing: the editor applies the draft
 * itself. A generated write over a resource with no read, so no query is refetched; metered once per key.
 */
export { useDraftVenueFromTextMutation as useDraftVenueFromText } from "../generated/hooks/venueDraft";
/**
 * The virtual tour of a venue on the academy's website (LV9; flag `facilities.venueTour`, off: the call answers
 * not_found). Managers only.
 */
export const useVenueTour = (venueId: Id<"resource">, opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: facilityKeys.venueTour(venueId),
    queryFn: () => api.venueTour({ venueId }),
    enabled: opts.enabled !== false,
  });
};
/**
 * What a hand-written facilities write refreshes: the venue tour and camera plan writes have no
 * registry rows yet (they came after ACA-183's facilities move), so they keep the roots the old
 * `useFacilityWrite` refreshed.
 */
const FACILITY_WRITE_ROOTS = ["facilities", "schedule", "admin", "commerce", "orders", "audit"];
export const useSetVenueTour = () =>
  useIdempotentWrite("setVenueTour", { roots: FACILITY_WRITE_ROOTS });
/** The query key of a venue's camera plan (LV13). */
export const cameraPlanKey = (venueId: string): readonly string[] => [
  "facilities",
  "venues",
  venueId,
  "camera-plan",
];
/**
 * The camera plan of a venue (LV13; flag `facilities.cameraPlan`, off: the call answers not_found): the published
 * plan's spaces, the planned cameras and how much of each space they would see. Staff who can see facilities.
 */
export const useVenueCameraPlan = (venueId: Id<"resource">, opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: cameraPlanKey(venueId),
    queryFn: () => api.venueCameraPlan({ venueId }),
    enabled: opts.enabled !== false,
  });
};
export const useAddPlannedCamera = () =>
  useIdempotentWrite("addPlannedCamera", { roots: FACILITY_WRITE_ROOTS });
export const useUpdatePlannedCamera = () =>
  useIdempotentWrite("updatePlannedCamera", { roots: FACILITY_WRITE_ROOTS });
export const useRemovePlannedCamera = () =>
  useIdempotentWrite("removePlannedCamera", { roots: FACILITY_WRITE_ROOTS });
