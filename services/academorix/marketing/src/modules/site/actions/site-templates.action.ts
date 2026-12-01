import {
  SITE_LOCALES,
  STARTER_DESCRIPTION_MAX,
  STARTER_LAYOUTS,
  STARTER_TEXT_MAX,
  STARTER_WORD_NAMES,
  SITE_TEMPLATE_DEFAULT_COLOURS,
  TEMPLATE_EXPORT_FORMAT,
  TEMPLATE_EXPORT_VERSION,
  buildStarterDocument,
  isSiteTemplateColour,
  parseTemplateExport,
  siteLimitFor,
  starterPages,
  starterReadiness,
  starterSectionKinds,
  suggestLayout,
  templateChanges,
  templateChecksPass,
  templatePublishChecks,
  type SiteDocumentV2,
  type SiteLocale,
  type SiteTemplateColour,
  type SiteText,
  type TemplateChange,
  type TemplateCheck,
  type TemplateExportFile,
  type TemplateVersionFacts,
  type StarterInput,
  type StarterLayout,
  type StarterNeeds,
  type StarterPage,
  type StarterReadiness,
  type StarterWordName,
  type StarterWords,
} from "@academorix/domain";
import { withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";

import { requirePermission } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";
import { inTenant, me, rootOf, type Caller } from "../../campaigns/services/shared.service";
import { opsGuard, trailWebsiteAction, websiteOperator } from "../services/site-ops-auth.service";
import { tid } from "../../campaigns/services/tenant-sql.service";

import TEMPLATE_SEED from "../../../database/seeders/site-templates.json";

/*
 * The starter template catalogue (sites revamp wave 3g; boards OpsStarterTemplates, EditorStart).
 * A template is a page structure (one of four layouts, `STARTER_LAYOUTS`) with its words in every
 * language. Ops edits the words, name, description and the sports it suits, publishes versions and
 * retires; an academy picks a live template and the server builds the draft from the version that
 * is live at that moment. A published version is frozen: publishing a new one never changes a site
 * already made from the template (the draft the academy got is its own document).
 *
 * Ops (`website_content`; step-up on publish and retire):
 *   GET  /marketing/ops/site-templates             the cards (status, versions, readiness, used by)
 *   GET  /marketing/ops/site-templates/detail      one template, every version with its academies
 *   POST /marketing/ops/site-templates             a new template (draft), or a copy of one
 *   PUT  /marketing/ops/site-templates/draft       edit the draft's words and facts
 *   POST /marketing/ops/site-templates/version     a new draft from the latest published version
 *   POST /marketing/ops/site-templates/publish     publish the draft (every language complete)
 *   POST /marketing/ops/site-templates/retire      retire with a reason (existing sites keep working)
 *   POST /marketing/ops/site-templates/bring-back  a retired template is live again
 *   POST /marketing/ops/site-templates/restore     an older version as the new draft
 *   POST /marketing/ops/site-templates/discard     drop the draft
 * Console (`site.content.edit`, tenant from the session):
 *   GET  /marketing/site/v2/templates              the live templates and the suggested one
 *   GET  /marketing/site/v2/templates/preview      the starting document of a template, built
 *                                                  and returned only (no use recorded, no audit)
 *   POST /marketing/site/v2/templates/use          the starting document of a template, and the
 *                                                  record that this academy started from it
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const KEY = /^[a-z][a-z0-9-]{1,30}$/;
const ALL: readonly SiteLocale[] = SITE_LOCALES;

// --- the first four (the layouts the console has always offered) ----------------------------------------------

const w = (en: string, ar: string, ru: string): SiteText => ({ en, ar, ru });

const SEED_WORDS: StarterWords = {
  home: w("Home", "الرئيسية", "Главная"),
  programmes: w("Programmes", "البرامج", "Программы"),
  bySport: w("Programmes by sport", "البرامج حسب الرياضة", "Программы по видам спорта"),
  timetable: w("Timetable", "الجدول", "Расписание"),
  branches: w("Branches", "الفروع", "Филиалы"),
  trial: w("Book a trial", "احجز حصة تجريبية", "Записаться на пробное"),
  seeTimetable: w("See the timetable", "اطّلع على الجدول", "Посмотреть расписание"),
  contact: w("Contact", "تواصل معنا", "Контакты"),
  coaches: w("Coaches", "المدربون", "Тренеры"),
  fees: w("Fees and offers", "الرسوم والعروض", "Цены и предложения"),
  events: w("Camps and events", "المخيمات والفعاليات", "Лагеря и мероприятия"),
  news: w("News", "الأخبار", "Новости"),
  about: w("About", "من نحن", "О нас"),
  privacy: w("Privacy policy", "سياسة الخصوصية", "Политика конфиденциальности"),
  terms: w("Terms and conditions", "الشروط والأحكام", "Условия и положения"),
  refunds: w("Refund policy", "سياسة الاسترداد", "Политика возврата"),
  safeguarding: w("Safeguarding policy", "سياسة حماية الأطفال", "Политика защиты детей"),
  trialsTitle: w("Try a session", "جرّب حصة", "Попробуйте занятие"),
  ctaTitle: w("Ready for a first session?", "جاهز للحصة الأولى؟", "Готовы к первому занятию?"),
};

interface SeedTemplate {
  key: StarterLayout;
  name: SiteText;
  description: SiteText;
  suits: string[];
  needs: StarterNeeds | null;
}

const SEED_TEMPLATES: SeedTemplate[] = [
  {
    key: "one",
    name: w("One page", "صفحة واحدة", "Одна страница"),
    description: w(
      "Everything on Home. For one branch.",
      "كل شيء في الصفحة الرئيسية. لفرع واحد.",
      "Всё на главной. Для одного филиала.",
    ),
    suits: ["any"],
    needs: null,
  },
  {
    key: "branches",
    name: w("Multi-branch", "عدة فروع", "Несколько филиалов"),
    description: w(
      "A page for each branch, with its map and times.",
      "صفحة لكل فرع، مع خريطته ومواعيده.",
      "Страница для каждого филиала, с картой и расписанием.",
    ),
    suits: ["any"],
    needs: { what: "branches", min: 2 },
  },
  {
    key: "sports",
    name: w("Multi-sport", "عدة رياضات", "Несколько видов спорта"),
    description: w(
      "Sport tiles on Home, programmes by sport.",
      "مربعات الرياضات في الرئيسية، والبرامج حسب الرياضة.",
      "Плитки видов спорта на главной, программы по видам спорта.",
    ),
    suits: ["any"],
    needs: { what: "sports", min: 3 },
  },
  {
    key: "full",
    name: w("Full", "كامل", "Полный"),
    description: w(
      "Adds coaches, fees, events, news and about.",
      "يضيف المدربين والرسوم والفعاليات والأخبار ومن نحن.",
      "Добавляет тренеров, цены, мероприятия, новости и страницу «О нас».",
    ),
    suits: ["any"],
    needs: null,
  },
];

// --- the twelve other languages of the seeded templates (seed/site-templates.json) ----------------------------

interface TemplateSeedFile {
  words?: Partial<Record<StarterWordName, SiteText>>;
  templates?: Record<string, { name?: SiteText; description?: SiteText }>;
}

const seedFile = (): TemplateSeedFile => TEMPLATE_SEED as unknown as TemplateSeedFile;

/** A text in the fifteen languages only, each trimmed and non-empty (pure). */
function cleanSeedText(t: unknown): SiteText {
  const out: SiteText = {};
  if (!t || typeof t !== "object") return out;
  for (const l of SITE_LOCALES) {
    const v = (t as Record<string, unknown>)[l];
    if (typeof v === "string" && v.trim()) out[l] = v.trim();
  }
  return out;
}

/** `base` with the languages it lacks taken from `extra`; what `base` has is never replaced (pure). */
export function joinTexts(base: SiteText, extra: SiteText | undefined): SiteText {
  return { ...cleanSeedText(extra), ...cleanSeedText(base) };
}

/** The seeded words of every language: the code's English, Arabic and Russian plus the seed file's others. */
export function seedStarterWords(): StarterWords {
  const file = seedFile().words ?? {};
  return Object.fromEntries(
    STARTER_WORD_NAMES.map((n) => [n, joinTexts(SEED_WORDS[n], file[n])]),
  ) as StarterWords;
}

/** The seeded name and description of a template, every language. */
export function seedTemplateTexts(key: string): { name: SiteText; description: SiteText } {
  const t = SEED_TEMPLATES.find((x) => x.key === key);
  const f = seedFile().templates?.[key];
  return {
    name: joinTexts(t?.name ?? {}, f?.name),
    description: joinTexts(t?.description ?? {}, f?.description),
  };
}

/**
 * A stored version topped up with the seed's languages it lacks (pure; exported for tests): only a
 * language with no text is filled, so words an operator wrote or cleared to a different text stay.
 * `changed` is false when nothing was missing.
 */
export function topUpVersion(
  row: { name: SiteText; description: SiteText; words: Partial<StarterWords> },
  seed: { name: SiteText; description: SiteText; words: StarterWords },
): { changed: boolean; name: SiteText; description: SiteText; words: Partial<StarterWords> } {
  let changed = false;
  const fill = (have: SiteText | undefined, want: SiteText | undefined): SiteText => {
    const out: SiteText = { ...have };
    for (const l of SITE_LOCALES)
      if (!out[l]?.trim() && want?.[l]?.trim()) {
        out[l] = want[l];
        changed = true;
      }
    return out;
  };
  const words: Partial<StarterWords> = { ...row.words };
  for (const n of STARTER_WORD_NAMES) words[n] = fill(row.words[n], seed.words[n]);
  return {
    name: fill(row.name, seed.name),
    description: fill(row.description, seed.description),
    words,
    changed,
  };
}

let toppedUp = false;

/** Once per process: the seeded templates' own versions gain the seed file's languages they lack. */
async function topUpSeededTemplates(em: EntityManager): Promise<void> {
  if (toppedUp) return;
  const words = seedStarterWords();
  for (const t of SEED_TEMPLATES) {
    const texts = seedTemplateTexts(t.key);
    const rows = await em.execute<
      { version: number; name: SiteText; description: SiteText; words: Partial<StarterWords> }[]
    >(
      `SELECT version, name, description, words FROM site_template_versions
        WHERE key = ? AND author_name = 'Academorix'`,
      [t.key],
    );
    for (const r of rows) {
      const up = topUpVersion(r, { ...texts, words });
      if (!up.changed) continue;
      await em.execute(
        `UPDATE site_template_versions SET name = ?::jsonb, description = ?::jsonb, words = ?::jsonb
          WHERE key = ? AND version = ?`,
        [
          JSON.stringify(up.name),
          JSON.stringify(up.description),
          JSON.stringify(up.words),
          t.key,
          r.version,
        ],
      );
    }
  }
  toppedUp = true;
}

/** Test hook: top the seeded templates up again. */
export const resetTemplateTopUp = (): void => {
  toppedUp = false;
};

// --- rows ---------------------------------------------------------------------------------------------------------

interface TemplateRow {
  key: string;
  status: "live" | "draft" | "retired";
  copied_from: string | null;
  retired_reason: string | null;
  retired_name: string | null;
  retired_at: Date | null;
}

interface VersionRow {
  key: string;
  version: number;
  state: "draft" | "published";
  name: SiteText;
  description: SiteText;
  suits: string[];
  layout: StarterLayout;
  needs: StarterNeeds | null;
  colour: SiteTemplateColour;
  words: Partial<StarterWords>;
  note: string | null;
  author_name: string;
  updated_at: Date;
  published_name: string | null;
  published_at: Date | null;
}

const VERSION_COLUMNS = `key, version, state, name, description, suits, layout, needs, colour, words, note,
  author_name, updated_at, published_name, published_at`;

/** The four layouts' templates, added once when the catalogue has none. */
async function ensureTemplates(em: EntityManager): Promise<void> {
  await em.execute(`SELECT pg_advisory_xact_lock(hashtext('marketing.site_templates'))`);
  const [have] = await em.execute<{ n: string }[]>(
    `SELECT count(*)::text AS n FROM site_templates`,
  );
  if (Number(have?.n ?? 0) > 0) {
    await topUpSeededTemplates(em);
    return;
  }
  const seedWords = seedStarterWords();
  for (const t of SEED_TEMPLATES) {
    const texts = seedTemplateTexts(t.key);
    await em.execute(
      `INSERT INTO site_templates (key, status, created_at) VALUES (?, 'live', now())`,
      [t.key],
    );
    await em.execute(
      `INSERT INTO site_template_versions
         (key, version, state, name, description, suits, layout, needs, colour, words, note, author_name,
          created_at, updated_at, published_name, published_at)
       VALUES (?, 1, 'published', ?::jsonb, ?::jsonb, ?::text[], ?, ?::jsonb, ?, ?::jsonb, 'First version',
               'Academorix', now(), now(), 'Academorix', now())`,
      [
        t.key,
        JSON.stringify(texts.name),
        JSON.stringify(texts.description),
        pgArray(t.suits),
        t.key,
        t.needs ? JSON.stringify(t.needs) : null,
        SITE_TEMPLATE_DEFAULT_COLOURS[t.key],
        JSON.stringify(seedWords),
      ],
    );
  }
}

const pgArray = (xs: readonly string[]): string =>
  `{${xs.map((x) => `"${x.replace(/["\\]/g, "")}"`).join(",")}}`;

async function loadAll(
  em: EntityManager,
): Promise<{ templates: TemplateRow[]; versions: VersionRow[] }> {
  await ensureTemplates(em);
  const templates = await em.execute<TemplateRow[]>(
    `SELECT key, status, copied_from, retired_reason, retired_name, retired_at FROM site_templates ORDER BY created_at, key`,
  );
  const versions = await em.execute<VersionRow[]>(
    `SELECT ${VERSION_COLUMNS} FROM site_template_versions ORDER BY key, version DESC`,
  );
  return { templates, versions };
}

/** Academies on each template version: the one cross-academy read, a count only. */
async function usedBy(em: EntityManager): Promise<Map<string, number>> {
  await em.execute(`SELECT set_config('app.bypass_rls', 'on', true)`);
  const rows = await em.execute<{ key: string; version: number; n: number }[]>(
    `SELECT key, version, count(*)::int AS n FROM site_template_uses GROUP BY key, version`,
  );
  return new Map(rows.map((r) => [`${r.key}@${r.version}`, r.n]));
}

// --- Ops views ----------------------------------------------------------------------------------------------------

export interface OpsTemplateVersionView {
  version: number;
  state: "draft" | "published";
  authorName: string;
  publishedByName: string | null;
  at: string;
  note: string | null;
  /** Academies that started from this version and have not changed template since. */
  academies: number;
}

export interface OpsTemplateCard {
  key: string;
  status: "live" | "draft" | "retired";
  layout: StarterLayout;
  name: SiteText;
  description: SiteText;
  /** Sport keys it suits, or `any`. */
  suits: string[];
  needs: StarterNeeds | null;
  /** The card's colour (a fact of the version: frozen when published). */
  colour: SiteTemplateColour;
  /** The section kinds it includes, hero first. */
  sections: string[];
  /** The version shown on the card: the draft when there is one, else the live one. */
  shown: { version: number; state: "draft" | "published"; at: string };
  live: { version: number; publishedAt: string; publishedByName: string } | null;
  draft: { version: number; updatedAt: string } | null;
  readiness: StarterReadiness;
  copiedFrom: string | null;
  retired: { reason: string; at: string; byName: string } | null;
  /** Academies on any version of it. */
  academies: number;
}

function cardOf(t: TemplateRow, vs: VersionRow[], used: Map<string, number>): OpsTemplateCard {
  const draft = vs.find((v) => v.state === "draft") ?? null;
  const live = vs.find((v) => v.state === "published") ?? null;
  const shown = (draft ?? live)!;
  return {
    key: t.key,
    status: t.status,
    layout: shown.layout,
    name: shown.name,
    description: shown.description,
    suits: shown.suits,
    needs: shown.needs,
    colour: shown.colour,
    sections: starterSectionKinds(shown.layout),
    shown: {
      version: shown.version,
      state: shown.state,
      at: new Date(shown.published_at ?? shown.updated_at).toISOString(),
    },
    live: live && {
      version: live.version,
      publishedAt: new Date(live.published_at!).toISOString(),
      publishedByName: live.published_name ?? "",
    },
    draft: draft && { version: draft.version, updatedAt: new Date(draft.updated_at).toISOString() },
    readiness: starterReadiness({
      name: shown.name,
      description: shown.description,
      words: shown.words,
    }),
    copiedFrom: t.copied_from,
    retired: t.retired_at
      ? {
          reason: t.retired_reason ?? "",
          at: new Date(t.retired_at).toISOString(),
          byName: t.retired_name ?? "",
        }
      : null,
    academies: vs.reduce((n, v) => n + (used.get(`${t.key}@${v.version}`) ?? 0), 0),
  };
}

export interface OpsTemplatesView {
  templates: OpsTemplateCard[];
  counts: { all: number; live: number; draft: number; retired: number };
}

export const opsSiteTemplates = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/ops/site-templates",
  },
  async (req: {
    status?: Query<string>;
    sport?: Query<string>;
    q?: Query<string>;
  }): Promise<OpsTemplatesView> =>
    opsGuard(async () => {
      await websiteOperator();
      const { templates, versions, used } = await withGlobal(await getOrm(), async (em) => ({
        ...(await loadAll(em)),
        used: await usedBy(em),
      }));
      const cards = templates
        .filter((t) => versions.some((v) => v.key === t.key))
        .map((t) =>
          cardOf(
            t,
            versions.filter((v) => v.key === t.key),
            used,
          ),
        );
      const q = (req.q ?? "").trim().toLowerCase().slice(0, 80);
      const filtered = cards.filter(
        (c) =>
          (!req.status || c.status === req.status) &&
          (!req.sport || c.suits.includes(req.sport) || c.suits.includes("any")) &&
          (!q || ALL.some((l) => (c.name[l] ?? "").toLowerCase().includes(q))),
      );
      return {
        templates: filtered,
        counts: {
          all: cards.length,
          live: cards.filter((c) => c.status === "live").length,
          draft: cards.filter((c) => c.status === "draft").length,
          retired: cards.filter((c) => c.status === "retired").length,
        },
      };
    }),
);

/** The facts the diff and the checks read, from a stored version. */
const factsOf = (v: VersionRow): TemplateVersionFacts => ({
  name: v.name,
  description: v.description,
  suits: v.suits,
  layout: v.layout,
  needs: v.needs,
  colour: v.colour,
  words: v.words,
});

export interface OpsTemplateDetail {
  card: OpsTemplateCard;
  versions: OpsTemplateVersionView[];
  /** The draft against the live version ("What changes"); empty without both. */
  changes: TemplateChange[];
  /** The publish checks the server makes, for the version shown (the draft when there is one). */
  checks: TemplateCheck[];
  /** Every check passes: Publish is open. */
  ready: boolean;
  /** The draft's texts when there is one, else the live version's (what the editor shows). */
  texts: { version: number; state: "draft" | "published"; words: Partial<StarterWords> };
}

export const opsSiteTemplate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/ops/site-templates/detail",
  },
  async (req: { key: Query<string> }): Promise<OpsTemplateDetail> =>
    opsGuard(async () => {
      await websiteOperator();
      const { templates, versions, used } = await withGlobal(await getOrm(), async (em) => ({
        ...(await loadAll(em)),
        used: await usedBy(em),
      }));
      const t = templates.find((x) => x.key === req.key);
      const vs = versions.filter((v) => v.key === req.key);
      if (!t || !vs.length)
        throw coded.notFound("marketing_template_not_found", "no such template");
      const shown = vs.find((v) => v.state === "draft") ?? vs[0]!;
      const draft = vs.find((v) => v.state === "draft");
      const live = vs.find((v) => v.state === "published");
      const checks = templatePublishChecks(factsOf(shown));
      return {
        card: cardOf(t, vs, used),
        changes: draft && live ? templateChanges(factsOf(draft), factsOf(live)) : [],
        checks,
        ready: templateChecksPass(checks),
        versions: vs.map((v) => ({
          version: v.version,
          state: v.state,
          authorName: v.author_name,
          publishedByName: v.published_name,
          at: new Date(v.published_at ?? v.updated_at).toISOString(),
          note: v.note,
          academies: used.get(`${v.key}@${v.version}`) ?? 0,
        })),
        texts: { version: shown.version, state: shown.state, words: shown.words },
      };
    }),
);

// --- Ops writes -------------------------------------------------------------------------------------------------------

const slug = (s: string): string =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28);

/**
 * An untrusted text per language, cleaned (pure; exported for tests): only the fifteen languages,
 * each trimmed and cut at its own limit (`max` is English's; Chinese gets half, Malayalam 1.4 times).
 */
export function cleanText(v: unknown, max: number): SiteText | null {
  if (!v || typeof v !== "object") return null;
  const out: SiteText = {};
  for (const l of ALL) {
    const t = (v as Record<string, unknown>)[l];
    if (t === undefined) continue;
    const limit = siteLimitFor(max, l);
    if (typeof t !== "string" || t.length > limit * 3) return null;
    out[l] = [...t.trim()].slice(0, limit).join("");
  }
  return out;
}

const cleanSuits = (v: unknown): string[] | null => {
  if (!Array.isArray(v)) return null;
  const ok = v.filter((x): x is string => typeof x === "string" && /^(any|[a-z_]{2,30})$/.test(x));
  return ok.length === v.length && ok.length <= 12 ? [...new Set(ok)] : null;
};

async function templateAndVersions(em: EntityManager, key: string) {
  const [t] = await em.execute<TemplateRow[]>(
    `SELECT key, status, copied_from, retired_reason, retired_name, retired_at FROM site_templates WHERE key = ? FOR UPDATE`,
    [key],
  );
  if (!t) throw coded.notFound("marketing_template_not_found", "no such template");
  const vs = await em.execute<VersionRow[]>(
    `SELECT ${VERSION_COLUMNS} FROM site_template_versions WHERE key = ? ORDER BY version DESC`,
    [key],
  );
  return { t, vs };
}

async function insertVersion(
  em: EntityManager,
  op: { name: string },
  key: string,
  version: number,
  from: Pick<
    VersionRow,
    "name" | "description" | "suits" | "layout" | "needs" | "colour" | "words"
  >,
): Promise<void> {
  await em.execute(
    `INSERT INTO site_template_versions
       (key, version, state, name, description, suits, layout, needs, colour, words, author_name, created_at, updated_at)
     VALUES (?, ?, 'draft', ?::jsonb, ?::jsonb, ?::text[], ?, ?::jsonb, ?, ?::jsonb, ?, now(), now())`,
    [
      key,
      version,
      JSON.stringify(from.name),
      JSON.stringify(from.description),
      pgArray(from.suits),
      from.layout,
      from.needs ? JSON.stringify(from.needs) : null,
      from.colour,
      JSON.stringify(from.words),
      op.name,
    ],
  );
}

export interface CreateTemplateRequest extends Idem {
  name: SiteText;
  suits?: string[];
  /** A copy of this template's newest version (words, layout, facts), as a draft with no academies. */
  copyOf?: string;
  /** The page structure of a template that is not a copy. */
  layout?: StarterLayout;
  /** The card's colour (a copy keeps the original's unless this is given). */
  colour?: SiteTemplateColour;
}

export const opsCreateSiteTemplate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/ops/site-templates",
  },
  async (req: CreateTemplateRequest): Promise<{ key: string }> =>
    opsGuard(async () => {
      const op = await websiteOperator();
      const name = cleanText(req.name, STARTER_TEXT_MAX);
      if (!name?.en?.trim())
        throw coded.invalidArgument(
          "marketing_template_invalid",
          "a template needs an English name",
        );
      const suits = req.suits === undefined ? ["any"] : cleanSuits(req.suits);
      if (!suits?.length)
        throw coded.invalidArgument("marketing_template_invalid", "choose the sports it suits");
      if (req.layout && !(STARTER_LAYOUTS as readonly string[]).includes(req.layout))
        throw coded.invalidArgument("marketing_template_invalid", "unknown page structure");
      if (req.colour !== undefined && !isSiteTemplateColour(req.colour))
        throw coded.invalidArgument("marketing_template_invalid", "unknown card colour");
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(op.auth),
          op: "opsCreateSiteTemplate",
          key: req.idempotencyKey,
        },
        async () => {
          const key = await withGlobal(await getOrm(), async (em) => {
            await ensureTemplates(em);
            let base: VersionRow | undefined;
            if (req.copyOf) {
              const { vs } = await templateAndVersions(em, req.copyOf);
              base = vs[0];
            }
            let k = slug(name.en!) || "template";
            if (!KEY.test(k)) k = `t-${k}`.slice(0, 31);
            const [taken] = await em.execute<{ n: string }[]>(
              `SELECT count(*)::text AS n FROM site_templates WHERE key = ?`,
              [k],
            );
            if (Number(taken?.n ?? 0) > 0)
              throw coded.alreadyExists(
                "marketing_template_exists",
                "a template with that name exists",
              );
            await em.execute(
              `INSERT INTO site_templates (key, status, copied_from, created_at) VALUES (?, 'draft', ?, now())`,
              [k, base ? base.key : null],
            );
            await insertVersion(em, op, k, 1, {
              name,
              description: base?.description ?? {},
              suits,
              layout: base?.layout ?? req.layout ?? "one",
              needs: base?.needs ?? null,
              colour: req.colour ?? base?.colour ?? "green",
              words: base?.words ?? seedStarterWords(),
            });
            return k;
          });
          await trailWebsiteAction(
            op,
            "site_template.created",
            `template ${key} created${req.copyOf ? ` as a copy of ${req.copyOf}` : ""}`,
          );
          return { key };
        },
      );
    }),
);

export interface EditTemplateRequest extends Idem {
  key: string;
  name?: SiteText;
  description?: SiteText;
  suits?: string[];
  layout?: StarterLayout;
  needs?: StarterNeeds | null;
  colour?: SiteTemplateColour;
  /** Words to set; a word not named is left as it is. A language's text may be "" to clear it. */
  words?: Partial<Record<StarterWordName, SiteText>>;
}

export const opsEditSiteTemplate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/marketing/ops/site-templates/draft",
  },
  async (req: EditTemplateRequest): Promise<{ card: OpsTemplateCard }> =>
    opsGuard(async () => {
      const op = await websiteOperator();
      const name = req.name === undefined ? undefined : cleanText(req.name, STARTER_TEXT_MAX);
      const description =
        req.description === undefined
          ? undefined
          : cleanText(req.description, STARTER_DESCRIPTION_MAX);
      const suits = req.suits === undefined ? undefined : cleanSuits(req.suits);
      if (name === null || description === null || suits === null || (suits && !suits.length))
        throw coded.invalidArgument(
          "marketing_template_invalid",
          "check the name, description and sports",
        );
      if (req.layout && !(STARTER_LAYOUTS as readonly string[]).includes(req.layout))
        throw coded.invalidArgument("marketing_template_invalid", "unknown page structure");
      if (
        req.needs &&
        (!["branches", "sports"].includes(req.needs.what) ||
          !(req.needs.min >= 1 && req.needs.min <= 20))
      )
        throw coded.invalidArgument("marketing_template_invalid", "check what the template needs");
      if (req.colour !== undefined && !isSiteTemplateColour(req.colour))
        throw coded.invalidArgument("marketing_template_invalid", "unknown card colour");
      const wordsGiven: Partial<StarterWords> = {};
      for (const [n, text] of Object.entries(req.words ?? {})) {
        if (!(STARTER_WORD_NAMES as readonly string[]).includes(n))
          throw coded.invalidArgument("marketing_template_invalid", "unknown template word");
        const t = cleanText(text, STARTER_TEXT_MAX);
        if (!t) throw coded.invalidArgument("marketing_template_invalid", "check the words");
        wordsGiven[n as StarterWordName] = t;
      }
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(op.auth),
          op: "opsEditSiteTemplate",
          key: req.idempotencyKey,
        },
        async () => {
          const card = await withGlobal(await getOrm(), async (em) => {
            const { t, vs } = await templateAndVersions(em, req.key);
            const draft = vs.find((v) => v.state === "draft");
            if (!draft)
              throw coded.failedPrecondition(
                "marketing_template_no_draft",
                "start a new version first",
              );
            const words: Partial<StarterWords> = { ...draft.words };
            for (const [n, text] of Object.entries(wordsGiven))
              words[n as StarterWordName] = { ...words[n as StarterWordName], ...text };
            await em.execute(
              `UPDATE site_template_versions
                  SET name = ?::jsonb, description = ?::jsonb, suits = ?::text[], layout = ?, needs = ?::jsonb,
                      colour = ?, words = ?::jsonb, updated_at = now()
                WHERE key = ? AND version = ?`,
              [
                JSON.stringify({ ...draft.name, ...name }),
                JSON.stringify({ ...draft.description, ...description }),
                pgArray(suits ?? draft.suits),
                req.layout ?? draft.layout,
                (req.needs === undefined ? draft.needs : req.needs)
                  ? JSON.stringify(req.needs === undefined ? draft.needs : req.needs)
                  : null,
                req.colour ?? draft.colour,
                JSON.stringify(words),
                req.key,
                draft.version,
              ],
            );
            const fresh = await em.execute<VersionRow[]>(
              `SELECT ${VERSION_COLUMNS} FROM site_template_versions WHERE key = ? ORDER BY version DESC`,
              [req.key],
            );
            return cardOf(t, fresh, await usedBy(em));
          });
          await trailWebsiteAction(op, "site_template.edited", `template ${req.key} draft edited`);
          return { card };
        },
      );
    }),
);

export const opsNewTemplateVersion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/ops/site-templates/version",
  },
  async (req: Idem & { key: string }): Promise<{ version: number }> =>
    opsGuard(async () => {
      const op = await websiteOperator();
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(op.auth),
          op: "opsNewTemplateVersion",
          key: req.idempotencyKey,
        },
        async () => {
          const version = await withGlobal(await getOrm(), async (em) => {
            const { vs } = await templateAndVersions(em, req.key);
            const draft = vs.find((v) => v.state === "draft");
            if (draft) return draft.version;
            const next = vs[0]!.version + 1;
            await insertVersion(em, op, req.key, next, vs[0]!);
            return next;
          });
          await trailWebsiteAction(
            op,
            "site_template.version_started",
            `template ${req.key} version ${version} started`,
          );
          return { version };
        },
      );
    }),
);

export const opsRestoreTemplateVersion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/ops/site-templates/restore",
  },
  async (req: Idem & { key: string; version: number }): Promise<{ version: number }> =>
    opsGuard(async () => {
      const op = await websiteOperator();
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(op.auth),
          op: "opsRestoreTemplateVersion",
          key: req.idempotencyKey,
        },
        async () => {
          const version = await withGlobal(await getOrm(), async (em) => {
            const { vs } = await templateAndVersions(em, req.key);
            const old = vs.find((v) => v.version === req.version && v.state === "published");
            if (!old)
              throw coded.notFound(
                "marketing_template_version_not_found",
                "no such published version",
              );
            const draft = vs.find((v) => v.state === "draft");
            if (draft)
              await em.execute(`DELETE FROM site_template_versions WHERE key = ? AND version = ?`, [
                req.key,
                draft.version,
              ]);
            const next = vs[0]!.version + (draft ? 0 : 1);
            await insertVersion(em, op, req.key, next, old);
            return next;
          });
          await trailWebsiteAction(
            op,
            "site_template.restored",
            `template ${req.key}: version ${req.version} restored as draft ${version}`,
          );
          return { version };
        },
      );
    }),
);

export const opsDiscardTemplateDraft = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/ops/site-templates/discard",
  },
  async (req: Idem & { key: string }): Promise<{ discarded: boolean }> =>
    opsGuard(async () => {
      const op = await websiteOperator();
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(op.auth),
          op: "opsDiscardTemplateDraft",
          key: req.idempotencyKey,
        },
        async () => {
          const gone = await withGlobal(await getOrm(), async (em) => {
            const { vs } = await templateAndVersions(em, req.key);
            const draft = vs.find((v) => v.state === "draft");
            if (!draft) return false;
            // A template that was never published goes away with its only draft.
            if (vs.length === 1)
              await em.execute(`DELETE FROM site_templates WHERE key = ?`, [req.key]);
            else
              await em.execute(`DELETE FROM site_template_versions WHERE key = ? AND version = ?`, [
                req.key,
                draft.version,
              ]);
            return true;
          });
          if (gone)
            await trailWebsiteAction(
              op,
              "site_template.discarded",
              `template ${req.key} draft discarded`,
            );
          return { discarded: gone };
        },
      );
    }),
);

export const opsPublishSiteTemplate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/ops/site-templates/publish",
  },
  async (req: Idem & { key: string; note?: string }): Promise<{ version: number }> =>
    opsGuard(async () => {
      const op = await websiteOperator({ stepUp: true });
      const note = (req.note ?? "").trim().slice(0, 500) || null;
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(op.auth),
          op: "opsPublishSiteTemplate",
          key: req.idempotencyKey,
        },
        async () => {
          const version = await withGlobal(await getOrm(), async (em) => {
            const { t, vs } = await templateAndVersions(em, req.key);
            const draft = vs.find((v) => v.state === "draft");
            if (!draft)
              throw coded.failedPrecondition(
                "marketing_template_no_draft",
                "there is no draft to publish",
              );
            if (!templateChecksPass(templatePublishChecks(factsOf(draft))))
              throw coded.failedPrecondition(
                "marketing_template_not_ready",
                "every language must be complete and every text within its limit before publishing",
              );
            await em.execute(
              `UPDATE site_template_versions SET state = 'published', published_name = ?, published_at = now(),
                      note = ?, updated_at = now() WHERE key = ? AND version = ?`,
              [op.name, note, req.key, draft.version],
            );
            if (t.status === "draft")
              await em.execute(`UPDATE site_templates SET status = 'live' WHERE key = ?`, [
                req.key,
              ]);
            return draft.version;
          });
          await trailWebsiteAction(
            op,
            "site_template.published",
            `template ${req.key} version ${version} published`,
          );
          return { version };
        },
      );
    }),
);

export const opsRetireSiteTemplate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/ops/site-templates/retire",
  },
  async (req: Idem & { key: string; reason: string }): Promise<{ retired: boolean }> =>
    opsGuard(async () => {
      const op = await websiteOperator({ stepUp: true });
      const reason = (req.reason ?? "").trim();
      if (reason.length < 10 || reason.length > 500)
        throw coded.invalidArgument(
          "marketing_template_reason_required",
          "give a reason of 10 to 500 characters",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(op.auth),
          op: "opsRetireSiteTemplate",
          key: req.idempotencyKey,
        },
        async () => {
          await withGlobal(await getOrm(), async (em) => {
            const { t, vs } = await templateAndVersions(em, req.key);
            if (t.status === "retired")
              throw coded.failedPrecondition("marketing_template_retired", "already retired");
            if (!vs.some((v) => v.state === "published"))
              throw coded.failedPrecondition(
                "marketing_template_not_found",
                "only a published template can be retired",
              );
            await em.execute(
              `UPDATE site_templates SET status = 'retired', retired_reason = ?, retired_name = ?, retired_at = now() WHERE key = ?`,
              [reason, op.name, req.key],
            );
          });
          await trailWebsiteAction(op, "site_template.retired", `template ${req.key} retired`);
          return { retired: true };
        },
      );
    }),
);

export const opsBringBackSiteTemplate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/ops/site-templates/bring-back",
  },
  async (req: Idem & { key: string }): Promise<{ status: "live" }> =>
    opsGuard(async () => {
      const op = await websiteOperator({ stepUp: true });
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(op.auth),
          op: "opsBringBackSiteTemplate",
          key: req.idempotencyKey,
        },
        async () => {
          await withGlobal(await getOrm(), async (em) => {
            const { t } = await templateAndVersions(em, req.key);
            if (t.status !== "retired")
              throw coded.failedPrecondition("marketing_template_not_retired", "it is not retired");
            await em.execute(
              `UPDATE site_templates SET status = 'live', retired_reason = NULL, retired_name = NULL, retired_at = NULL WHERE key = ?`,
              [req.key],
            );
          });
          await trailWebsiteAction(
            op,
            "site_template.brought_back",
            `template ${req.key} brought back`,
          );
          return { status: "live" as const };
        },
      );
    }),
);

// --- export and import ----------------------------------------------------------------------------------------------

/** One template's newest version as a file: the page structure and its words, never an academy's data. */
export const opsExportSiteTemplate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/ops/site-templates/export",
  },
  async (req: { key: Query<string> }): Promise<TemplateExportFile> =>
    opsGuard(async () => {
      const op = await websiteOperator();
      const { vs } = await withGlobal(await getOrm(), async (em) => {
        await ensureTemplates(em);
        return templateAndVersions(em, req.key);
      });
      const v = vs[0];
      if (!v) throw coded.notFound("marketing_template_not_found", "no such template");
      await trailWebsiteAction(op, "site_template.exported", `template ${req.key} exported`);
      return {
        format: TEMPLATE_EXPORT_FORMAT,
        formatVersion: TEMPLATE_EXPORT_VERSION,
        name: v.name,
        description: v.description,
        suits: v.suits,
        layout: v.layout,
        needs: v.needs,
        colour: v.colour,
        words: Object.fromEntries(
          STARTER_WORD_NAMES.filter((n) => v.words[n]).map((n) => [n, v.words[n]]),
        ) as TemplateExportFile["words"],
      };
    }),
);

/**
 * A template from a file: the same check the screen ran (`parseTemplateExport`), then a draft with
 * no academies and nothing copied from (`key` comes from the English name). A word the file lacks
 * starts as the first four templates' words, so the draft always builds.
 */
export const opsImportSiteTemplate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/ops/site-templates/import",
  },
  async (req: Idem & { file: TemplateExportFile }): Promise<{ key: string }> =>
    opsGuard(async () => {
      const op = await websiteOperator();
      const parsed = parseTemplateExport(req.file);
      if (!parsed.ok)
        throw coded.invalidArgument(
          "marketing_template_import_invalid",
          `this file can not be imported (${parsed.problem})`,
        );
      const f = parsed.file;
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(op.auth),
          op: "opsImportSiteTemplate",
          key: req.idempotencyKey,
        },
        async () => {
          const key = await withGlobal(await getOrm(), async (em) => {
            await ensureTemplates(em);
            let k = slug(f.name.en!) || "template";
            if (!KEY.test(k)) k = `t-${k}`.slice(0, 31);
            const [taken] = await em.execute<{ n: string }[]>(
              `SELECT count(*)::text AS n FROM site_templates WHERE key = ?`,
              [k],
            );
            if (Number(taken?.n ?? 0) > 0)
              throw coded.alreadyExists(
                "marketing_template_exists",
                "a template with that name exists",
              );
            await em.execute(
              `INSERT INTO site_templates (key, status, copied_from, created_at) VALUES (?, 'draft', NULL, now())`,
              [k],
            );
            await insertVersion(em, op, k, 1, {
              name: f.name,
              description: f.description,
              suits: f.suits,
              layout: f.layout,
              needs: f.needs,
              colour: f.colour,
              words: { ...seedStarterWords(), ...f.words },
            });
            return k;
          });
          await trailWebsiteAction(
            op,
            "site_template.imported",
            `template ${key} imported from a file`,
          );
          return { key };
        },
      );
    }),
);

// --- the console: pick and use -----------------------------------------------------------------------------------------

export interface SiteTemplateChoice {
  key: string;
  version: number;
  layout: StarterLayout;
  name: SiteText;
  description: SiteText;
  suits: string[];
  needs: StarterNeeds | null;
  /** The section kinds it creates, hero first. */
  sections: string[];
  /**
   * The words the template carries, in every language (`STARTER_WORD_NAMES`): the Start step builds
   * its live document with `buildStarterDocument(layout, words, input)`; nothing else is needed.
   */
  words: StarterWords;
  /** The pages it creates, with their titles in every language the words have. */
  pages: StarterPage[];
  /** False when the academy's own shape does not fit ("Not offered: needs 2 branches"). */
  offered: boolean;
}

export interface SiteTemplatesView {
  templates: SiteTemplateChoice[];
  /** The one the academy's shape suggests, when it is among the live templates. */
  suggested: string | null;
}

const editor = (): Caller => {
  const a = me();
  requirePermission(a, "site.content.edit", null);
  return a;
};

export const siteTemplates = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/site/v2/templates",
  },
  async (req: { branches?: Query<number>; sports?: Query<number> }): Promise<SiteTemplatesView> =>
    guard(async () => {
      editor();
      const shape = {
        branches: Math.max(0, Math.floor(Number(req.branches ?? 0)) || 0),
        sports: Math.max(0, Math.floor(Number(req.sports ?? 0)) || 0),
      };
      const { templates, versions } = await withGlobal(await getOrm(), loadAll);
      const live = templates.flatMap((t) => {
        if (t.status !== "live") return [];
        const v = versions.find((x) => x.key === t.key && x.state === "published");
        return v ? [v] : [];
      });
      const out = live.map((v): SiteTemplateChoice => ({
        key: v.key,
        version: v.version,
        layout: v.layout,
        name: v.name,
        description: v.description,
        suits: v.suits,
        needs: v.needs,
        sections: starterSectionKinds(v.layout),
        words: wordsOf(v.words),
        pages: starterPages(v.layout, wordsOf(v.words)),
        offered: !v.needs || shape[v.needs.what] >= v.needs.min,
      }));
      const want = suggestLayout(shape);
      return {
        templates: out,
        suggested: out.find((t) => t.key === want && t.offered)?.key ?? null,
      };
    }),
);

export interface UseTemplateRequest extends Idem {
  key: string;
  input: StarterInput;
}

export interface UsedTemplate {
  document: SiteDocumentV2;
  template: { key: string; version: number };
}

const REF_LIST = 40;

const wordsOf = (words: Partial<Record<StarterWordName, SiteText>>): StarterWords =>
  Object.fromEntries(STARTER_WORD_NAMES.map((n) => [n, words[n] ?? {}])) as StarterWords;

/** The wizard's answers, checked and cleaned; `invalid_argument` for languages or branches that do not fit. */
function cleanStarterInput(i: StarterInput | undefined): StarterInput {
  if (
    !i ||
    !(ALL as readonly string[]).includes(i.defaultLocale) ||
    !Array.isArray(i.locales) ||
    !i.locales.length ||
    i.locales.some((l) => !(ALL as readonly string[]).includes(l)) ||
    !i.locales.includes(i.defaultLocale) ||
    !Array.isArray(i.branchRefs) ||
    i.branchRefs.length > REF_LIST ||
    !["bold", "clean", "night"].includes(i.preset) ||
    !["system", "light", "dark"].includes(i.mode)
  )
    throw coded.invalidArgument("marketing_template_invalid", "check the languages and branches");
  return {
    defaultLocale: i.defaultLocale,
    locales: i.locales,
    preset: i.preset,
    mode: i.mode,
    headline: typeof i.headline === "string" ? i.headline.slice(0, 200) : "",
    eyebrow: cleanText(i.eyebrow, 120) ?? {},
    branchRefs: i.branchRefs.filter((r) => typeof r === "string"),
    email: typeof i.email === "string" ? i.email.slice(0, 254) : null,
    phone: typeof i.phone === "string" ? i.phone.slice(0, 40) : null,
    fees: i.fees === true,
  };
}

/** The live version of a template an academy may start from (`not_found`, `failed_precondition` when retired). */
async function liveVersion(key: string) {
  const { t, v } = await withGlobal(await getOrm(), async (em) => {
    const all = await loadAll(em);
    return {
      t: all.templates.find((x) => x.key === key),
      v: all.versions.find((x) => x.key === key && x.state === "published"),
    };
  });
  if (!t || !v) throw coded.notFound("marketing_template_not_found", "no such template");
  if (t.status === "retired")
    throw coded.failedPrecondition("marketing_template_retired", "this template is retired");
  return v;
}

export const useSiteTemplate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/v2/templates/use",
  },
  async (req: UseTemplateRequest): Promise<UsedTemplate> =>
    guard(async () => {
      const a = editor();
      const input = cleanStarterInput(req.input);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "useSiteTemplate",
          key: req.idempotencyKey,
        },
        async () => {
          const v = await liveVersion(req.key);
          const document = buildStarterDocument(v.layout, wordsOf(v.words), input);
          await inTenant(a, async (em) => {
            await em.execute(
              `INSERT INTO site_template_uses (tenant_id, key, version, used_at)
               VALUES (?::uuid, ?, ?, now())
               ON CONFLICT (tenant_id) DO UPDATE SET key = EXCLUDED.key, version = EXCLUDED.version, used_at = EXCLUDED.used_at`,
              [tid(em), v.key, v.version],
            );
          });
          await recordAudit(a, a.tenantID, {
            action: "site.template_used",
            scopePath: rootOf(a),
            target: { type: "site", id: `template:${v.key}`, label: `${v.key} v${v.version}` },
            idempotencyKey: req.idempotencyKey,
          });
          return { document, template: { key: v.key, version: v.version } };
        },
      );
    }),
);

export interface PreviewTemplateRequest {
  key: Query<string>;
  defaultLocale: Query<SiteLocale>;
  /** The site's languages, comma separated (`en,ar`); includes the default. */
  locales: Query<string>;
  preset?: Query<"bold" | "clean" | "night">;
  mode?: Query<"system" | "light" | "dark">;
  headline?: Query<string>;
  eyebrowEn?: Query<string>;
  eyebrowAr?: Query<string>;
  eyebrowRu?: Query<string>;
  /** The small line in the other languages, as JSON (`{"hi":"…"}`), at most 2000 characters. */
  eyebrows?: Query<string>;
  /** The branches (`scp_…`), comma separated. */
  branches?: Query<string>;
  email?: Query<string>;
  phone?: Query<string>;
  fees?: Query<boolean>;
}

/**
 * The starting document of a template for the given answers, built and returned: no use is recorded
 * and nothing is audited (`useSiteTemplate` does both), so a live preview can ask on every change.
 * The same live version `use` would start from, the same builder, the same checks.
 */
export const previewSiteTemplate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/site/v2/templates/preview",
  },
  async (req: PreviewTemplateRequest): Promise<UsedTemplate> =>
    guard(async () => {
      editor();
      const list = (v: string | undefined) =>
        (v ?? "")
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean);
      const eyebrow: SiteText = {};
      for (const [l, v] of [
        ["en", req.eyebrowEn],
        ["ar", req.eyebrowAr],
        ["ru", req.eyebrowRu],
      ] as const)
        if (v) eyebrow[l] = v;
      Object.assign(eyebrow, parseEyebrows(req.eyebrows), eyebrow);
      const input = cleanStarterInput({
        defaultLocale: req.defaultLocale as SiteLocale,
        locales: list(req.locales) as SiteLocale[],
        preset: (req.preset ?? "clean") as StarterInput["preset"],
        mode: (req.mode ?? "system") as StarterInput["mode"],
        headline: req.headline ?? "",
        eyebrow,
        branchRefs: list(req.branches),
        email: req.email ?? null,
        phone: req.phone ?? null,
        fees: req.fees === true,
      });
      const v = await liveVersion(req.key);
      return {
        document: buildStarterDocument(v.layout, wordsOf(v.words), input),
        template: { key: v.key, version: v.version },
      };
    }),
);

/** The preview's `eyebrows` query: a JSON object of language code to text (bad input is ignored; pure). */
export function parseEyebrows(raw: string | undefined): SiteText {
  if (!raw || raw.length > 2000) return {};
  try {
    return cleanSeedText(JSON.parse(raw));
  } catch {
    return {};
  }
}

/** The language-ready percentage of a version, for tests and callers that hold a row. */
export const versionReadiness = (v: Pick<VersionRow, "name" | "description" | "words">) =>
  starterReadiness(v);
