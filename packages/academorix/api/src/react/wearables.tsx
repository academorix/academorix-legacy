/*
 * Wearables (Footbar) hooks. Every key sits under "wearables".
 *
 * Generated (F15): the connect, confirm, disconnect and EPTS fetch writes and the sessions read come from
 * `generated/hooks/wearables.ts` (`pnpm gen:hooks`); the rest (the reads, `useDecideSuggestion`,
 * the cost quote, `wearableKeys`) moved unchanged to `custom/wearables.tsx`. This file keeps the
 * names screens import.
 */

export {
  useConfirmFootbarConnectMutation as useConfirmFootbarConnect,
  useConnectFootbarMutation as useConnectFootbar,
  useDisconnectFootbarMutation as useDisconnectFootbar,
  useFetchEptsMutation as useFetchEpts,
  useWearableSessions,
} from "../generated/hooks/wearables";
export * from "./custom/wearables";
