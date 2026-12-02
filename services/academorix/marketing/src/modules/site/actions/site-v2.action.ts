import { createHmac, randomBytes } from "node:crypto";

import {
  SITE_LIVE_KINDS,
  SITE_LOCALES,
  emptySiteV2,
  siteLanguageReadiness,
  isSiteImageKey,
  isSiteV2,
  sitePublishProblems,
  siteSafetyProblems,
  upgradeSite,
  withoutUnapprovedAiDrafts,
  type SiteBrandedApp,
  type SiteChoice,
  type SiteDocument,
  type SiteDocumentV2,
  type SiteLiveCoach,
  type SiteLiveData,
  type SiteLiveForm,
  type SiteLiveItem,
  type SiteLiveKind,
  type SiteLivePhoto,
  type SiteLanguageReadiness,
  type SiteLiveSection,
  type SiteSectionV2,
  type SiteText,
  type SiteLocale,
} from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { commerce, config, iam, scheduling, tenancy } from "~encore/clients";

import { can, requirePermission } from "#lib/authz";
import { coded, guard, withCode } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { hit, hitIp } from "#lib/rate-limit";
import { requireFreshSecondFactor } from "#lib/step-up";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { idempotencyStore, sendLimits, siteDataCache } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";
import {
  inTenant,
  me,
  namesOf,
  rootOf,
  type Caller,
} from "../../campaigns/services/shared.service";
import { brandedAppOf } from "./site-app.action";
import { noteDownloadUse } from "./site-downloads.action";
import { gonePostsOf } from "./site-post-checks.action";
import {
  coachesLive,
  requireStaffDeclared,
  staffDeclaredOnce,
  trialCoachChoices,
} from "../services/site-coaches.service";
import { siteMarksOf } from "../services/site-marks.service";
import { placedAiDrafts } from "./site-assistant.action";
import { dayIn, liveOffers } from "./site-offers.action";
import { liveTeamSwitches, storedSwitches } from "../services/site-team-switches.service";
import { nativeReadLocales, requireBetaConfirmed } from "./site-language-reads.action";
import { requirePrivacyPolicy } from "./site-policies.action";
import { requireQuotesApproved } from "./site-asks.action";
import { requireShareImagesAllowed } from "./site-images.action";
import { siteExtrasFor } from "./site-words.action";
import {
  latestResultsLive,
  resultsLive,
  resultsRefsOf,
  shownResultsSections,
} from "../functions/site-results.function";
import { purgeSiteCache } from "../services/site-purge.service";
import { siteOpenTo } from "./site-visibility.action";
import { recordSiteVersion } from "../functions/site-version-store.function";
import { authAs } from "#lib/synthetic-auth";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * The academy website, document v2 (plan sites-builder-2026-11-12 §5–6; ADR-0021 amended). The
 * Website editor's own endpoints, kept apart from the v1 form editor's on the server (review F4):
 *
 *   GET  /marketing/site/v2           the draft as v2 (a v1 draft upgraded on the fly)
 *   PUT  /marketing/site/v2           save (safety check + every chosen record re-checked as the
 *                                     caller, F6; one audit per editing session, F9)
 *   PUT  /marketing/site/v2/publish   safety + completeness + re-check; renderer v2; a brand
 *                                     staged in the editor goes live with it (tenancy, F7)
 *   PUT  /marketing/site/v2/revert    back to the last classic site (audited)
 *   PUT  /marketing/site/unpublish    take the website offline (audited, purges)
 *   GET  /sites/data?host=            PUBLIC: numbers, times, prices and enums for the records the
 *                                     academy chose, one by one, keyed by an opaque per-site key;
 *                                     the words are the academy's own from the published document
 *
 * The v2 endpoints need `sites.builder` (server-checked). Tenant from the session, or for the
 * public read from the host; never from the request.
 */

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

interface Row {
  draft: SiteDocument | SiteDocumentV2;
  published: SiteDocument | SiteDocumentV2 | null;
  version: number;
  updated_at: Date;
  published_at: Date | null;
  published_renderer: string | null;
  classic_published: SiteDocument | null;
  classic_draft: SiteDocument | null;
  data_salt: string | null;
  draft_template: string | null;
  draft_editors: string[] | null;
}

/**
 * A branch on the live site with the key its live items carry (`publicKey` under the published
 * version's salt): the widget set-up's step 3 narrows a widget to one branch with it
 * (`data-branch`), and the widget frame filters by it.
 */
export interface SiteBranchKeyWire {
  /** `scp_…`, for the editor to match its own records. */
  ref: string;
  /** The opaque public key (the same as the branch's item in `/sites/data`). */
  key: string;
  /** The branch's public name, as the site's branches section shows it. */
  label: SiteText;
}

const COLUMNS = `draft, published, version, updated_at, published_at, published_renderer,
  classic_published, classic_draft, data_salt, draft_template, draft_editors`;

/**
 * SQL: the saver joins the draft's editors since it last went live (first saver first, at most
 * 20). Two parameters: the saver's user uuid, twice.
 */
export const JOIN_DRAFT_EDITORS = `draft_editors = CASE
    WHEN ?::text = ANY(draft_editors) OR cardinality(draft_editors) >= 20 THEN draft_editors
    ELSE array_append(draft_editors, ?::text) END`;

/** A template id as the editor's Start sends it (`one`, `branches`, …); anything else is dropped. */
const TEMPLATE_ID = /^[a-z][a-z0-9-]{1,30}$/;

async function readRow(em: EntityManager): Promise<Row | null> {
  const [r] = await em.execute<Row[]>(
    `SELECT ${COLUMNS} FROM site_documents WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  return r ?? null;
}

const json = (d: unknown) => JSON.stringify(d);

export interface SiteEditorV2Wire {
  draft: SiteDocumentV2;
  /** What visitors see now as v2 (a classic copy upgraded), or null when the site isn't live. */
  published: SiteDocumentV2 | null;
  renderer: "classic" | "v2" | null;
  unpublishedChanges: boolean;
  version: number;
  updatedAt: string | null;
  publishedAt: string | null;
  /** A classic copy exists to go back to. */
  canRevert: boolean;
  /** The caller may choose fee plans and show fees (commerce decides, F6). */
  canShowFees: boolean;
  canEdit: boolean;
  /** The template the draft was started from (the Design tab's template card); null when none. */
  template: string | null;
  /**
   * Who saved the draft since it last went live, first saver first (EditorHistory "unpublished
   * changes by you and Dalia Ghanem"). Names read now; `you` marks the caller.
   */
  editedBy: { name: string | null; you: boolean }[];
  /**
   * For an editor who can't publish the brand (read-only Brand tab, "Ask Khalid … or Mariam …"):
   * the names of up to three members who can (`settings.tenant.edit`). Empty for one who
   * can, or when unknown.
   */
  brandPublishers: string[];
  /**
   * The branches of the LIVE site and their public keys, once per branch, in the site's order
   * (empty before the first publish: no key exists yet). Branches chosen only in the draft get a
   * key when they go live.
   */
  branchKeys: SiteBranchKeyWire[];
  /** The branded app add-on as the App settings show it (canvas EditorApp); "none" when not taken. */
  brandedApp: SiteBrandedApp;
  /**
   * The post links of the draft's social sections whose post no longer exists on its service
   * (site-post-checks.ts, canvas EditorEmbedBlocks "When the post is gone").
   */
  gonePosts?: string[];
  /**
   * Publish readiness per language of the draft (default first): the texts each language has, what
   * is missing, whether a Beta language was confirmed. A language with gaps can still be published.
   */
  languages: SiteLanguageReadiness[];
}

/** The live site's branches and their public keys (pure; exported for tests). */
export function branchKeysOf(
  published: SiteDocument | SiteDocumentV2 | null,
  salt: string | null,
): SiteBranchKeyWire[] {
  if (!published || !salt || !isSiteV2(published)) return [];
  const out = new Map<string, SiteBranchKeyWire>();
  for (const p of published.pages) {
    if (p.hidden) continue;
    for (const s of p.sections)
      if (s.kind === "branches" && !s.hidden && Array.isArray(s.items))
        for (const c of s.items)
          if (!out.has(c.ref))
            out.set(c.ref, { ref: c.ref, key: publicKey(salt, c.ref), label: c.label });
  }
  return [...out.values()];
}

/** Up to three members who can publish the brand, by name (best effort; empty on any doubt). */
async function brandPublishers(a: Caller): Promise<string[]> {
  if (can(a, "settings.tenant.edit", null)) return [];
  try {
    const { holders } = await iam.permissionHolders(
      { permission: "settings.tenant.edit" },
      { authData: authAs({ tenantID: a.tenantID, name: "Website" }) },
    );
    const ids = [...new Set(holders.map((h) => h.userId))].slice(0, 3);
    const names = await namesOf(ids);
    return ids.flatMap((id) => names.get(id) ?? []);
  } catch {
    return [];
  }
}

async function view(
  r: Row | null,
  a: Caller,
  fallback?: SiteDocumentV2,
): Promise<SiteEditorV2Wire> {
  const draft = r ? upgradeSite(r.draft) : fallback!;
  const published = r?.published ? upgradeSite(r.published) : null;
  const renderer = !r?.published
    ? null
    : isSiteV2(r.published) || r.published_renderer === "v2"
      ? "v2"
      : "classic";
  const { fees } = await commerce.siteChoicesAllowed({ refs: [] });
  const unpublishedChanges = json(draft) !== json(published) || renderer !== "v2";
  const editors = unpublishedChanges
    ? (r?.draft_editors ?? []).map((u) => toPublicId("user", u))
    : [];
  const [names, publishers, brandedApp, gone, read] = await Promise.all([
    namesOf(editors),
    brandPublishers(a),
    brandedAppOf(a.tenantID),
    gonePostsOf(a.tenantID, draft),
    nativeReadLocales().catch(() => []),
  ]);
  return {
    draft,
    published,
    renderer,
    unpublishedChanges,
    version: r?.version ?? 0,
    updatedAt: r ? new Date(r.updated_at).toISOString() : null,
    publishedAt: r?.published_at ? new Date(r.published_at).toISOString() : null,
    canRevert: !!r?.classic_published,
    canShowFees: fees,
    canEdit: can(a, "site.content.edit", null),
    template: r?.draft_template ?? null,
    editedBy: editors.map((u) => ({ name: names.get(u) ?? null, you: u === a.userID })),
    brandPublishers: publishers,
    branchKeys: branchKeysOf(r?.published ?? null, r?.data_salt ?? null),
    brandedApp,
    ...(gone.size ? { gonePosts: [...gone] } : {}),
    languages: readinessOf(draft, read),
  };
}

/** The draft's readiness per language; a draft that cannot be read answers none rather than failing the view. */
function readinessOf(draft: SiteDocumentV2, read: readonly SiteLocale[]): SiteLanguageReadiness[] {
  try {
    return siteLanguageReadiness(draft, undefined, read);
  } catch {
    return [];
  }
}

// --- choices are re-checked as the caller (review F6) -----------------------------------------

const liveSections = (doc: SiteDocumentV2) =>
  doc.pages.flatMap((p, i) =>
    p.sections.flatMap((s, j) =>
      (SITE_LIVE_KINDS as readonly string[]).includes(s.kind)
        ? [{ where: `pages[${i}].sections[${j}]`, s: s as SiteSectionV2 & { items: SiteChoice[] } }]
        : [],
    ),
  );

export type FeesChoices = { offers?: SiteChoice[]; camps?: SiteChoice[] };

/** The fee-bearing lists a section may carry (offers, camps); the section union does not name them. */
export const feesOf = (section: object): FeesChoices => section as FeesChoices;

/** The plan, offer and camp refs a document's fees sections choose (pure). */
export const feeRefsOf = (doc: SiteDocumentV2): Set<string> =>
  new Set(
    liveSections(doc)
      .filter((x) => x.s.kind === "fees")
      .flatMap((x) => [
        ...(x.s.items as SiteChoice[]),
        ...(feesOf(x.s).offers ?? []),
        ...(feesOf(x.s).camps ?? []),
      ])
      .map((c) => c.ref),
  );

const showsProgrammeFees = (doc: SiteDocumentV2): boolean =>
  liveSections(doc).some((x) => x.s.kind === "programmes" && x.s.showFee);

/**
 * Every chosen record must be one the caller may read in its owning service (teams, branches and
 * staff in tenancy, trials in scheduling, plans, offers and camps in commerce), and fees need
 * commerce's say-so. The calls carry the caller's auth: the owners decide, never marketing.
 *
 * Fees are finance staff's to change, not to keep: a plan, offer or camp the stored draft already
 * chose stays when someone else saves (the board's "You can edit the words, not the offers"), so
 * `previous` (the stored draft) exempts the refs it already holds. An offer that has ended, is
 * switched off, or a camp no longer sold cannot be saved: remove it first (board EditorSectionFees).
 */
/** Every section of every page with where it is (`pages[0].sections[2]`). */
const allSectionsOf = (doc: SiteDocumentV2) =>
  doc.pages.flatMap((p, i) =>
    p.sections.map((s, j) => ({ s, where: `pages[${i}].sections[${j}]` })),
  );

/** The records an open day (its branch) or a form section (its branch, its programmes) chose. */
export function sectionOwnChoices(s: SiteSectionV2): [string, SiteChoice][] {
  if (s.kind === "openday") return s.branch ? [["branch", s.branch]] : [];
  if (s.kind === "form")
    return [
      ...(s.branch ? ([["branch", s.branch]] as [string, SiteChoice][]) : []),
      ...(s.programmes ?? []).map((c, k): [string, SiteChoice] => [`programmes[${k}]`, c]),
    ];
  return [];
}

export const sectionOwnRefs = (doc: SiteDocumentV2): string[] => [
  ...new Set(allSectionsOf(doc).flatMap((x) => sectionOwnChoices(x.s).map(([, c]) => c.ref))),
];

export async function recheckChoices(
  doc: SiteDocumentV2,
  previous?: SiteDocumentV2 | null,
): Promise<void> {
  const sections = liveSections(doc);
  const refs = (kinds: SiteLiveKind[]) => [
    ...new Set(
      sections
        .filter((x) => kinds.includes(x.s.kind as SiteLiveKind))
        .flatMap((x) => (x.s.items as SiteChoice[]).map((c) => c.ref)),
    ),
  ];
  // Results sections choose teams too: tenancy checks them like the programmes' teams.
  // An open day's place and a form's branch and programmes are chosen records too (boards
  // EditorSectionOpenDay, EditorSectionForm): tenancy checks them like the programmes' teams.
  const structural = [
    ...new Set([
      ...refs(["programmes", "schedule", "branches"]),
      ...resultsRefsOf(doc),
      ...sectionOwnRefs(doc),
    ]),
  ];
  const trials = refs(["trials"]);
  const feeRefs = [...feeRefsOf(doc)];
  const staff = refs(["coaches"]);
  const kept = previous ? feeRefsOf(previous) : new Set<string>();
  const newFees = feeRefs.filter((r) => !kept.has(r));
  const newProgrammeFees = showsProgrammeFees(doc) && !(previous && showsProgrammeFees(previous));
  const wantsFees = feeRefs.length > 0 || showsProgrammeFees(doc);
  const a = me();
  const today = wantsFees
    ? dayIn((await tenancy.academyProfile({ tenantId: a.tenantID })).academy?.timezone ?? "UTC")
    : undefined;
  const [t, sch, com, stf] = await Promise.all([
    structural.length ? tenancy.siteChoicesAllowed({ refs: structural }) : { allowed: [] },
    trials.length ? scheduling.siteChoicesAllowed({ refs: trials }) : { allowed: [] },
    wantsFees
      ? commerce.siteChoicesAllowed({ refs: feeRefs, today })
      : { allowed: [], fees: true, unavailable: undefined },
    staff.length ? tenancy.siteStaffChoicesAllowed({ refs: staff }) : { allowed: [] },
  ]);
  // Someone who may not change fees can still save a draft whose fees are as they were.
  const feesChanged = newFees.length > 0 || newProgrammeFees;
  if (!com.fees && feesChanged)
    throw coded.permissionDenied(
      "marketing_only_pricing_or_finance_staff_show_fees",
      "Only staff who price plans or run finance can show fees",
    );
  const ok = new Set([...t.allowed, ...sch.allowed, ...com.allowed, ...stf.allowed]);
  for (const x of allSectionsOf(doc))
    for (const [field, c] of sectionOwnChoices(x.s))
      if (!ok.has(c.ref))
        throw coded.permissionDenied(
          "marketing_you_cannot_choose_that_record",
          `${x.where}.${field}: you can't choose that record`,
        );
  // A Results section names teams too: each must be one the member may choose, like a programme's team.
  for (const x of allSectionsOf(doc))
    if (x.s.kind === "results" && Array.isArray((x.s as { items?: unknown }).items))
      for (const [k, c] of ((x.s as { items: SiteChoice[] }).items ?? []).entries())
        if (!ok.has(c.ref))
          throw coded.permissionDenied(
            "marketing_you_cannot_choose_that_record",
            `${x.where}.items[${k}]: you can't choose that record`,
          );
  const skip = (ref: string) => !com.fees && kept.has(ref);
  const gone = new Map((com.unavailable ?? []).map((u) => [u.ref, u.why]));
  for (const x of sections) {
    const own = feesOf(x.s);
    const groups: [string, SiteChoice[]][] = [
      ["items", x.s.items as SiteChoice[]],
      ...(x.s.kind === "fees"
        ? ([
            ["offers", own.offers ?? []],
            ["camps", own.camps ?? []],
          ] as [string, SiteChoice[]][])
        : []),
    ];
    for (const [field, list] of groups)
      for (const [k, c] of list.entries()) {
        const at = `${x.where}.${field}[${k}]`;
        if (!ok.has(c.ref) && !(x.s.kind === "fees" && skip(c.ref)))
          throw coded.permissionDenied(
            "marketing_you_cannot_choose_that_record",
            `${at}: you can't choose that record`,
          );
        const why = gone.get(c.ref);
        if (why && field !== "items")
          throw coded.invalidArgument(
            "marketing_that_offer_cannot_be_shown",
            field === "camps"
              ? `${at}: this camp is no longer sold. Remove it to save.`
              : why === "ended"
                ? `${at}: this offer has ended. Remove it to save.`
                : `${at}: this offer is switched off. Remove it to save.`,
          );
      }
  }
}

const problem = (problems: string[]) =>
  withCode(
    APIError.invalidArgument(problems[0]!).withDetails({ problems: problems.slice(0, 20) }),
    "marketing_site_invalid_input",
  );

// --- editor endpoints ----------------------------------------------------------------------------

/** `GET /marketing/site/v2` */
export const siteEditorV2 = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/site/v2" },
  async (): Promise<SiteEditorV2Wire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      const r = await inTenant(a, readRow);
      if (r) return view(r, a);
      const { academy } = await tenancy.academyProfile({ tenantId: a.tenantID });
      const locale = SITE_LOCALES.find((l) => l === academy?.defaultLocale) ?? "en";
      return view(null, a, emptySiteV2(academy?.name ?? "", locale));
    }),
);

interface SaveV2Request extends Idem {
  /** The version the editor loaded (0 for a site never saved). */
  version: number;
  draft: SiteDocumentV2;
  /** Start only: the template this draft is made from (kept until another Start). */
  template?: string | null;
}

/** An editing session: the first save after 30 minutes idle, or the first after a publish. */
export const SESSION_GAP_MS = 30 * 60_000;

/** `PUT /marketing/site/v2` — save the draft (autosave). Nothing changes for visitors. */
export const saveSiteV2 = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/marketing/site/v2" },
  async (req: SaveV2Request): Promise<SiteEditorV2Wire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      if (!isSiteV2(req.draft))
        throw coded.invalidArgument("marketing_site_schema_unsupported", "schema: must be 2");
      const problems = siteSafetyProblems(req.draft);
      if (problems.length) throw problem(problems);
      const stored = await inTenant(a, readRow);
      await recheckChoices(req.draft, stored ? upgradeSite(stored.draft) : null);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveSiteV2",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const t = tid(em);
            const user = fromPublicId("user", a.userID);
            const template =
              typeof req.template === "string" && TEMPLATE_ID.test(req.template)
                ? req.template
                : null;
            const prev = await readRow(em);
            if ((prev?.version ?? 0) !== req.version)
              throw coded.aborted(
                "marketing_website_changed_reload_and_try_again",
                "The website changed — reload and try again",
              );
            const [row] = prev
              ? await em.execute<Row[]>(
                  // The first v2 save keeps the last v1 draft for the old editor (read-only, F4).
                  `UPDATE site_documents SET draft = ?::jsonb, version = version + 1, updated_by = ?,
                     updated_at = now(),
                     classic_draft = CASE WHEN draft->>'schema' IS NOT NULL THEN classic_draft ELSE draft END,
                     draft_template = COALESCE(?, draft_template),
                     ${JOIN_DRAFT_EDITORS}
                   WHERE tenant_id = ?::uuid AND version = ?
                   RETURNING ${COLUMNS}`,
                  [json(req.draft), user, template, user, user, t, req.version],
                )
              : await em.execute<Row[]>(
                  `INSERT INTO site_documents
                     (tenant_id, draft, version, updated_by, updated_at, draft_template, draft_editors)
                   VALUES (?::uuid, ?::jsonb, 1, ?, now(), ?, ARRAY[?::text])
                   ON CONFLICT (tenant_id) DO NOTHING
                   RETURNING ${COLUMNS}`,
                  [t, json(req.draft), user, template, user],
                );
            if (!row)
              throw coded.aborted(
                "marketing_website_changed_reload_and_try_again",
                "The website changed — reload and try again",
              );
            await noteDownloadUse(em, user, prev ? upgradeSite(prev.draft) : null, req.draft);
            // No audit per autosave (F9): one per editing session.
            const last = prev ? new Date(prev.updated_at).getTime() : 0;
            const publishedSince =
              !!prev?.published_at && new Date(prev.published_at).getTime() >= last;
            if (!prev || publishedSince || Date.now() - last > SESSION_GAP_MS)
              await recordAudit(a, a.tenantID, {
                action: "site.draft_saved",
                scopePath: rootOf(a),
                target: { type: "site", id: "website", label: "Website" },
                idempotencyKey: req.idempotencyKey,
              });
            return view(row, a);
          }),
      );
    }),
);

// --- publish: the site, and the brand staged with it (plan §7.2, review F7) ----------------------

/** How each half of a Publish went. The only half state possible is brand new, site old. */
export interface SitePublishResultWire {
  site: "ok" | { error: string };
  /** "skipped": nothing staged, or the publisher can't change the brand. */
  brand: "ok" | "skipped" | { error: string };
}

export interface SitePublishV2Wire extends SiteEditorV2Wire {
  result: SitePublishResultWire;
}

const changed = () =>
  coded.aborted(
    "marketing_website_changed_reload_and_try_again",
    "The website changed — reload and try again",
  );

/**
 * Step 1, read only: everything the site side can refuse (saved, version, safety and
 * completeness, every choice re-checked as the caller: grants may have changed). Nothing is
 * touched, the brand included, when it throws.
 */
async function preflight(a: Caller, version: number): Promise<SiteDocumentV2> {
  return inTenant(a, async (em) => {
    const cur = await readRow(em);
    if (!cur)
      throw coded.failedPrecondition(
        "marketing_save_website_before_publishing_it",
        "Save the website before publishing it",
      );
    if (cur.version !== version) throw changed();
    const doc = upgradeSite(cur.draft);
    const problems = sitePublishProblems(doc);
    if (problems.length)
      throw withCode(
        APIError.failedPrecondition(problems[0]!).withDetails({ problems: problems.slice(0, 20) }),
        "marketing_site_not_allowed_now",
      );
    // A Beta language is on only with the academy's one confirmation (or a native reader's record).
    await requireBetaConfirmed(doc);
    // The draft is what is being published: what it holds already was chosen by whoever could.
    await recheckChoices(doc, doc);
    // A section still showing an unapproved AI draft stays off the live site (decision 06-K),
    // as the scheduled publish does; the draft keeps it.
    const live = withoutUnapprovedAiDrafts(doc, await placedAiDrafts(em));
    // A Coaches section that lists staff goes live only after the academy confirmed that only staff
    // aged 18 or over are shown (the declaration is the only age control; no staff DOB is held).
    await requireStaffDeclared(live, em);
    // A quote that came from an ask needs that ask's yes for exactly those words (SI19).
    await requireQuotesApproved(live, em);
    // A share image (`seo.ogImageKey`) must be one of the site's pictures and show nobody.
    await requireShareImagesAllowed(live, em);
    return live;
  });
}

const BRAND_FAILED = "The brand couldn't be applied";

/**
 * Step 2: a staged brand goes live through tenancy, called as the publisher. Tenancy decides
 * (permission, plan, flag, base version) and is idempotent on the publish key; marketing only
 * skips the call for someone who can't change the brand at all.
 */
async function applyBrand(a: Caller, key: string): Promise<SitePublishResultWire["brand"]> {
  if (!can(a, "settings.tenant.edit", null)) return "skipped";
  try {
    const { applied } = await tenancy.applyThemeDraft({ idempotencyKey: key });
    return applied ? "ok" : "skipped";
  } catch (e) {
    return { error: e instanceof APIError ? e.message : BRAND_FAILED };
  }
}

/** Step 3: the preflighted document goes live with the redesigned renderer. */

/** The academy's waiting scheduled publish, if any, is cancelled (a publish, a revert or a take-down just happened). */
async function cancelWaitingSchedules(em: EntityManager): Promise<void> {
  await em.execute(
    `UPDATE site_publish_schedules SET status = 'cancelled'
      WHERE tenant_id = ?::uuid AND status = 'scheduled'`,
    [tid(em)],
  );
}

async function publishDocument(
  a: Caller,
  doc: SiteDocumentV2,
  version: number,
  key: string,
): Promise<SiteEditorV2Wire> {
  return inTenant(a, async (em) => {
    const cur = await readRow(em);
    if (!cur || cur.version !== version) throw changed();
    if (json(doc) === json(cur.published) && cur.published_renderer === "v2") return view(cur, a);
    const [r] = await em.execute<Row[]>(
      `UPDATE site_documents
          SET published = ?::jsonb, published_renderer = 'v2',
              classic_published = CASE
                WHEN published IS NOT NULL AND published->>'schema' IS NULL THEN published
                ELSE classic_published END,
              data_salt = COALESCE(data_salt, ?),
              published_by = ?, published_at = now(), draft_editors = '{}'
        WHERE tenant_id = ?::uuid AND version = ?
        RETURNING ${COLUMNS}`,
      [
        json(doc),
        randomBytes(24).toString("base64url"),
        fromPublicId("user", a.userID),
        tid(em),
        version,
      ],
    );
    if (!r) throw changed();
    // A schedule waiting from before would put an older page over this one.
    await cancelWaitingSchedules(em);
    // History (canvas EditorHistory): the copy that went live, in this same transaction.
    await recordSiteVersion(em, {
      document: doc,
      previous: cur.published,
      draftVersion: version,
      publishedBy: fromPublicId("user", a.userID),
    });
    await recordAudit(a, a.tenantID, {
      action: "site.published",
      scopePath: rootOf(a),
      target: { type: "site", id: "website", label: "Website" },
      changes: [
        {
          field: "version",
          before: cur.published ? "live" : "not live",
          after: `${r.version} (new design)`,
          class: "public",
        },
      ],
      idempotencyKey: key,
    });
    return view(r, a);
  });
}

/**
 * `PUT /marketing/site/v2/publish` — the saved draft goes live with the redesigned renderer, and
 * a brand staged in the editor with it. Order (F7): the site is preflighted first, so a site that
 * can't go live never changes the brand; then the brand; then the site. A refused brand keeps the
 * site as it is (site new over brand old is never produced); a site that fails after the brand
 * went live answers brand ok, site error (brand new, site old: accepted, the site reads the brand
 * live). Refusals before anything changed are thrown as before.
 */
export const publishSiteV2 = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/marketing/site/v2/publish" },
  async (req: Idem & { version: number }): Promise<SitePublishV2Wire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      const out = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "publishSiteV2",
          key: req.idempotencyKey,
        },
        async (): Promise<SitePublishV2Wire> => {
          // A site goes live only with a published privacy policy (board SitePolicies).
          await requirePrivacyPolicy(a);
          const doc = await preflight(a, req.version);
          const brand = await applyBrand(a, req.idempotencyKey);
          const current = async () => view((await inTenant(a, readRow))!, a);
          if (typeof brand === "object")
            return {
              ...(await current()),
              // The reason travels in the site half too: a dialog that reports the site's
              // failure first still says why (a stale staged brand, the plan).
              result: {
                site: {
                  error:
                    brand.error === BRAND_FAILED
                      ? `Not published: ${BRAND_FAILED.toLowerCase()}`
                      : `Not published, the brand couldn't be applied: ${brand.error}`,
                },
                brand,
              },
            };
          try {
            const v = await publishDocument(a, doc, req.version, req.idempotencyKey);
            return { ...v, result: { site: "ok", brand } };
          } catch (e) {
            // Nothing changed yet: refuse as before. Once the brand is live, say what happened.
            if (brand !== "ok") throw e;
            const error = e instanceof APIError ? e.message : "The website couldn't be published";
            return { ...(await current()), result: { site: { error }, brand } };
          }
        },
      );
      // The site reads the brand live, so a brand change alone also refreshes it.
      if (out.result.site === "ok" || out.result.brand === "ok") await purgeSiteCache(a.tenantID);
      return out;
    }),
);

/**
 * `PUT /marketing/site/v2/revert` — back to the last classic site, live and as the draft. Needs a
 * second factor proved in the last 10 minutes (`step_up_required` otherwise; the console's
 * Confirm-it's-you dialog), like revoking a widget key: it replaces what every visitor sees.
 */
export const revertSite = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/marketing/site/v2/revert" },
  async (req: Idem): Promise<SiteEditorV2Wire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      requireFreshSecondFactor(a);
      const out = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "revertSite",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const cur = await readRow(em);
            if (!cur?.classic_published)
              throw coded.failedPrecondition(
                "marketing_no_classic_website_to_go_back_to",
                "There is no classic website to go back to",
              );
            const [r] = await em.execute<Row[]>(
              `UPDATE site_documents
                  SET published = classic_published, published_renderer = NULL,
                      draft = COALESCE(classic_draft, classic_published), version = version + 1,
                      updated_by = ?, updated_at = now(), published_by = ?, published_at = now()
                WHERE tenant_id = ?::uuid
                RETURNING ${COLUMNS}`,
              [fromPublicId("user", a.userID), fromPublicId("user", a.userID), tid(em)],
            );
            await cancelWaitingSchedules(em);
            await recordAudit(a, a.tenantID, {
              action: "site.reverted",
              scopePath: rootOf(a),
              target: { type: "site", id: "website", label: "Website" },
              idempotencyKey: req.idempotencyKey,
            });
            return view(r!, a);
          }),
      );
      await purgeSiteCache(a.tenantID);
      return out;
    }),
);

/**
 * `PUT /marketing/site/unpublish` — take the website offline now: visitors get the same
 * `not_found` as for a site that never existed. The draft and the classic copies stay.
 * Works for either editor (no `sites.builder` needed: taking a site down must always be possible).
 * Needs NO second factor (SI26): it only removes content and is audited, and a member without a
 * factor, or support, must still be able to take a page down in an emergency. Revert (which puts
 * content back) keeps its step-up.
 */
export const unpublishSite = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/marketing/site/unpublish" },
  async (req: Idem): Promise<{ unpublished: boolean }> =>
    guard(async () => {
      const a = editor();
      const out = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "unpublishSite",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const rows = await em.execute<{ tenant_id: string }[]>(
              `UPDATE site_documents SET published = NULL, published_renderer = NULL,
                 published_by = ?, published_at = now()
               WHERE tenant_id = ?::uuid AND published IS NOT NULL
               RETURNING tenant_id`,
              [fromPublicId("user", a.userID), tid(em)],
            );
            // Taking the site down cancels a waiting publish: it must not put the page back.
            await cancelWaitingSchedules(em);
            if (rows.length)
              await recordAudit(a, a.tenantID, {
                action: "site.unpublished",
                scopePath: rootOf(a),
                target: { type: "site", id: "website", label: "Website" },
                idempotencyKey: req.idempotencyKey,
              });
            return { unpublished: rows.length > 0 };
          }),
      );
      await purgeSiteCache(a.tenantID);
      return out;
    }),
);

// --- public live data ----------------------------------------------------------------------------

const DATA_IP = { bucket: "site-data-ip", max: 600, windowMs: 600_000 };
export const DATA_TENANT = { bucket: "site-data-tenant", max: 6000, windowMs: 600_000 };

/** The public key of a chosen record: works nowhere else, stable while the salt is (pure). */
export const publicKey = (salt: string, ref: string): string =>
  createHmac("sha256", salt).update(ref).digest("base64url").slice(0, 12);

/** `YYYY-MM-DDTHH:mm` of an instant in an IANA zone (pure). */
export function wallTime(iso: string, zone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const p = (t: string) => parts.find((x) => x.type === t)?.value ?? "00";
  return `${p("year")}-${p("month")}-${p("day")}T${p("hour")}:${p("minute")}`;
}

const words = (c: SiteChoice) => ({
  label: c.label,
  description: c.description ?? null,
  place: c.place ?? null,
  address: c.address ?? null,
});

/** The live sections a visitor can see: hidden pages and hidden sections stay behind. */
const shownLiveSections = (doc: SiteDocumentV2) =>
  doc.pages
    .filter((p) => !p.hidden)
    .flatMap((p) =>
      p.sections.filter(
        (s): s is SiteSectionV2 & { items: SiteChoice[] } =>
          !s.hidden &&
          (SITE_LIVE_KINDS as readonly string[]).includes(s.kind) &&
          Array.isArray((s as { items?: unknown }).items),
      ),
    );

const SPORT_KEY = /^[a-z_]{2,30}$/;
const sportKeys = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((k): k is string => typeof k === "string" && SPORT_KEY.test(k)) : [];

/** A coach's photo as the public may see it, or null (pure). */
const photoOf = (p: unknown): SiteLivePhoto | null => {
  if (!p || typeof p !== "object") return null;
  const { key, width, height } = p as SiteLivePhoto;
  return isSiteImageKey(key) &&
    Number.isInteger(width) &&
    width > 0 &&
    Number.isInteger(height) &&
    height > 0
    ? { key, width, height }
    : null;
};

/**
 * The live payload of a published v2 document (exported for tests). Only sections a visitor can
 * see, and only records still chosen and still eligible in their owning service (active, at least
 * six places, not private, trial still to come, plan active, a coach who said yes) appear; the
 * order is the academy's.
 *
 * Programmes, timetable and trials carry their programme's sport keys and the public key of its
 * branch (content contract §1): the same key that branch's item has in this site's branches
 * sections, so the site can filter by it; null when the academy did not choose that branch for
 * the site (or chose it but it is archived) or the programme sits under no branch. Keys are
 * HMACs of the ref under the published version's salt: stable for one published version.
 */
export async function liveData(
  tenantId: string,
  doc: SiteDocumentV2,
  salt: string,
  timeZone: string,
): Promise<SiteLiveData> {
  const sections = shownLiveSections(doc);
  // Fixtures and results (site-results.ts): read beside the rest; a failed read leaves the
  // results out (the section says the list is unavailable), never the whole payload.
  // The Teams page's switches, read first and never defaulted: when they can't be read, nothing is
  // published and nothing is cached (every team the academy switched off would show for the cache's
  // lifetime otherwise). A team switched off is not in a Results section either.
  const switches = await liveTeamSwitches(tenantId);
  const resultsP = resultsLive(
    tenantId,
    shownResultsSections(doc),
    (ref) => publicKey(salt, ref),
    (iso) => wallTime(iso, timeZone),
    (ref) => storedSwitches(switches, ref).onSite,
  ).catch(() => []);
  const refsOf = (kinds: SiteLiveKind[]) => [
    ...new Set(
      sections
        .filter((s) => kinds.includes(s.kind as SiteLiveKind))
        .flatMap((s) => s.items.map((c) => c.ref)),
    ),
  ];
  const teamRefs = refsOf(["programmes", "schedule"]);
  const trialRefs = refsOf(["trials"]);
  const branchRefs = refsOf(["branches"]);
  const [teams, weeks, trials, branches, trialTeams] = await Promise.all([
    teamRefs.length ? tenancy.siteTeams({ tenantId, refs: teamRefs }) : { teams: [] },
    teamRefs.length ? scheduling.siteWeeklySlots({ tenantId, teamRefs }) : { teams: [] },
    trialRefs.length ? scheduling.siteTrials({ tenantId, refs: trialRefs }) : { trials: [] },
    branchRefs.length ? tenancy.siteBranches({ tenantId, refs: branchRefs }) : { branches: [] },
    trialRefs.length ? scheduling.siteTrialTeams({ tenantId, refs: trialRefs }) : { trials: [] },
  ]);
  const showsFee = sections.some((s) => s.kind === "programmes" && s.showFee);
  const planRefs = [
    ...new Set([
      ...refsOf(["fees"]),
      ...(showsFee ? teams.teams.flatMap((t) => t.fee?.planRef ?? []) : []),
    ]),
  ];
  const trialTeam = new Map(trialTeams.trials.map((t) => [t.ref, t.teamRef]));
  // Facts for the programmes shown and the programmes of the trials shown.
  const placeRefs = [
    ...new Set([
      ...teams.teams.map((t) => t.ref),
      ...trials.trials.flatMap((t) => trialTeam.get(t.ref) ?? []),
    ]),
  ];
  const coachSections = sections.filter((s) => s.kind === "coaches");
  // The staff declaration is read once for every coaches read of this request.
  const declared = staffDeclaredOnce(tenantId);
  // Every coach the payload shows by name (a coaches section, a trial's coach, a programme card's
  // coach): staff ref to public key. Only these are asked about for a mark (site-marks.ts).
  const shownCoaches = new Map<string, string>();
  // The lead coach of each trial shown (canvas SiteTrialInstant "Your coach"), under the coaches
  // rule: their own yes, an approved photo. A failed read leaves the coach out, never the trial.
  const trialCoachesP = (async (): Promise<Map<string, SiteLiveCoach>> => {
    if (!trialRefs.length) return new Map();
    const choices = await trialCoachChoices(tenantId, doc, trialRefs);
    const uniq = [...new Map([...choices.values()].map((c) => [c.ref, c])).values()];
    const live = await coachesLive(tenantId, uniq, salt, declared);
    // A shown coach's key is the HMAC of their ref under this salt (site-coaches.ts).
    const byKey = new Map(live.map((c) => [c.key, c]));
    const out = new Map<string, SiteLiveCoach>();
    for (const [trial, c] of choices) {
      const l = byKey.get(publicKey(salt, c.ref));
      if (l) {
        shownCoaches.set(c.ref, l.key);
        out.set(trial, {
          key: l.key,
          label: l.label,
          description: l.description,
          photo: photoOf(l.photo),
        });
      }
    }
    return out;
  })().catch(() => new Map<string, SiteLiveCoach>());
  // The Teams page's switches (site-teams.ts): a team switched off is not listed, its timetable and
  // its coach show only while their switches are on (the coach also needs their own yes).
  const teamCoach = await teamCoachesLive(
    tenantId,
    teamRefs.filter((r) => {
      const w = storedSwitches(switches, r);
      return w.onSite && w.showCoach;
    }),
    salt,
    shownCoaches,
    declared,
  ).catch(() => new Map<string, SiteLiveCoach>());
  // The latest result on each programme card: only for a team on the site whose results show.
  const latest = await latestResultsLive(
    tenantId,
    sections
      .filter((s) => s.kind === "programmes")
      .flatMap((s) => s.items.map((c) => c.ref))
      .filter((r) => storedSwitches(switches, r).onSite),
    (iso) => wallTime(iso, timeZone),
  );
  const [plans, places, coaches] = await Promise.all([
    planRefs.length
      ? commerce.sitePlans({ tenantId, refs: planRefs }).then((r) => r.plans)
      : Promise.resolve([]),
    placeRefs.length
      ? tenancy.siteTeamPlaces({ tenantId, refs: placeRefs }).then((r) => r.teams)
      : Promise.resolve([]),
    Promise.all(coachSections.map((s) => coachesLive(tenantId, s.items, salt, declared))),
  ]);
  const team = new Map(teams.teams.map((t) => [t.ref, t]));
  const week = new Map(weeks.teams.map((w) => [w.teamRef, w.slots]));
  const trial = new Map(trials.trials.map((t) => [t.ref, t]));
  const branch = new Map(branches.branches.map((b) => [b.ref, b]));
  const plan = new Map(plans.map((p) => [p.ref, p]));
  const place = new Map(places.map((p) => [p.ref, p]));
  const coachesOf = new Map(coachSections.map((s, i) => [s.id, coaches[i] ?? []]));
  const trialCoach = await trialCoachesP;
  const key = (ref: string) => publicKey(salt, ref);
  /** Only a branch on the site's own branches list gets a key; any other is null. */
  const branchKey = (ref: string | null | undefined) => (ref && branch.has(ref) ? key(ref) : null);
  const where = (teamRef: string | undefined) => {
    const p = teamRef ? place.get(teamRef) : undefined;
    return { sports: sportKeys(p?.sports), branch: branchKey(p?.branchRef) };
  };

  // The offers and camps of each fees section (site-offers.ts): their terms, never a family's price.
  const feesOffers = await liveOffers(
    tenantId,
    sections.filter((s) => s.kind === "fees") as never,
    refsOf(["programmes"]),
    timeZone,
    key,
  );
  const out: SiteLiveSection[] = sections.map((s) => {
    if (s.kind === "coaches")
      return {
        sectionId: s.id,
        kind: "coaches",
        // The coach's facts come from site-coaches.ts (their own yes decides); the words are the
        // academy's. Nothing else of the item is trusted to leave.
        items: (coachesOf.get(s.id) ?? []).map((c): SiteLiveItem => ({
          key: c.key,
          label: c.label,
          description: c.description,
          place: null,
          address: null,
          sports: sportKeys(c.sports),
          photo: photoOf(c.photo),
        })),
      };
    const items: SiteLiveItem[] = s.items.flatMap((c): SiteLiveItem[] => {
      switch (s.kind) {
        case "programmes": {
          const t = team.get(c.ref);
          if (!t) return [];
          const sw = storedSwitches(switches, c.ref);
          if (!sw.onSite) return [];
          const p = t.fee ? plan.get(t.fee.planRef) : undefined;
          return [
            {
              key: key(c.ref),
              ...words(c),
              minAge: t.minAge,
              maxAge: t.maxAge,
              slots: sw.showTimetable ? (week.get(c.ref) ?? []) : [],
              coach: teamCoach.get(c.ref) ?? null,
              latest: latest.get(c.ref) ?? null,
              fee:
                // The plan's price today (commerce), not the team's snapshot of it: a repriced
                // plan shows its new price here as in a fees section. The snapshot is not shown
                // for a plan commerce no longer lists (inactive: its cadence is unknown too).
                s.showFee && t.fee && p
                  ? { amountMinor: p.amountMinor, currency: p.currency, cadence: p.cadence }
                  : null,
              availability: t.availability,
              ...where(c.ref),
            },
          ];
        }
        case "schedule": {
          if (!team.has(c.ref)) return [];
          const sw = storedSwitches(switches, c.ref);
          // A team off the site, or with its timetable switched off, is not in the timetable.
          if (!sw.onSite || !sw.showTimetable) return [];
          return [{ key: key(c.ref), ...words(c), slots: week.get(c.ref) ?? [], ...where(c.ref) }];
        }
        case "trials": {
          const t = trial.get(c.ref);
          if (!t) return [];
          const teamRef = trialTeam.get(c.ref);
          const p = teamRef ? place.get(teamRef) : undefined;
          return [
            {
              key: key(c.ref),
              ...words(c),
              startsAt: wallTime(t.startsAt, timeZone),
              endsAt: wallTime(t.endsAt, timeZone),
              bookable: t.bookable,
              coach: trialCoach.get(c.ref) ?? null,
              ...where(teamRef),
              // Only when the trial's programme has them.
              ...(p?.minAge != null ? { minAge: p.minAge } : {}),
              ...(p?.maxAge != null ? { maxAge: p.maxAge } : {}),
            },
          ];
        }
        case "fees": {
          const p = plan.get(c.ref);
          if (!p) return [];
          return [
            {
              key: key(c.ref),
              ...words(c),
              fee: { amountMinor: p.amountMinor, currency: p.currency, cadence: p.cadence },
            },
          ];
        }
        case "branches": {
          const b = branch.get(c.ref);
          if (!b) return [];
          return [{ key: key(c.ref), ...words(c), sports: b.sports, location: b.location }];
        }
        default:
          return [];
      }
    });
    const extra = s.kind === "fees" ? feesOffers.get(s.id) : undefined;
    return {
      sectionId: s.id,
      kind: s.kind as SiteLiveKind,
      items,
      ...(extra?.offers.length ? { offers: extra.offers } : {}),
      ...(extra?.camps.length ? { camps: extra.camps } : {}),
    };
  });
  const results = await resultsP;
  const forms = await formsLive(tenantId, doc, key, timeZone).catch(() => []);
  // The verification marks (site-marks.ts): only for the coaches shown (a coaches section, a trial's
  // coach, a programme card's coach), read through the one reader, never worked out here. A coach
  // is marked by the key the payload shows them under. None = the key is absent.
  const shownKeys = new Set(
    coachSections.flatMap((s) => coachesOf.get(s.id) ?? []).map((c) => c.key),
  );
  const marked = [
    ...new Map(
      [
        ...coachSections
          .flatMap((s) => s.items)
          .map((c) => ({ ref: c.ref, key: key(c.ref) }))
          .filter((c) => shownKeys.has(c.key)),
        ...[...shownCoaches].map(([ref, k]) => ({ ref, key: k })),
      ].map((c) => [c.ref, c] as const),
    ).values(),
  ];
  const marks = marked.length || coachSections.length ? await siteMarksOf(tenantId, marked) : null;
  return {
    timeZone,
    sections: out,
    ...(forms.length ? { forms } : {}),
    ...(results.length ? { results } : {}),
    ...(marks ? { marks } : {}),
  };
}

/**
 * The coach shown on each team's card (board TeamWebsiteSwitches "What the public page shows"):
 * the team's head coach, else its first coach with an account, and only under the coaches rule
 * (`coachesLive`: their own yes, still staff, an approved official photo). A team whose coach has
 * not said yes has none. Keys are per-site, as for a coaches section.
 */
async function teamCoachesLive(
  tenantId: string,
  teamRefs: readonly string[],
  salt: string,
  /** Every coach shown (staff ref to public key), filled here for the marks (site-marks.ts). */
  shown: Map<string, string> = new Map(),
  declared?: () => Promise<boolean>,
): Promise<Map<string, SiteLiveCoach>> {
  const out = new Map<string, SiteLiveCoach>();
  if (!teamRefs.length) return out;
  const { coaches } = await tenancy.teamCoaches({ tenantId, teamRefs: [...teamRefs] });
  const uniq = [...new Set(coaches.map((c) => c.staffId))];
  const live = await coachesLive(
    tenantId,
    uniq.map((ref) => ({ ref, label: {} })),
    salt,
    declared,
  );
  // A shown coach's key is the HMAC of their staff ref under this salt (site-coaches.ts).
  const byKey = new Map(live.map((c) => [c.key, c]));
  for (const c of coaches) {
    const l = byKey.get(publicKey(salt, c.staffId));
    if (l) {
      shown.set(c.staffId, l.key);
      out.set(c.teamRef, {
        key: l.key,
        label: l.label,
        description: l.description,
        photo: photoOf(l.photo),
      });
    }
  }
  return out;
}

/**
 * What the visible form sections name (board EditorSectionForm): the branch the form is for and the
 * programmes a family can pick, as per-site keys, read from their owners (a record no longer
 * active is left out). A form that names neither carries nothing (all branches, every programme the
 * site shows). A failed read leaves the forms out, never the whole payload (the caller catches).
 */
async function formsLive(
  tenantId: string,
  doc: SiteDocumentV2,
  key: (ref: string) => string,
  _timeZone: string,
): Promise<SiteLiveForm[]> {
  const shown = doc.pages
    .filter((p) => !p.hidden)
    .flatMap((p) => p.sections.filter((s) => !s.hidden && s.kind === "form"))
    .filter((s): s is Extract<SiteSectionV2, { kind: "form" }> => s.kind === "form")
    .filter((s) => s.branch || (s.programmes && s.programmes.length));
  if (!shown.length) return [];
  const branchRefs = [...new Set(shown.flatMap((s) => (s.branch ? [s.branch.ref] : [])))];
  const teamRefs = [...new Set(shown.flatMap((s) => (s.programmes ?? []).map((c) => c.ref)))];
  const [branches, teams, places] = await Promise.all([
    branchRefs.length ? tenancy.siteBranches({ tenantId, refs: branchRefs }) : { branches: [] },
    teamRefs.length ? tenancy.siteTeams({ tenantId, refs: teamRefs }) : { teams: [] },
    teamRefs.length ? tenancy.siteTeamPlaces({ tenantId, refs: teamRefs }) : { teams: [] },
  ]);
  const branch = new Map(branches.branches.map((b) => [b.ref, b]));
  const team = new Map(teams.teams.map((t) => [t.ref, t]));
  const place = new Map(places.teams.map((p) => [p.ref, p]));
  // A team the Teams page switched off is not offered in a form either.
  // Read, never defaulted: a failed read stops the form's live data rather than offering every team.
  const switches = await liveTeamSwitches(tenantId);
  return shown.map((s): SiteLiveForm => {
    const b = s.branch ? branch.get(s.branch.ref) : undefined;
    return {
      sectionId: s.id,
      branch:
        s.branch && b
          ? {
              key: key(s.branch.ref),
              ...words(s.branch),
              sports: b.sports,
              location: b.location,
            }
          : null,
      programmes: s.programmes
        ? s.programmes.flatMap((c): SiteLiveItem[] => {
            const t = team.get(c.ref);
            if (!t || !storedSwitches(switches, c.ref).onSite) return [];
            const p = place.get(c.ref);
            return [
              {
                key: key(c.ref),
                ...words(c),
                minAge: t.minAge,
                maxAge: t.maxAge,
                sports: sportKeys(p?.sports),
                branch: p?.branchRef && branch.has(p.branchRef) ? key(p.branchRef) : null,
              },
            ];
          })
        : null,
    };
  });
}

/** The published v2 document of the academy a host resolves to, with what keys its cache entry. */
async function publishedV2(
  host: string,
  access?: string,
): Promise<{ tenantId: string; doc: SiteDocumentV2; salt: string; version: string } | null> {
  const { academy } = await tenancy.academyProfile({ siteHost: host });
  if (!academy) return null;
  // Not live for this visitor (coming soon, maintenance, password without access): no live data.
  if (!(await siteOpenTo(academy.id, access))) return null;
  const r = await withTenant(await getOrm(), { tenantID: academy.id }, async (em) => {
    const [row] = await em.execute<
      {
        published: SiteDocument | SiteDocumentV2 | null;
        published_at: Date | null;
        published_renderer: string | null;
        data_salt: string | null;
      }[]
    >(
      `SELECT published, published_at, published_renderer, data_salt FROM site_documents WHERE tenant_id = ?::uuid`,
      [tid(em)],
    );
    return row ?? null;
  });
  if (!r?.published || !r.data_salt || !r.published_at || !isSiteV2(r.published)) return null;
  if (liveSections(r.published).length === 0 && shownResultsSections(r.published).length === 0)
    return null;
  return {
    tenantId: academy.id,
    doc: r.published,
    salt: r.data_salt,
    version: String(new Date(r.published_at).getTime()),
  };
}

/**
 * `GET /sites/data?host=` — PUBLIC on purpose: what the academy chose to show from its records.
 * `not_found` (the same for every miss) for an unknown host, an unpublished or suspended
 * academy, a site that is not live for this visitor (site-visibility.ts), a classic site, or a
 * site with no live section. Rate-limited per IP and per academy.
 * Cached per academy and published version for at most 120 s (no stale answer, F5).
 */
export const siteData = api(
  { expose: true, auth: false, method: "GET", path: "/sites/data", sensitive: true },
  async (req: {
    host: Query<"host">;
    /** A password-mode site's visitor access value (site-visibility.ts). */
    siteAccess?: Header<"X-Site-Access">;
  }): Promise<SiteLiveData> =>
    guard(async () => {
      await hitIp(sendLimits, DATA_IP);
      const host = (req.host ?? "").slice(0, 253);
      const live = host ? await publishedV2(host, req.siteAccess?.slice(0, 80)) : null;
      if (!live) throw coded.notFound("marketing_site_not_found", "site not found");
      const k = { tenant: live.tenantId, version: live.version };
      // The words, trial and VAT terms and policies are composed beside the cached data (their own
      // short memo and last good copy, site-words.ts): the cache holds only the live records.
      const extras = await siteExtrasFor(live.tenantId, new Date(Number(live.version))).catch(
        () => null,
      );
      const withWords = (d: SiteLiveData): SiteLiveData =>
        extras ? { ...d, words: extras.words, terms: extras.terms, policies: extras.policies } : d;
      const cached = await siteDataCache.get(k).catch(() => undefined);
      if (cached) return withWords(cached);
      // Only a miss (a real composition) counts against the academy's budget (review L7).
      await hit(sendLimits, DATA_TENANT, live.tenantId);
      const { academy } = await tenancy.academyProfile({ tenantId: live.tenantId });
      const data = await liveData(live.tenantId, live.doc, live.salt, academy?.timezone ?? "UTC");
      await siteDataCache.set(k, data).catch(() => undefined);
      return withWords(data);
    }),
);

/**
 * Drop an academy's cached live data at once (a chosen team archived, a trial cancelled, a plan
 * retired: site-sources.ts). Only the current published version can be cached.
 */
export async function dropSiteData(
  tenantId: string,
  opts: { strict?: boolean } = {},
): Promise<void> {
  const at = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const [row] = await em.execute<{ published_at: Date | null }[]>(
      `SELECT published_at FROM site_documents WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    );
    return row?.published_at ?? null;
  });
  if (!at) return;
  const drop = siteDataCache.delete({ tenant: tenantId, version: String(new Date(at).getTime()) });
  // `strict` (an event handler, ACA-2929): a failed delete throws so Pub/Sub retries it, rather
  // than leaving a coach who left on the website until the cache expires. Otherwise best effort.
  if (opts.strict) await drop;
  else await drop.catch(() => undefined);
}

/** The academy's published v2 document, or null (site-sources.ts). */
export async function publishedDocument(tenantId: string): Promise<SiteDocumentV2 | null> {
  const doc = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const [row] = await em.execute<{ published: SiteDocument | SiteDocumentV2 | null }[]>(
      `SELECT published FROM site_documents WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    );
    return row?.published ?? null;
  });
  return doc && isSiteV2(doc) ? doc : null;
}

/** True when the academy's published v2 site chose `ref` (site-sources.ts). */
export async function siteChose(tenantId: string, ref: string): Promise<boolean> {
  const doc = await publishedDocument(tenantId);
  return (
    !!doc &&
    (liveSections(doc).some((x) => x.s.items.some((c) => c.ref === ref)) ||
      resultsRefsOf(doc).includes(ref))
  );
}

/**
 * True when the published v2 site may show plan `ref`'s price: chosen in a fees section, or any
 * programme fee (a programme's fee period is its team plan's, which the document doesn't name).
 */
export async function siteShowsPlan(tenantId: string, ref: string): Promise<boolean> {
  const doc = await publishedDocument(tenantId);
  return (
    !!doc &&
    liveSections(doc).some(
      (x) =>
        (x.s.kind === "programmes" && !!x.s.showFee) ||
        (x.s.kind === "fees" && x.s.items.some((c) => c.ref === ref)),
    )
  );
}
