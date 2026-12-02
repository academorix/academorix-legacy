import {
  ENTITLEMENT_NOTICE_COPY,
  ENTITLEMENT_NOTICE_KEY,
  entitlementCopyKey,
  entitlementNoticeCopy,
} from "@academorix/domain";
import { EMAIL_LOCALES, type EmailLocale } from "@academorix/emails";
import type { EntityManager } from "@mikro-orm/postgresql";

import { batchScope } from "../functions/batch-reads.function";
import { formatInstant, type FamilyContext } from "../functions/family-copy.function";
import { publishedPlatformCopy } from "../functions/platform-copy.function";
import { NOTIFICATION_TEMPLATES } from "../functions/templates.function";

/*
 * Backlog 2.47 (§10.11): an academy's own wording for a catalogue notification, per channel and
 * language. Copy is plain text with `{{variable}}` slots; each key allows only the variables
 * listed below (a save naming another one is refused). The published copy replaces the
 * producer's text for push / SMS / WhatsApp and the email headline / intro; no override (or
 * none for the recipient's language) means the producer's text, unchanged.
 */

// A literal union (not `typeof …[number]`): Encore's parser reads it on the wire type.
export type CopyChannel = "push" | "sms" | "whatsapp" | "email";
export const COPY_CHANNELS: readonly CopyChannel[] = ["push", "sms", "whatsapp", "email"];
export const COPY_LOCALES = EMAIL_LOCALES;
export const SUBJECT_MAX = 120;
export const BODY_MAX = 1000;

/** Variables every key may use, with the sample the console preview renders. */
const COMMON: Record<string, string> = {
  academyName: "Riverside Academy",
  defaultTitle: "The standard title",
  defaultBody: "The standard message.",
};

const SESSION = {
  title: "U12 Training",
  startsAt: "2026-10-20 17:00",
  venue: "Pitch 2",
};

/** Per key: the intent `data` fields an academy may place in its copy (+ preview samples). */
export const TEMPLATE_VARIABLES: Record<string, Record<string, string>> = {
  "schedule.session_changed": { ...SESSION, previousStartsAt: "2026-10-20 16:00" },
  "schedule.session_cancelled": { ...SESSION, reason: "Pitch closed" },
  "rsvp.rsvp_reminder": { title: SESSION.title, startsAt: SESSION.startsAt },
  "attendance.marked_absent": { title: "Session" },
  "payments.payment_due": { number: "INV-0042", dueOn: "2026-11-01" },
  "payments.payment_failed": { number: "INV-0042" },
  "payments.payment_received": { number: "INV-0042" },
  "documents.document_expiring": { documentLabel: "Medical form", expiresOn: "2026-11-01" },
  "documents.document_rejected": { documentLabel: "Medical form" },
  "documents.signature_requested": { documentLabel: "Consent form" },
  // One booking notice per booking: the seat fields always; a funded booking (spec 058 E.29,
  // built-in copy in en / ar / ru) adds units, deadline and amount. An academy may override it.
  "schedule.booking_confirmed": {
    title: SESSION.title,
    startsAt: SESSION.startsAt,
    units: "1",
    deadline: "2026-10-19 17:00",
    amount: "AED 180.00",
  },
  "schedule.booking_cancelled": { title: SESSION.title, startsAt: SESSION.startsAt, units: "1" },
  "schedule.booking_changed": { units: "1" },
  "payments.session_units_low": { available: "2" },
  "payments.session_allowance_renewed": { units: "8", cycleEnd: "2026-11-30" },
  "payments.extra_session_approval": { amount: "AED 180.00" },
  "payments.extra_session_charged": { amount: "AED 180.00" },
};

/** Spec 058 E.29: the session-units notices carry built-in copy in en / ar / ru. */
const BUILT_IN_COPY_KEYS = new Set(Object.values(ENTITLEMENT_NOTICE_KEY));

export const isCatalogueKey = (key: string) => NOTIFICATION_TEMPLATES.some((t) => t.key === key);

export const variablesOf = (key: string): Record<string, string> => ({
  ...COMMON,
  ...TEMPLATE_VARIABLES[key],
});

const SLOT = /\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g;

/** Variables a text names that the key does not allow (empty = valid). */
export function unknownVariables(key: string, ...texts: (string | null | undefined)[]): string[] {
  const allowed = variablesOf(key);
  const bad = new Set<string>();
  for (const t of texts)
    for (const [, name = ""] of (t ?? "").matchAll(SLOT)) if (!(name in allowed)) bad.add(name);
  return [...bad].sort();
}

/** `2026-10-20T17:00:00Z` → `2026-10-20 17:00`, the way producers print a time. */
const plain = (v: unknown): string | null => {
  if (typeof v === "number") return String(v);
  if (typeof v !== "string") return null;
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) ? v.slice(0, 16).replace("T", " ") : v;
};

/**
 * Fill `{{slots}}`; a slot without a value renders empty (never the raw braces). With `local`
 * (U3), an ISO instant is shown in the academy's time zone and the recipient's language instead
 * of the raw UTC slice.
 */
export function fill(text: string, vars: Record<string, unknown>, local?: FamilyContext): string {
  return text
    .replace(SLOT, (_, name: string) => {
      const v = vars[name];
      if (local && typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v))
        return formatInstant(v, local);
      return plain(v) ?? "";
    })
    .trim();
}

export interface CopyRow {
  locale: string;
  subject: string | null;
  body: string;
}

export interface CopySource {
  category: string;
  kind: string;
  title: string;
  body: string;
  data: unknown;
}

/**
 * ACA-368: keys whose copy is filled from the common slots and the key's own list only, never from
 * another `data` field. A team family's goal push names no child: even a row stored without the
 * save check (`unknownVariables`, which already refuses any other slot) can't place the scorer's
 * name or athlete id.
 */
export const LISTED_VARIABLES_ONLY: ReadonlySet<string> = new Set(["schedule.match_goal"]);

/** The notice's `data` an academy's copy may read for this key. */
function copyData(key: string, data: unknown): Record<string, unknown> {
  if (typeof data !== "object" || data === null) return {};
  const entries = Object.entries(data);
  if (!LISTED_VARIABLES_ONLY.has(key)) return Object.fromEntries(entries);
  const listed = TEMPLATE_VARIABLES[key] ?? {};
  return Object.fromEntries(entries.filter(([name]) => name in listed));
}

/**
 * Pick the published row for the recipient's language and fill it. No row for that language ⇒
 * the producer's text (the catalogue default); never another language's copy.
 */
export function applyCopy(
  n: CopySource,
  rows: readonly CopyRow[],
  locale: EmailLocale,
  academyName: string,
  local?: Pick<FamilyContext, "timeZone" | "digits">,
): { title: string; body: string } {
  const row = rows.find((r) => r.locale === locale);
  if (!row) return { title: n.title, body: n.body };
  const vars = {
    ...copyData(`${n.category}.${n.kind}`, n.data),
    academyName,
    defaultTitle: n.title,
    defaultBody: n.body,
  };
  const ctx = local ? { locale, ...local } : undefined;
  return {
    title: row.subject ? fill(row.subject, vars, ctx) : n.title,
    body: fill(row.body, vars, ctx),
  };
}

/** The published overrides for one key + channel, all languages (inside withTenant). */
export async function publishedCopy(
  em: EntityManager,
  key: string,
  channel: string,
): Promise<CopyRow[]> {
  return em.execute<CopyRow[]>(
    `SELECT locale, subject, body FROM notification_template_overrides
      WHERE key = ? AND channel = ? AND status = 'published'`,
    [key, channel],
  );
}

/**
 * `publishedCopy`, read once per key + channel inside one request's batch (batch-reads.ts,
 * ACA-2249) instead of once per send: every send of a batch is the same academy's, and its copy is
 * the same for each of them. Outside a batch (or for another academy's `tenantId`) it reads as
 * always. A shared read that failed is never kept: the send that sees the failure reads itself.
 */
async function academyCopy(
  em: EntityManager,
  key: string,
  channel: string,
  tenantId: string | undefined,
): Promise<CopyRow[]> {
  const scope = tenantId ? batchScope(tenantId) : undefined;
  if (!scope) return publishedCopy(em, key, channel);
  const id = `${key}|${channel}`;
  const shared = scope.copy?.get(id);
  if (shared) {
    const rows = await shared.catch(() => null);
    if (rows) return rows;
  }
  const read = publishedCopy(em, key, channel);
  scope.copy ??= new Map();
  scope.copy.set(id, read);
  read.catch(() => {
    if (scope.copy?.get(id) === read) scope.copy.delete(id);
  });
  return read;
}

/** What `renderCopy` needs about the recipient; the zone and digits (U3) are optional. */
export interface CopyContext {
  locale: EmailLocale;
  academyName: string;
  /** The academy's IANA zone: instants in an academy's copy are shown in it. */
  timeZone?: string;
  digits?: "latn" | "arab";
}

/**
 * The text one channel sends for a notification: the academy's published copy in the
 * recipient's language, else the platform's published default, else the producer's. `context` is only resolved when an override
 * exists, so academies without overrides pay one indexed query and no cross-service call.
 * `tenantId` (the academy `em` is scoped to): inside a request's batch that query is made once for
 * the whole batch (`academyCopy`, ACA-2249).
 */
export async function renderCopy(
  em: EntityManager,
  n: CopySource,
  channel: string,
  context: () => Promise<CopyContext>,
  tenantId?: string,
): Promise<{ title: string; body: string; overridden: boolean }> {
  const key = `${n.category}.${n.kind}`;
  // The academy's own published copy, else the platform's default wording (Ops), else the code's.
  // Per language: an academy's own row for a language wins; the platform's wording fills the
  // languages the academy has not written (never another language's text).
  const own = await academyCopy(em, key, channel, tenantId);
  const platform = await publishedPlatformCopy(em, key, channel);
  const rows = [...own, ...platform.filter((p) => !own.some((o) => o.locale === p.locale))];
  // Spec 058 E.29: kinds with built-in copy speak the recipient's language (en / ar / ru). A
  // seat-only booking notice shares the key but has no built-in wording: the producer's text.
  const standard = async (): Promise<{ title: string; body: string; overridden: boolean }> => {
    const data = (n.data ?? {}) as Record<string, unknown>;
    if (!BUILT_IN_COPY_KEYS.has(key) || !ENTITLEMENT_NOTICE_COPY[entitlementCopyKey(key, data)])
      return { title: n.title, body: n.body, overridden: false };
    const c = await context();
    const built = entitlementNoticeCopy(key, c.locale, data);
    return built
      ? { ...built, overridden: false }
      : { title: n.title, body: n.body, overridden: false };
  };
  if (rows.length === 0) return standard();
  const c = await context();
  // Rows exist, but none in the recipient's language: the standard wording in that language (a
  // platform or academy row for English only never hides the built-in Arabic or Russian text).
  if (!rows.some((r) => r.locale === c.locale)) return standard();
  const out = applyCopy(
    n,
    rows,
    c.locale,
    c.academyName,
    c.timeZone ? { timeZone: c.timeZone, digits: c.digits ?? "latn" } : undefined,
  );
  return { ...out, overridden: true };
}
