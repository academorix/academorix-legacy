import type { Id, IsoDate } from "@academorix/domain";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import type { FacilityBookingDraft, FacilityBookingQuery, HireSeriesDraft } from "../facilities";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

/*
 * Facilities & bookings (M11). Every key sits under "facilities"; a booking write also
 * refreshes "schedule" (the agenda sees bookings as conflicts) and commerce ("admin",
 * "commerce", "orders") because a member hire creates an order.
 */

export const facilityKeys = {
  list: (branchScopeId?: string) => ["facilities", "list", branchScopeId ?? "all"] as const,
  bookings: (q: FacilityBookingQuery) => ["facilities", "bookings", q] as const,
  preview: (d: FacilityBookingDraft | null) => ["facilities", "preview", d] as const,
  day: (date: string, branchScopeId?: string) =>
    ["facilities", "day", date, branchScopeId ?? "all"] as const,
  utilisation: (q: { from: string; to: string; branchScopeId?: string }) =>
    ["facilities", "utilisation", q] as const,
  bookable: ["facilities", "bookable"] as const,
  availability: (resourceId: string, date: string, minutes: number) =>
    ["facilities", "availability", resourceId, date, minutes] as const,
  mine: ["facilities", "mine"] as const,
  series: (status?: string) => ["facilities", "series", status ?? "all"] as const,
  seriesPreview: (d: HireSeriesDraft | null) => ["facilities", "seriesPreview", d] as const,
  venues: ["facilities", "venues"] as const,
  venueModel: (venueId: string, draft: boolean) =>
    ["facilities", "venues", venueId, draft ? "draft" : "live"] as const,
  venueVersions: (venueId: string) => ["facilities", "venues", venueId, "versions"] as const,
  venueLive: (venueId: string, at: string) =>
    ["facilities", "venues", venueId, "live", at] as const,
  venueBuilding: (venueId: string, at: string) =>
    ["facilities", "venues", venueId, "building", at] as const,
  imagery: ["facilities", "map", "imagery"] as const,
};

type Arg<K extends keyof AcademorixClient> = AcademorixClient[K] extends (
  a: infer A,
  ...r: never[]
) => unknown
  ? A
  : never;
type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };
type Result<K extends keyof AcademorixClient> = Awaited<
  ReturnType<Extract<AcademorixClient[K], (...a: never[]) => unknown>>
>;

function useFacilityWrite<K extends keyof AcademorixClient>(method: K) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WithoutKey<Arg<K>>) =>
      (api[method] as (a: Arg<K>) => Promise<Result<K>>)({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      } as Arg<K>),
    onSettled: () =>
      Promise.all(
        ["facilities", "schedule", "admin", "commerce", "orders", "audit"].map((r) =>
          qc.invalidateQueries({ queryKey: [r] }),
        ),
      ),
  });
}

// --- console ----------------------------------------------------------------------------------
export const useFacilities = (branchScopeId?: Id<"scope">) => {
  const api = useApi();
  return useQuery({
    queryKey: facilityKeys.list(branchScopeId),
    queryFn: () => api.facilities(branchScopeId ? { branchScopeId } : {}),
  });
};
export const useFacilityBookings = (q: FacilityBookingQuery) => {
  const api = useApi();
  return useQuery({
    queryKey: facilityKeys.bookings(q),
    queryFn: () => api.facilityBookings(q),
    placeholderData: keepPreviousData,
  });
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
export const useFacilityDay = (date: IsoDate, branchScopeId?: Id<"scope">) => {
  const api = useApi();
  return useQuery({
    queryKey: facilityKeys.day(date, branchScopeId),
    queryFn: () => api.facilityDay(branchScopeId ? { date, branchScopeId } : { date }),
    placeholderData: keepPreviousData,
  });
};
export const useFacilityUtilisation = (q: {
  from: IsoDate;
  to: IsoDate;
  branchScopeId?: Id<"scope">;
}) => {
  const api = useApi();
  return useQuery({
    queryKey: facilityKeys.utilisation(q),
    queryFn: () => api.facilityUtilisation(q),
    placeholderData: keepPreviousData,
  });
};
export const useUpdateFacility = () => useFacilityWrite("updateFacility");
export const useSubdivideFacility = () => useFacilityWrite("subdivideFacility");
export const useAddFacilityBlock = () => useFacilityWrite("addFacilityBlock");
export const useRemoveFacilityBlock = () => useFacilityWrite("removeFacilityBlock");
export const useSetFacilitySettings = () => useFacilityWrite("setFacilitySettings");
export const useCreateFacilityBooking = () => useFacilityWrite("createFacilityBooking");
export const useCancelFacilityBooking = () => useFacilityWrite("cancelFacilityBooking");

// --- app --------------------------------------------------------------------------------------
export const useBookableFacilities = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: facilityKeys.bookable,
    queryFn: () => api.bookableFacilities(),
    enabled,
  });
};
export const useFacilityAvailability = (
  resourceId: Id<"resource"> | null,
  date: IsoDate,
  minutes: number,
) => {
  const api = useApi();
  return useQuery({
    queryKey: facilityKeys.availability(resourceId ?? "", date, minutes),
    queryFn: () => api.facilityAvailability({ resourceId: resourceId!, date, minutes }),
    enabled: !!resourceId,
    placeholderData: keepPreviousData,
  });
};
export const useMyFacilityBookings = () => {
  const api = useApi();
  return useQuery({ queryKey: facilityKeys.mine, queryFn: () => api.myFacilityBookings() });
};
export const useBookFacility = () => useFacilityWrite("bookFacility");
export const useCancelMyFacilityBooking = () => useFacilityWrite("cancelMyFacilityBooking");

// --- recurring hires and deposits (row 2.34) ------------------------------------------------------
export const useFacilityHireSeries = (status?: "active" | "cancelled") => {
  const api = useApi();
  return useQuery({
    queryKey: facilityKeys.series(status),
    queryFn: () => api.facilityHireSeries(status ? { status } : {}),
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
export const useCreateFacilityHireSeries = () => useFacilityWrite("createFacilityHireSeries");
export const useSkipFacilityHireOccurrence = () => useFacilityWrite("skipFacilityHireOccurrence");
export const useCancelFacilityHireSeries = () => useFacilityWrite("cancelFacilityHireSeries");
export const useSettleFacilityDeposit = () => useFacilityWrite("settleFacilityDeposit");

// --- Venue in 3D: a venue's shape (ADR 0058) ----------------------------------------------------

/** The academy's venues the person can see, with whether each is set up, drafted or live. */
export const useVenues = () => {
  const api = useApi();
  return useQuery({ queryKey: facilityKeys.venues, queryFn: () => api.venues() });
};
/** One venue's shape: the live (published) model, or the draft for a manager who asks for it. */
export const useVenueModel = (venueId: Id<"resource"> | null, opts: { draft?: boolean } = {}) => {
  const api = useApi();
  const draft = Boolean(opts.draft);
  return useQuery({
    queryKey: facilityKeys.venueModel(venueId ?? "", draft),
    queryFn: () => api.venueModel({ venueId: venueId!, draft }),
    enabled: Boolean(venueId),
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
 * The building layer of a venue (V13, ACA-1226): lights, gates, AC and pool through the providers chosen for it,
 * read-only. "now" polls every 30 s while the page is visible (devices change slowly; the fake provider holds still
 * within the hour); a moment of the day is fetched once. Keeps the last answer while the next arrives.
 */
export const VENUE_BUILDING_POLL_MS = 30_000;
export const useVenueBuilding = (
  venueId: Id<"resource"> | null,
  at: string | "now" = "now",
  opts: { enabled?: boolean } = {},
) => {
  const api = useApi();
  return useQuery({
    queryKey: facilityKeys.venueBuilding(venueId ?? "", at),
    queryFn: () => api.venueBuilding({ venueId: venueId!, ...(at === "now" ? {} : { at }) }),
    enabled: Boolean(venueId) && opts.enabled !== false,
    refetchInterval: at === "now" ? VENUE_BUILDING_POLL_MS : false,
    refetchIntervalInBackground: false,
    placeholderData: (prev) => (prev && prev.venueId === venueId ? prev : undefined),
  });
};
/** Choose a venue's building providers (`facilities.manage`); refreshes the building reads. */
export const useSetVenueBuildingProviders = () => useFacilityWrite("setVenueBuildingProviders");
export const useVenueVersions = (venueId: Id<"resource"> | null) => {
  const api = useApi();
  return useQuery({
    queryKey: facilityKeys.venueVersions(venueId ?? ""),
    queryFn: () => api.venueVersions({ venueId: venueId! }),
    enabled: Boolean(venueId),
  });
};
export const useSaveVenueDraft = () => useFacilityWrite("saveVenueDraft");
export const usePublishVenue = () => useFacilityWrite("publishVenue");
export const useRestoreVenueVersion = () => useFacilityWrite("restoreVenueVersion");
/** The Assistant drafts a venue from a description (E5). Saves nothing: the editor applies the draft itself. */
export const useDraftVenueFromText = () => {
  const api = useApi();
  return useMutation({
    // A draft changes nothing on the server (it is metered once per key), so no query is refetched.
    mutationFn: (input: WithoutKey<Arg<"draftVenueFromText">>) =>
      api.draftVenueFromText({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
  });
};
