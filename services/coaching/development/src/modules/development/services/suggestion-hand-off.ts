import { withTenant } from "@academorix/db";
import { warn } from "encore.dev/log";
import { iam, notifications } from "~encore/clients";

import { sendIntents } from "../../../../../../lib/notify-intents";
import { authAs } from "../../../../../../lib/synthetic-auth";
import { DevTeamRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { suggestionNotices, type NewSuggestion } from "../functions/suggestion-notices";

/**
 * NL10: tell the coaches who may approve new card suggestions that some are waiting (rules:
 * `suggestion-notices.ts`). Call it after the suggestions committed. Best effort: a failed lookup
 * or hand-off never fails the write that raised them. Reviewers are each team's coaches (the
 * team read model, from tenancy's team-changed), or, for a team with none, the staff whose grant
 * holds `development.pb.approve` over it, own-teams coaches included; read inside the
 * suggestions' own tenant.
 */
export async function tellReviewers(
  tenantId: string,
  created: readonly NewSuggestion[],
  actorUserId: string | null,
): Promise<void> {
  if (created.length === 0) return;
  try {
    const teamIds = [...new Set(created.map((s) => s.teamId))];
    const teams = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.find(DevTeamRow, { id: { $in: teamIds as never[] } }, { filters: { scope: false } }),
    );
    const as = { authData: authAs({ tenantID: tenantId, name: "Card suggestions" }) };
    const reviewersByTeam = new Map<string, string[]>();
    for (const t of teams) {
      // The team's own coaches approve. A team with none in the read model falls back to iam:
      // the staff holding it outright there, plus the coaches whose "own teams" grant covers the
      // team (`includeConditional`), so a coach granted on the team is still told.
      const coaches = (t.coachUserIds ?? []).filter(Boolean);
      const reviewers = coaches.length
        ? coaches
        : (
            await iam.permissionHolders(
              {
                permission: "development.pb.approve",
                coversPath: t.scopePath,
                includeConditional: true,
              },
              as,
            )
          ).holders.map((h) => h.userId);
      reviewersByTeam.set(t.id as string, reviewers);
    }
    await sendIntents(
      (r, o) => notifications.emitIntents(r, o),
      suggestionNotices({
        suggestions: created,
        reviewersByTeam,
        actorUserId,
        at: new Date().toISOString(),
      }),
      "development",
      { tenantId },
    );
  } catch (e) {
    warn("development: card suggestion notice not sent", {
      error: e instanceof Error ? e.constructor.name : "error",
    });
  }
}
