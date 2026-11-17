/*
 * Messaging (M10) hooks. Reads sit under "messages"; a write refreshes messages, the
 * notification inbox (new message badges) and the audit log. The inbox and an open thread
 * follow `/messaging/stream`; see `custom/messaging.tsx`.
 *
 * Generated (F15): the eleven writes come from `generated/hooks/messaging.ts` (`pnpm gen:hooks`);
 * the rest moved unchanged to `custom/messaging.tsx`. This file keeps the names screens import.
 * Every write adds its idempotency key. A group (`userIds`) or team (`teamId`) conversation
 * (`useStartGroup`): every member sees every reply. `useMuteThread` mutes push / email / SMS for one
 * thread (`until`: 8h / 1w / forever / off). `useReactToMessage` adds or removes the caller's
 * reaction (`on`). `useEditMessage`: the sender edits inside the academy's edit window; the
 * original is kept.
 */

export {
  useArchiveThreadMutation as useArchiveThread,
  useEditMessageMutation as useEditMessage,
  useHideMessageMutation as useHideMessage,
  useMuteThreadMutation as useMuteThread,
  usePinThreadMutation as usePinThread,
  useReactToMessageMutation as useReactToMessage,
  useReplyPrivatelyMutation as useReplyPrivately,
  useSendBroadcastMutation as useSendBroadcast,
  useSendMessageMutation as useSendMessage,
  useStartGroupMutation as useStartGroup,
  useStartThreadMutation as useStartThread,
} from "../generated/hooks/messaging";
export * from "./custom/messaging";
