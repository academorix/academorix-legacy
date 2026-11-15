import type { Idempotent, IsoDateTime, OfficialRef } from "./common";
import type { ChainStep } from "./access";

/*
 * ADD A CHAIN (board CcApprovalChain, the "Add a chain" button): an approval chain the authority
 * makes for an action of its own, beside the six built-in ones. The rule every chain keeps: the
 * same person never fills two steps, so a chain of N steps needs N different people. A chain is
 * made by an official who may change officials and roles, and is a line of the audit log.
 */

export interface CustomApprovalChain {
  id: string;
  /** What the chain governs, in the words of the official who added it. */
  name: string;
  steps: readonly ChainStep[];
  /** One person per step: the same person never fills two steps. */
  differentPeople: number;
  addedBy: OfficialRef;
  addedAt: IsoDateTime;
}

export interface ApprovalChainOptions {
  /** Who can fill a step, in the order the form offers them. */
  steps: readonly ChainStep[];
  minSteps: number;
  maxSteps: number;
  nameMax: number;
  /** How many chains an authority can add. */
  maxChains: number;
}

export interface CustomApprovalChainsView {
  /** Newest first. */
  chains: readonly CustomApprovalChain[];
  options: ApprovalChainOptions;
  can: { add: boolean };
}

export interface AddApprovalChainInput extends Idempotent {
  name: string;
  steps: readonly ChainStep[];
}

export interface CustomChainsApi {
  /** The chains the authority added. Needs the settings section and `viewAccess`. */
  listApprovalChains(): Promise<CustomApprovalChainsView>;
  /**
   * Adds a chain. `permission_denied` without `can.manageAccess`; `invalid_argument` (fields
   * `name`, `steps`) for a name of under 3 letters or over the limit and for fewer than 2 or more
   * than 6 steps or a step that is no one's; `failed_precondition` with reason `already_added`
   * for a name already used, `too_many` past the limit.
   */
  addApprovalChain(input: AddApprovalChainInput): Promise<CustomApprovalChain>;
}
