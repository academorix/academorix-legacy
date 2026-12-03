/*
 * Term report drafts (plan ai-full-scope §11 "ready to review", phases plan item 9), the pure
 * rules. Operator-triggered for one academy and one term (no cron), flag `ai.workflows.termReports`
 * (off everywhere, tenant-overridable). For each coach of a team: one AI draft per athlete on
 * their teams who has AI consent, kept as the COACH's draft (`ai_drafts`, asker = the coach),
 * never sent to a family. When the coach's batch is done, one "ready to review" notification:
 * the push names no child and no count of a child's anything, only that drafts are ready.
 * No Encore.
 */

export const TERM_REPORTS_FLAG = "ai.workflows.termReports";
export const TERM_REPORT_CAPABILITY = "workflow.term-report";
export const TERM_REPORT_PURPOSE = "ai.workflow.term_report";
export const TERM_REPORT_KIND = "term_report";
export const TERM_REPORT_NOTIFICATION = "ai_term_drafts_ready" as const;

/** A term key the operator names the run with: "2026-T1", "2026-autumn", "2026-27-S1". */
export const TERM_KEY = /^[0-9]{4}(-[A-Za-z0-9]{1,12}){1,2}$/;

export const isTermKey = (v: unknown): v is string => typeof v === "string" && TERM_KEY.test(v);

/** The run's period for one coach (unique with the athlete: a re-run writes nothing). */
export const termPeriod = (termKey: string, coachUserUuid: string) => `${termKey}:${coachUserUuid}`;

/** Coach roles on a team that get term report drafts. */
const DRAFTING = new Set(["head_coach", "coach"]);

/** Each coach (user id) and the teams they coach, from the team snapshots. */
export function coachesOf(
  teams: readonly {
    teamId: string;
    status: string;
    coaches: { userId: string | null; role: string }[];
  }[],
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const t of teams) {
    if (t.status !== "active") continue;
    for (const c of t.coaches)
      if (c.userId && DRAFTING.has(c.role))
        out.set(c.userId, [...new Set([...(out.get(c.userId) ?? []), t.teamId])]);
  }
  return out;
}

export const TERM_REPORT_TASK =
  "Write a short end-of-term report draft for this athlete's coach to review and edit before sharing: attendance, how their recorded skills look, and the goals they are working on, with one or two encouraging next steps. Three short paragraphs at most. Use only the facts given.";

type Locale = "en" | "ar" | "ru";

const COPY: Record<
  Locale,
  { pushTitle: string; pushBody: string; inboxTitle: string; inboxBody: (n: number) => string }
> = {
  en: {
    pushTitle: "Term report drafts are ready to review",
    pushBody: "Open Academorix to review them.",
    inboxTitle: "Term report drafts (Academorix AI)",
    inboxBody: (n) =>
      n === 1
        ? "1 term report draft is ready for you to review and edit."
        : `${n} term report drafts are ready for you to review and edit.`,
  },
  // DRAFT for native read
  ar: {
    pushTitle: "مسودات تقارير الفصل جاهزة للمراجعة",
    pushBody: "افتح أكاديموريكس لمراجعتها.",
    inboxTitle: "مسودات تقارير الفصل (أكاديموريكس AI)",
    inboxBody: (n) => `عدد مسودات تقارير الفصل الجاهزة لمراجعتك وتعديلها: ${n}.`,
  },
  // DRAFT for native read
  ru: {
    pushTitle: "Черновики отчётов за четверть готовы к проверке",
    pushBody: "Откройте Academorix, чтобы проверить их.",
    inboxTitle: "Черновики отчётов за четверть (Academorix AI)",
    inboxBody: (n) => `Черновиков отчётов, готовых к проверке и правке: ${n}.`,
  },
};

export interface TermIntent {
  category: "schedule";
  kind: typeof TERM_REPORT_NOTIFICATION;
  dedupeKey: string;
  recipientUserId: string;
  title: string;
  body: string;
  channels: string[];
  data: { termKey: string; count: number };
}

/**
 * The coach's "ready to review" notification: an inbox row (how many drafts, no names) and a push
 * that says only that they are ready. Deduplicated on the term, so a re-run notifies nobody twice.
 */
export function termIntents(o: {
  coachUserId: string;
  termKey: string;
  count: number;
  locale: string;
}): TermIntent[] {
  const l: Locale = o.locale === "ar" || o.locale === "ru" ? o.locale : "en";
  const c = COPY[l];
  const base = {
    category: "schedule" as const,
    kind: TERM_REPORT_NOTIFICATION,
    recipientUserId: o.coachUserId,
    data: { termKey: o.termKey, count: o.count },
  };
  const key = `ai-term-reports:${o.termKey}:${o.coachUserId}`;
  return [
    {
      ...base,
      dedupeKey: `${key}:inbox`,
      title: c.inboxTitle,
      body: c.inboxBody(o.count),
      channels: ["in_app"],
    },
    { ...base, dedupeKey: `${key}:push`, title: c.pushTitle, body: c.pushBody, channels: ["push"] },
  ];
}
