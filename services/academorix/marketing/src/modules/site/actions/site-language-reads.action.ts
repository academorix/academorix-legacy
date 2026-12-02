import {
  SITE_LOCALES,
  SITE_LOCALE_INFO,
  checkLanguageRead,
  siteBetaProblem,
  siteBetaUnconfirmed,
  type SiteDocumentV2,
  type SiteLanguageRead,
  type SiteLanguageReadProblem,
  type SiteLocale,
} from "@academorix/domain";
import { withGlobal } from "@academorix/db";
import { APIError, api, type Header } from "encore.dev/api";

import { coded, withCode } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { idempotencyStore } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";
import { opsGuard, trailWebsiteAction, websiteOperator } from "../services/site-ops-auth.service";

/*
 * The native reader's record per site language (sites revamp wave 8b; Ops → Website → Words →
 * Languages). The twelve languages that join English, Arabic and Russian are Beta until a native
 * reader has read the platform's words in them; an operator with the `website_content` capability
 * records that read here (the reader's name, the day, who recorded it) and can take it back.
 *
 *   GET  /marketing/ops/site-word-languages              the fifteen, each with its record or null
 *   POST /marketing/ops/site-word-languages/read         record (or replace) a language's read
 *   POST /marketing/ops/site-word-languages/read/clear   take the record back
 *
 * Platform content, global (migration 35, no tenant, no RLS), like the word catalogue. The record
 * also settles the Beta rule at publish: a language with a record needs no confirmation from the
 * academy (`siteBetaUnconfirmed`). Every write is in the operator trail with the language code,
 * never the reader's name.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

/** One of the fifteen languages with its record, or `null` until a native reader has read it. */
export interface OpsWordLanguageView {
  locale: SiteLocale;
  /** Beta by the domain's flag, before any record (English, Arabic and Russian never are). */
  beta: boolean;
  read: SiteLanguageRead | null;
}

interface ReadRow {
  locale: SiteLocale;
  reader_name: string;
  /** `YYYY-MM-DD` (the query formats the day, so no time zone moves it). */
  read_on: string;
  recorded_by: string;
  recorded_name: string;
  recorded_at: Date;
}

const today = (): string => new Date().toISOString().slice(0, 10);

const readOf = (r: ReadRow): SiteLanguageRead => ({
  readerName: r.reader_name,
  readOn: r.read_on,
  recordedBy: r.recorded_name,
  recordedAt: new Date(r.recorded_at).toISOString(),
});

// --- what the rest of the service reads ------------------------------------------------------

const MEMO_MS = 30_000;
let memo: { at: number; locales: SiteLocale[] } | null = null;

/** The languages a native reader has read (30 s in this process; a write drops it). */
export async function nativeReadLocales(): Promise<SiteLocale[]> {
  if (memo && Date.now() - memo.at < MEMO_MS) return memo.locales;
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ locale: SiteLocale }[]>(`SELECT locale FROM site_language_reads`),
  );
  const locales = SITE_LOCALES.filter((l) => rows.some((r) => r.locale === l));
  memo = { at: Date.now(), locales };
  return locales;
}

/** Drop the memo (tests, and every write). */
export function resetNativeReads(): void {
  memo = null;
}

/**
 * The Beta rule at publish: a site that turns on a Beta language the academy has not confirmed (and
 * no native reader has read) is refused with `marketing_site_beta_language_not_confirmed`. The
 * editor sends the confirmation (`betaConfirmed`) with the draft. Nothing is touched when it throws.
 */
export async function requireBetaConfirmed(doc: SiteDocumentV2): Promise<void> {
  const unconfirmed = siteBetaUnconfirmed(doc, await nativeReadLocales());
  if (unconfirmed.length) throw betaRefusal(unconfirmed);
}

/** The refusal itself (also what a scheduled publish checks). */
export function betaRefusal(locales: readonly SiteLocale[]): APIError {
  const message = siteBetaProblem(locales);
  return withCode(
    APIError.failedPrecondition(message).withDetails({
      problems: [message],
      betaLanguages: [...locales],
    }),
    "marketing_site_beta_language_not_confirmed",
  );
}

/** Whether a publish would be refused for the Beta rule (a scheduled run: no error to throw). */
export async function betaUnconfirmedLocales(doc: SiteDocumentV2): Promise<SiteLocale[]> {
  return siteBetaUnconfirmed(doc, await nativeReadLocales());
}

// --- Ops ---------------------------------------------------------------------------------------

async function allLanguages(): Promise<OpsWordLanguageView[]> {
  const found = await withGlobal(await getOrm(), (em) =>
    em.execute<ReadRow[]>(
      `SELECT locale, reader_name, to_char(read_on, 'YYYY-MM-DD') AS read_on, recorded_by, recorded_name, recorded_at
         FROM site_language_reads`,
    ),
  );
  const by = new Map(found.map((r) => [r.locale, r]));
  return SITE_LOCALES.map((locale) => {
    const r = by.get(locale);
    return { locale, beta: SITE_LOCALE_INFO[locale].beta, read: r ? readOf(r) : null };
  });
}

const PROBLEM_CODE = {
  language_unknown: ["marketing_words_phrase_not_found", "no such language"],
  language_not_beta: [
    "marketing_words_language_not_beta",
    "this language is not Beta: it has no native reader's record to keep",
  ],
  reader_invalid: [
    "marketing_words_reader_invalid",
    "the reader's name must be 2 to 80 characters on one line",
  ],
  date_invalid: ["marketing_words_read_date_invalid", "choose the day the reader finished"],
  date_future: [
    "marketing_words_read_date_future",
    "the day the reader finished cannot be in the future",
  ],
} as const satisfies Record<SiteLanguageReadProblem, readonly [string, string]>;

const refuse = (p: SiteLanguageReadProblem): never => {
  const [code, message] = PROBLEM_CODE[p];
  if (p === "language_unknown") throw coded.notFound(code, message);
  throw coded.invalidArgument(code, message);
};

/** The fifteen languages with the native reader's record of each. */
export const opsSiteWordLanguages = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/ops/site-word-languages",
  },
  async (): Promise<{ languages: OpsWordLanguageView[] }> =>
    opsGuard(async () => {
      await websiteOperator();
      return { languages: await allLanguages() };
    }),
);

interface ReadRequest extends Idem {
  locale: string;
  readerName: string;
  /** The day the reader finished, `YYYY-MM-DD`. */
  readOn: string;
}

/** Record that a native reader has read a language (a new read replaces the earlier one). */
export const opsRecordLanguageRead = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/ops/site-word-languages/read",
  },
  async (req: ReadRequest): Promise<{ language: OpsWordLanguageView }> =>
    opsGuard(async () => {
      const op = await websiteOperator();
      const problem = checkLanguageRead(req, today());
      if (problem) refuse(problem);
      const locale = req.locale as SiteLocale;
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(op.auth),
          op: "opsRecordLanguageRead",
          key: req.idempotencyKey,
        },
        async () => {
          await withGlobal(await getOrm(), (em) =>
            em.execute(
              `INSERT INTO site_language_reads (locale, reader_name, read_on, recorded_by, recorded_name, recorded_at)
               VALUES (?, ?, ?::date, ?, ?, now())
               ON CONFLICT (locale) DO UPDATE
                  SET reader_name = EXCLUDED.reader_name, read_on = EXCLUDED.read_on,
                      recorded_by = EXCLUDED.recorded_by, recorded_name = EXCLUDED.recorded_name,
                      recorded_at = EXCLUDED.recorded_at`,
              [locale, req.readerName.trim(), req.readOn, op.userId, op.name],
            ),
          );
          resetNativeReads();
          await trailWebsiteAction(op, "site_words.language_read", `language ${locale} read`);
          return { language: (await allLanguages()).find((l) => l.locale === locale)! };
        },
      );
    }),
);

/** Take a language's record back (it is Beta again; no record is a no-op and leaves no trail). */
export const opsClearLanguageRead = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/ops/site-word-languages/read/clear",
  },
  async (req: Idem & { locale: string }): Promise<{ language: OpsWordLanguageView }> =>
    opsGuard(async () => {
      const op = await websiteOperator();
      if (!(SITE_LOCALES as readonly string[]).includes(req.locale)) refuse("language_unknown");
      const locale = req.locale as SiteLocale;
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(op.auth),
          op: "opsClearLanguageRead",
          key: req.idempotencyKey,
        },
        async () => {
          const gone = await withGlobal(await getOrm(), (em) =>
            em.execute<{ locale: string }[]>(
              `DELETE FROM site_language_reads WHERE locale = ? RETURNING locale`,
              [locale],
            ),
          );
          resetNativeReads();
          if (gone.length)
            await trailWebsiteAction(
              op,
              "site_words.language_read_cleared",
              `language ${locale} read taken back`,
            );
          return { language: (await allLanguages()).find((l) => l.locale === locale)! };
        },
      );
    }),
);
