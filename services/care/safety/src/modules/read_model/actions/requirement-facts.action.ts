import { credentialStatus, latestCredentials, type CredentialStatus } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "#lib/authz";
import { guard } from "#lib/errors";
import { academyLeadCountsOf } from "../../safeguarding/actions/lead-scope.action";
import { academyRootOf, dslRota, today } from "../services/core.service";
import { StaffRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { credentialsOf } from "../functions/views.function";

/*
 * Facts for the academy's requirements page (ACA-2165, internal; tenancy reads them as the caller).
 * Words and counts only: how many safeguarding leads the academy has for the question the page
 * asks (never who, never a case) and, per staff member, whether their background check is in date. No credential detail
 * (issuer, reference, dates) and nothing special-category leaves safety.
 */

/** A staff member's background check, in one word. */
export type BackgroundCheckWord = "valid" | "expired" | "missing";

/**
 * `valid` while the check is in date (an expiring one still is), `expired` once it ran out,
 * `missing` when there is none or nobody has verified it yet (an unverified check proves nothing).
 */
export function backgroundCheckWord(status: CredentialStatus): BackgroundCheckWord {
  if (status === "valid" || status === "expiring") return "valid";
  return status === "expired" ? "expired" : "missing";
}

export interface RequirementFactsWire {
  /**
   * Safeguarding leads of the academy root (ACA-3101: scoped to the node asked about; the
   * requirements page asks academy-wide, so a lead who covers every case, including one naming no
   * child). A branch lead covers only their branch and isn't counted. 0 when iam or tenancy can't
   * answer (fails closed: the requirement stays open).
   */
  leadCount: number;
  /**
   * Safeguarding leads anywhere in the academy: the root's leads and every branch's leads (ACA-3101
   * go-live, CTO ruling 2 Dec: go-live needs at least one, branch or root; `leadCount` > 0 says one
   * of them is academy-wide). Always >= `leadCount`. 0 when iam or tenancy can't answer (fails
   * closed: go-live stays blocked).
   */
  anyLeadCount: number;
  coaches: { staffId: string; name: string; backgroundCheck: BackgroundCheckWord }[];
}

/** At most this many staff are answered (an academy's staff list is far smaller). */
export const REQUIREMENT_FACTS_MAX_STAFF = 500;

/** `POST /internal/safety/requirement-facts`: tenant from the caller's AuthData. */
export const requirementFacts = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/requirement-facts" },
  async (): Promise<RequirementFactsWire> =>
    guard(async () => {
      const a = tenantCaller();
      const { rota, ...facts } = await withTenant(await getOrm(), a, async (em) => {
        const rotaIds = (await dslRota(em)).map((r) => r.userId);
        const staff = await em.find(
          StaffRow,
          {},
          { orderBy: { name: "asc" }, limit: REQUIREMENT_FACTS_MAX_STAFF },
        );
        const creds = await credentialsOf(
          em,
          staff.map((s) => s.id as string),
        );
        const day = today();
        return {
          rota: rotaIds,
          coaches: staff.map((s) => {
            const latest = latestCredentials(creds, s.id as string).get("background_check");
            return {
              staffId: s.id as string,
              name: s.name,
              backgroundCheck: backgroundCheckWord(credentialStatus(latest, day)),
            };
          }),
        };
      });
      // Outside the transaction: iam answers for the leads (the root from the caller's session,
      // else tenancy). The tenant is the caller's (AuthData), never the request's.
      const leads = await academyLeadCountsOf(a.tenantID, rota, academyRootOf(a));
      return { leadCount: leads.root, anyLeadCount: leads.any, ...facts };
    }),
);
