import { fromPublicId, toPublicId, tryFromPublicId, uuidv7, withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";
import { info } from "encore.dev/log";

import { coded } from "../../lib/errors";
import { getOrm } from "./orm";

/*
 * The operator in-app inbox: platform notices (ACA-2271, CTO 25 Nov). A notice for a platform
 * operator that belongs to no academy (migration 28, `operator_notifications`: no tenant, no RLS,
 * isolation in code). Every endpoint is internal (never exposed) and names the operator; support
 * serves the operator's own notices in the Ops app, taking the operator from the support session.
 *
 *   POST /internal/notifications/operator-notices        deliverOperatorNotices: the platform-level
 *                                                        intent (kind + numbers) to some operators,
 *                                                        once per (operator, dedupeKey)
 *   POST /internal/notifications/operator-notices/list   listOperatorNotices: one operator's notices,
 *                                                        newest first, worded in their language
 *   POST /internal/notifications/operator-notices/read   markOperatorNotices: mark some or all read
 *
 * The first kind is the AI platform budget alert (services/platform/ai/budget-alerts.ts), sent here
 * and by email. A notice keeps numbers and codes only (month, threshold, spend, ceiling): never an
 * academy, a member, a child or a question; the words are made on read (en, ar, ru). Logs carry
 * counts only, never a user id.
 */

/** Platform-level intent kinds (a notice that belongs to no academy). */
export type OperatorNoticeKind = "ai_budget_alert";
export const OPERATOR_NOTICE_KINDS: readonly OperatorNoticeKind[] = ["ai_budget_alert"];

/** The AI platform budget alert's numbers (the same figures as the email and the log line). */
export interface AiBudgetAlertParams {
  /** YYYY-MM (UTC). */
  month: string;
  /** 80 or 100 (per cent of the ceiling). */
  threshold: number;
  /** This month's platform AI spend, integer micro-US$. */
  spendMicros: number;
  /** `ai.budget.monthlyCapMicros`, integer micro-US$. */
  capMicros: number;
}

export interface DeliverOperatorNoticesRequest {
  kind: OperatorNoticeKind;
  /** Operators' identity user ids (`usr_…`); at most `MAX_RECIPIENTS`. */
  userIds: string[];
  /** One notice per (operator, key): a retried deliver adds nothing. */
  dedupeKey: string;
  params: AiBudgetAlertParams;
}

export interface DeliverOperatorNoticesResult {
  /** Notices added now (a repeat of the same key adds 0). */
  created: number;
}

export interface OperatorNotice {
  /** `ntf_…` */
  id: string;
  kind: OperatorNoticeKind;
  title: string;
  body: string;
  /** Where the notice leads in the Ops app (a relative path), or null. */
  href: string | null;
  createdAt: string;
  readAt: string | null;
}

export interface ListOperatorNoticesRequest {
  userId: string;
  /** The reader's language (en, ar, ru; anything else: en). */
  locale?: string;
  /** 1 … 100 (default 50). */
  limit?: number;
}

export interface ListOperatorNoticesResult {
  notices: OperatorNotice[];
  /** Unread notices in total (the badge), not only those in this page. */
  unread: number;
}

export interface MarkOperatorNoticesRequest {
  userId: string;
  /** Notice ids (`ntf_…`) to mark read; absent with `all: true` marks every unread notice. */
  ids?: string[];
  all?: boolean;
}

export interface MarkOperatorNoticesResult {
  marked: number;
}

export const MAX_RECIPIENTS = 200;
const MAX_IDS = 200;
const MAX_DEDUPE_KEY = 200;
/** Notices older than this are trimmed on deliver. */
export const OPERATOR_NOTICE_RETENTION_DAYS = 365;

const isKind = (k: string): k is OperatorNoticeKind =>
  (OPERATOR_NOTICE_KINDS as readonly string[]).includes(k);

const isWholeMicros = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

/** The budget alert's numbers once checked (threshold is 80 or 100). */
export type CleanBudgetParams = AiBudgetAlertParams & { threshold: 80 | 100 };

/** Pure: the budget alert's numbers, or null when they are not numbers and codes only. */
export function cleanBudgetParams(p: unknown): CleanBudgetParams | null {
  if (!p || typeof p !== "object") return null;
  const r = p as Record<string, unknown>;
  if (typeof r.month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(r.month)) return null;
  if (r.threshold !== 80 && r.threshold !== 100) return null;
  if (!isWholeMicros(r.spendMicros) || !isWholeMicros(r.capMicros)) return null;
  return {
    month: r.month,
    threshold: r.threshold,
    spendMicros: r.spendMicros,
    capMicros: r.capMicros,
  };
}

/** US$ with two decimals from integer micro-US$ (display only; integer arithmetic). */
export function usdFromMicros(micros: number): string {
  const cents = Math.floor(Math.max(0, Math.trunc(micros)) / 10_000);
  const whole = Math.floor(cents / 100).toLocaleString("en-US");
  return `${whole}.${String(cents % 100).padStart(2, "0")}`;
}

type Lang = "en" | "ar" | "ru";
const lang = (locale: string | null | undefined): Lang => {
  const l = (locale ?? "").toLowerCase().split(/[-_]/)[0];
  return l === "ar" || l === "ru" ? l : "en";
};

/** Pure: the budget alert's words in the reader's language. Numbers only. */
export function budgetNoticeCopy(
  p: AiBudgetAlertParams,
  locale: string | null | undefined,
): { title: string; body: string } {
  const pct = p.capMicros > 0 ? Math.floor((p.spendMicros * 100) / p.capMicros) : 0;
  const spend = usdFromMicros(p.spendMicros);
  const cap = usdFromMicros(p.capMicros);
  const full = p.threshold >= 100;
  switch (lang(locale)) {
    case "ar":
      return full
        ? {
            title: "نفدت ميزانية الذكاء الاصطناعي للمنصة لهذا الشهر",
            body: `إنفاق المنصة على الذكاء الاصطناعي لشهر ${p.month}: ${spend} دولار أمريكي من ${cap} دولار أمريكي (${pct}%). تُرفض الأسئلة الجديدة حتى اليوم الأول من الشهر (UTC) أو حتى يُرفع الحد في صفحة Flags.`,
          }
        : {
            title: "استُخدم 80% من ميزانية الذكاء الاصطناعي للمنصة لهذا الشهر",
            body: `إنفاق المنصة على الذكاء الاصطناعي لشهر ${p.month}: ${spend} دولار أمريكي من ${cap} دولار أمريكي (${pct}%). تتوقف الأسئلة الجديدة عند 100% حتى اليوم الأول من الشهر (UTC) أو حتى يُرفع الحد في صفحة Flags.`,
          };
    case "ru":
      return full
        ? {
            title: "Месячный бюджет платформы на ИИ исчерпан",
            body: `Расходы платформы на ИИ за ${p.month}: ${spend} долл. США из ${cap} долл. США (${pct}%). Новые вопросы к ИИ отклоняются до 1-го числа (UTC) или до повышения лимита на странице Flags.`,
          }
        : {
            title: "Использовано 80% месячного бюджета платформы на ИИ",
            body: `Расходы платформы на ИИ за ${p.month}: ${spend} долл. США из ${cap} долл. США (${pct}%). При 100% новые вопросы к ИИ останавливаются до 1-го числа (UTC) или до повышения лимита на странице Flags.`,
          };
    default:
      return full
        ? {
            title: "This month's platform AI budget is used up",
            body: `Platform AI spend for ${p.month}: US$${spend} of US$${cap} (${pct}%). New AI questions are refused until the 1st (UTC), or until the limit is raised in Flags.`,
          }
        : {
            title: "80% of this month's platform AI budget used",
            body: `Platform AI spend for ${p.month}: US$${spend} of US$${cap} (${pct}%). New AI questions stop at 100% until the 1st (UTC), or until the limit is raised in Flags.`,
          };
  }
}

/** Where each kind leads in the Ops app. */
const HREF: Record<OperatorNoticeKind, string> = { ai_budget_alert: "/ai-spend" };

/** Pure: a stored notice worded for the reader; null when its params no longer read. */
export function renderOperatorNotice(
  row: {
    id: string;
    kind: string;
    params: unknown;
    created_at: Date | string;
    read_at: Date | string | null;
  },
  locale: string | null | undefined,
): OperatorNotice | null {
  if (!isKind(row.kind)) return null;
  const params = cleanBudgetParams(
    typeof row.params === "string" ? (JSON.parse(row.params) as unknown) : row.params,
  );
  if (!params) return null;
  const copy = budgetNoticeCopy(params, locale);
  const iso = (d: Date | string) => (d instanceof Date ? d : new Date(d)).toISOString();
  return {
    id: toPublicId("notification", row.id),
    kind: row.kind,
    title: copy.title,
    body: copy.body,
    href: HREF[row.kind],
    createdAt: iso(row.created_at),
    readAt: row.read_at === null ? null : iso(row.read_at),
  };
}

/** An operator's user id → its uuid, or `invalid_input`. */
function operatorUuid(userId: string): string {
  const u = tryFromPublicId("user", userId);
  if (!u) throw coded.invalidArgument("invalid_id", "userId must be a user id.");
  return u;
}

/** Record the notices (no inbox send beyond the row: the Ops app reads it). */
export async function deliverOperatorNoticesImpl(
  req: DeliverOperatorNoticesRequest,
): Promise<DeliverOperatorNoticesResult> {
  if (!isKind(req.kind)) throw coded.invalidArgument("invalid_input", "Unknown notice kind.");
  const params = cleanBudgetParams(req.params);
  if (!params)
    throw coded.invalidArgument("invalid_input", "A notice carries numbers and codes only.");
  const key = (req.dedupeKey ?? "").trim();
  if (key.length === 0 || key.length > MAX_DEDUPE_KEY)
    throw coded.invalidArgument("invalid_input", "dedupeKey must be 1 to 200 characters.");
  if (req.userIds.length > MAX_RECIPIENTS)
    throw coded.invalidArgument("invalid_input", `At most ${MAX_RECIPIENTS} operators a call.`);
  const users = [...new Set(req.userIds.map(operatorUuid))];
  if (users.length === 0) return { created: 0 };
  const json = JSON.stringify(params);
  const created = await withGlobal(await getOrm(), async (em) => {
    let n = 0;
    for (const u of users) {
      const rows = await em.execute<{ id: string }[]>(
        `INSERT INTO operator_notifications (id, user_id, kind, params, dedupe_key, created_at)
         VALUES (?, ?::uuid, ?, ?::jsonb, ?, now())
         ON CONFLICT (user_id, dedupe_key) DO NOTHING
         RETURNING id::text AS id`,
        [uuidv7(), u, req.kind, json, key],
      );
      n += rows.length;
    }
    await em.execute(
      `DELETE FROM operator_notifications
        WHERE created_at < now() - make_interval(days => ?)`,
      [OPERATOR_NOTICE_RETENTION_DAYS],
    );
    return n;
  });
  info("operator notices recorded", { kind: req.kind, operators: users.length, created });
  return { created };
}

/** One operator's notices, newest first, and their unread count. */
export async function listOperatorNoticesImpl(
  req: ListOperatorNoticesRequest,
): Promise<ListOperatorNoticesResult> {
  const u = operatorUuid(req.userId);
  const limit = Math.min(Math.max(Math.trunc(req.limit ?? 50), 1), 100);
  return withGlobal(await getOrm(), async (em) => {
    const rows = await em.execute<
      {
        id: string;
        kind: string;
        params: unknown;
        created_at: Date | string;
        read_at: Date | string | null;
      }[]
    >(
      `SELECT id::text AS id, kind, params, created_at, read_at
         FROM operator_notifications
        WHERE user_id = ?::uuid
        ORDER BY created_at DESC, id DESC
        LIMIT ?`,
      [u, limit],
    );
    const unread = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM operator_notifications
        WHERE user_id = ?::uuid AND read_at IS NULL`,
      [u],
    );
    return {
      notices: rows
        .map((r) => renderOperatorNotice(r, req.locale))
        .filter((n): n is OperatorNotice => n !== null),
      unread: unread[0]?.n ?? 0,
    };
  });
}

/** Mark one operator's notices read (named ids, or `all`). Idempotent. */
export async function markOperatorNoticesImpl(
  req: MarkOperatorNoticesRequest,
): Promise<MarkOperatorNoticesResult> {
  const u = operatorUuid(req.userId);
  const all = req.all === true;
  const ids = req.ids ?? [];
  if (!all && ids.length === 0) return { marked: 0 };
  if (ids.length > MAX_IDS)
    throw coded.invalidArgument("invalid_input", `At most ${MAX_IDS} notices a call.`);
  const uuids = all
    ? []
    : ids.map((id) => {
        const v = tryFromPublicId("notification", id);
        if (!v) throw coded.invalidArgument("invalid_id", "ids must be notice ids.");
        return v;
      });
  return withGlobal(await getOrm(), async (em) => {
    const rows = all
      ? await em.execute<{ id: string }[]>(
          `UPDATE operator_notifications SET read_at = now()
            WHERE user_id = ?::uuid AND read_at IS NULL
            RETURNING id::text AS id`,
          [u],
        )
      : await em.execute<{ id: string }[]>(
          `UPDATE operator_notifications SET read_at = now()
            WHERE user_id = ?::uuid AND read_at IS NULL AND id = ANY(?::uuid[])
            RETURNING id::text AS id`,
          [u, `{${uuids.join(",")}}`],
        );
    return { marked: rows.length };
  });
}

/** Account erasure: delete the operator's notices (numbers only, but linked to them). */
export async function eraseOperatorNotices(userId: string): Promise<number> {
  const u = fromPublicId("user", userId);
  return withGlobal(await getOrm(), async (em) => {
    const rows = await em.execute<{ id: string }[]>(
      `DELETE FROM operator_notifications WHERE user_id = ?::uuid RETURNING id::text AS id`,
      [u],
    );
    return rows.length;
  });
}

export const deliverOperatorNotices = api(
  { expose: false, method: "POST", path: "/internal/notifications/operator-notices" },
  async (req: DeliverOperatorNoticesRequest): Promise<DeliverOperatorNoticesResult> =>
    deliverOperatorNoticesImpl(req),
);

export const listOperatorNotices = api(
  { expose: false, method: "POST", path: "/internal/notifications/operator-notices/list" },
  async (req: ListOperatorNoticesRequest): Promise<ListOperatorNoticesResult> =>
    listOperatorNoticesImpl(req),
);

export const markOperatorNotices = api(
  { expose: false, method: "POST", path: "/internal/notifications/operator-notices/read" },
  async (req: MarkOperatorNoticesRequest): Promise<MarkOperatorNoticesResult> =>
    markOperatorNoticesImpl(req),
);
