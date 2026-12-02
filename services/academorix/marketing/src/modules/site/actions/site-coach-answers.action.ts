import { api, type Query } from "encore.dev/api";
import { config, settings, tenancy } from "~encore/clients";

import { requirePermission } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { me } from "../../campaigns/services/shared.service";
import { MAX_COACHES, SHOW_ME_KEY } from "../services/site-coaches.service";

/*
 * The chosen coaches' own answers to "Show me on the academy website" (canvas EditorCoaches, the
 * CoachConsent chips "Shown" / "Asked, waiting" / "Said no"), for the Website editor. Read for the
 * chosen `stf_…` refs only, through tenancy (an active staff record with an account in the
 * caller's academy) and settings (the member's stored answer and when they gave it). Tenant from
 * the session; `site.content.edit` behind `sites.builder`. A ref that is not an active staff
 * member here is left out (no existence leak). Never a user id, email or name in the answer.
 */

export interface SiteCoachAnswerWire {
  /** The `stf_…` ref the editor chose. */
  ref: string;
  /** Their own answer: true "Shown", false "Said no", null "Asked, waiting" (never answered). */
  shows: boolean | null;
  answeredAt: string | null;
}

export const siteCoachAnswers = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/site/v2/coaches/answers",
  },
  async (req: { refs?: Query<"refs"> }): Promise<{ answers: SiteCoachAnswerWire[] }> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "site.content.edit", null);
      if (!(await config.capabilityFlag({ key: "sites.builder" })).on)
        throw coded.failedPrecondition(
          "marketing_website_editor_is_not_available",
          "The Website editor isn't available for this academy",
        );
      const refs = [
        ...new Set(
          String(req.refs ?? "")
            .split(",")
            .map((r) => r.trim())
            .filter((r) => /^stf_[A-Za-z0-9]{6,40}$/.test(r)),
        ),
      ].slice(0, MAX_COACHES);
      if (!refs.length) return { answers: [] };
      const { staff } = await tenancy.siteStaff({ tenantId: a.tenantID, refs });
      if (!staff.length) return { answers: [] };
      const { answers } = await settings.memberAnswers({
        tenantId: a.tenantID,
        key: SHOW_ME_KEY,
        userIds: staff.map((s) => s.userId),
      });
      const byUser = new Map(answers.map((x) => [x.userId, x]));
      const byRef = new Map(staff.map((s) => [s.ref, s.userId]));
      return {
        answers: refs.flatMap((ref) => {
          const userId = byRef.get(ref);
          if (!userId) return [];
          const x = byUser.get(userId);
          const shows = x && typeof x.value === "boolean" ? x.value : null;
          return [{ ref, shows, answeredAt: shows === null ? null : (x?.at ?? null) }];
        }),
      };
    }),
);
