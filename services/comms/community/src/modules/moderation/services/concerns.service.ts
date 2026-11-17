// Academorix file contract:
// Purpose: Hands every child-safety report or escalation to the safeguarding service as the system with ids only, and re-raises the ones that failed.
// Boundary: what concerns.service declares and nothing the rest of the moderation module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { toPublicId, withTenant } from "@academorix/db";
import { error } from "encore.dev/log";
import { safety } from "~encore/clients";

import { authAs } from "../../../../../../lib/synthetic-auth";
import { CommentRow, PostRow, ReportRow } from "../../feed/models/entities.model";
import { getOrm } from "../../../../orm";

/*
 * The hand-off of a child-safety report or escalation to the safeguarding service (requirement
 * 3.5; review 2026-11-12, M1). It runs as the SYSTEM, never as the reporter: safety's own
 * "raise a concern" lets only a coach, staff or that child's family raise one, so most reports
 * (another family's child, another team's post, an untagged post, a live stream) opened no case.
 * `safety.raiseCommunityConcern` always opens one, with or without a tagged athlete.
 *
 * The summary is a fixed sentence with ids only: never the reporter's note, a moderator's reason,
 * a caption or a name.
 */

// A FIXED user id: the idempotency key is per caller (C-37), so a retried hand-off under a fresh
// random id would open a second case and notify the rota twice.
const NIL_USER = toPublicId("user", "00000000-0000-0000-0000-000000000000");

const system = (tenantId: string) => ({
  authData: authAs({ tenantID: tenantId, userID: NIL_USER, name: "Community" }),
});

export const reportSummary = (targetType: string, targetId: string) =>
  `Reported in the academy community as a child-safety concern (${targetType} ${targetId}). Open the community moderation queue to see it.`;

export const escalationSummary = (targetType: string, targetId: string) =>
  `A community moderator sent a ${targetType} (${targetId}) to the safeguarding lead. Open the community moderation queue to see it.`;

/**
 * Open the safeguarding case and answer its reference. A failure is never swallowed silently: it
 * is logged as an error and answers null, so the report itself still lands (the item is held and
 * the lead rota is notified either way) and `reconcileConcerns` raises it again within 15 minutes.
 */
export async function handOffConcern(
  tenantId: string,
  input: { key: string; athleteId: string | null; raisedBy: string; summary: string },
): Promise<string | null> {
  try {
    const r = await safety.raiseCommunityConcern(
      {
        idempotencyKey: `community:${input.key}`.slice(0, 128),
        athleteId: input.athleteId,
        raisedBy: input.raisedBy,
        summary: input.summary,
      },
      system(tenantId),
    );
    return r.reference;
  } catch (e) {
    error("community: safeguarding hand-off failed; the 15-minute job raises it again", {
      tenant: tenantId,
      error: e instanceof Error ? e.message : String(e),
    });
    return null;
  }
}

/**
 * Open child-safety reports that still have no safeguarding case (the hand-off failed when they
 * were made): raise each again. Runs with the 15-minute reconciliation.
 */
export async function reconcileConcerns(tenantId: string): Promise<{ raised: number }> {
  const orm = await getOrm();
  const pending = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const rows = await em.find(
      ReportRow,
      { state: "open", reason: "child_safety", concernRef: null },
      { limit: 200 },
    );
    const out: {
      id: string;
      targetType: string;
      targetId: string;
      reporter: string;
      athleteId: string | null;
    }[] = [];
    const PREFIX = { post: "communityPost", comment: "communityComment", live: "communityLive" };
    for (const r of rows) {
      const kind = PREFIX[r.targetType as keyof typeof PREFIX];
      if (!kind) continue;
      // The tags of the post, or of the post a comment sits on; a live stream has none.
      let postUuid: string | null = r.targetType === "post" ? r.targetId : null;
      if (r.targetType === "comment") {
        const m = await em.findOne(CommentRow, { id: r.targetId as never });
        if (m?.targetType === "post") postUuid = m.targetId;
      }
      const p = postUuid ? await em.findOne(PostRow, { id: postUuid as never }) : null;
      out.push({
        id: r.id as string,
        targetType: r.targetType,
        targetId: toPublicId(kind as never, r.targetId),
        reporter: r.reporterUserId as string,
        athleteId: p?.taggedAthleteIds[0] ?? null,
      });
    }
    return out;
  });
  let raised = 0;
  for (const r of pending) {
    const ref = await handOffConcern(tenantId, {
      key: `report:${r.id}`,
      athleteId: r.athleteId,
      raisedBy: r.reporter,
      summary: reportSummary(r.targetType, r.targetId),
    });
    if (!ref) continue;
    await withTenant(orm, { tenantID: tenantId }, async (em) => {
      const row = await em.findOne(ReportRow, { id: r.id as never });
      if (row && !row.concernRef) row.concernRef = ref;
    });
    raised++;
  }
  return { raised };
}
