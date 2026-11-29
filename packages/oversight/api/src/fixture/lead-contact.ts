import type { LeadContactApi } from "../contracts/lead-contact";
import { ApiError } from "../core/errors";
import { LOCAL_NOW } from "./base";
import { ACADEMY_SAFEGUARDING, hasNamedLead } from "./safeguarding";
import type { FixtureRuntime } from "./runtime";
import { triageTimesShared } from "./shows";

/*
 * "Contact the academy's lead" on sample data. Nothing is sent: the demo keeps only that the
 * safeguarding lead sent the drafted message and when (`FixtureState.leadContacts`, by triage id),
 * which the overdue alert then shows. "Reset demo data" clears it.
 */

export function leadContactFixture(rt: FixtureRuntime): LeadContactApi {
  return {
    contactSafeguardingLead: ({ triageId, idempotencyKey }) =>
      rt.write("contactSafeguardingLead", idempotencyKey, () => {
        const caller = rt.caller("safeguarding");
        const { world, official } = caller;
        if (!official.can.viewSafeguardingByAcademy)
          throw new ApiError(
            "permission_denied",
            "Only the safeguarding lead can contact an academy's lead.",
          );
        // The overdue triage of an academy in reach, and only while triage times are shared.
        const academy = world.academies.find(
          (a) =>
            official.leaves.includes(a.leaf) &&
            triageTimesShared(rt.state) &&
            ACADEMY_SAFEGUARDING[a.key].overdue &&
            `tri_${a.key}` === triageId,
        );
        if (!academy) throw new ApiError("not_found", "Not found.");
        if (!hasNamedLead(academy.key))
          throw new ApiError(
            "failed_precondition",
            "This academy names no safeguarding lead.",
            [],
            "no_lead",
          );
        if (rt.state.leadContacts[triageId])
          throw new ApiError(
            "failed_precondition",
            "The academy's lead was already contacted.",
            [],
            "already_contacted",
          );
        const at = LOCAL_NOW.slice(11, 16);
        rt.state.leadContacts = { ...rt.state.leadContacts, [triageId]: { by: official.key, at } };
        return { triageId, at, by: world.officialRef(official.key) };
      }),
  };
}
