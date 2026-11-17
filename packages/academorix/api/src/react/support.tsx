/*
 * Support access + help hooks (spec 046) and the Operator Console reads and writes.
 *
 * Generated (F15h): the five reads without an argument and the Operator Console reads that take
 * `opts.enabled`, with six writes, come from `generated/hooks/support.ts` (`pnpm gen:hooks`); the
 * wrappers that keep the screens' arguments and the hooks that stay hand-written are in
 * `custom/support.tsx`. This file keeps the names screens import. A generated write refreshes the
 * whole "support" root (and the operator trail for the Operator Console writes).
 */

export {
  useOperatorAnnouncement,
  useOperatorFlags,
  useOperatorHealth,
  useOperatorLeads,
  useSupportGrants,
} from "../generated/hooks/support";
export * from "./custom/support";
