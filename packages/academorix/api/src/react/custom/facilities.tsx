import type { Id, IsoDate } from "@academorix/domain";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";

import type { AcademorixClient } from "../../client";
import type { FacilityBookingDraft, FacilityBookingQuery, HireSeriesDraft } from "../../facilities";
import { newIdempotencyKey } from "../../idempotency";
import { useApi } from "../api-context";

/*
 * Facilities & bookings (M11). Every key sits under "facilities"; a booking write also
 * refreshes "schedule" (the agenda sees bookings as conflicts) and commerce ("admin",
 * "commerce", "orders") because a member hire creates an order.
 *
 * Generated (F15): the bookings, utilisation, bookable, my bookings and venues reads and the sixteen
 * writes come from `generated/hooks/facilities.ts` (`pnpm gen:hooks`); the file next to this one
 * (`../facilities.tsx`) re-exports them under the names screens import. What stays here is
 * hand-written and moved unchanged: the reads with a positional argument or options (`useFacilities`,
 * `useFacilityDay`, `useFacilityAvailability`, `useFacilityHireSeries`, `useVenueModel`, `useVenueVersions`,
 * `useVenueLive`), the two live previews (a POST that only reads, with no idempotency key),
 * `useDraftVenueFromText` (saves nothing, so no query is refreshed) and `facilityKeys`, a public helper.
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
};

type Arg<K extends keyof AcademorixClient> = AcademorixClient[K] extends (
  a: infer A,
  ...r: never[]
) => unknown
  ? A
  : never;
type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };

// --- console ----------------------------------------------------------------------------------
export const useFacilities = (branchScopeId?: Id<"scope">) => {
  const api = useApi();
  return useQuery({
    queryKey: facilityKeys.list(branchScopeId),
    queryFn: () => api.facilities(branchScopeId ? { branchScopeId } : {}),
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

// --- app --------------------------------------------------------------------------------------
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

// --- Venue in 3D: a venue's shape (ADR 0058) ----------------------------------------------------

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
/**
 * What is on across a venue's spaces at a moment (the live Venue page): "now" polls every 15 s (a change of
 * a session, booking or block also refreshes it through the app's record-changed stream); a moment of the day
 * is fetched once. Keeps the last state while the next arrives or a refetch fails (L3).
 */
export const VENUE_LIVE_POLL_MS = 15_000;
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
    placeholderData: (prev) => (prev && prev.venueId === venueId ? prev : undefined),
  });
};
export const useVenueVersions = (venueId: Id<"resource"> | null) => {
  const api = useApi();
  return useQuery({
    queryKey: facilityKeys.venueVersions(venueId ?? ""),
    queryFn: () => api.venueVersions({ venueId: venueId! }),
    enabled: Boolean(venueId),
  });
};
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
