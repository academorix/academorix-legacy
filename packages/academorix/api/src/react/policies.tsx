import { usePageWrite } from "./page-write";

/*
 * Settings → Policies (terms, refund, privacy): drafts, published versions and the starter text.
 * Every write refreshes "policies" (the list and each kind's versions share the root).
 *
 * Generated (F15): the two reads and the save, start-from-starter and publish writes come from
 * `generated/hooks/policies.ts` (`pnpm gen:hooks`); this file keeps the names screens import.
 * `useDiscardPolicyDraft` stays hand-written: `DELETE /policies/:kind/draft` has no idempotency
 * key yet, and the registry rejects a write without one. It moves when the service adds one.
 */

export {
  usePolicies,
  usePolicyVersions,
  usePublishPolicyMutation as usePublishPolicy,
  useSavePolicyDraftMutation as useSavePolicyDraft,
  useStartPolicyFromStarterMutation as useStartPolicyFromStarter,
} from "../generated/hooks/policies";

export const useDiscardPolicyDraft = () => usePageWrite("discardPolicyDraft", ["policies"]);
