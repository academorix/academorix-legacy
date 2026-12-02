import { createHash } from "node:crypto";

import {
  OVERRIDABLE_PHRASES,
  SITE_CORE_LOCALES,
  SITE_WORD_LOCALES,
  checkOverride,
  overridablePhrase,
  resolveWordsFor,
  type ErrorCode,
  type SiteWordGroup,
  type SiteWordPlace,
  type SiteTerms,
  type SiteWordCheck,
  type SiteWordLocale,
  type SiteWordProblem,
  type SiteWordText,
  type SiteWordsExtras,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { error as logError } from "encore.dev/log";
import { StructKeyspace, expireInHours } from "encore.dev/storage/cache";
import { commerce, tenancy } from "~encore/clients";

import { cluster } from "#lib/cache-cluster";
import { requirePermission } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { hitIp } from "#lib/rate-limit";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { idempotencyStore, sendLimits } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";
import { inTenant, me, rootOf, type Caller } from "../../campaigns/services/shared.service";
import { publishedPolicies, readTerms } from "./site-policies.action";
import { siteOpenTo } from "../services/site-visibility-gate.service";
import {
  WORDS_MEMO_MAX,
  WORDS_MEMO_MS,
  dropWordsExtras,
  wordsMemo,
} from "../functions/site-words-cache.function";
import { liveCatalogue } from "../services/site-words-store.service";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * The words a website is served, and the academy's own words for the fixed list (sites revamp wave
 * 3g, CONTENT-CONTROL.md; boards EditorWords, SitePolicies "Trial and prices"):
 *
 *   GET /sites/words?host=              PUBLIC: the words, the trial and VAT terms and the published
 *                                       policies of the academy at a host. `/sites/resolve` and
 *                                       `/sites/data` carry the same object, so a site reads one
 *                                       place; this URL is the one a Worker can cache at the edge
 *                                       by its `words.version`.
 *   GET /marketing/site/v2/words        the Words panel: the fixed list, each phrase's platform
 *                                       default, the academy's own words (draft and live)
 *   PUT /marketing/site/v2/words        one phrase in one language: the academy's words, or `null`
 *                                       for "Back to default" (`site.content.edit`)
 *
 * An academy's words are saved as you go and seen by visitors after the site is published (the
 * board says so): a row keeps its draft text and the text visitors had before the last edit, and
 * which one is live follows the site's `published_at` (read side: `liveOverrides`). Tenant from the
 * session or the host, never from the request. Audit carries the phrase key and the language only.
 */

// --- composing what one academy is served -------------------------------------------------------------

interface OverrideRow {
  key: string;
  locale: SiteWordLocale;
  text: string | null;
  live_text: string | null;
  updated_at: Date;
}

const OVERRIDE_COLUMNS = `key, locale, text, live_text, updated_at`;

async function overrideRows(em: EntityManager): Promise<OverrideRow[]> {
  return em.execute<OverrideRow[]>(
    `SELECT ${OVERRIDE_COLUMNS} FROM site_word_overrides WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
}

/**
 * The academy's words as visitors read them (draft = false) or as the editor's preview does
 * (draft = true). An edit made after the site's last publish waits for the next one: until then the
 * text the row had before is the live one (pure; exported for tests).
 */
export function effectiveOverrides(
  rows: readonly Pick<OverrideRow, "key" | "locale" | "text" | "live_text" | "updated_at">[],
  publishedAt: Date | null,
  draft: boolean,
): Record<string, SiteWordText> {
  const out: Record<string, SiteWordText> = {};
  for (const r of rows) {
    const live =
      publishedAt && new Date(r.updated_at).getTime() <= publishedAt.getTime()
        ? r.text
        : r.live_text;
    const v = draft ? r.text : live;
    if (v) (out[r.key] ??= {})[r.locale] = v;
  }
  return out;
}

/** The terms (trial and VAT) the academy's own records allow a visitor to be told (pure). */
export function servedTerms(
  stored: Awaited<ReturnType<typeof readTerms>>,
  vat: { status: "unconfirmed" | "not_registered" | "registered"; rateBps: number | null } | null,
): SiteTerms {
  let note: SiteTerms["vat"] = null;
  if (vat && stored.vatNote === "included" && vat.status === "registered" && vat.rateBps)
    note = { note: "included", rateBps: vat.rateBps };
  else if (vat && stored.vatNote === "none" && vat.status === "not_registered")
    note = { note: "none" };
  return { trial: stored.trial, vat: note };
}

export { dropWordsExtras };

const hash8 = (v: unknown): string =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 8);

/** The last good answer per academy: what a site is served when composing fails (7 days). */
const lastGood = new StructKeyspace<{ tenant: string }, SiteWordsExtras>(cluster, {
  keyPattern: "marketing/site-words-last/:tenant",
  defaultExpiry: expireInHours(24 * 7),
});

async function academyName(tenantId: string): Promise<string> {
  try {
    const { academy } = await tenancy.academyProfile({ tenantId });
    return academy?.name ?? "";
  } catch {
    return "";
  }
}

/**
 * The words, terms and policies one academy's site is served (exported for the resolver, the live
 * data and the preview). `publishedAt` is the live document's publish time: an academy's own words
 * edited after it wait for the next publish. With `draft` the answer is the editor's preview.
 * Any failure answers the last good copy of this academy; with none it throws.
 */
export async function siteExtrasFor(
  tenantId: string,
  publishedAt: Date | null,
  opts: { draft?: boolean } = {},
): Promise<SiteWordsExtras> {
  const draft = opts.draft === true;
  const stamp = `${tenantId}|${draft ? "draft" : (publishedAt?.getTime() ?? "none")}`;
  try {
    const catalogue = await liveCatalogue();
    const hit = wordsMemo.get(stamp);
    if (
      hit &&
      Date.now() - hit.at < WORDS_MEMO_MS &&
      hit.value.words.version.startsWith(`${catalogue.version}.`)
    )
      return hit.value;
    const name = await academyName(tenantId);
    const [stored, rows, policies] = await withTenant(
      await getOrm(),
      { tenantID: tenantId },
      async (em) => {
        const [t, o, p] = await Promise.all([
          readTerms(em),
          overrideRows(em),
          publishedPolicies(em, name, { draft }),
        ]);
        return [t, o, p] as const;
      },
    );
    const vat = stored.vatNote ? await commerce.siteVatFacts({ tenantId }).catch(() => null) : null;
    const terms = servedTerms(stored, vat);
    const overrides = effectiveOverrides(rows, publishedAt, draft);
    const trialFree = terms.trial?.kind === "free";
    const value: SiteWordsExtras = {
      words: {
        version: `${catalogue.version}.${hash8([overrides, trialFree])}`,
        words: resolveWordsFor(catalogue.words, overrides, trialFree),
      },
      terms,
      policies,
    };
    if (wordsMemo.size >= WORDS_MEMO_MAX) wordsMemo.delete(wordsMemo.keys().next().value!);
    wordsMemo.set(stamp, { at: Date.now(), value });
    if (!draft) await lastGood.set({ tenant: tenantId }, value).catch(() => undefined);
    return value;
  } catch (e) {
    const last = draft
      ? undefined
      : await lastGood.get({ tenant: tenantId }).catch(() => undefined);
    if (last) {
      logError("site words: composing failed, the last good copy is served", {
        error: e instanceof Error ? e.name : "unknown",
      });
      return last;
    }
    throw e;
  }
}

/**
 * The platform's words alone, for a page that belongs to no academy (the organisation hub): the
 * catalogue's neutral phrases, no academy's own, no trial or VAT claim, no policy of an academy
 * (the hub links the platform's own pages). Any failure answers the last good copy of this.
 */
export async function platformExtras(): Promise<SiteWordsExtras> {
  const catalogue = await liveCatalogue();
  return {
    words: {
      version: `${catalogue.version}.platform`,
      words: resolveWordsFor(catalogue.words, {}, false),
    },
    terms: { trial: null, vat: null },
    policies: {},
  };
}

// --- the public endpoint -----------------------------------------------------------------------------

const WORDS_IP = { bucket: "site-words-ip", max: 600, windowMs: 600_000 };

/**
 * `GET /sites/words?host=` — public on purpose (it is what the site says); `not_found` for any miss,
 * a site that is not open to this visitor included (coming soon, maintenance, or password without
 * a valid access value, `X-Site-Access`; site-visibility-gate.ts), the same answer as a page's.
 */
export const siteWords = api(
  { expose: true, auth: false, method: "GET", path: "/sites/words", sensitive: true },
  async (req: {
    host: Query<"host">;
    /** A password-mode site's visitor access value (site-visibility.ts). */
    siteAccess?: Header<"X-Site-Access">;
  }): Promise<SiteWordsExtras> =>
    guard(async () => {
      await hitIp(sendLimits, WORDS_IP);
      const host = (req.host ?? "").slice(0, 253);
      const { academy } = host
        ? await tenancy.academyProfile({ siteHost: host })
        : { academy: null };
      if (!academy) throw coded.notFound("marketing_site_not_found", "site not found");
      const at = await publishedAtOf(academy.id);
      if (!at) throw coded.notFound("marketing_site_not_found", "site not found");
      if (!(await siteOpenTo(academy.id, req.siteAccess?.slice(0, 80))))
        throw coded.notFound("marketing_site_not_found", "site not found");
      return siteExtrasFor(academy.id, at);
    }),
);

/** When the academy's site was last published, or null (never, or off). */
export async function publishedAtOf(tenantId: string): Promise<Date | null> {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ published_at: Date | null; published: unknown }[]>(
      `SELECT published_at, published FROM site_documents WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    );
    return r?.published ? (r.published_at ? new Date(r.published_at) : null) : null;
  });
}

// --- the Words panel -----------------------------------------------------------------------------------

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const editor = (): Caller => {
  const a = me();
  requirePermission(a, "site.content.edit", null);
  return a;
};

export interface SiteWordPhraseView {
  key: string;
  group: SiteWordGroup;
  slot: string;
  places: SiteWordPlace[];
  /** Characters allowed per language. */
  max: Record<SiteWordLocale, number>;
  /** The platform's words per language, as a visitor would read them without the academy's own. */
  defaults: Record<SiteWordLocale, string>;
  /** The academy's own words (the draft): a language is absent when it has none. */
  words: SiteWordText;
  /** What visitors read now (absent = the platform's). Differs from `words` until the site is published. */
  live: SiteWordText;
  /** Problems of the saved words (a limit that moved since); empty normally. */
  problems: SiteWordCheck[];
}

export interface SiteWordsView {
  phrases: SiteWordPhraseView[];
  /** How many phrases the academy changed, per language (board: "3 of 14 changed"). */
  changed: Record<SiteWordLocale, number>;
  /** Phrases the academy changed in one language but not another (board "missing in Arabic"). */
  missingIn: { locale: SiteWordLocale; keys: string[] }[];
}

/**
 * The languages "missing in …" is told about: the site's own languages and English, Arabic and
 * Russian (an academy that rewords a phrase in English is reminded of the shipped ones; the
 * twelve others only once it has turned them on).
 */
async function wordLocalesOf(em: EntityManager): Promise<SiteWordLocale[]> {
  const [r] = await em.execute<{ draft: { locales?: unknown; defaultLocale?: unknown } | null }[]>(
    `SELECT draft FROM site_documents WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  const own = new Set<string>(SITE_CORE_LOCALES);
  const d = r?.draft;
  if (d) {
    if (Array.isArray(d.locales)) for (const l of d.locales) if (typeof l === "string") own.add(l);
    if (typeof d.defaultLocale === "string") own.add(d.defaultLocale);
  }
  return SITE_WORD_LOCALES.filter((l) => own.has(l));
}

async function viewFor(a: Caller): Promise<SiteWordsView> {
  const catalogue = await liveCatalogue();
  const [rows, stored, publishedAt, wanted] = await Promise.all([
    inTenant(a, overrideRows),
    inTenant(a, readTerms),
    publishedAtOf(a.tenantID),
    inTenant(a, wordLocalesOf),
  ]);
  const draft = effectiveOverrides(rows, publishedAt, true);
  const live = effectiveOverrides(rows, publishedAt, false);
  const defaults = resolveWordsFor(catalogue.words, {}, stored.trial?.kind === "free");
  const phrases = OVERRIDABLE_PHRASES.map((p): SiteWordPhraseView => {
    const words = draft[p.key] ?? {};
    // A language with no platform words yet reads the English ones (the catalogue's fallback).
    const def = Object.fromEntries(
      SITE_WORD_LOCALES.map((l) => [l, defaults[l][p.key] ?? defaults.en[p.key] ?? ""]),
    ) as Record<SiteWordLocale, string>;
    return {
      key: p.key,
      group: p.group,
      slot: p.slot,
      places: [...p.places],
      max: p.max,
      defaults: def,
      words,
      live: live[p.key] ?? {},
      problems: SITE_WORD_LOCALES.flatMap((l) =>
        words[l] ? checkOverride(p, l, words[l]!, def[l]) : [],
      ),
    };
  });
  const changed = Object.fromEntries(SITE_WORD_LOCALES.map((l) => [l, 0])) as Record<
    SiteWordLocale,
    number
  >;
  for (const p of phrases) for (const l of SITE_WORD_LOCALES) if (p.words[l]) changed[l] += 1;
  const touched = phrases.filter((p) => SITE_WORD_LOCALES.some((l) => p.words[l]));
  const missingIn = wanted.flatMap((l) => {
    const keys = touched.filter((p) => !p.words[l]).map((p) => p.key);
    return keys.length ? [{ locale: l, keys }] : [];
  });
  return { phrases, changed, missingIn };
}

export const siteWordsView = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/site/v2/words" },
  async (): Promise<SiteWordsView> =>
    guard(async () => {
      return viewFor(editor());
    }),
);

export interface SaveSiteWordRequest extends Idem {
  key: string;
  locale: SiteWordLocale;
  /** The academy's words, or null (or blank) for "Back to default". */
  text: string | null;
}

/** The problems an academy's own words can have (the platform phrase checks add ICU ones). */
type OverrideProblem = Exclude<
  SiteWordProblem,
  "empty" | "icu_broken" | "plural_other_missing" | "plural_form_invalid"
>;

const PROBLEM_CODE: Record<OverrideProblem, ErrorCode> = {
  too_long: "marketing_word_override_too_long",
  placeholder_missing: "marketing_word_override_placeholder_unknown",
  placeholder_unknown: "marketing_word_override_placeholder_unknown",
  has_link: "marketing_word_override_has_link",
  has_markup: "marketing_word_override_has_markup",
  has_line_break: "marketing_word_override_has_line_break",
};

export const saveSiteWord = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/marketing/site/v2/words" },
  async (req: SaveSiteWordRequest): Promise<SiteWordPhraseView> =>
    guard(async () => {
      const a = editor();
      const phrase = overridablePhrase(req.key);
      if (!phrase)
        throw coded.invalidArgument(
          "marketing_word_not_overridable",
          "this phrase is not one an academy can change",
        );
      if (!(SITE_WORD_LOCALES as readonly string[]).includes(req.locale))
        throw coded.invalidArgument(
          "marketing_site_invalid_input",
          "locale must be one of the fifteen site languages",
        );
      const text = typeof req.text === "string" && req.text.trim() ? req.text : null;
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveSiteWord",
          key: req.idempotencyKey,
        },
        async () => {
          if (text !== null) {
            const catalogue = await liveCatalogue();
            const stored = await inTenant(a, readTerms);
            const defaults = resolveWordsFor(catalogue.words, {}, stored.trial?.kind === "free");
            const problems = checkOverride(
              phrase,
              req.locale,
              text,
              defaults[req.locale][req.key] ?? defaults.en[req.key] ?? "",
            );
            const first = problems[0];
            if (first && first.problem !== "empty")
              throw coded.invalidArgument(
                PROBLEM_CODE[first.problem as OverrideProblem],
                `these words: ${first.problem}`,
              );
          }
          const publishedAt = await publishedAtOf(a.tenantID);
          await inTenant(a, async (em) => {
            const [prev] = await em.execute<OverrideRow[]>(
              `SELECT ${OVERRIDE_COLUMNS} FROM site_word_overrides
                WHERE tenant_id = ?::uuid AND key = ? AND locale = ?`,
              [tid(em), req.key, req.locale],
            );
            const liveNow = prev
              ? publishedAt && new Date(prev.updated_at).getTime() <= publishedAt.getTime()
                ? prev.text
                : prev.live_text
              : null;
            if (text === null && !prev) return;
            if (text === null && !liveNow) {
              await em.execute(
                `DELETE FROM site_word_overrides WHERE tenant_id = ?::uuid AND key = ? AND locale = ?`,
                [tid(em), req.key, req.locale],
              );
              return;
            }
            await em.execute(
              `INSERT INTO site_word_overrides (tenant_id, key, locale, text, live_text, updated_by, updated_at)
               VALUES (?::uuid, ?, ?, ?, ?, ?::uuid, now())
               ON CONFLICT (tenant_id, key, locale)
               DO UPDATE SET text = EXCLUDED.text, live_text = EXCLUDED.live_text,
                             updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at`,
              [tid(em), req.key, req.locale, text, liveNow, fromPublicId("user", a.userID)],
            );
          });
          dropWordsExtras(a.tenantID);
          await recordAudit(a, a.tenantID, {
            action: text === null ? "site.words_reset" : "site.words_changed",
            scopePath: rootOf(a),
            target: { type: "site", id: req.key, label: `${req.key} ${req.locale}` },
            idempotencyKey: req.idempotencyKey,
          });
          const view = await viewFor(a);
          return view.phrases.find((p) => p.key === req.key)!;
        },
      );
    }),
);
