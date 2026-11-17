/*
 * Facilities & bookings (M11). Every key sits under "facilities"; a booking write also
 * refreshes "schedule" (the agenda sees bookings as conflicts) and commerce ("admin",
 * "commerce", "orders") because a member hire creates an order.
 *
 * Generated (F15): the bookings, utilisation, bookable, my bookings and venues reads and the sixteen
 * writes come from `generated/hooks/facilities.ts` (`pnpm gen:hooks`); the rest moved unchanged to
 * `custom/facilities.tsx`. This file keeps the names screens import.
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
export * from "./custom/facilities";
