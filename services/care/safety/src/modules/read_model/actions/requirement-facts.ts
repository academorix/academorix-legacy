import { credentialStatus, latestCredentials, type CredentialStatus } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import { dslRota, today } from "../services/core";
import { StaffRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { credentialsOf } from "../functions/views";

/*
 * Facts for the academy's requirements page (ACA-2165, internal; tenancy reads them as the caller).
 * Words and counts only: how many people are on the safeguarding lead rota (never who, never a
 * case) and, per staff member, whether their background check is in date. No credential detail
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
  /** People on the safeguarding lead rota (the holders of `safeguarding.cases.read`). */
  leadCount: number;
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
      return withTenant(await getOrm(), a, async (em) => {
        const leadCount = (await dslRota(em)).length;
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
          leadCount,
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
    }),
);
