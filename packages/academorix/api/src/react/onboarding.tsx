/*
 * Onboarding hooks (spec 045).
 *
 * Generated (F15h): the fees step's Stripe Connect reads (status, payouts, balance) and the invoicing entity
 * (read, create, edit) come from `generated/hooks/onboarding.ts` (`pnpm gen:hooks`); the journey, the summary,
 * the sample data, the Connect writes and the settings pages are in `custom/onboarding.tsx` (the sign-up path:
 * unchanged). This file keeps the names screens import.
 */

export {
  useBusinessEntities,
  useConnectBalance,
  useConnectPayouts,
  useConnectStatus,
  useCreateBusinessEntityMutation as useCreateBusinessEntity,
  useUpdateBusinessEntityMutation as useUpdateBusinessEntity,
} from "../generated/hooks/onboarding";
export * from "./custom/onboarding";
