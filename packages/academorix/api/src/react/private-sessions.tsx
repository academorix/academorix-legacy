import type { Id } from "@academorix/domain";
import { useQuery } from "@tanstack/react-query";

import { useApi } from "./api-context";
import { usePageWrite } from "./page-write";

/* Private sessions. Bookings place commerce orders, so writes refresh "commerce" too. */

export const privateSessionKeys = {
  board: ["privateSessions", "board"] as const,
  exceptions: (staffId: string) => ["privateSessions", "exceptions", staffId] as const,
};

export const usePrivateSessions = () => {
  const api = useApi();
  return useQuery({ queryKey: privateSessionKeys.board, queryFn: () => api.privateSessions() });
};
export const useCreatePrivateBooking = () =>
  usePageWrite("createPrivateBooking", ["privateSessions", "commerce"]);
export const useCancelPrivateBooking = () =>
  usePageWrite("cancelPrivateBooking", ["privateSessions", "commerce"]);
export const useMarkPrivateNoShow = () =>
  usePageWrite("markPrivateNoShow", ["privateSessions", "commerce"]);
export const useRequestPrivateSession = () =>
  usePageWrite("requestPrivateSession", ["privateSessions"]);
export const useProposePrivateSession = () =>
  usePageWrite("proposePrivateSession", ["privateSessions"]);
export const useAcceptPrivateSession = () =>
  usePageWrite("acceptPrivateSession", ["privateSessions", "commerce"]);
export const useSavePrivateCoach = () => usePageWrite("savePrivateCoach", ["privateSessions"]);
export const useSavePrivateAvailability = () =>
  usePageWrite("savePrivateAvailability", ["privateSessions"]);

/** A coach's days away (spec 057 V.27); `staffId` null = not loaded yet. */
export const useAvailabilityExceptions = (staffId: Id<"staff"> | null) => {
  const api = useApi();
  return useQuery({
    queryKey: privateSessionKeys.exceptions(staffId ?? ""),
    queryFn: () => api.availabilityExceptions({ staffId: staffId! }),
    enabled: !!staffId,
  });
};
export const useAddAvailabilityException = () =>
  usePageWrite("addAvailabilityException", ["privateSessions", "schedule"]);
export const useRemoveAvailabilityException = () =>
  usePageWrite("removeAvailabilityException", ["privateSessions", "schedule"]);
