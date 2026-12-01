/*
 * Scheduled AI workflows (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 9), the pure rules:
 * which workflows exist, their flags, the period a run belongs to (the idempotency key), who may
 * receive one, and the notification copy. No database, no Encore.
 *
 * Every workflow is OFF by default (its own flag, false everywhere, tenant-overridable) and runs
 * only for a member who opted in. One model call per recipient and period, through the engine
 * (kill switch, academy switch, cap, redaction, metering), as the member (identity's
 * `memberAuthData`, C10), so it reads exactly what they can see — a guardian's summary covers
 * their AI-consented children only, and an athlete under 18 gets nothing. The push never names
 * a child: it only says the text is ready; the text is in the recipient's inbox and kept as an
 * AI draft (90 days).
 */

export const WORKFLOW_KINDS = ["coach_brief", "family_weekly"] as const;
export type WorkflowKind = (typeof WORKFLOW_KINDS)[number];

export const isWorkflowKind = (v: unknown): v is WorkflowKind =>
  (WORKFLOW_KINDS as readonly unknown[]).includes(v);

/** Each workflow's own flag (packages/academorix/api/src/core/flags.ts), off everywhere. */
export const WORKFLOW_FLAG: Record<WorkflowKind, string> = {
  coach_brief: "ai.workflows.coachBrief",
  family_weekly: "ai.workflows.familyWeekly",
};

/**
 * What a member can opt in to (PUT /assistant/workflows/:kind): the scheduled workflows above
 * plus the operator-run term report drafts (term-reports.ts). Nothing runs for a member without
 * an opt-in row of that kind (DPIA addendum row 6: each recipient opts in, default off).
 */
export const OPT_IN_KINDS = [...WORKFLOW_KINDS, "term_report"] as const;
export type OptInKind = (typeof OPT_IN_KINDS)[number];

export const isOptInKind = (v: unknown): v is OptInKind =>
  (OPT_IN_KINDS as readonly unknown[]).includes(v);

/** Each opt-in's flag (term reports: `ai.workflows.termReports`), off everywhere. */
export const OPT_IN_FLAG: Record<OptInKind, string> = {
  ...WORKFLOW_FLAG,
  term_report: "ai.workflows.termReports",
};

/** Who may opt in, from the member's own grants: term reports are for staff (coaches). */
export const optInEligible = (kind: OptInKind, profile: { staff: boolean; family: boolean }) =>
  kind === "term_report" ? profile.staff : eligible(kind, profile);

/** The capability the engine meters and audits each run as. */
export const WORKFLOW_CAPABILITY: Record<WorkflowKind, string> = {
  coach_brief: "workflow.coach-brief",
  family_weekly: "workflow.family-weekly",
};

/** identity.memberAuthData's purpose for each workflow. */
export const WORKFLOW_PURPOSE: Record<WorkflowKind, string> = {
  coach_brief: "ai.workflow.coach_brief",
  family_weekly: "ai.workflow.family_weekly",
};

/** The notification kind (category `schedule`) each workflow delivers with. */
export const WORKFLOW_NOTIFICATION: Record<WorkflowKind, "ai_brief_ready" | "ai_weekly_ready"> = {
  coach_brief: "ai_brief_ready",
  family_weekly: "ai_weekly_ready",
};

/** Who a workflow is for, from the member's own grants (agent/profile.ts). */
export function eligible(
  kind: WorkflowKind,
  profile: { staff: boolean; family: boolean },
): boolean {
  return kind === "coach_brief" ? profile.staff : profile.family;
}

/** The period a run belongs to: the UTC day for the brief, the ISO week for the weekly summary. */
export function periodKey(kind: WorkflowKind, now: Date): string {
  if (kind === "coach_brief") return now.toISOString().slice(0, 10);
  // ISO 8601 week: the week with the year's first Thursday is week 1.
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** Why a run sent nothing (stored on the run row; a word, never text). */
export const SKIP_REASONS = [
  "ai_off",
  "minor",
  "not_member",
  "not_eligible",
  "nothing_to_say",
  "held",
  // The member's AI permissions or the academy's ceiling turned scheduled briefs off (§14).
  "not_permitted",
  // The academy's data region refuses AI (ACA-2747, residency.ts): unknown, closed or elsewhere.
  "residency",
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

/** Whether built facts give the model anything to write about (no call otherwise). */
export function hasSomethingToSay(kind: WorkflowKind, facts: unknown): boolean {
  if (!facts || typeof facts !== "object") return false;
  const f = facts as { today?: unknown[]; nextSevenDays?: unknown[]; children?: unknown[] };
  const any = (v: unknown) => Array.isArray(v) && v.length > 0;
  // coachDayContext / familyWeekContext (context.ts): sessions to brief on; consented children.
  if (kind === "coach_brief") return any(f.today) || any(f.nextSevenDays);
  return any(f.children);
}

/** The inbox body: the checked text, capped (the inbox may name a child, as today). */
export const INBOX_BODY_MAX = 1_200;

type Copy = { pushTitle: string; pushBody: string; inboxTitle: string };

/**
 * Notification copy per workflow and language. The push says only that the text is ready —
 * never a child's name, a number or a detail. ar / ru are DRAFT for native read.
 */
export const WORKFLOW_COPY: Record<WorkflowKind, Record<"en" | "ar" | "ru", Copy>> = {
  coach_brief: {
    en: {
      pushTitle: "Your morning brief is ready",
      pushBody: "Open Academorix to read it.",
      inboxTitle: "Morning brief (Academorix AI draft)",
    },
    // DRAFT for native read
    ar: {
      pushTitle: "موجزك الصباحي جاهز",
      pushBody: "افتح Academorix لقراءته.",
      inboxTitle: "الموجز الصباحي (مسودة من ذكاء Academorix الاصطناعي)",
    },
    // DRAFT for native read
    ru: {
      pushTitle: "Ваша утренняя сводка готова",
      pushBody: "Откройте Academorix, чтобы прочитать её.",
      inboxTitle: "Утренняя сводка (черновик ИИ Academorix)",
    },
  },
  family_weekly: {
    en: {
      pushTitle: "Your weekly summary is ready",
      pushBody: "Open Academorix to read it.",
      inboxTitle: "Weekly summary (Academorix AI draft)",
    },
    // DRAFT for native read
    ar: {
      pushTitle: "ملخصك الأسبوعي جاهز",
      pushBody: "افتح Academorix لقراءته.",
      inboxTitle: "الملخص الأسبوعي (مسودة من ذكاء Academorix الاصطناعي)",
    },
    // DRAFT for native read
    ru: {
      pushTitle: "Ваша недельная сводка готова",
      pushBody: "Откройте Academorix, чтобы прочитать её.",
      inboxTitle: "Недельная сводка (черновик ИИ Academorix)",
    },
  },
};

export interface WorkflowIntent {
  category: "schedule";
  kind: "ai_brief_ready" | "ai_weekly_ready";
  dedupeKey: string;
  recipientUserId: string;
  title: string;
  body: string;
  channels: string[];
  data: { draftId: string; periodKey: string };
}

/**
 * The two intents one run sends: the inbox row with the text (in-app only) and a push that only
 * says it is ready (push only). Both deduped on the run's period, so a retried run sends nothing.
 */
export function workflowIntents(o: {
  kind: WorkflowKind;
  recipientUserId: string;
  locale: string;
  periodKey: string;
  draftId: string;
  text: string;
}): WorkflowIntent[] {
  const copy =
    WORKFLOW_COPY[o.kind][(["en", "ar", "ru"] as const).find((l) => l === o.locale) ?? "en"];
  const base = {
    category: "schedule" as const,
    kind: WORKFLOW_NOTIFICATION[o.kind],
    recipientUserId: o.recipientUserId,
    data: { draftId: o.draftId, periodKey: o.periodKey },
  };
  const key = `ai-workflow:${o.kind}:${o.periodKey}:${o.recipientUserId}`;
  const text = o.text.trim();
  return [
    {
      ...base,
      dedupeKey: `${key}:inbox`,
      title: copy.inboxTitle,
      body:
        [...text].length > INBOX_BODY_MAX
          ? `${[...text].slice(0, INBOX_BODY_MAX - 1).join("")}…`
          : text,
      channels: ["in_app"],
    },
    {
      ...base,
      dedupeKey: `${key}:push`,
      title: copy.pushTitle,
      body: copy.pushBody,
      channels: ["push"],
    },
  ];
}
