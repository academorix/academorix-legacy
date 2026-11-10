/*
 * Ops console hooks (ACA-505): the operator ticket inbox, release policy, the operator roster,
 * the operator trail and technical ops (jobs / dead letters).
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/ops-console.ts` (`pnpm gen:hooks`);
 * this file keeps the names screens import. Writes refresh what they change and the trail; a
 * ticket or roster change also refreshes `support`, where the session's capabilities live.
 * Ticket threads are member free text: `sensitive`, so never kept once unused.
 * `useOperatorTickets({ status }?)` reads one page; `useInfiniteOperatorTickets` page by page.
 */

export {
  useInfiniteOperatorTickets,
  useOperatorJobs,
  useOperatorReleases,
  useOperatorReplyTicketMutation as useOperatorReplyTicket,
  useOperatorResolveTicketMutation as useOperatorResolveTicket,
  useOperatorRetryDeadLetterMutation as useOperatorRetryDeadLetter,
  useOperatorRoster,
  useOperatorTicket,
  useOperatorTickets,
  useOperatorTrail,
  useRemoveOperatorRosterMutation as useRemoveOperatorRoster,
  useSetOperatorReleaseMutation as useSetOperatorRelease,
  useSetOperatorRosterMutation as useSetOperatorRoster,
} from "../generated/hooks/ops-console";
