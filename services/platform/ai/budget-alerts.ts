import { info, warn } from "encore.dev/log";
import { identity, notifications, support } from "~encore/clients";

import { assertFakesAllowed } from "../../lib/provider-mode";

/*
 * The platform spend ceiling's operator alert (CTO 2026-11-25, option A): at 80% and 100% of
 * `ai.budget.monthlyCapMicros`, once each per month (budget.ts keys it in
 * `ai_platform_budget_alerts`), an EMAIL to every operator on the roster whose capabilities include
 * `billing` or `platform_config`. The roster comes from support's internal `listOperators`, the
 * addresses from identity's internal `supportContacts` (no academy context; never stored), and the
 * mail goes through notifications' account door `sendTransactionalEmail` (root domain, no inbox,
 * Resend; unset under `encore test` = `skipped`). The same operators also get an in-app notice in
 * the Ops inbox (ACA-2271: notifications' internal `deliverOperatorNotices`, kind `ai_budget_alert`,
 * one per operator, month and threshold), and budget.ts logs `warn("ai platform budget alert")`
 * for the Better Stack log alert (the third channel). Numbers only: the percentage, the spend,
 * the ceiling and the month; never an academy, a member or a question. Best effort: a failure is
 * logged (counts and codes only, never an address) and never fails the AI call that crossed it.
 */

/** Roster capabilities that receive the alert (spend and platform configuration). */
export const BUDGET_ALERT_CAPABILITIES: ReadonlySet<string> = new Set([
  "billing",
  "platform_config",
]);

export interface BudgetAlert {
  /** YYYY-MM (UTC). */
  month: string;
  threshold: 80 | 100;
  spendMicros: number;
  capMicros: number;
}

export type SendStatus = "sent" | "failed" | "bounced" | "skipped";

export interface BudgetAlertDeps {
  operators: () => Promise<{ userId: string; capabilities: string[] }[]>;
  contacts: (
    userIds: string[],
  ) => Promise<{ userId: string; email: string; locale: string | null }[]>;
  send: (mail: {
    to: string;
    subject: string;
    html: string;
    text: string;
    idempotencyKey: string;
  }) => Promise<{ status: SendStatus }>;
  /** The Ops in-app inbox (ACA-2271): one notice per operator for this month and threshold. */
  inbox: (userIds: string[], alert: BudgetAlert) => Promise<{ created: number }>;
}

/** The inbox notice's dedupe key: one per operator, month and threshold. */
export const budgetNoticeKey = (a: BudgetAlert) => `ai-budget:${a.month}:${a.threshold}`;

/** Operators per inbox call (the endpoint's limit). */
const INBOX_CHUNK = 200;

const realDeps: BudgetAlertDeps = {
  operators: async () => (await support.listOperators()).operators,
  contacts: async (userIds) => (await identity.supportContacts({ userIds })).contacts,
  send: (mail) => notifications.sendTransactionalEmail(mail),
  inbox: async (userIds, a) => {
    let created = 0;
    for (let i = 0; i < userIds.length; i += INBOX_CHUNK)
      created += (
        await notifications.deliverOperatorNotices({
          kind: "ai_budget_alert",
          userIds: userIds.slice(i, i + INBOX_CHUNK),
          dedupeKey: budgetNoticeKey(a),
          params: {
            month: a.month,
            threshold: a.threshold,
            spendMicros: a.spendMicros,
            capMicros: a.capMicros,
          },
        })
      ).created;
    return { created };
  },
};

let depsOverride: Partial<BudgetAlertDeps> | null = null;

/** Tests only: replace some of the alert's collaborators (null restores the real ones). */
export function setBudgetAlertDepsForTests(d: Partial<BudgetAlertDeps> | null): void {
  if (d) assertFakesAllowed("setBudgetAlertDepsForTests");
  depsOverride = d;
}

/** US$ with two decimals from integer micro-US$ (display only; integer arithmetic). */
export function usd(micros: number): string {
  const cents = Math.floor(Math.max(0, Math.trunc(micros)) / 10_000);
  const whole = Math.floor(cents / 100).toLocaleString("en-US");
  return `${whole}.${String(cents % 100).padStart(2, "0")}`;
}

/** Whole per cent of the ceiling used (rounded down), for the body. */
export const percentUsed = (spend: number, cap: number): number =>
  cap > 0 ? Math.floor((Math.max(0, spend) * 100) / cap) : 0;

/** The alert in the operator's language (ar, else en). Numbers only. */
export function budgetAlertCopy(
  a: BudgetAlert,
  locale: string | null,
): { subject: string; text: string } {
  const pct = percentUsed(a.spendMicros, a.capMicros);
  const spend = usd(a.spendMicros);
  const cap = usd(a.capMicros);
  const full = a.threshold >= 100;
  if (locale === "ar")
    // DRAFT for native read
    return full
      ? {
          subject: "Academorix AI: نفدت ميزانية الذكاء الاصطناعي للمنصة لهذا الشهر",
          text: `بلغ إنفاق المنصة على الذكاء الاصطناعي لشهر ${a.month} نسبة ${pct}% من الحد الشهري: ${spend} دولار أمريكي من ${cap} دولار أمريكي. تُرفض الأسئلة الجديدة حتى اليوم الأول من الشهر (UTC) أو حتى يُرفع الحد في Ops ← Flags ‏(ai.budget.monthlyCapMicros).`,
        }
      : {
          subject: "Academorix AI: استُخدم 80% من ميزانية الذكاء الاصطناعي للمنصة لهذا الشهر",
          text: `بلغ إنفاق المنصة على الذكاء الاصطناعي لشهر ${a.month} نسبة ${pct}% من الحد الشهري: ${spend} دولار أمريكي من ${cap} دولار أمريكي. تتوقف الأسئلة الجديدة عند 100% حتى اليوم الأول من الشهر (UTC) أو حتى يُرفع الحد في Ops ← Flags ‏(ai.budget.monthlyCapMicros).`,
        };
  return full
    ? {
        subject: "Academorix AI: this month's platform AI budget is used up",
        text: `Platform AI spend for ${a.month} has reached ${pct}% of the monthly limit: US$${spend} of US$${cap}. New AI questions are refused until the 1st (UTC), or until the limit is raised in Ops → Flags (ai.budget.monthlyCapMicros).`,
      }
    : {
        subject: "Academorix AI: 80% of this month's platform AI budget used",
        text: `Platform AI spend for ${a.month} has reached ${pct}% of the monthly limit: US$${spend} of US$${cap}. New AI questions stop at 100% until the 1st (UTC), or until the limit is raised in Ops → Flags (ai.budget.monthlyCapMicros).`,
      };
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface BudgetAlertSent {
  userId: string;
  status: SendStatus;
}

const FAILED: { status: SendStatus } = { status: "failed" };

/**
 * Email one threshold's alert to the eligible operators and put it in their Ops inbox. Answers one
 * result per operator emailed (none for an operator without `billing` / `platform_config`). The
 * idempotency key (month, threshold, operator) makes a retried send a no-op at the provider, and
 * the inbox's dedupe key (month, threshold) a retried notice. Neither channel waits on the other's
 * failure. Never throws.
 */
export async function notifyBudgetAlert(a: BudgetAlert): Promise<BudgetAlertSent[]> {
  const deps: BudgetAlertDeps = { ...realDeps, ...depsOverride };
  const out: BudgetAlertSent[] = [];
  try {
    const ids = [
      ...new Set(
        (await deps.operators())
          .filter((o) => o.capabilities.some((c) => BUDGET_ALERT_CAPABILITIES.has(c)))
          .map((o) => o.userId),
      ),
    ];
    if (ids.length === 0) {
      warn("ai platform budget alert: no operator with billing or platform_config", {
        month: a.month,
        threshold: a.threshold,
      });
      return out;
    }
    try {
      const r = await deps.inbox(ids, a);
      info("ai platform budget alert in the operator inbox", {
        month: a.month,
        threshold: a.threshold,
        operators: ids.length,
        created: r.created,
      });
    } catch (e) {
      warn("ai platform budget alert not in the operator inbox", {
        month: a.month,
        threshold: a.threshold,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
    for (const c of await deps.contacts(ids)) {
      if (!ids.includes(c.userId)) continue;
      const copy = budgetAlertCopy(a, c.locale);
      let r: { status: SendStatus };
      try {
        r = await deps.send({
          to: c.email,
          subject: copy.subject,
          html: `<p>${escapeHtml(copy.text)}</p>`,
          text: copy.text,
          idempotencyKey: `ai-budget:${a.month}:${a.threshold}:${c.userId}`,
        });
      } catch {
        r = FAILED;
      }
      out.push({ userId: c.userId, status: r.status });
    }
    info("ai platform budget alert emailed", {
      month: a.month,
      threshold: a.threshold,
      operators: out.length,
      sent: out.filter((r) => r.status === "sent").length,
      skipped: out.filter((r) => r.status === "skipped").length,
      failed: out.filter((r) => r.status === "failed" || r.status === "bounced").length,
    });
  } catch (e) {
    warn("ai platform budget alert not emailed", {
      month: a.month,
      threshold: a.threshold,
      error: e instanceof Error ? e.message : "unknown",
    });
  }
  return out;
}
