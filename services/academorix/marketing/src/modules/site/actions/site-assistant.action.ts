import { randomBytes } from "node:crypto";

import {
  SITE_ASSISTANT_LIMITS,
  SITE_LOCALES,
  SITE_LOCALE_INFO,
  isSiteTextPath,
  siteDraftField,
  siteTextAt,
  siteTextsOf,
  upgradeSite,
  type SiteAssistantDraftKind,
  type SiteAssistantDraftListWire,
  type SiteAssistantDraftStatus,
  type SiteAssistantDraftWire,
  type SiteAssistantMadeFrom,
  type SiteChoice,
  type SiteDocumentV2,
  type SiteLocale,
  type SitePlacedAiDraft,
  type SiteTranslationItem,
} from "@academorix/domain";
import { fromPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { ai, config } from "~encore/clients";

import { requirePermission } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { hit } from "#lib/rate-limit";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { idempotencyStore, sendLimits } from "../../../infra/cache";
import {
  inTenant,
  me,
  namesOf,
  rootOf,
  type Caller,
} from "../../campaigns/services/shared.service";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * The Assistant in the Website editor (sites revamp, canvas EditorAssistant, decision 06-K):
 * "Draft this section" and "Draft a translation". Academorix AI writes a DRAFT a person reviews;
 * nothing it writes is published by itself (the contract and the publish rule are in the domain's
 * `site-assistant.ts`).
 *
 *   GET  /marketing/site/v2/assistant/drafts                 open and placed drafts
 *   POST /marketing/site/v2/assistant/section-drafts         draft one section's prose field
 *   POST /marketing/site/v2/assistant/translation-drafts     draft a page's texts in a language
 *   POST /marketing/site/v2/assistant/drafts/:id/place       the editor put a section draft in
 *   POST /marketing/site/v2/assistant/drafts/:id/approve     a person approved it
 *   POST /marketing/site/v2/assistant/drafts/:id/discard     thrown away
 *
 * What the model sees: the academy's own public website words only, read here from the saved
 * draft document (never from the request): the page's title, its sections' kinds and titles, the
 * section's current words, the public names the academy typed for the programmes and branches it
 * chose. Never a child, a family, a message, a record's internal name or anything from another
 * service. The engine (platform/ai) enforces the kill switch, the academy's AI switch and notice,
 * redaction, credits and its own limits; this file adds the editor's permission
 * (`site.content.edit`), `sites.builder`, per-member and per-academy rate limits, idempotency, and
 * an audit with ids only (never the words). Tenant from the session only.
 */

export const SITE_SECTION_CAPABILITY = "website.section";
export const SITE_TRANSLATION_CAPABILITY = "website.translation";
const SECTION_TOOL = "propose_site_text";
const TRANSLATION_TOOL = "propose_site_translation";

const MEMBER_LIMIT = { bucket: "site-assistant-member", max: 30, windowMs: 600_000 };
const TENANT_LIMIT = { bucket: "site-assistant-tenant", max: 200, windowMs: 3_600_000 };

/** The language's name in English for a prompt (the metadata table's, "Simplified Chinese" for Chinese). */
const LANGUAGE: Readonly<Record<SiteLocale, string>> = Object.fromEntries(
  SITE_LOCALES.map((l) => [l, l === "zh-Hans" ? "Simplified Chinese" : SITE_LOCALE_INFO[l].name]),
) as Record<SiteLocale, string>;

/**
 * How to write each language (the translation wave's voice, glossary draft 1): the person to
 * address, the script, the loanwords, the punctuation. Digits are Latin in every language.
 */
export const LANGUAGE_VOICE: Readonly<Record<SiteLocale, string>> = {
  en: "Write clear international English.",
  ar: "Write Modern Standard Arabic in Arabic script; never transliterate.",
  hi: "Write plain everyday Hindi in Devanagari, addressing the reader as आप; keep common English loanwords in Devanagari (कोच, टीम, सेशन). Latin digits.",
  ur: "Write plain everyday Urdu in Urdu script with Urdu letters (ٹ ڈ ڑ ں ے), addressing the reader as آپ; keep common English loanwords in Urdu script (کوچ، ٹیم، سیشن). Latin digits.",
  bn: "Write plain standard Bengali in Bengali script, addressing the reader as আপনি; keep common English loanwords in Bengali script. Latin digits.",
  ml: "Write plain standard Malayalam in Malayalam script, addressing the reader as നിങ്ങൾ; keep common English loanwords in Malayalam script. Latin digits.",
  fil: 'Write standard Filipino as apps write it: short and friendly, with English loanwords where Filipinos use them (coach, team, invoice). No "po" in buttons.',
  fa: "Write plain standard Persian in Persian letters, addressing the reader as شما, with the half-space where it belongs (می‌شود، ثبت‌نام). Latin digits.",
  ru: "Write Russian in Cyrillic; never transliterate.",
  "zh-Hans":
    "Write concise Simplified Chinese as apps write it, addressing the reader as 您; no space between Chinese words; full-width punctuation. Latin digits.",
  fr: "Write clear international French, addressing the reader as vous; a space before : ; ! ? and guillemets « ».",
  es: "Write clear neutral Spanish that reads well in Spain and Latin America, addressing the reader as tú; opening ¿ and ¡.",
  "pt-BR": "Write Brazilian Portuguese, addressing the reader as você.",
  de: "Write clear standard German, addressing the reader as Sie; people as neutral forms where one exists (Mitarbeitende, Erziehungsberechtigte), otherwise with a colon (Trainer:in).",
  tr: "Write clear standard Turkish, addressing the reader as siz.",
};

const DRAFT_ID = /^sad_[A-Za-z0-9_-]{12}$/;
const PAGE_ID = /^[A-Za-z0-9_-]{1,64}$/;

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const editor = (): Caller => {
  const a = me();
  requirePermission(a, "site.content.edit", null);
  return a;
};

async function requireBuilder(): Promise<void> {
  if (!(await config.capabilityFlag({ key: "sites.builder" })).on)
    throw coded.failedPrecondition(
      "marketing_website_editor_is_not_available",
      "The Website editor isn't available for this academy",
    );
}

const isLocale = (v: unknown): v is SiteLocale =>
  typeof v === "string" && (SITE_LOCALES as readonly string[]).includes(v);

const json = (d: unknown) => JSON.stringify(d);

// --- rows ------------------------------------------------------------------------------------

interface DraftRow {
  id: string;
  kind: SiteAssistantDraftKind;
  status: SiteAssistantDraftStatus;
  page_id: string;
  section_id: string | null;
  locale: SiteLocale;
  ask: string;
  field: string | null;
  text: string;
  placed_text: string | null;
  made_from: SiteAssistantMadeFrom | null;
  items: SiteTranslationItem[];
  native_read_at: Date | null;
  credits: number;
  created_by: string;
  created_at: Date;
  approved_at: Date | null;
}

const DRAFT_COLUMNS = `id, kind, status, page_id, section_id, locale, ask, field, text, placed_text,
  made_from, items, native_read_at, credits, created_by, created_at, approved_at`;

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

async function toWire(rows: DraftRow[]): Promise<SiteAssistantDraftWire[]> {
  const names = await namesOf(rows.map((r) => toPublicId("user", r.created_by)));
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    status: r.status,
    pageId: r.page_id,
    sectionId: r.section_id,
    locale: r.locale,
    ask: r.ask,
    field: r.field,
    text: r.text,
    madeFrom: r.made_from,
    items: Array.isArray(r.items) ? r.items : [],
    nativeReadAt: iso(r.native_read_at),
    credits: r.credits,
    createdAt: new Date(r.created_at).toISOString(),
    createdBy: names.get(toPublicId("user", r.created_by)) ?? null,
    createdById: toPublicId("user", r.created_by),
    approvedAt: iso(r.approved_at),
  }));
}

async function readDraftDoc(em: EntityManager): Promise<SiteDocumentV2> {
  const [r] = await em.execute<{ draft: unknown }[]>(
    `SELECT draft FROM site_documents WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  if (!r)
    throw coded.failedPrecondition(
      "marketing_save_website_before_drafting",
      "Save the website before asking the Assistant",
    );
  return upgradeSite(r.draft as SiteDocumentV2);
}

async function readDraft(em: EntityManager, id: string): Promise<DraftRow> {
  const notFound = () =>
    coded.notFound("marketing_assistant_draft_not_found", "That draft isn't there any more");
  if (!DRAFT_ID.test(id)) throw notFound();
  const [r] = await em.execute<DraftRow[]>(
    `SELECT ${DRAFT_COLUMNS} FROM site_assistant_drafts WHERE tenant_id = ?::uuid AND id = ?`,
    [tid(em), id],
  );
  if (!r) throw notFound();
  return r;
}

/**
 * Section drafts put into their section and not approved yet (for publish, the schedule and the
 * editor's notices). A placed draft that was then discarded stays in this list: its words are still in
 * the section, and the gate (`withoutUnapprovedAiDrafts`) holds them back only while the section's
 * text still equals them, so they stay out of a publish until a person changes the words (SI21).
 * Call inside a tenant transaction.
 */
export async function placedAiDrafts(em: EntityManager): Promise<SitePlacedAiDraft[]> {
  const rows = await em.execute<
    { section_id: string; field: string; locale: SiteLocale; placed_text: string }[]
  >(
    `SELECT section_id, field, locale, placed_text FROM site_assistant_drafts
      WHERE tenant_id = ?::uuid AND kind = 'section' AND status IN ('placed', 'discarded')
        AND placed_text IS NOT NULL`,
    [tid(em)],
  );
  return rows.map((r) => ({
    sectionId: r.section_id,
    field: r.field,
    locale: r.locale,
    text: r.placed_text,
  }));
}

// --- facts: the academy's own public words only ----------------------------------------------

const word = (t: Partial<Record<SiteLocale, string>> | undefined, l: SiteLocale, d: SiteLocale) =>
  (t?.[l] || t?.[d] || "").trim();

const choicesOf = (s: { items?: unknown }): SiteChoice[] =>
  Array.isArray(s.items) ? (s.items as SiteChoice[]) : [];

/** What a section draft is made from (counts and the academy's own public names). Pure. */
export function madeFromOf(
  doc: SiteDocumentV2,
  pageId: string,
  locale: SiteLocale,
): SiteAssistantMadeFrom {
  const page = doc.pages.find((p) => p.id === pageId);
  const d = doc.defaultLocale;
  const programmes = (page?.sections ?? [])
    .filter((s) => s.kind === "programmes")
    .reduce((n, s) => n + choicesOf(s).length, 0);
  const places = [
    ...new Set(
      doc.pages
        .flatMap((p) => p.sections.filter((s) => s.kind === "branches"))
        .flatMap((s) => choicesOf(s).map((c) => word(c.label, locale, d)))
        .filter(Boolean),
    ),
  ].slice(0, 5);
  return { page: page ? word(page.title, locale, d) || page.path : "", programmes, places };
}

/** The facts sent with "Draft this section" (exported for the test: no person, no record id). */
export function sectionFacts(
  doc: SiteDocumentV2,
  pageId: string,
  sectionId: string,
  locale: SiteLocale,
): Record<string, unknown> {
  const d = doc.defaultLocale;
  const page = doc.pages.find((p) => p.id === pageId)!;
  const section = page.sections.find((s) => s.id === sectionId)!;
  const field = siteDraftField(section.kind)!;
  const programmes = page.sections
    .filter((s) => s.kind === "programmes")
    .flatMap((s) => choicesOf(s).map((c) => word(c.label, locale, d)))
    .filter(Boolean);
  const from = madeFromOf(doc, pageId, locale);
  return {
    page: { title: word(page.title, locale, d), path: page.path },
    sections: page.sections.map((s) => ({
      kind: s.kind,
      title: word((s as { title?: Partial<Record<SiteLocale, string>> }).title, locale, d),
    })),
    section: {
      kind: section.kind,
      title: word((section as { title?: Partial<Record<SiteLocale, string>> }).title, locale, d),
      field,
      current: siteTextAt(section, field, locale) || siteTextAt(section, field, d),
    },
    programmes,
    places: from.places,
  };
}

export function sectionSystemPrompt(locale: SiteLocale): string {
  return [
    "You are Academorix AI, writing a draft for a youth sports academy's public website. A person reviews every draft before it is used.",
    `Answer ONLY by calling ${SECTION_TOOL} with the text for the section described in the facts.`,
    "Use only the facts given. Never invent prices, times, ages, results, awards, names of people or promises.",
    "Never name, describe or picture a child. Never write about health, injuries or safeguarding.",
    "Plain words, sentence case, short sentences. No em dashes, no emoji, no exclamation marks, no headings.",
    "At most two short paragraphs, separated by one blank line.",
    `Write in ${LANGUAGE[locale]}. ${LANGUAGE_VOICE[locale]}`,
  ].join("\n");
}

export function translationSystemPrompt(from: SiteLocale, to: SiteLocale): string {
  return [
    "You are Academorix AI, translating a youth sports academy's public website. A native speaker reviews every draft before it goes live.",
    `Translate each text from ${LANGUAGE[from]} into ${LANGUAGE[to]}. Answer ONLY by calling ${TRANSLATION_TOOL} with every item's number and its translation.`,
    "Keep the meaning, the tone and any numbers, times and prices exactly. Do not add or leave out anything. Plain words, no em dashes, no emoji, no exclamation marks.",
    LANGUAGE_VOICE[to],
    "Names of the academy, people and places, product names (Academorix) and currency codes stay as written.",
  ].join("\n");
}

const sectionTool = {
  name: SECTION_TOOL,
  description:
    "Propose the section's text. Nothing is used until a person puts it in the section and approves it.",
  inputSchema: JSON.stringify({
    type: "object",
    properties: { text: { type: "string", maxLength: SITE_ASSISTANT_LIMITS.draft } },
    required: ["text"],
    additionalProperties: false,
  }),
};

const translationTool = {
  name: TRANSLATION_TOOL,
  description:
    "Propose a translation for each numbered text. Nothing is used until a person approves it.",
  inputSchema: JSON.stringify({
    type: "object",
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          properties: { n: { type: "integer" }, text: { type: "string" } },
          required: ["n", "text"],
          additionalProperties: false,
        },
      },
    },
    required: ["items"],
    additionalProperties: false,
  }),
};

/** Words the site never carries (the copy rules), tidied off a model's answer. */
export function tidyDraft(s: string, max: number): string {
  return s
    .replace(/\r\n?/g, "\n")
    .replace(/\s*—\s*/g, ", ")
    .replace(/!+/g, ".")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

/** The section tool's text, leniently (a string field), or "". */
export function readSectionText(input: string | undefined): string {
  try {
    const v = JSON.parse(input ?? "") as { text?: unknown };
    return typeof v?.text === "string" ? tidyDraft(v.text, SITE_ASSISTANT_LIMITS.draft) : "";
  } catch {
    return "";
  }
}

/** The translation tool's items by number, leniently. */
export function readTranslation(input: string | undefined): Map<number, string> {
  const out = new Map<number, string>();
  try {
    const v = JSON.parse(input ?? "") as { items?: unknown };
    if (Array.isArray(v?.items))
      for (const it of v.items as { n?: unknown; text?: unknown }[])
        if (Number.isInteger(it?.n) && typeof it?.text === "string" && it.text.trim())
          out.set(it.n as number, tidyDraft(it.text, SITE_ASSISTANT_LIMITS.draft));
  } catch {
    // nothing usable
  }
  return out;
}

const couldNotWrite = () =>
  coded.failedPrecondition(
    "marketing_assistant_wrote_nothing",
    "The Assistant couldn't write a draft for that. Try asking in other words.",
  );

// --- translation: which texts ----------------------------------------------------------------

interface SourceText {
  sectionId: string;
  path: string;
  source: string;
}

/**
 * The page's texts a translation draft covers: every text with words in the main language and
 * none in the target, plus every text whose main-language words changed since an earlier
 * draft for this page and language (redrafted). Pure; exported for the test.
 */
export function textsToTranslate(
  doc: SiteDocumentV2,
  pageId: string,
  target: SiteLocale,
  earlier: readonly SiteTranslationItem[],
): (SourceText & { previous: SiteTranslationItem | null })[] {
  const page = doc.pages.find((p) => p.id === pageId);
  if (!page) return [];
  const before = new Map(earlier.map((i) => [`${i.sectionId}|${i.path}`, i]));
  const out: (SourceText & { previous: SiteTranslationItem | null })[] = [];
  for (const s of page.sections)
    for (const t of siteTextsOf(s)) {
      const source = (t.text[doc.defaultLocale] ?? "").trim();
      if (!source || !isSiteTextPath(t.path)) continue;
      const prev = before.get(`${s.id}|${t.path}`) ?? null;
      const changed = prev && prev.source.trim() !== source;
      if (!(t.text[target] ?? "").trim() || changed)
        out.push({ sectionId: s.id, path: t.path, source, previous: changed ? prev : null });
    }
  return out.slice(0, SITE_ASSISTANT_LIMITS.translationTexts);
}

// --- endpoints -------------------------------------------------------------------------------

async function limit(a: Caller): Promise<void> {
  await hit(sendLimits, MEMBER_LIMIT, `${a.tenantID}:${a.userID}`);
  await hit(sendLimits, TENANT_LIMIT, a.tenantID);
}

const newId = () => `sad_${randomBytes(9).toString("base64url")}`;

/** `GET /marketing/site/v2/assistant/drafts` — open and placed drafts, newest first. */
export const siteAssistantDrafts = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/site/v2/assistant/drafts",
  },
  async (): Promise<SiteAssistantDraftListWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      const rows = await inTenant(a, (em) =>
        em.execute<DraftRow[]>(
          `SELECT ${DRAFT_COLUMNS} FROM site_assistant_drafts
            WHERE tenant_id = ?::uuid AND status IN ('open', 'placed')
            ORDER BY created_at DESC LIMIT ?`,
          [tid(em), SITE_ASSISTANT_LIMITS.listed],
        ),
      );
      return { drafts: await toWire(rows) };
    }),
);

interface SectionDraftRequest extends Idem {
  pageId: string;
  sectionId: string;
  /** The language the editor is writing in. */
  locale: string;
  /** What the person asks for (1 to 500 characters). */
  ask: string;
}

/** `POST /marketing/site/v2/assistant/section-drafts` — "Draft this section". */
export const draftSiteSection = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/v2/assistant/section-drafts",
    sensitive: true,
  },
  async (req: SectionDraftRequest): Promise<SiteAssistantDraftWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      const ask = (req.ask ?? "").trim();
      if (!ask || ask.length > SITE_ASSISTANT_LIMITS.ask)
        throw coded.invalidArgument(
          "marketing_assistant_ask_length",
          `Ask in 1 to ${SITE_ASSISTANT_LIMITS.ask} characters`,
        );
      if (!isLocale(req.locale))
        throw coded.invalidArgument("marketing_assistant_locale", "locale must be en, ar or ru");
      const locale = req.locale;
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "draftSiteSection",
          key: req.idempotencyKey,
        },
        async () => {
          const doc = await inTenant(a, readDraftDoc);
          const page = PAGE_ID.test(req.pageId)
            ? doc.pages.find((p) => p.id === req.pageId)
            : undefined;
          const section = page?.sections.find((s) => s.id === req.sectionId);
          if (!page || !section)
            throw coded.notFound(
              "marketing_assistant_section_not_found",
              "That section isn't in the saved draft yet. Wait for it to save, then ask again.",
            );
          const field = siteDraftField(section.kind);
          if (!field)
            throw coded.failedPrecondition(
              "marketing_assistant_kind_not_drafted",
              "The Assistant doesn't draft this kind of section",
            );
          if (!doc.locales.includes(locale))
            throw coded.invalidArgument(
              "marketing_assistant_locale_not_on_site",
              "The website doesn't have that language",
            );
          await limit(a);
          const facts = sectionFacts(doc, page.id, section.id, locale);
          const res = await ai.generate({
            capability: SITE_SECTION_CAPABILITY,
            system: sectionSystemPrompt(locale),
            // The ask stays the last line (the test engine scripts the tool from it).
            prompt: [`Website facts (JSON): ${json(facts)}`, "The editor asks:", ask].join("\n\n"),
            maxOutputTokens: 1200,
            contextRecords: page.sections.length,
            tools: [sectionTool],
          });
          const text = readSectionText(res.toolCalls.find((c) => c.name === SECTION_TOOL)?.input);
          if (!text) throw couldNotWrite();
          const madeFrom = madeFromOf(doc, page.id, locale);
          const row = await inTenant(a, async (em) => {
            const [r] = await em.execute<DraftRow[]>(
              `INSERT INTO site_assistant_drafts
                 (tenant_id, id, kind, status, page_id, section_id, locale, ask, field, text,
                  made_from, credits, created_by)
               VALUES (?::uuid, ?, 'section', 'open', ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?::uuid)
               RETURNING ${DRAFT_COLUMNS}`,
              [
                tid(em),
                newId(),
                page.id,
                section.id,
                locale,
                ask,
                field,
                text,
                json(madeFrom),
                Math.max(0, Math.round(res.credits ?? 0)),
                fromPublicId("user", a.userID),
              ],
            );
            return r!;
          });
          await audit(a, "site.assistant_drafted", row, req.idempotencyKey);
          const [w] = await toWire([row]);
          return w!;
        },
      );
    }),
);

interface TranslationDraftRequest extends Idem {
  pageId: string;
  /** The language to draft (one of the site's languages, not its main one). */
  locale: string;
}

/** `POST /marketing/site/v2/assistant/translation-drafts` — "Draft a translation". */
export const draftSiteTranslation = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/v2/assistant/translation-drafts",
    sensitive: true,
  },
  async (req: TranslationDraftRequest): Promise<SiteAssistantDraftWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      if (!isLocale(req.locale))
        throw coded.invalidArgument("marketing_assistant_locale", "locale must be en, ar or ru");
      const target = req.locale;
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "draftSiteTranslation",
          key: req.idempotencyKey,
        },
        async () => {
          const { doc, earlier } = await inTenant(a, async (em) => {
            const saved = await readDraftDoc(em);
            // The newest earlier draft for this page and language (redrafted rows read it).
            const [prev] = await em.execute<{ items: SiteTranslationItem[] }[]>(
              `SELECT items FROM site_assistant_drafts
                WHERE tenant_id = ?::uuid AND kind = 'translation' AND page_id = ? AND locale = ?
                  AND status <> 'discarded'
                ORDER BY created_at DESC LIMIT 1`,
              [tid(em), req.pageId, target],
            );
            return { doc: saved, earlier: Array.isArray(prev?.items) ? prev.items : [] };
          });
          const page = PAGE_ID.test(req.pageId)
            ? doc.pages.find((p) => p.id === req.pageId)
            : undefined;
          if (!page)
            throw coded.notFound(
              "marketing_assistant_page_not_found",
              "That page isn't there any more",
            );
          if (target === doc.defaultLocale || !doc.locales.includes(target))
            throw coded.invalidArgument(
              "marketing_assistant_translation_language",
              "Choose one of the website's other languages",
            );
          const texts = textsToTranslate(doc, page.id, target, earlier);
          if (!texts.length)
            throw coded.failedPrecondition(
              "marketing_assistant_nothing_to_translate",
              "Every text on this page already has this language",
            );
          await limit(a);
          const numbered = { items: texts.map((t, i) => ({ n: i + 1, text: t.source })) };
          const res = await ai.generate({
            capability: SITE_TRANSLATION_CAPABILITY,
            system: translationSystemPrompt(doc.defaultLocale, target),
            // The numbered texts stay the last line (the test engine scripts the tool from it).
            prompt: ["Texts to translate (JSON):", json(numbered)].join("\n"),
            maxOutputTokens: 2000,
            contextRecords: texts.length,
            tools: [translationTool],
          });
          const got = readTranslation(
            res.toolCalls.find((c) => c.name === TRANSLATION_TOOL)?.input,
          );
          const items: SiteTranslationItem[] = texts.flatMap((t, i) => {
            const draft = got.get(i + 1);
            return draft
              ? [
                  {
                    sectionId: t.sectionId,
                    path: t.path,
                    source: t.source,
                    draft,
                    previousSource: t.previous?.source ?? null,
                    previousDraft: t.previous?.draft ?? null,
                  },
                ]
              : [];
          });
          if (!items.length) throw couldNotWrite();
          const row = await inTenant(a, async (em) => {
            // One open translation per page and language: a new one replaces the open one.
            await em.execute(
              `UPDATE site_assistant_drafts SET status = 'discarded', updated_at = now()
                WHERE tenant_id = ?::uuid AND kind = 'translation' AND page_id = ? AND locale = ?
                  AND status = 'open'`,
              [tid(em), page.id, target],
            );
            const [r] = await em.execute<DraftRow[]>(
              `INSERT INTO site_assistant_drafts
                 (tenant_id, id, kind, status, page_id, section_id, locale, items, credits,
                  created_by)
               VALUES (?::uuid, ?, 'translation', 'open', ?, NULL, ?, ?::jsonb, ?, ?::uuid)
               RETURNING ${DRAFT_COLUMNS}`,
              [
                tid(em),
                newId(),
                page.id,
                target,
                json(items),
                Math.max(0, Math.round(res.credits ?? 0)),
                fromPublicId("user", a.userID),
              ],
            );
            return r!;
          });
          await audit(a, "site.assistant_drafted", row, req.idempotencyKey);
          const [w] = await toWire([row]);
          return w!;
        },
      );
    }),
);

async function audit(a: Caller, action: string, row: DraftRow, key: string): Promise<void> {
  // Ids and enums only: never the ask, the words or a translation.
  await recordAudit(a, a.tenantID, {
    action,
    scopePath: rootOf(a),
    target: { type: "site_assistant_draft", id: row.id, label: "Website draft" },
    changes: [
      { field: "kind", before: null, after: row.kind, class: "public" },
      { field: "status", before: null, after: row.status, class: "public" },
      { field: "page", before: null, after: row.page_id, class: "public" },
      { field: "locale", before: null, after: row.locale, class: "public" },
    ],
    idempotencyKey: `${key}:${action}`,
  });
}

/** Moves one draft between statuses in a tenant transaction; refuses a move from a wrong status. */
async function move(
  a: Caller,
  id: string,
  key: string,
  op: string,
  step: (em: EntityManager, d: DraftRow) => Promise<DraftRow>,
): Promise<SiteAssistantDraftWire> {
  return idempotent(
    idempotencyStore,
    { tenant: a.tenantID, actor: idempotencyActor(a), op, key },
    async () => {
      const row = await inTenant(a, async (em) => step(em, await readDraft(em, id)));
      await audit(a, `site.assistant_${row.status}`, row, key);
      const [w] = await toWire([row]);
      return w!;
    },
  );
}

const wrongState = () =>
  coded.failedPrecondition(
    "marketing_assistant_draft_state",
    "That draft was already used or thrown away",
  );

/** `POST /marketing/site/v2/assistant/drafts/:id/place` — the editor put a section draft in. */
export const placeSiteDraft = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/v2/assistant/drafts/:id/place",
  },
  async (req: Idem & { id: string }): Promise<SiteAssistantDraftWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      return move(a, req.id, req.idempotencyKey, "placeSiteDraft", async (em, d) => {
        if (d.kind !== "section" || d.status !== "open") throw wrongState();
        // The words as the Assistant wrote them: publish compares the section with these.
        const [r] = await em.execute<DraftRow[]>(
          `UPDATE site_assistant_drafts SET status = 'placed', placed_text = text, updated_at = now()
            WHERE tenant_id = ?::uuid AND id = ? RETURNING ${DRAFT_COLUMNS}`,
          [tid(em), d.id],
        );
        // Another draft placed in the same section earlier no longer holds its words.
        await em.execute(
          `UPDATE site_assistant_drafts SET status = 'discarded', updated_at = now()
            WHERE tenant_id = ?::uuid AND kind = 'section' AND section_id = ? AND status = 'placed'
              AND id <> ?`,
          [tid(em), d.section_id, d.id],
        );
        return r!;
      });
    }),
);

interface ApproveRequest extends Idem {
  id: string;
  /**
   * The language the approver uses the console in. Approving an Arabic or Russian translation in
   * that same language records the native read (assumed: the approver reads it natively).
   */
  readerLocale?: string | null;
}

/** `POST /marketing/site/v2/assistant/drafts/:id/approve` — a person approved it. */
export const approveSiteDraft = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/v2/assistant/drafts/:id/approve",
  },
  async (req: ApproveRequest): Promise<SiteAssistantDraftWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      return move(a, req.id, req.idempotencyKey, "approveSiteDraft", async (em, d) => {
        const ok =
          d.kind === "section" ? d.status === "placed" || d.status === "open" : d.status === "open";
        if (!ok) throw wrongState();
        const native =
          d.kind === "translation" && d.locale !== "en" && req.readerLocale === d.locale;
        const [r] = await em.execute<DraftRow[]>(
          `UPDATE site_assistant_drafts
              SET status = 'approved', approved_at = now(), updated_at = now(),
                  native_read_at = CASE WHEN ? THEN COALESCE(native_read_at, now()) ELSE native_read_at END
            WHERE tenant_id = ?::uuid AND id = ? RETURNING ${DRAFT_COLUMNS}`,
          [native, tid(em), d.id],
        );
        return r!;
      });
    }),
);

/** `POST /marketing/site/v2/assistant/drafts/:id/discard` — thrown away. */
export const discardSiteDraft = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/v2/assistant/drafts/:id/discard",
  },
  async (req: Idem & { id: string }): Promise<SiteAssistantDraftWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      return move(a, req.id, req.idempotencyKey, "discardSiteDraft", async (em, d) => {
        if (d.status !== "open" && d.status !== "placed") throw wrongState();
        const [r] = await em.execute<DraftRow[]>(
          `UPDATE site_assistant_drafts SET status = 'discarded', updated_at = now()
            WHERE tenant_id = ?::uuid AND id = ? RETURNING ${DRAFT_COLUMNS}`,
          [tid(em), d.id],
        );
        return r!;
      });
    }),
);
