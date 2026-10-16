import { tryFromPublicId, withTenant } from "@academorix/db";
import { api, APIError } from "encore.dev/api";

import { isPurpose, safeReasons, type CaseStatus } from "./domain";
import { VerificationCaseRow } from "./entities";
import { getOrm } from "./orm";

/*
 * The summary a domain service reads (17.6: staff onboarding, guardian step-up, academy KYB before
 * Pay). Internal only (`expose: false`): the calling service passes the tenant it already resolved
 * from its own AuthData. Status, safe reasons, policy version and dates — never facts, parties or
 * restricted reasons. A result is a fact, not a permission: the caller decides what it allows.
 */

export interface VerificationSummary {
  caseId: string;
  purpose: string;
  status: CaseStatus;
  reasons: string[];
  policyVersion: string;
  verifiedAt: string | null;
  expiresAt: string | null;
  /** True only while the result is verified and not past its expiry. */
  valid: boolean;
}

interface SummaryRequest {
  tenantId: string;
  purpose: string;
  /** The person (`usr_…`); omit for the academy's business verification. */
  subjectUserId?: string;
}

export const summary = api(
  { expose: false, method: "POST", path: "/internal/verification/summary" },
  async (req: SummaryRequest): Promise<{ summary: VerificationSummary | null }> => {
    if (!tryFromPublicId("tenant", req.tenantId)) throw APIError.invalidArgument("tenantId");
    if (!isPurpose(req.purpose)) throw APIError.invalidArgument("purpose");
    if (req.subjectUserId !== undefined && !tryFromPublicId("user", req.subjectUserId))
      throw APIError.invalidArgument("subjectUserId");
    return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
      const c = await em.findOne(
        VerificationCaseRow,
        {
          purpose: req.purpose,
          parentCaseId: null,
          ...(req.subjectUserId
            ? { subjectKind: "individual", subjectUserId: req.subjectUserId as never }
            : { subjectKind: "organization" }),
        },
        { orderBy: { createdAt: "desc" } },
      );
      if (!c) return { summary: null };
      const now = Date.now();
      return {
        summary: {
          caseId: c.id as string,
          purpose: c.purpose,
          status: c.status as CaseStatus,
          reasons: safeReasons(c.reasons),
          policyVersion: c.policyVersion,
          verifiedAt: c.verifiedAt?.toISOString() ?? null,
          expiresAt: c.expiresAt?.toISOString() ?? null,
          valid: c.status === "verified" && (!c.expiresAt || c.expiresAt.getTime() > now),
        },
      };
    });
  },
);
