import {
  gradeRuleMatches,
  parseAwardAutoRule,
  streakMilestones,
  type AwardAutoRule,
  type AwardAutoTrigger,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";

import { announce, recordChange } from "../../../../../../lib/realtime/changes";
import { systemAuditMessage } from "../../../../../../lib/system-audit";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import {
  AwardRow,
  AwardTemplateRow,
  DevEnrollmentRow,
  DevMarkRow,
  type AwardTemplateRec,
} from "../../../database/entities/entities";
import { awardIssued } from "../../../infra/topics";
import { teamsById, type Em } from "../functions/model";
import { getOrm } from "../../../database/orm";

/*
 * Automatic award grants (row 2.34). An award template may carry a rule — an attendance
 * streak, a goal achieved, a grading passed — and the matching event issues it by itself.
 * Each grant carries the trigger's own key (`streak:<event>`, `goal:<goal>`,
 * `grading:<candidate>`), unique per template and athlete (`awards_auto_once_idx`), so an
 * at-least-once redelivery grants nothing twice. Only active templates fire.
 */

/** A grant made inside a transaction, published after commit by `publishAutoGrants`. */
export interface AutoGrant {
  awardId: string;
  athleteId: string;
  templateName: string;
  level: string | null;
  issuedAt: string;
  scopePath: string;
  trigger: AwardAutoTrigger;
}

const AUTOMATIC = "Automatic";

/** Active templates whose rule fires on `trigger`, with the parsed rule. */
export async function templatesFor<T extends AwardAutoTrigger>(
  em: Em,
  trigger: T,
): Promise<{ t: AwardTemplateRec; rule: Extract<AwardAutoRule, { trigger: T }> }[]> {
  const rows = await em.find(AwardTemplateRow, { active: true, autoRule: { $ne: null } });
  return rows.flatMap((t) => {
    const rule = parseAwardAutoRule(t.autoRule);
    if (!rule || typeof rule === "string" || rule.trigger !== trigger) return [];
    return [{ t, rule: rule as Extract<AwardAutoRule, { trigger: T }> }];
  });
}

/** The template's sport, when it names one, must be one the athlete plays. */
async function sportFits(em: Em, t: AwardTemplateRec, athleteId: string): Promise<boolean> {
  if (!t.sportKey) return true;
  const ens = await em.find(
    DevEnrollmentRow,
    { athleteId: athleteId as never, endedOn: null },
    { filters: { scope: false } },
  );
  return ens.some((e) => e.sportKey === t.sportKey);
}

/**
 * Issue `t` to the athlete under `autoKey` unless that key was already granted. Returns the
 * grant to publish, or null when nothing new was issued. Runs inside the caller's withTenant.
 */
export async function grantAuto(
  em: Em,
  tenantId: string,
  input: {
    t: AwardTemplateRec;
    trigger: AwardAutoTrigger;
    athleteId: string;
    teamId: string | null;
    level: string | null;
    reason: string | null;
    autoKey: string;
    by: { userId: string | null; name: string };
    at: Date;
  },
): Promise<AutoGrant | null> {
  const seen = await em.findOne(AwardRow, {
    templateId: input.t.id as never,
    athleteId: input.athleteId as never,
    autoKey: input.autoKey,
  });
  if (seen) return null;
  if (!(await sportFits(em, input.t, input.athleteId))) return null;
  const level =
    input.level && input.t.levels.some((l) => l.toLowerCase() === input.level!.toLowerCase())
      ? input.level
      : null;
  const x = em.create(AwardRow, {
    id: newPublicId("award"),
    tenantId: tenantId as never,
    templateId: input.t.id,
    athleteId: input.athleteId as never,
    teamId: (input.teamId ?? null) as never,
    level,
    period: null,
    reason: input.reason,
    issuedAt: input.at,
    issuedBy: (input.by.userId ?? null) as never,
    issuedByName: input.by.userId ? input.by.name : AUTOMATIC,
    revokedAt: null,
    revokedReason: null,
    autoKey: input.autoKey,
  });
  const team = input.teamId ? (await teamsById(em, [input.teamId])).get(input.teamId) : undefined;
  return {
    awardId: x.id as string,
    athleteId: input.athleteId,
    templateName: input.t.name,
    level,
    issuedAt: input.at.toISOString(),
    scopePath: team?.scopePath ?? "",
    trigger: input.trigger,
  };
}

/** After commit: `award-issued` (the family is told), a system audit row, a live change. */
export async function publishAutoGrants(
  tenantId: string,
  grants: readonly AutoGrant[],
): Promise<void> {
  for (const g of grants) {
    await awardIssued.publish({
      version: 1,
      dedupeKey: `award-issued:${g.awardId}`,
      tenantId,
      kind: "issued",
      awardId: g.awardId,
      athleteId: g.athleteId,
      templateName: g.templateName,
      level: g.level,
      occurredAt: g.issuedAt,
    });
    await auditRecorded.publish(
      systemAuditMessage(tenantId, "Automatic awards", {
        action: "award.issued",
        scopePath: g.scopePath,
        target: {
          type: "award",
          id: g.awardId,
          label: g.templateName,
          athleteId: g.athleteId,
        },
        changes: [{ field: "trigger", after: g.trigger, class: "internal" }],
        dedupeKey: `audit:award-issued:${g.awardId}`,
      }),
    );
    await announce(
      recordChanged.publish(recordChange(tenantId, g.scopePath, "award", g.awardId, "create")),
    );
  }
}

/**
 * A register was saved: athletes whose unbroken run of attended sessions reaches a streak
 * template's multiple *on this register* get that award. Only this register's milestone fires,
 * so turning a rule on never back-fills old streaks.
 */
export async function grantStreakAwards(
  tenantId: string,
  input: { eventId: string; teamId: string },
): Promise<void> {
  const grants = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const rules = await templatesFor(em, "attendance_streak");
    if (!rules.length) return [];
    const roster = await em.find(
      DevEnrollmentRow,
      { teamId: input.teamId as never, endedOn: null },
      { filters: { scope: false } },
    );
    const out: AutoGrant[] = [];
    const at = new Date();
    for (const e of roster) {
      const marks = (await em.find(DevMarkRow, { athleteId: e.athleteId as never })).map((m) => ({
        eventId: m.eventId as string,
        attended: m.attended,
        at: m.at.getTime(),
      }));
      for (const { t, rule } of rules) {
        if (!streakMilestones(marks, rule.sessions).includes(input.eventId)) continue;
        const g = await grantAuto(em, tenantId, {
          t,
          trigger: "attendance_streak",
          athleteId: e.athleteId as string,
          teamId: e.teamId as string,
          level: null,
          reason: `${rule.sessions} sessions in a row`,
          autoKey: `streak:${input.eventId}`,
          by: { userId: null, name: AUTOMATIC },
          at,
        });
        if (g) out.push(g);
      }
    }
    await em.flush();
    return out;
  });
  await publishAutoGrants(tenantId, grants);
}

/** A goal was achieved: templates with a `goal_achieved` rule issue once per goal. */
export async function grantGoalAwards(
  tenantId: string,
  input: { goalId: string; athleteId: string; title: string; teamId: string | null },
): Promise<void> {
  const grants = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const out: AutoGrant[] = [];
    for (const { t } of await templatesFor(em, "goal_achieved")) {
      const g = await grantAuto(em, tenantId, {
        t,
        trigger: "goal_achieved",
        athleteId: input.athleteId,
        teamId: input.teamId,
        level: null,
        reason: input.title,
        autoKey: `goal:${input.goalId}`,
        by: { userId: null, name: AUTOMATIC },
        at: new Date(),
      });
      if (g) out.push(g);
    }
    await em.flush();
    return out;
  });
  await publishAutoGrants(tenantId, grants);
}

/**
 * A grading was passed: templates with a `grade_passed` rule matching the grade reached issue
 * once per candidate. Runs inside the grading's own transaction; publish after commit.
 */
export async function grantGradeAwards(
  em: Em,
  tenantId: string,
  input: {
    candidateId: string;
    athleteId: string;
    teamId: string;
    toGrade: string;
    sessionTitle: string;
    by: { userId: string; name: string };
    at: Date;
  },
): Promise<AutoGrant[]> {
  const out: AutoGrant[] = [];
  for (const { t, rule } of await templatesFor(em, "grade_passed")) {
    if (!gradeRuleMatches(rule, input.toGrade)) continue;
    const g = await grantAuto(em, tenantId, {
      t,
      trigger: "grade_passed",
      athleteId: input.athleteId,
      teamId: input.teamId,
      level: input.toGrade,
      reason: input.sessionTitle,
      autoKey: `grading:${input.candidateId}`,
      by: input.by,
      at: input.at,
    });
    if (g) out.push(g);
  }
  return out;
}
