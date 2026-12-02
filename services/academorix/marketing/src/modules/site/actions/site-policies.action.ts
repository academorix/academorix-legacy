import {
  SITE_CORE_LOCALES,
  SITE_LOCALES,
  SITE_POLICY_PATHS,
  SITE_POLICY_RECORD_KINDS,
  SITE_POLICY_SHOWN_IN,
  SITE_POLICY_HEADING_MAX,
  fillWord,
  isSiteV2,
  isSitePolicyRecordKind,
  policyLocalesToCheck,
  policyNeedsReview,
  policyProblems,
  policyReview,
  trialTermsProblem,
  type PublicPolicies,
  type SiteDocument,
  type SiteDocumentV2,
  type SiteLocale,
  type SitePolicyContent,
  type SitePolicyRecordKind,
  type SitePolicyReviewRow,
  type SitePolicySection,
  type SiteTrialTerms,
} from "@academorix/domain";
import { fromPublicId, toPublicId, withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { commerce } from "~encore/clients";

import { requirePermission } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";
import {
  inTenant,
  me,
  namesOf,
  rootOf,
  type Caller,
} from "../../campaigns/services/shared.service";
import { opsGuard, trailWebsiteAction, websiteOperator } from "../services/site-ops-auth.service";
import {
  policyLanguagesFor,
  policySeedContent,
  withPolicyLanguages,
} from "../functions/site-policy-seed.function";
import { dropWordsExtras } from "../functions/site-words-cache.function";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * The academy's policies and the words on money (sites revamp wave 3g; board SitePolicies):
 *
 *   privacy, refunds and terms, each started from the platform's template (version, "up to date" or
 *   "the template changed: review needed"), written and published by the academy with every publish
 *   kept (restore makes a new draft). A site cannot go live without a published privacy policy
 *   (`canGoLive`; `requirePrivacyPolicy`). The public site reads the published ones from the words
 *   extras (site-words.ts), `{academy}` filled in.
 *
 *   "Trial and prices": the trial is free or costs a price, and the VAT note ("Prices include 5% VAT"
 *   or "This academy does not charge VAT"). Words on the website only: invoices and VAT stay
 *   Finance's. The VAT rate and status are read from Finance (commerce `siteVatFacts`): a note that
 *   contradicts Finance, or a status Finance has not confirmed, is refused.
 *
 * Console (`site.content.edit`, tenant from the session):
 *   GET  /marketing/site/v2/policies              the three policies' status, the trial and VAT terms
 *   GET  /marketing/site/v2/policies/detail       one policy: template, live, draft, versions, review
 *   POST /marketing/site/v2/policies/start        a draft from the template (or from the live text)
 *   PUT  /marketing/site/v2/policies/draft        save the draft
 *   POST /marketing/site/v2/policies/publish      publish the draft as the next version
 *   POST /marketing/site/v2/policies/discard      drop the draft
 *   POST /marketing/site/v2/policies/restore      an older version as a new draft
 *   POST /marketing/site/v2/policies/review       a draft that takes the new template's sections or keeps
 *                                                 the academy's, section by section
 *   PUT  /marketing/site/v2/trial-terms           the trial and VAT words
 * Ops (`website_content`):
 *   GET  /marketing/ops/site-policy-templates     the platform's templates and their versions
 *   POST /marketing/ops/site-policy-templates     publish a new version of one template
 * Audit carries the policy kind and version, never the text.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const editor = (): Caller => {
  const a = me();
  requirePermission(a, "site.content.edit", null);
  return a;
};

const ALL: readonly SiteLocale[] = SITE_LOCALES;

// --- the platform templates -----------------------------------------------------------------------------

interface TemplateRow {
  kind: SitePolicyRecordKind;
  version: number;
  content: SitePolicyContent;
  note: string | null;
  published_name: string;
  published_at: Date;
}

let toppedUp = false;

/** Test hook: look for new seed languages again. */
export const resetPolicyTopUp = (): void => {
  toppedUp = false;
};

/**
 * Version 1 of each template, added once when none exists (the seed). When the seed file gained
 * languages the newest version lacks, they are published as the next version, made by the platform
 * ("New languages"): an academy that started from the template is asked to review it, as for any
 * template change. Once per process; nothing is replaced.
 */
async function ensureTemplates(em: EntityManager): Promise<void> {
  await em.execute(`SELECT pg_advisory_xact_lock(hashtext('marketing.site_policy_templates'))`);
  for (const kind of SITE_POLICY_RECORD_KINDS) {
    const [have] = await em.execute<{ n: string }[]>(
      `SELECT count(*)::text AS n FROM site_policy_templates WHERE kind = ?`,
      [kind],
    );
    if (Number(have?.n ?? 0) > 0) continue;
    await em.execute(
      `INSERT INTO site_policy_templates (kind, version, content, note, published_name, published_at)
       VALUES (?, 1, ?::jsonb, 'First version', 'Academorix', now())`,
      [kind, JSON.stringify(policySeedContent(kind))],
    );
  }
  if (toppedUp) return;
  for (const kind of SITE_POLICY_RECORD_KINDS) {
    const [latest] = await em.execute<{ version: number; content: SitePolicyContent }[]>(
      `SELECT version, content FROM site_policy_templates WHERE kind = ? ORDER BY version DESC LIMIT 1`,
      [kind],
    );
    if (!latest) continue;
    const up = withPolicyLanguages(latest.content, policyLanguagesFor(kind));
    if (!up.changed) continue;
    await em.execute(
      `INSERT INTO site_policy_templates (kind, version, content, note, published_name, published_at)
       VALUES (?, ?, ?::jsonb, 'New languages', 'Academorix', now())`,
      [kind, latest.version + 1, JSON.stringify(up.content)],
    );
  }
  toppedUp = true;
}

async function templateVersions(kind?: SitePolicyRecordKind): Promise<TemplateRow[]> {
  return withGlobal(await getOrm(), async (em) => {
    await ensureTemplates(em);
    return em.execute<TemplateRow[]>(
      `SELECT kind, version, content, note, published_name, published_at
         FROM site_policy_templates ${kind ? "WHERE kind = ?" : ""} ORDER BY kind, version DESC`,
      kind ? [kind] : [],
    );
  });
}

// --- rows and clean-up ------------------------------------------------------------------------------------

interface PolicyRow {
  kind: SitePolicyRecordKind;
  version: number;
  status: "draft" | "published" | "superseded";
  content: SitePolicyContent;
  template_version: number | null;
  base_template_version: number | null;
  restored_from: number | null;
  author_id: string;
  published_by: string | null;
  published_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const POLICY_COLUMNS = `kind, version, status, content, template_version, base_template_version,
  restored_from, author_id::text AS author_id, published_by::text AS published_by, published_at,
  created_at, updated_at`;

async function policyRows(em: EntityManager, kind?: SitePolicyRecordKind): Promise<PolicyRow[]> {
  const rows = await em.execute<PolicyRow[]>(
    `SELECT ${POLICY_COLUMNS} FROM site_policy_versions
      WHERE tenant_id = ?::uuid ${kind ? "AND kind = ?" : ""} ORDER BY kind, version DESC`,
    kind ? [tid(em), kind] : [tid(em)],
  );
  // Stored as uuids; the rest of the product (names, audit) speaks public ids.
  return rows.map((r) => ({
    ...r,
    author_id: toPublicId("user", r.author_id),
    published_by: r.published_by ? toPublicId("user", r.published_by) : null,
  }));
}

const trimmed = (v: unknown, max: number): string | null =>
  typeof v === "string" ? v.trim().slice(0, max) : null;

/**
 * An untrusted policy body made into the one shape (pure; exported for tests): only the three
 * languages, text trimmed, nothing but strings. Null when it is not a policy at all.
 */
export function cleanPolicy(input: unknown): SitePolicyContent | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as { title?: unknown; sections?: unknown };
  if (!Array.isArray(raw.sections)) return null;
  const text = (v: unknown, max: number): Partial<Record<SiteLocale, string>> => {
    const out: Partial<Record<SiteLocale, string>> = {};
    if (v && typeof v === "object")
      for (const l of ALL) {
        const t = trimmed((v as Record<string, unknown>)[l], max);
        if (t) out[l] = t;
      }
    return out;
  };
  const sections: SitePolicySection[] = [];
  for (const s of raw.sections.slice(0, 40)) {
    if (!s || typeof s !== "object") return null;
    const x = s as { id?: unknown; heading?: unknown; paragraphs?: unknown };
    const paragraphs: Partial<Record<SiteLocale, string[]>> = {};
    if (x.paragraphs && typeof x.paragraphs === "object")
      for (const l of ALL) {
        const list = (x.paragraphs as Record<string, unknown>)[l];
        if (Array.isArray(list))
          paragraphs[l] = list
            .slice(0, 40)
            .map((p) => trimmed(p, 4000) ?? "")
            .filter((p) => p !== "");
      }
    sections.push({
      id: typeof x.id === "string" ? x.id : "",
      heading: text(x.heading, SITE_POLICY_HEADING_MAX * 2),
      paragraphs,
    });
  }
  return { title: text(raw.title, 400), sections };
}

/** Languages the academy's site is written in (its document's), default `en`. */
async function siteLocales(em: EntityManager): Promise<SiteLocale[]> {
  const [r] = await em.execute<{ draft: SiteDocument | SiteDocumentV2 | null }[]>(
    `SELECT draft FROM site_documents WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  const d = r?.draft;
  if (!d) return ["en"];
  const list = isSiteV2(d) ? d.locales : [d.defaultLocale];
  const ok = list.filter((l): l is SiteLocale => (ALL as readonly string[]).includes(l));
  return ok.length ? ok : ["en"];
}

/**
 * The languages a policy of this academy must be written in: its default language and the shipped
 * ones (English, Arabic, Russian) it publishes in. The twelve other languages are optional.
 */
async function siteRequiredLocales(em: EntityManager): Promise<SiteLocale[]> {
  const [r] = await em.execute<{ draft: SiteDocument | SiteDocumentV2 | null }[]>(
    `SELECT draft FROM site_documents WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  const d = r?.draft;
  if (!d) return ["en"];
  const core = SITE_CORE_LOCALES as readonly string[];
  const list = isSiteV2(d) ? d.locales : [d.defaultLocale];
  const need = new Set<SiteLocale>([d.defaultLocale, ...list.filter((l) => core.includes(l))]);
  return SITE_LOCALES.filter((l) => need.has(l));
}

// --- the trial and VAT words ----------------------------------------------------------------------------------

export interface StoredTerms {
  trial: SiteTrialTerms | null;
  vatNote: "included" | "none" | null;
}

/** The academy's trial and VAT-note setting (nothing chosen = no claim is made). */
export async function readTerms(em: EntityManager): Promise<StoredTerms> {
  const [r] = await em.execute<
    {
      trial_kind: "free" | "priced" | null;
      trial_price_minor: string | number | null;
      trial_currency: string | null;
      vat_note: "included" | "none" | null;
    }[]
  >(
    `SELECT trial_kind, trial_price_minor, trial_currency, vat_note
       FROM site_trial_terms WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  if (!r) return { trial: null, vatNote: null };
  const trial: SiteTrialTerms | null =
    r.trial_kind === "free"
      ? { kind: "free" }
      : r.trial_kind === "priced" && r.trial_price_minor !== null && r.trial_currency
        ? { kind: "priced", priceMinor: Number(r.trial_price_minor), currency: r.trial_currency }
        : null;
  return { trial, vatNote: r.vat_note };
}

/**
 * The policies a visitor can read: the published version of each kind, `{academy}` filled in. With
 * `draft` (the editor's preview) a kind with a draft shows the draft instead, so what the member is
 * writing is what the preview draws; a kind with no published version and a draft shows the draft.
 */
export async function publishedPolicies(
  em: EntityManager,
  academyName: string,
  opts: { draft?: boolean } = {},
): Promise<PublicPolicies> {
  const all = await policyRows(em);
  const rows = (
    opts.draft
      ? SITE_POLICY_RECORD_KINDS.flatMap((k) => {
          const of = all.filter((r) => r.kind === k);
          const pick =
            of.find((r) => r.status === "draft") ?? of.find((r) => r.status === "published");
          return pick ? [pick] : [];
        })
      : all.filter((r) => r.status === "published")
  ).map((r) => (r.published_at ? r : { ...r, published_at: r.updated_at }));
  const out: PublicPolicies = {};
  const fillAll = (t: Partial<Record<SiteLocale, string>>) =>
    Object.fromEntries(
      Object.entries(t).map(([l, v]) => [l, fillWord(v, { academy: academyName })]),
    ) as Partial<Record<SiteLocale, string>>;
  for (const r of rows)
    out[r.kind] = {
      kind: r.kind,
      version: r.version,
      publishedAt: new Date(r.published_at!).toISOString(),
      title: fillAll(r.content.title),
      sections: r.content.sections.map((s) => ({
        id: s.id,
        heading: fillAll(s.heading),
        paragraphs: Object.fromEntries(
          Object.entries(s.paragraphs).map(([l, ps]) => [
            l,
            (ps ?? []).map((p) => fillWord(p, { academy: academyName })),
          ]),
        ) as Partial<Record<SiteLocale, string[]>>,
      })),
    };
  return out;
}

/** Whether the academy (the transaction's tenant) has a published privacy policy. */
export async function privacyPublished(em: EntityManager): Promise<boolean> {
  return (await policyRows(em, "privacy")).some((r) => r.status === "published");
}

/** A site cannot go live without a published privacy policy. */
export async function hasPrivacyPolicy(a: Caller): Promise<boolean> {
  return inTenant(a, privacyPublished);
}

/** Refuse (`marketing_privacy_policy_required`) while no privacy policy is published. */
export async function requirePrivacyPolicy(a: Caller): Promise<void> {
  if (!(await hasPrivacyPolicy(a)))
    throw coded.failedPrecondition(
      "marketing_privacy_policy_required",
      "publish a privacy policy before the website goes live",
    );
}

// --- views -----------------------------------------------------------------------------------------------------------

export interface SitePolicyVersionView {
  version: number;
  status: "draft" | "published" | "superseded";
  templateVersion: number | null;
  restoredFrom: number | null;
  authorName: string | null;
  publishedByName: string | null;
  publishedAt: string | null;
  updatedAt: string;
}

export interface SitePolicySummary {
  kind: SitePolicyRecordKind;
  path: string;
  /**
   * `draft` (never published), `published` (live, the template has not moved or the academy
   * took its changes), `review` (live, and the template changed in a way to look at) or
   * `editing` (live, with a newer draft).
   */
  state: "draft" | "published" | "review" | "editing";
  live: SitePolicyVersionView | null;
  draft: SitePolicyVersionView | null;
  /** The platform template's newest version and when it was published. */
  template: { version: number; publishedAt: string };
  /** Sections where the platform template and this academy differ (empty when nothing to review). */
  differing: number;
  shownIn: string[];
}

export interface SiteTermsView {
  trial: SiteTrialTerms | null;
  vatNote: "included" | "none" | null;
  /** Finance's answer, read now: what a VAT note may say. */
  finance: {
    status: "unconfirmed" | "not_registered" | "registered";
    rateBps: number | null;
    currency: string;
  } | null;
}

export interface SitePoliciesView {
  policies: SitePolicySummary[];
  terms: SiteTermsView;
  /** A site goes live only with a published privacy policy. */
  canGoLive: boolean;
}

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

function versionView(r: PolicyRow, names: Map<string, string>): SitePolicyVersionView {
  return {
    version: r.version,
    status: r.status,
    templateVersion: r.template_version,
    restoredFrom: r.restored_from,
    authorName: names.get(r.author_id) ?? null,
    publishedByName: r.published_by ? (names.get(r.published_by) ?? null) : null,
    publishedAt: iso(r.published_at),
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

const latestTemplate = (rows: TemplateRow[], kind: SitePolicyRecordKind): TemplateRow =>
  rows.find((t) => t.kind === kind)!;

const templateAt = (rows: TemplateRow[], kind: SitePolicyRecordKind, v: number | null) =>
  rows.find((t) => t.kind === kind && t.version === v);

/** Review rows of the live policy against the newest template (empty without a template base). */
function reviewOf(
  live: PolicyRow,
  templates: TemplateRow[],
): { rows: SitePolicyReviewRow[]; base: TemplateRow | undefined; latest: TemplateRow } {
  const latest = latestTemplate(templates, live.kind);
  const base = templateAt(
    templates,
    live.kind,
    live.base_template_version ?? live.template_version,
  );
  const rows = base ? policyReview(base.content, latest.content, live.content) : [];
  return { rows, base, latest };
}

async function financeFacts(tenantId: string): Promise<SiteTermsView["finance"]> {
  try {
    return await commerce.siteVatFacts({ tenantId });
  } catch {
    return null;
  }
}

async function summaries(a: Caller): Promise<SitePoliciesView> {
  const templates = await templateVersions();
  const [rows, terms, finance] = await Promise.all([
    inTenant(a, (em) => policyRows(em)),
    inTenant(a, readTerms),
    financeFacts(a.tenantID),
  ]);
  const names = await namesOf(rows.flatMap((r) => [r.author_id, r.published_by]));
  const policies = SITE_POLICY_RECORD_KINDS.map((kind): SitePolicySummary => {
    const mine = rows.filter((r) => r.kind === kind);
    const live = mine.find((r) => r.status === "published") ?? null;
    const draft = mine.find((r) => r.status === "draft") ?? null;
    const latest = latestTemplate(templates, kind);
    const rev = live ? reviewOf(live, templates) : null;
    const needs = !!rev && policyNeedsReview(rev.rows);
    return {
      kind,
      path: SITE_POLICY_PATHS[kind],
      state: !live ? "draft" : draft ? "editing" : needs ? "review" : "published",
      live: live ? versionView(live, names) : null,
      draft: draft ? versionView(draft, names) : null,
      template: {
        version: latest.version,
        publishedAt: new Date(latest.published_at).toISOString(),
      },
      differing: rev ? rev.rows.filter((r) => r.state !== "same").length : 0,
      shownIn: [...SITE_POLICY_SHOWN_IN[kind]],
    };
  });
  return {
    policies,
    terms: { ...terms, finance },
    canGoLive: policies.find((p) => p.kind === "privacy")?.live !== null,
  };
}

export const sitePolicies = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/site/v2/policies" },
  async (): Promise<SitePoliciesView> => guard(async () => summaries(editor())),
);

export interface SitePolicyDetail {
  kind: SitePolicyRecordKind;
  template: { version: number; publishedAt: string; content: SitePolicyContent };
  live: { version: number; content: SitePolicyContent } | null;
  draft: { version: number; content: SitePolicyContent } | null;
  versions: SitePolicyVersionView[];
  /** Live against the newest template, section by section (only the sections that differ). */
  review: SitePolicyReviewRow[];
  /** The languages the academy's site is written in. */
  locales: SiteLocale[];
  /**
   * The languages a publish needs: the site's default and its English, Arabic and Russian, plus any
   * other language the draft has started. A language with no words shows the default's policy.
   */
  required: SiteLocale[];
}

const kindOf = (v: unknown): SitePolicyRecordKind => {
  if (!isSitePolicyRecordKind(v))
    throw coded.invalidArgument("marketing_policy_kind_unknown", "unknown policy");
  return v;
};

export const sitePolicyDetail = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/site/v2/policies/detail",
  },
  async (req: { kind: Query<"kind"> }): Promise<SitePolicyDetail> =>
    guard(async () => {
      const a = editor();
      const kind = kindOf(req.kind);
      const templates = await templateVersions(kind);
      const [rows, locales, requiredBase] = await Promise.all([
        inTenant(a, (em) => policyRows(em, kind)),
        inTenant(a, siteLocales),
        inTenant(a, siteRequiredLocales),
      ]);
      const names = await namesOf(rows.flatMap((r) => [r.author_id, r.published_by]));
      const live = rows.find((r) => r.status === "published") ?? null;
      const draft = rows.find((r) => r.status === "draft") ?? null;
      const latest = templates[0]!;
      return {
        kind,
        template: {
          version: latest.version,
          publishedAt: new Date(latest.published_at).toISOString(),
          content: latest.content,
        },
        live: live && { version: live.version, content: live.content },
        draft: draft && { version: draft.version, content: draft.content },
        versions: rows.map((r) => versionView(r, names)),
        review: live
          ? reviewOf(
              live,
              templates.map((t) => ({ ...t, kind })),
            ).rows.filter((r) => r.state !== "same")
          : [],
        locales,
        required: policyLocalesToCheck(
          draft?.content ?? live?.content ?? latest.content,
          requiredBase,
        ),
      };
    }),
);

// --- writes --------------------------------------------------------------------------------------------------------

async function nextVersion(em: EntityManager, kind: SitePolicyRecordKind): Promise<number> {
  const [r] = await em.execute<{ v: number }[]>(
    `SELECT coalesce(max(version), 0)::int AS v FROM site_policy_versions
      WHERE tenant_id = ?::uuid AND kind = ?`,
    [tid(em), kind],
  );
  return (r?.v ?? 0) + 1;
}

async function insertDraft(
  em: EntityManager,
  a: Caller,
  kind: SitePolicyRecordKind,
  content: SitePolicyContent,
  from: {
    templateVersion: number | null;
    baseTemplateVersion: number | null;
    restoredFrom?: number;
  },
): Promise<number> {
  const version = await nextVersion(em, kind);
  await em.execute(
    `INSERT INTO site_policy_versions
       (tenant_id, kind, version, status, content, template_version, base_template_version,
        restored_from, author_id, created_at, updated_at)
     VALUES (?::uuid, ?, ?, 'draft', ?::jsonb, ?, ?, ?, ?::uuid, now(), now())`,
    [
      tid(em),
      kind,
      version,
      JSON.stringify(content),
      from.templateVersion,
      from.baseTemplateVersion,
      from.restoredFrom ?? null,
      fromPublicId("user", a.userID),
    ],
  );
  return version;
}

const draftOf = async (em: EntityManager, kind: SitePolicyRecordKind) =>
  (await policyRows(em, kind)).find((r) => r.status === "draft") ?? null;

/**
 * A draft write that found no draft: a publish, a discard or a restore ran between the read and the
 * write. The caller reloads (`aborted`); the write never lands on a row that is now live.
 */
const draftMoved = () =>
  coded.aborted(
    "marketing_website_changed_reload_and_try_again",
    "The policy changed — reload and try again",
  );

/** Rewrites the draft's text; only a row that is still a draft (a publish in between made it live). */
export async function writeDraftContent(
  em: EntityManager,
  kind: SitePolicyRecordKind,
  version: number,
  content: SitePolicyContent,
): Promise<void> {
  const done = await em.execute<{ version: number }[]>(
    `UPDATE site_policy_versions SET content = ?::jsonb, updated_at = now()
      WHERE tenant_id = ?::uuid AND kind = ? AND version = ? AND status = 'draft'
      RETURNING version`,
    [JSON.stringify(content), tid(em), kind, version],
  );
  if (!done.length) throw draftMoved();
}

/** Deletes the draft; only a row that is still a draft, never the policy a publish just made live. */
export async function deleteDraftRow(
  em: EntityManager,
  kind: SitePolicyRecordKind,
  version: number,
): Promise<void> {
  const done = await em.execute<{ version: number }[]>(
    `DELETE FROM site_policy_versions
      WHERE tenant_id = ?::uuid AND kind = ? AND version = ? AND status = 'draft'
      RETURNING version`,
    [tid(em), kind, version],
  );
  if (!done.length) throw draftMoved();
}

const audit = (
  a: Caller,
  action: string,
  kind: SitePolicyRecordKind,
  version: number,
  key?: string,
) => {
  // A draft changed too: the editor's preview reads drafts, so the composed words are dropped now.
  dropWordsExtras(a.tenantID);
  return recordAudit(a, a.tenantID, {
    action,
    scopePath: rootOf(a),
    target: { type: "site", id: `policy:${kind}`, label: `${kind} v${version}` },
    idempotencyKey: key ?? null,
  });
};

export interface StartSitePolicyRequest extends Idem {
  kind: SitePolicyRecordKind;
  /** `template` (default; the newest platform template) or `live` (a copy of the published text). */
  from?: "template" | "live";
}

export const startSitePolicy = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/v2/policies/start",
  },
  async (req: StartSitePolicyRequest): Promise<{ version: number }> =>
    guard(async () => {
      const a = editor();
      const kind = kindOf(req.kind);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "startSitePolicy",
          key: req.idempotencyKey,
        },
        async () => {
          const templates = await templateVersions(kind);
          const latest = templates[0]!;
          const out = await inTenant(a, async (em) => {
            const rows = await policyRows(em, kind);
            const draft = rows.find((r) => r.status === "draft");
            if (draft) return { version: draft.version };
            const live = rows.find((r) => r.status === "published");
            const copyLive = req.from === "live" && !!live;
            const version = await insertDraft(
              em,
              a,
              kind,
              copyLive ? live!.content : latest.content,
              copyLive
                ? {
                    templateVersion: live!.template_version,
                    baseTemplateVersion: live!.base_template_version,
                  }
                : { templateVersion: latest.version, baseTemplateVersion: latest.version },
            );
            return { version };
          });
          await audit(a, "site.policy_saved", kind, out.version, req.idempotencyKey);
          return out;
        },
      );
    }),
);

export interface SaveSitePolicyRequest extends Idem {
  kind: SitePolicyRecordKind;
  content: SitePolicyContent;
}

export const saveSitePolicy = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/marketing/site/v2/policies/draft",
  },
  async (req: SaveSitePolicyRequest): Promise<{ version: number }> =>
    guard(async () => {
      const a = editor();
      const kind = kindOf(req.kind);
      const content = cleanPolicy(req.content);
      if (!content)
        throw coded.invalidArgument("marketing_policy_invalid", "this is not a policy text");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveSitePolicy",
          key: req.idempotencyKey,
        },
        async () => {
          // A draft may be unfinished; only structure that can never be shown is refused here (and a
          // link that is not https, mailto, tel or a page of the site: it is never stored).
          const bad = [
            ...policyProblems(content, []),
            // A link is checked in every language, written or not (a link is never stored unsafe).
            ...policyProblems(content, ALL).filter((p) => p.problem === "link_unsafe"),
          ].find(
            (p) =>
              p.problem === "link_unsafe" ||
              p.problem === "section_id_invalid" ||
              p.problem === "section_id_duplicate" ||
              p.problem === "sections_many",
          );
          if (bad)
            throw coded.invalidArgument("marketing_policy_invalid", `policy: ${bad.problem}`);
          const out = await inTenant(a, async (em) => {
            const draft = await draftOf(em, kind);
            if (!draft)
              throw coded.failedPrecondition(
                "marketing_policy_no_draft",
                "start a draft of this policy first",
              );
            await writeDraftContent(em, kind, draft.version, content);
            return { version: draft.version };
          });
          await audit(a, "site.policy_saved", kind, out.version, req.idempotencyKey);
          return out;
        },
      );
    }),
);

export interface SitePolicyKindRequest extends Idem {
  kind: SitePolicyRecordKind;
}

export const publishSitePolicy = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/v2/policies/publish",
  },
  async (req: SitePolicyKindRequest): Promise<{ version: number }> =>
    guard(async () => {
      const a = editor();
      const kind = kindOf(req.kind);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "publishSitePolicy",
          key: req.idempotencyKey,
        },
        async () => {
          const out = await inTenant(a, async (em) => {
            const draft = await draftOf(em, kind);
            if (!draft)
              throw coded.failedPrecondition(
                "marketing_policy_no_draft",
                "there is no draft of this policy to publish",
              );
            const problems = policyProblems(
              draft.content,
              policyLocalesToCheck(draft.content, await siteRequiredLocales(em)),
            );
            if (problems.length)
              throw coded.invalidArgument(
                "marketing_policy_invalid",
                `finish the policy first: ${problems[0]!.problem}`,
              );
            // The draft row is locked first: a discard or a second publish that ran meanwhile has
            // already taken it, and the live policy must not be retired for nothing.
            const gone = () =>
              coded.failedPrecondition(
                "marketing_policy_no_draft",
                "there is no draft of this policy to publish",
              );
            const locked = await em.execute<{ version: number }[]>(
              `SELECT version FROM site_policy_versions
                WHERE tenant_id = ?::uuid AND kind = ? AND version = ? AND status = 'draft'
                FOR UPDATE`,
              [tid(em), kind, draft.version],
            );
            if (!locked.length) throw gone();
            await em.execute(
              `UPDATE site_policy_versions SET status = 'superseded', updated_at = now()
                WHERE tenant_id = ?::uuid AND kind = ? AND status = 'published'`,
              [tid(em), kind],
            );
            const done = await em.execute<{ version: number }[]>(
              `UPDATE site_policy_versions
                  SET status = 'published', published_by = ?::uuid, published_at = now(), updated_at = now()
                WHERE tenant_id = ?::uuid AND kind = ? AND version = ? AND status = 'draft'
                RETURNING version`,
              [fromPublicId("user", a.userID), tid(em), kind, draft.version],
            );
            // Nothing published: fail, and the transaction gives the live policy back.
            if (!done.length) throw gone();
            return { version: draft.version };
          });
          await audit(a, "site.policy_published", kind, out.version, req.idempotencyKey);
          dropWordsExtras(a.tenantID);
          return out;
        },
      );
    }),
);

export const discardSitePolicyDraft = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/v2/policies/discard",
  },
  async (req: SitePolicyKindRequest): Promise<{ discarded: boolean }> =>
    guard(async () => {
      const a = editor();
      const kind = kindOf(req.kind);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "discardSitePolicyDraft",
          key: req.idempotencyKey,
        },
        async () => {
          const gone = await inTenant(a, async (em) => {
            const draft = await draftOf(em, kind);
            if (!draft) return null;
            await deleteDraftRow(em, kind, draft.version);
            return draft.version;
          });
          if (gone) await audit(a, "site.policy_saved", kind, gone, req.idempotencyKey);
          return { discarded: gone !== null };
        },
      );
    }),
);

export interface RestoreSitePolicyRequest extends SitePolicyKindRequest {
  version: number;
}

export const restoreSitePolicy = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/v2/policies/restore",
  },
  async (req: RestoreSitePolicyRequest): Promise<{ version: number }> =>
    guard(async () => {
      const a = editor();
      const kind = kindOf(req.kind);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "restoreSitePolicy",
          key: req.idempotencyKey,
        },
        async () => {
          const out = await inTenant(a, async (em) => {
            const rows = await policyRows(em, kind);
            const old = rows.find((r) => r.version === req.version && r.status !== "draft");
            if (!old) throw coded.notFound("marketing_policy_version_not_found", "no such version");
            const draft = rows.find((r) => r.status === "draft");
            if (draft) await deleteDraftRow(em, kind, draft.version);
            const version = await insertDraft(em, a, kind, old.content, {
              templateVersion: old.template_version,
              baseTemplateVersion: old.base_template_version,
              restoredFrom: old.version,
            });
            return { version };
          });
          await audit(a, "site.policy_restored", kind, out.version, req.idempotencyKey);
          return out;
        },
      );
    }),
);

export interface ReviewSitePolicyRequest extends SitePolicyKindRequest {
  /** Per differing section: keep the academy's text or use the new template's. */
  choices: { id: string; use: "mine" | "template" }[];
}

export const reviewSitePolicy = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/v2/policies/review",
  },
  async (req: ReviewSitePolicyRequest): Promise<{ version: number }> =>
    guard(async () => {
      const a = editor();
      const kind = kindOf(req.kind);
      if (!Array.isArray(req.choices))
        throw coded.invalidArgument("marketing_policy_invalid", "choices are required");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "reviewSitePolicy",
          key: req.idempotencyKey,
        },
        async () => {
          const templates = await templateVersions(kind);
          const latest = templates[0]!;
          const out = await inTenant(a, async (em) => {
            const rows = await policyRows(em, kind);
            const live = rows.find((r) => r.status === "published");
            if (!live)
              throw coded.failedPrecondition(
                "marketing_policy_not_published",
                "nothing is published to review",
              );
            const choice = new Map(req.choices.map((c) => [c.id, c.use]));
            const mine = new Map(live.content.sections.map((s) => [s.id, s]));
            const tmpl = new Map(latest.content.sections.map((s) => [s.id, s]));
            const order = [
              ...latest.content.sections.map((s) => s.id),
              ...live.content.sections.map((s) => s.id).filter((id) => !tmpl.has(id)),
            ];
            const sections: SitePolicySection[] = order.flatMap((id) => {
              const use = choice.get(id);
              const pick =
                use === "template"
                  ? tmpl.get(id)
                  : use === "mine"
                    ? mine.get(id)
                    : (mine.get(id) ?? tmpl.get(id));
              return pick ? [pick] : [];
            });
            const content: SitePolicyContent = {
              title:
                choice.get("$title") === "template" ? latest.content.title : live.content.title,
              sections,
            };
            const draft = rows.find((r) => r.status === "draft");
            if (draft) await deleteDraftRow(em, kind, draft.version);
            const version = await insertDraft(em, a, kind, content, {
              templateVersion: latest.version,
              baseTemplateVersion: latest.version,
            });
            return { version };
          });
          await audit(a, "site.policy_saved", kind, out.version, req.idempotencyKey);
          return out;
        },
      );
    }),
);

// --- the trial and VAT words ---------------------------------------------------------------------------------------

export interface SaveSiteTermsRequest extends Idem {
  /** "A trial is free" / "A trial costs ..."; null = not chosen (no claim). */
  trial: SiteTrialTerms | null;
  /** "Prices include VAT" / "This academy does not charge VAT"; null = no note. */
  vatNote: "included" | "none" | null;
}

export const saveSiteTerms = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/marketing/site/v2/trial-terms",
  },
  async (req: SaveSiteTermsRequest): Promise<SiteTermsView> =>
    guard(async () => {
      const a = editor();
      const trial = req.trial ?? null;
      if (trial && trial.kind !== "free" && trial.kind !== "priced")
        throw coded.invalidArgument("marketing_trial_terms_invalid", "choose free or a price");
      if (trialTermsProblem(trial))
        throw coded.invalidArgument("marketing_trial_terms_invalid", "enter the trial's price");
      if (req.vatNote !== null && req.vatNote !== "included" && req.vatNote !== "none")
        throw coded.invalidArgument("marketing_trial_terms_invalid", "choose a VAT note");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveSiteTerms",
          key: req.idempotencyKey,
        },
        async () => {
          const finance = await financeFacts(a.tenantID);
          if (req.vatNote) {
            if (!finance || finance.status === "unconfirmed")
              throw coded.failedPrecondition(
                "marketing_vat_unconfirmed",
                "confirm your VAT status in Finance first",
              );
            const ok = req.vatNote === "included" ? "registered" : "not_registered";
            if (finance.status !== ok)
              throw coded.failedPrecondition(
                "marketing_vat_note_conflicts_finance",
                "the VAT note must match your VAT status in Finance",
              );
          }
          await inTenant(a, async (em) => {
            await em.execute(
              `INSERT INTO site_trial_terms
                 (tenant_id, trial_kind, trial_price_minor, trial_currency, vat_note, updated_by, updated_at)
               VALUES (?::uuid, ?, ?, ?, ?, ?::uuid, now())
               ON CONFLICT (tenant_id) DO UPDATE SET
                 trial_kind = EXCLUDED.trial_kind, trial_price_minor = EXCLUDED.trial_price_minor,
                 trial_currency = EXCLUDED.trial_currency, vat_note = EXCLUDED.vat_note,
                 updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at`,
              [
                tid(em),
                trial?.kind ?? null,
                trial?.kind === "priced" ? trial.priceMinor : null,
                trial?.kind === "priced" ? trial.currency : null,
                req.vatNote,
                fromPublicId("user", a.userID),
              ],
            );
          });
          await recordAudit(a, a.tenantID, {
            action: "site.terms_changed",
            scopePath: rootOf(a),
            target: { type: "site", id: "trial-terms", label: "trial and VAT words" },
            changes: [
              { field: "trial", after: trial?.kind ?? null, class: "public" },
              { field: "vatNote", after: req.vatNote, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          dropWordsExtras(a.tenantID);
          const stored = await inTenant(a, readTerms);
          return { ...stored, finance };
        },
      );
    }),
);

// --- Ops: the platform's policy templates ----------------------------------------------------------------------

export interface OpsPolicyTemplateView {
  kind: SitePolicyRecordKind;
  version: number;
  publishedAt: string;
  publishedByName: string;
  note: string | null;
  content: SitePolicyContent;
}

export interface OpsPolicyTemplatesView {
  /** The newest version of each template, then older ones, newest first. */
  templates: OpsPolicyTemplateView[];
}

export const opsPolicyTemplates = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/ops/site-policy-templates",
  },
  async (): Promise<OpsPolicyTemplatesView> =>
    opsGuard(async () => {
      await websiteOperator();
      const rows = await templateVersions();
      return {
        templates: rows.map((r) => ({
          kind: r.kind,
          version: r.version,
          publishedAt: new Date(r.published_at).toISOString(),
          publishedByName: r.published_name,
          note: r.note,
          content: r.content,
        })),
      };
    }),
);

export interface PublishPolicyTemplateRequest extends Idem {
  kind: SitePolicyRecordKind;
  content: SitePolicyContent;
  /** What changed, shown beside the version (at most 500 characters). */
  note?: string;
}

export const opsPublishPolicyTemplate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/ops/site-policy-templates",
  },
  async (
    req: PublishPolicyTemplateRequest,
  ): Promise<{ kind: SitePolicyRecordKind; version: number }> =>
    opsGuard(async () => {
      const op = await websiteOperator({ stepUp: true });
      const kind = kindOf(req.kind);
      const content = cleanPolicy(req.content);
      if (!content)
        throw coded.invalidArgument("marketing_policy_invalid", "this is not a policy text");
      // English, Arabic and Russian are always there; any other language is optional, but one that is
      // started is finished (a template is never half written in a language).
      const problems = policyProblems(content, policyLocalesToCheck(content, SITE_CORE_LOCALES));
      if (problems.length)
        throw coded.invalidArgument(
          "marketing_policy_invalid",
          `a template is written in English, Arabic and Russian, and in every language it starts: ${problems[0]!.problem}`,
        );
      const note = (req.note ?? "").trim().slice(0, 500) || null;
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(op.auth),
          op: "opsPublishPolicyTemplate",
          key: req.idempotencyKey,
        },
        async () => {
          const version = await withGlobal(await getOrm(), async (em) => {
            await ensureTemplates(em);
            const [r] = await em.execute<{ v: number }[]>(
              `SELECT max(version)::int AS v FROM site_policy_templates WHERE kind = ?`,
              [kind],
            );
            const v = (r?.v ?? 0) + 1;
            await em.execute(
              `INSERT INTO site_policy_templates (kind, version, content, note, published_name, published_at)
               VALUES (?, ?, ?::jsonb, ?, ?, now())`,
              [kind, v, JSON.stringify(content), note, op.name],
            );
            return v;
          });
          await trailWebsiteAction(
            op,
            "site_policy_template.published",
            `${kind} template version ${version} published`,
          );
          return { kind, version };
        },
      );
    }),
);
