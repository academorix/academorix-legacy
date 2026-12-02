import { fromPublicId, withTenant } from "@academorix/db";
import { isReviewKey, isVerified, type ReviewKey } from "@academorix/domain";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { tenantCaller } from "../../../../../service-kit/authz";
import { guard } from "../../../../../service-kit/errors";
import { publishAccountNotice } from "../services/account-notices.service";
import { recordSystemAudit } from "../functions/audit-publish.function";
import { getOrm } from "../../../database/orm";
import { loadRequirementsInputAdopted } from "./requirements-adopt";
import { rootPathOf } from "../../requirements/services/requirements-store.service";
import { requirementRowsOf } from "../../requirements/functions/requirements-view.function";

/*
 * The register's word back to the academy's record (ACA-2586). The requirements register lives in the
 * verification service; the verified badge (`tenants.verified_at`) and the academy's notices live here.
 * After a decision on a row the academy owes by key (a trade licence, an identity, the signatory's letter,
 * the SMS sender name), the register calls `requirementsChanged`, which
 *   - recomputes "verified" from the register (`isVerified`: every verification item its kind needs is
 *     approved), sets `verified_at` once and clears it when an item stops being approved, and records the
 *     change in the academy's audit log (the words verified or not: never a document or a reason);
 *   - tells the academy's owners and admins what was decided (the item's name from a fixed key, never the
 *     reviewer's reason).
 * `reconcileVerified` is the same recompute without the notice: the Requirements page calls it when it
 * reads, so a word that never arrived (the call is best effort) is healed by the next read.
 */

/** Set `verified_at` once when verified, clear it when not; returns what it was. */
export async function setVerified(
  a: { tenantID: string },
  verifiedNow: boolean,
): Promise<{ was: boolean; path: string }> {
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  return withTenant(await getOrm(), a, async (em) => {
    const [before] = await em.execute<{ verified: boolean }[]>(
      `SELECT verified_at IS NOT NULL AS verified FROM tenants WHERE id = ?::uuid`,
      [tenantUuid],
    );
    await em.execute(
      `UPDATE tenants SET verified_at = CASE WHEN ? THEN COALESCE(verified_at, now()) ELSE NULL END
        WHERE id = ?::uuid`,
      [verifiedNow, tenantUuid],
    );
    return { was: before?.verified === true, path: await rootPathOf(em) };
  });
}

/** Bring the academy's `verified_at` in line with the register; returns whether it changed. */
export async function reconcileVerified(
  a: { tenantID: string },
  verifiedNow: boolean,
  verifiedAt: string | null,
): Promise<boolean> {
  if ((verifiedAt != null) === verifiedNow) return false;
  await setVerified(a, verifiedNow);
  return true;
}

interface RequirementsChangedRequest {
  /** The register kind that was decided (a review key). */
  key: string;
  /** approve | request_reupload | reject | escalate */
  decision: string;
  /** `vrq_…` */
  itemId: string;
  /** The submission the decision was on. */
  attempt: number;
}

/** What the academy is told of a decision; escalating is internal and says nothing. */
const NOTICE_OF: Readonly<
  Record<string, "requirement_approved" | "requirement_changes" | undefined>
> = {
  approve: "requirement_approved",
  request_reupload: "requirement_changes",
  reject: "requirement_changes",
};

/**
 * `POST /internal/tenancy/requirements/changed` — the register says a row of the caller's academy was
 * decided. Internal: called by the verification service as the academy.
 */
export const requirementsChanged = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/requirements/changed" },
  async (req: RequirementsChangedRequest): Promise<{ verified: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      const input = await loadRequirementsInputAdopted(a, null, true);
      // An unreadable register changes nothing: the next read heals the badge.
      if (!input.registerKnown) return { verified: input.verifiedAt != null };
      const verifiedNow = isVerified(requirementRowsOf(input));
      const { was, path } = await setVerified(a, verifiedNow);
      if (was !== verifiedNow)
        await recordSystemAudit(a.tenantID, "Requirements", {
          action: "requirement.decided",
          scopePath: path,
          target: { type: "requirement", id: req.itemId, label: req.key },
          changes: [
            { field: "decision", after: req.decision, class: "public" },
            { field: "verified", before: was, after: verifiedNow, class: "public" },
          ],
          dedupeKey: `requirement-verified:${req.itemId}:${req.attempt}:${req.decision}`,
        });
      const kind = NOTICE_OF[req.decision];
      if (kind && isReviewKey(req.key)) {
        const key: ReviewKey = req.key;
        await publishAccountNotice(a.tenantID, {
          dedupeKey: `requirement:${req.itemId}:${req.attempt}:${req.decision}`,
          audience: "admins",
          kind,
          requirement: key,
        }).catch((e: unknown) =>
          warn("tenancy: requirement notice not published", {
            error: e instanceof Error ? e.constructor.name : "error",
          }),
        );
      }
      return { verified: verifiedNow };
    }),
);
