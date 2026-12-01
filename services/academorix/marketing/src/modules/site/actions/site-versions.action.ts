import {
  SITE_LIVE_KINDS,
  siteChanges,
  siteImagesOf,
  upgradeSite,
  type SiteChanges,
  type SiteChoice,
  type SiteDocumentV2,
  type SiteLiveKind,
  type SiteSectionV2,
} from "@academorix/domain";
import { toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { commerce, config, scheduling, tenancy } from "~encore/clients";

import { requirePermission } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import {
  inTenant,
  me,
  namesOf,
  rootOf,
  type Caller,
} from "../../campaigns/services/shared.service";
import { siteImageLookup } from "./site-images.action";
import { dayIn } from "./site-offers.action";
import { resultsRefsOf } from "../functions/site-results.function";
import {
  feeRefsOf,
  saveSiteV2,
  sectionOwnRefs,
  type FeesChoices,
  type SiteEditorV2Wire,
} from "./site-v2.action";
import {
  SITE_VERSIONS_KEPT,
  SITE_VERSIONS_MAX_AGE_DAYS,
} from "../functions/site-version-store.function";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * The website's published versions (sites revamp, canvas EditorHistory, 15 Nov 2026). Every
 * publish of the redesigned site keeps the document that went live (`recordSiteVersion`, called
 * by `publishSiteV2` inside its own transaction), so staff can compare a version with what is live
 * and bring it back as the draft.
 *
 *   GET  /marketing/site/v2/versions               the kept versions, newest first, with who and
 *                                                  when and what each publish changed
 *   GET  /marketing/site/v2/versions/:id           one version's document (to compare)
 *   POST /marketing/site/v2/versions/:id/restore   copy it into the draft through the same draft
 *                                                  save (`PUT /marketing/site/v2`: safety check,
 *                                                  choices re-checked as the caller, the version
 *                                                  guard); a shared live draft folds it in as a
 *                                                  draft saved elsewhere (site-live.ts)
 *
 * Kept: the last `SITE_VERSIONS_KEPT` per academy and none older than `SITE_VERSIONS_MAX_AGE_DAYS`
 * (trimmed at each publish); tenant erasure deletes them with the academy. Owners and admins
 * (`site.content.edit`) behind `sites.builder`, like the editor. Tenant from the session only.
 * Audited with ids only. Nothing here is served to the public.
 */

const VERSION_ID = /^sv_[A-Za-z0-9_-]{12}$/;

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

const json = (d: unknown) => JSON.stringify(d);

interface VersionRow {
  id: string;
  seq: number;
  document: SiteDocumentV2;
  previous: SiteDocumentV2 | null;
  draft_version: number;
  published_by: string;
  published_at: Date;
}

export interface SiteVersionSummaryWire {
  id: string;
  /** 1, 2, 3 … per academy: "Version 12". */
  number: number;
  publishedAt: string;
  /** The publisher's name as identity has it now (never stored); null when unknown. */
  publishedBy: string | null;
  /** What this publish changed against the copy that was live before it (ids, names client-side). */
  changes: SiteChanges;
  /** The site visitors see now is this version. */
  live: boolean;
}

export interface SiteVersionListWire {
  versions: SiteVersionSummaryWire[];
  /** How many are kept, and for how long (the screen says so). */
  kept: number;
  maxAgeDays: number;
}

export interface SiteVersionWire extends SiteVersionSummaryWire {
  document: SiteDocumentV2;
}

async function summaries(
  rows: VersionRow[],
  live: SiteDocumentV2 | null,
): Promise<SiteVersionSummaryWire[]> {
  const names = await namesOf(rows.map((r) => toPublicId("user", r.published_by)));
  const top = rows[0];
  return rows.map((r) => ({
    id: r.id,
    number: r.seq,
    publishedAt: new Date(r.published_at).toISOString(),
    publishedBy: names.get(toPublicId("user", r.published_by)) ?? null,
    changes: siteChanges(r.previous, r.document),
    // Only the newest kept version can be what is live, and only while nothing was taken offline
    // or reverted since (the live copy is then something else).
    live: !!live && r === top && json(live) === json(r.document),
  }));
}

async function livePublished(em: EntityManager): Promise<SiteDocumentV2 | null> {
  const [r] = await em.execute<{ published: SiteDocumentV2 | null; renderer: string | null }[]>(
    `SELECT published, published_renderer AS renderer FROM site_documents WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  return r?.published && r.renderer === "v2" ? upgradeSite(r.published) : null;
}

async function readVersion(em: EntityManager, id: string): Promise<VersionRow> {
  const notFound = () =>
    coded.notFound("marketing_version_not_found", "That version of the website isn't kept");
  if (!VERSION_ID.test(id)) throw notFound();
  const [r] = await em.execute<VersionRow[]>(
    `SELECT id, seq, document, previous, draft_version, published_by, published_at
       FROM site_versions WHERE tenant_id = ?::uuid AND id = ?`,
    [tid(em), id],
  );
  if (!r) throw notFound();
  return r;
}

/** `GET /marketing/site/v2/versions` */
export const siteVersions = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/site/v2/versions" },
  async (): Promise<SiteVersionListWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      const { rows, live } = await inTenant(a, async (em) => ({
        rows: await em.execute<VersionRow[]>(
          `SELECT id, seq, document, previous, draft_version, published_by, published_at
             FROM site_versions WHERE tenant_id = ?::uuid
            ORDER BY seq DESC LIMIT ?`,
          [tid(em), SITE_VERSIONS_KEPT],
        ),
        live: await livePublished(em),
      }));
      return {
        versions: await summaries(rows, live),
        kept: SITE_VERSIONS_KEPT,
        maxAgeDays: SITE_VERSIONS_MAX_AGE_DAYS,
      };
    }),
);

/** `GET /marketing/site/v2/versions/:id` */
export const siteVersion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/site/v2/versions/:id",
  },
  async ({ id }: { id: string }): Promise<SiteVersionWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      const { row, newest, live } = await inTenant(a, async (em) => {
        const found = await readVersion(em, id);
        const [n] = await em.execute<{ seq: number }[]>(
          `SELECT max(seq) AS seq FROM site_versions WHERE tenant_id = ?::uuid`,
          [tid(em)],
        );
        return { row: found, newest: n?.seq ?? found.seq, live: await livePublished(em) };
      });
      const [s] = await summaries([row], newest === row.seq ? live : null);
      return { ...s!, document: upgradeSite(row.document) };
    }),
);

// --- restore as draft --------------------------------------------------------------------------

type ChoiceSection = SiteSectionV2 & { items: SiteChoice[] };

const isLive = (s: SiteSectionV2): s is ChoiceSection =>
  (SITE_LIVE_KINDS as readonly string[]).includes(s.kind);

/**
 * The refs of `doc` the caller may still choose, asked of the owning services as the caller: the
 * same questions the save's `recheckChoices` asks (teams, branches, results teams, an open day's
 * place and a form's branch and programmes in tenancy; trials in scheduling; coaches' own website
 * answer; plans, offers and camps in commerce, with an ended offer or a camp no longer sold
 * counted as gone).
 *
 * Fees are finance staff's to change, not to keep. When commerce says the caller may not show
 * fees, the fee refs are not decided here: they are left for the save's own rule, so a plan, offer
 * or camp the current draft already shows stays, and a version with different fees is refused with
 * `marketing_only_pricing_or_finance_staff_show_fees`, as the save promises.
 */
async function stillAllowed(doc: SiteDocumentV2): Promise<Set<string>> {
  const sections = doc.pages.flatMap((p) => p.sections.filter(isLive));
  const refs = (kinds: SiteLiveKind[]) => [
    ...new Set(
      sections
        .filter((s) => kinds.includes(s.kind as SiteLiveKind))
        .flatMap((s) => (Array.isArray(s.items) ? s.items : []).map((c) => c.ref)),
    ),
  ];
  const structural = [
    ...new Set([
      ...refs(["programmes", "schedule", "branches"]),
      ...resultsRefsOf(doc),
      ...sectionOwnRefs(doc),
    ]),
  ];
  const trials = refs(["trials"]);
  const staff = refs(["coaches"]);
  const fees = [...feeRefsOf(doc)];
  const today = fees.length
    ? dayIn((await tenancy.academyProfile({ tenantId: me().tenantID })).academy?.timezone ?? "UTC")
    : undefined;
  const [t, sch, com, stf] = await Promise.all([
    structural.length ? tenancy.siteChoicesAllowed({ refs: structural }) : { allowed: [] },
    trials.length ? scheduling.siteChoicesAllowed({ refs: trials }) : { allowed: [] },
    fees.length
      ? commerce.siteChoicesAllowed({ refs: fees, today })
      : { allowed: [], fees: true, unavailable: undefined },
    staff.length ? tenancy.siteStaffChoicesAllowed({ refs: staff }) : { allowed: [] },
  ]);
  const unavailable = new Set((com.unavailable ?? []).map((u) => u.ref));
  const feeOk = com.fees ? com.allowed.filter((r) => !unavailable.has(r)) : fees;
  return new Set([...t.allowed, ...sch.allowed, ...stf.allowed, ...feeOk]);
}

/**
 * The version as a draft the save accepts today: chosen records that are gone or no longer the
 * caller's to choose (a deleted or other academy's group, branch or team, an offer that has ended
 * or is switched off, a camp no longer sold, a coach whose own website answer is now no) are left
 * out; an archived group is still choosable and stays. A form whose chosen programmes are all gone
 * becomes a hidden form for every programme to fix (an empty list is refused, and no list at all
 * would silently widen it). Pure apart from the allowed set; exported for tests.
 */
export function withoutGone(
  doc: SiteDocumentV2,
  allowed: ReadonlySet<string>,
): { doc: SiteDocumentV2; leftOut: number } {
  let leftOut = 0;
  const keep = (list: SiteChoice[]): SiteChoice[] => {
    const kept = list.filter((c) => allowed.has(c.ref));
    leftOut += list.length - kept.length;
    return kept;
  };
  const branchOf = (b: SiteChoice | null | undefined): SiteChoice | null | undefined => {
    if (!b || allowed.has(b.ref)) return b;
    leftOut += 1;
    return null;
  };
  const pages = doc.pages.map((p) => ({
    ...p,
    sections: p.sections.map((s): SiteSectionV2 => {
      if (isLive(s)) {
        if (!Array.isArray(s.items)) return s;
        const own = s as unknown as FeesChoices;
        const fees = s.kind === "fees";
        return {
          ...s,
          items: keep(s.items),
          ...(fees && Array.isArray(own.offers) ? { offers: keep(own.offers) } : {}),
          ...(fees && Array.isArray(own.camps) ? { camps: keep(own.camps) } : {}),
        } as SiteSectionV2;
      }
      if ((s.kind as string) === "results") {
        const items = (s as unknown as { items?: SiteChoice[] }).items;
        return Array.isArray(items)
          ? ({ ...s, items: keep(items) } as unknown as SiteSectionV2)
          : s;
      }
      if (s.kind === "openday") {
        if (!s.branch || allowed.has(s.branch.ref)) return s;
        return { ...s, branch: branchOf(s.branch) } as SiteSectionV2;
      }
      if (s.kind === "form") {
        const branchGone = !!s.branch && !allowed.has(s.branch.ref);
        const chosen = Array.isArray(s.programmes) && s.programmes.length > 0 ? s.programmes : null;
        const programmes = chosen ? keep(chosen) : null;
        const programmesGone = !!chosen && programmes!.length < chosen.length;
        if (!branchGone && !programmesGone) return s;
        const allGone = programmesGone && programmes!.length === 0;
        return {
          ...s,
          ...(branchGone ? { branch: branchOf(s.branch) } : {}),
          ...(programmesGone ? { programmes: allGone ? null : programmes } : {}),
          ...(allGone ? { hidden: true } : {}),
        } as SiteSectionV2;
      }
      return s;
    }),
  }));
  return { doc: { ...doc, pages }, leftOut };
}

interface RestoreRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  /** The draft version the editor holds (the save's guard). */
  version: number;
}

export interface SiteRestoreWire extends SiteEditorV2Wire {
  restored: {
    number: number;
    /** Chosen records the version had that can't come back (deleted, not yours to choose, an ended or switched-off offer, a camp no longer sold). */
    leftOutRecords: number;
    /** Pictures the version had that the public site won't show now (withdrawn, removed). */
    hiddenPictures: number;
  };
}

/** `POST /marketing/site/v2/versions/:id/restore` — the version becomes the draft. */
export const restoreSiteVersion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/v2/versions/:id/restore",
  },
  async (req: RestoreRequest): Promise<SiteRestoreWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      const row = await inTenant(a, (em) => readVersion(em, req.id));
      const { doc, leftOut } = withoutGone(
        upgradeSite(row.document),
        await stillAllowed(upgradeSite(row.document)),
      );
      // The same save as the editor's autosave: safety, choices re-checked as the caller, the
      // version guard (a stale editor gets the same "reload" refusal), one audit per session.
      const saved = await saveSiteV2({
        idempotencyKey: req.idempotencyKey,
        version: req.version,
        draft: doc,
      });
      await recordAudit(a, a.tenantID, {
        action: "site.draft_saved",
        scopePath: rootOf(a),
        target: { type: "site", id: "website", label: "Website" },
        changes: [
          { field: "restoredFrom", before: null, after: row.id, class: "public" },
          {
            field: "version",
            before: String(req.version),
            after: String(saved.version),
            class: "public",
          },
        ],
        idempotencyKey: `${req.idempotencyKey}:restore`,
      });
      const lookup = siteImagesOf(doc, { shown: true }).length
        ? await siteImageLookup(a.tenantID, doc)
        : () => null;
      const hiddenPictures = siteImagesOf(doc, { shown: true }).filter((i) => !lookup(i)).length;
      return {
        ...saved,
        restored: { number: row.seq, leftOutRecords: leftOut, hiddenPictures },
      };
    }),
);
