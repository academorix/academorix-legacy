import { endpointKeys } from "../generated/query-keys";

/*
 * Private sessions. Bookings place commerce orders, so those writes refresh "commerce" too;
 * a coach's days away (spec 057 V.27) refresh the schedule.
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/private-sessions.ts`
 * (`pnpm academorix gen hooks`); this file keeps the names screens import.
 * `useAvailabilityExceptions({ staffId })` reads one coach's days away; null until loaded.
 */

export {
  useAcceptPrivateSessionMutation as useAcceptPrivateSession,
  useAddAvailabilityExceptionMutation as useAddAvailabilityException,
  useAvailabilityExceptions,
  useCancelPrivateBookingMutation as useCancelPrivateBooking,
  useCreatePrivateBookingMutation as useCreatePrivateBooking,
  useMarkPrivateNoShowMutation as useMarkPrivateNoShow,
  usePrivateSessions,
  useProposePrivateSessionMutation as useProposePrivateSession,
  useRemoveAvailabilityExceptionMutation as useRemoveAvailabilityException,
  useRequestPrivateSessionMutation as useRequestPrivateSession,
  useSavePrivateAvailabilityMutation as useSavePrivateAvailability,
  useSavePrivateCoachMutation as useSavePrivateCoach,
} from "../generated/hooks/private-sessions";

export const privateSessionKeys = {
  board: endpointKeys.privateSessions.privateSessions(),
  exceptions: (staffId: string) => endpointKeys.privateSessions.availabilityExceptions({ staffId }),
};
