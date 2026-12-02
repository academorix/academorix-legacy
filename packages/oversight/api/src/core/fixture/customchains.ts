import type { ChainStep } from "../../contracts/access";
import type {
  AddApprovalChainInput,
  CustomApprovalChain,
  CustomApprovalChainsView,
  CustomChainsApi,
} from "../../contracts/customchains";
import { ApiError } from "../errors";
import { refuseAPerson } from "./academy-notes";
import { adminOf, recordAudit, type StoredCustomChain } from "./admin-state";
import { GOVERNED_ACTIONS } from "./approvals";
import { LOCAL_NOW } from "./base";
import type { Caller, FixtureRuntime } from "./runtime";

/*
 * ADD A CHAIN on sample data (board CcApprovalChain): a chain of the authority's own beside the
 * six built-in ones. The demo keeps each one in the admin state ("Reset demo data" clears them)
 * and writes a line of the audit log. The rule every chain keeps is the same: a step is filled by
 * a different person, so N steps need N different people.
 */

const STEPS: readonly ChainStep[] = [
  "inspector",
  "analyst",
  "reviewer",
  "safeguarding_lead",
  "head_of_licensing",
  "appeals_committee",
  "chairman",
  "second_approver",
];
const OPTIONS = {
  steps: STEPS,
  minSteps: 2,
  maxSteps: 6,
  nameMax: 60,
  maxChains: 6,
  governs: GOVERNED_ACTIONS,
} as const;

const invalid = (details: { field: string; message: string }[]) =>
  new ApiError("invalid_argument", "Some fields need another look.", details);
const refused = (message: string, reason: string) =>
  new ApiError("failed_precondition", message, [], reason);

const view = ({ world }: Caller, stored: StoredCustomChain): CustomApprovalChain => ({
  id: stored.id,
  name: stored.name,
  steps: stored.steps as ChainStep[],
  ...(stored.governs ? { governs: stored.governs } : {}),
  differentPeople: stored.steps.length,
  addedBy: world.officialRef(stored.by),
  addedAt: world.at(stored.at),
});

export function customChainsFixture(rt: FixtureRuntime): CustomChainsApi {
  const reader = (): Caller => {
    const caller = rt.caller("settings");
    if (!caller.official.can.viewAccess)
      throw new ApiError("permission_denied", "Your role cannot open approvals.");
    return caller;
  };
  return {
    listApprovalChains: () =>
      rt.read("listApprovalChains", (): CustomApprovalChainsView => {
        const caller = reader();
        return {
          chains: [...adminOf(rt).customChains].reverse().map((c) => view(caller, c)),
          options: OPTIONS,
          can: { add: caller.official.can.manageAccess },
        };
      }),

    addApprovalChain: ({ idempotencyKey, ...input }: AddApprovalChainInput) =>
      rt.write("addApprovalChain", idempotencyKey, () => {
        const caller = reader();
        if (!caller.official.can.manageAccess)
          throw new ApiError("permission_denied", "Your role cannot add approval chains.");
        const admin = adminOf(rt);
        const name = String(input.name ?? "")
          .trim()
          .replace(/\s+/g, " ");
        const steps = [...(input.steps ?? [])];
        refuseAPerson("name", name);
        const details: { field: string; message: string }[] = [];
        if (name.length < 3) details.push({ field: "name", message: "Say what the chain is for." });
        if (name.length > OPTIONS.nameMax)
          details.push({ field: "name", message: "Use 60 characters at most." });
        if (steps.length < OPTIONS.minSteps || steps.length > OPTIONS.maxSteps)
          details.push({ field: "steps", message: "A chain has 2 to 6 steps." });
        else if (steps.some((s) => !STEPS.includes(s)))
          details.push({ field: "steps", message: "Choose who fills each step." });
        const governs = input.governs;
        if (governs !== undefined && !GOVERNED_ACTIONS.includes(governs))
          details.push({ field: "governs", message: "Choose an action the chain can govern." });
        if (details.length) throw invalid(details);
        if (admin.customChains.length >= OPTIONS.maxChains)
          throw refused("The authority cannot add more chains.", "too_many");
        if (admin.customChains.some((c) => c.name.toLowerCase() === name.toLowerCase()))
          throw refused("A chain with this name already exists.", "already_added");
        if (governs && admin.customChains.some((c) => c.governs === governs))
          throw refused("Another chain already governs this action.", "already_governed");
        const stored: StoredCustomChain = {
          id: `chn_demo_${admin.customChains.length + 1}`,
          name,
          steps,
          ...(governs ? { governs } : {}),
          by: caller.official.key,
          at: LOCAL_NOW,
        };
        admin.customChains.push(stored);
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: { key: "added_approval_chain", params: { name, count: steps.length } },
          academy: "all",
        });
        return view(caller, stored);
      }),
  };
}
