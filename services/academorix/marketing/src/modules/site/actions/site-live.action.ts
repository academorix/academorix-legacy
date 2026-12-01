import {
  MAX_DOC_BYTES,
  MAX_UPDATE_BYTES,
  Y,
  base64Bytes,
  fromBase64,
  isEmptySiteDoc,
  jsonEqual,
  readSite,
  siteDocFrom,
  toBase64,
  writeSite,
} from "@academorix/collaboration";
import {
  SITE_LOCALES,
  emptySiteV2,
  isSiteV2,
  siteSafetyProblems,
  upgradeSite,
  type SiteDocument,
  type SiteDocumentV2,
} from "@academorix/domain";
import { fromPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config, iam, tenancy } from "~encore/clients";

import { can } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { readOnlyError } from "#lib/read-only";
import { holdsStaffRole } from "#lib/staff-role";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { inTenant, me, rootOf, type Caller } from "../../campaigns/services/shared.service";
import { noteDownloadUse } from "./site-downloads.action";
import { lockSiteLive as lock, scrubErasedWords } from "./site-live-scrub";
import { JOIN_DRAFT_EDITORS, SESSION_GAP_MS, recheckChoices } from "./site-v2.action";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * The website's shared live draft (plan sites-builder-2026-11-12 §18, Stage 3b), behind
 * `sites.coedit` and `sites.builder`. Internal only (`expose: false`): site-sync calls these from
 * its stream handler, so the member's AuthData rides along — tenant, permission and RLS are theirs.
 *
 *   siteLiveAccess          admission and the 60 s re-admission: own academy, `site.content.edit`
 *                           with grants re-read from iam, both flags on
 *   siteLiveDocument        the shared Yjs state (seeded from the draft; a draft saved elsewhere
 *                           folded in; compacted when no live session holds it and it has grown)
 *   saveSiteLiveDocument    the debounced snapshot: merge into the stored state (never replaced),
 *                           project to a SiteDocumentV2, run the same checks as
 *                           `PUT /marketing/site/v2` (safety + 256 KB, choices re-checked as the
 *                           member) and write the draft with an optimistic version; an erased
 *                           guardian's words that a copy opened before the erasure sends back are
 *                           taken out of the merge first (`site-live-scrub.ts`, ACA-1182)
 *
 * Publish, preview, revert and the v2 / v1 endpoints are unchanged: they read and write
 * `site_documents` as before. Logs carry ids, sizes and codes only.
 */

/** Rebuild the stored state from the draft once it is this much larger than the draft (§18.6). */
export const COMPACT_RATIO = 3;
export const COMPACT_MIN_BYTES = 64 * 1024;

const json = (d: unknown) => JSON.stringify(d);
const jsonBytes = (d: unknown) => Buffer.byteLength(json(d), "utf8");

/**
 * Admission: the member's own academy, `site.content.edit` now (not at connect), both flags, and
 * the academy's status now (not at connect): suspended refuses (as `suspendedGuard` would), and
 * read-only is reported fresh, from the same tenancy plan record the authHandler reads
 * (`planState`, with the staff-only dunning stage applied to staff grants). The handshake's
 * `tenantReadOnly` is never used: a stream outlives the status it opened with.
 * A session check is not added here: no cheap one exists (the stream's AuthData is fixed at the
 * handshake and identity has no internal "is this session live" call), so a revoked session ends
 * at the next reconnect, as for every other stream.
 */
async function admission(a: Caller): Promise<{ readOnly: boolean } | null> {
  const [now, plan] = await Promise.all([
    iam.resolve({ userID: a.userID, tenantID: a.tenantID }),
    tenancy.planState({ tenantId: a.tenantID }),
  ]);
  if (plan.suspended) return null;
  const fresh = { ...a, grants: now.grants, grantedPaths: now.grantedPaths, permissions: [] };
  if (!can(fresh, "site.content.edit", null)) return null;
  const [builder, coedit] = await Promise.all([
    config.capabilityFlag({ key: "sites.builder" }),
    config.capabilityFlag({ key: "sites.coedit" }),
  ]);
  if (!(builder.on && coedit.on)) return null;
  return {
    readOnly: plan.readOnly || (plan.staffReadOnly === true && holdsStaffRole(now.grants)),
  };
}

async function admit(): Promise<{ a: Caller; readOnly: boolean }> {
  const a = me();
  const ok = await admission(a);
  // One answer for every refusal: no hint whether the site, the permission, a flag or the
  // academy's status is the reason.
  if (!ok) throw coded.notFound("marketing_site_not_found", "site not found");
  return { a, readOnly: ok.readOnly };
}

/**
 * `{ readable, readOnly }` for site-sync's re-admission every minute (§18.3): the member's access
 * and the academy's read-only state now, so a stream that became read-only stops editing.
 */
export const siteLiveAccess = api(
  { expose: false, auth: true, method: "POST", path: "/internal/marketing/site-live/access" },
  async (): Promise<{ readable: boolean; readOnly: boolean }> =>
    guard(async () => {
      const ok = await admission(me());
      return { readable: !!ok, readOnly: ok?.readOnly ?? false };
    }),
);

// --- storage -------------------------------------------------------------------------------------

interface DraftRow {
  draft: SiteDocument | SiteDocumentV2;
  version: number;
  updated_at: Date;
  published_at: Date | null;
}

interface LiveRow {
  ydoc_state: Buffer;
  size_bytes: number;
  draft_version: number;
  draft_base: SiteDocumentV2;
}

async function readDraft(em: EntityManager): Promise<DraftRow | null> {
  const [r] = await em.execute<DraftRow[]>(
    `SELECT draft, version, updated_at, published_at FROM site_documents WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  return r ?? null;
}

async function readLive(em: EntityManager): Promise<LiveRow | null> {
  const [r] = await em.execute<LiveRow[]>(
    `SELECT ydoc_state, size_bytes, draft_version, draft_base FROM site_live_documents
     WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  return r ?? null;
}

async function writeLive(
  em: EntityManager,
  a: Caller,
  s: { state: Uint8Array; base: SiteDocumentV2 },
  draftVersion: number,
): Promise<void> {
  await em.execute(
    `INSERT INTO site_live_documents
       (tenant_id, ydoc_state, size_bytes, draft_version, draft_base, updated_by, updated_at)
     VALUES (?::uuid, ?, ?, ?, ?::jsonb, ?, now())
     ON CONFLICT (tenant_id) DO UPDATE SET ydoc_state = EXCLUDED.ydoc_state,
       size_bytes = EXCLUDED.size_bytes, draft_version = EXCLUDED.draft_version,
       draft_base = EXCLUDED.draft_base, updated_by = EXCLUDED.updated_by,
       updated_at = EXCLUDED.updated_at`,
    [
      tid(em),
      Buffer.from(s.state),
      s.state.length,
      draftVersion,
      json(s.base),
      fromPublicId("user", a.userID),
    ],
  );
}

export interface LiveState {
  state: Uint8Array;
  /** The draft this state already holds (the base of the next fold). */
  base: SiteDocumentV2;
  changed: boolean;
  compacted: boolean;
}

/**
 * The shared state for a draft (pure; exported for tests). None stored, or compaction asked for
 * and due, and the state is exactly the stored draft: a fresh document from the draft. A draft saved outside the live session since (the 3a
 * editor, a revert): folded in as one more change, three-way against the draft the state last held
 * (`base`), so only what that save changed is applied and live edits not yet snapshotted are kept.
 */
export function liveState(
  draft: SiteDocumentV2,
  draftVersion: number,
  live: { state: Uint8Array; draftVersion: number; base: SiteDocumentV2 | null } | null,
  opts: { compact?: boolean; minBytes?: number } = {},
): LiveState {
  const fresh = (compacted: boolean): LiveState => ({
    state: Y.encodeStateAsUpdate(siteDocFrom(draft)),
    base: draft,
    changed: true,
    compacted,
  });
  if (!live || !live.state.length) return fresh(false);
  const threshold = Math.max(opts.minBytes ?? COMPACT_MIN_BYTES, COMPACT_RATIO * jsonBytes(draft));
  // Only a state that holds nothing but the stored draft is rebuilt from it: edits a refused
  // snapshot kept (or a draft saved elsewhere not yet folded in) would be dropped otherwise.
  if (
    opts.compact &&
    live.state.length > threshold &&
    live.draftVersion === draftVersion &&
    projectsTo(live.state, draft)
  )
    return fresh(true);
  if (live.draftVersion === draftVersion)
    return { state: live.state, base: live.base ?? draft, changed: false, compacted: false };
  const doc = new Y.Doc();
  Y.applyUpdate(doc, live.state);
  writeSite(doc, live.base ?? readSite(doc), draft);
  return { state: Y.encodeStateAsUpdate(doc), base: draft, changed: true, compacted: false };
}

/** The stored state, as the draft it projects to (compaction waits until this is the stored draft). */
function projectsTo(state: Uint8Array, draft: SiteDocumentV2): boolean {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, state);
    return !isEmptySiteDoc(doc) && jsonEqual(readSite(doc), draft);
  } catch {
    return false;
  } finally {
    doc.destroy();
  }
}

const asLive = (r: LiveRow | null) =>
  r
    ? { state: new Uint8Array(r.ydoc_state), draftVersion: r.draft_version, base: r.draft_base }
    : null;

// --- load ----------------------------------------------------------------------------------------

export interface SiteLiveDocumentWire {
  /** base64 Y.encodeStateAsUpdate of the shared document. */
  state: string;
  /** The stored draft's version (what Publish sends). */
  version: number;
  /** base64 state vector of `state`: every edit in it is in the stored draft at `version`. */
  sv: string;
  /** The academy is read-only now: the member sees the draft but cannot edit it. */
  readOnly: boolean;
}

/**
 * `siteLiveDocument` — the shared document as the member opens it. With no site saved yet, the
 * empty site `GET /marketing/site/v2` offers is saved as the first draft (version 1), so every
 * snapshot is an update with a version to compare.
 */
export const siteLiveDocument = api(
  { expose: false, auth: true, method: "POST", path: "/internal/marketing/site-live/document" },
  async (req: { compact?: boolean }): Promise<SiteLiveDocumentWire> =>
    guard(async () => {
      const { a, readOnly } = await admit();
      const exists = await inTenant(a, async (em) => !!(await readDraft(em)));
      let fallback: SiteDocumentV2 | null = null;
      // A read-only academy cannot seed its first draft (that is a write).
      if (!exists && readOnly) throw readOnlyError();
      if (!exists) {
        const { academy } = await tenancy.academyProfile({ tenantId: a.tenantID });
        const locale = SITE_LOCALES.find((l) => l === academy?.defaultLocale) ?? "en";
        fallback = emptySiteV2(academy?.name ?? "", locale);
      }
      return inTenant(a, async (em) => {
        await lock(em, a.tenantID);
        let row = await readDraft(em);
        if (!row && fallback) {
          await em.execute(
            `INSERT INTO site_documents (tenant_id, draft, version, updated_by, updated_at)
             VALUES (?::uuid, ?::jsonb, 1, ?, now()) ON CONFLICT (tenant_id) DO NOTHING`,
            [tid(em), json(fallback), fromPublicId("user", a.userID)],
          );
          row = await readDraft(em);
        }
        if (!row) throw APIError.unavailable("the website could not be opened");
        const draft = upgradeSite(row.draft);
        const s = liveState(draft, row.version, asLive(await readLive(em)), {
          compact: req.compact === true,
        });
        // A read-only academy writes nothing, a fold included: the member gets the folded state
        // in memory and the next writable open stores it.
        if (s.changed && !readOnly) await writeLive(em, a, s, row.version);
        if (s.compacted)
          warn("site live document compacted", { tenant: a.tenantID, bytes: s.state.length });
        return {
          state: toBase64(s.state),
          version: row.version,
          sv: toBase64(Y.encodeStateVectorFromUpdate(s.state)),
          readOnly,
        };
      });
    }),
);

// --- the snapshot ----------------------------------------------------------------------------------

export interface SiteLiveSaveWire {
  /** The stored draft's version after this snapshot. */
  version: number;
  /** True when this snapshot wrote a new draft. */
  saved: boolean;
  /** The stored draft equals this state's projection (saved now, or nothing to save). */
  current: boolean;
  /** Why the projection was not written (the draft is unchanged); null when it was fine. */
  problem: { code: string; message: string } | null;
  /** base64 state vector of the stored state: edits under it are in the draft unless `problem`. */
  sv: string;
  /** base64 update: what the stored state holds that the sent one lacked (a draft folded in). */
  lack: string;
}

/**
 * A read-only academy (trial ended): the draft stays as it is, as `PUT /marketing/site/v2` would
 * refuse it. Internal calls skip the read-only guard, so the snapshot says it in the answer: a
 * `refused` problem with 3a's reason, nothing merged and nothing written.
 */
async function readOnlySave(a: Caller): Promise<SiteLiveSaveWire> {
  const e = readOnlyError();
  return inTenant(a, async (em) => {
    const row = await readDraft(em);
    const live = asLive(await readLive(em));
    return {
      version: row?.version ?? 0,
      saved: false,
      current: false,
      problem: { code: e.code, message: e.message },
      sv: toBase64(
        live?.state.length
          ? Y.encodeStateVectorFromUpdate(live.state)
          : Y.encodeStateVector(new Y.Doc()),
      ),
      lack: toBase64(Y.encodeStateAsUpdate(new Y.Doc())),
    };
  });
}

interface Merged {
  base: number;
  projection: SiteDocumentV2;
  draft: SiteDocumentV2;
  prev: DraftRow;
  state: Uint8Array;
  /** What the stored state holds that the sent one lacked (an empty update when nothing). */
  lack: Uint8Array;
}

/**
 * `saveSiteLiveDocument` — the snapshot site-sync sends (every 2 s while dirty, and on an editor's
 * leave), as the member whose edit made it due. The merged state is always kept (no edit is lost);
 * the draft is written only when the projection passes the checks of `PUT /marketing/site/v2` and
 * differs from it, under the version it was projected from (optimistic). One `site.draft_saved`
 * audit per editing session, by 3a's rule.
 */
export const saveSiteLiveDocument = api(
  { expose: false, auth: true, method: "POST", path: "/internal/marketing/site-live/save" },
  async (req: { update: string }): Promise<SiteLiveSaveWire> =>
    guard(async () => {
      const { a, readOnly } = await admit();
      if (readOnly) return readOnlySave(a);
      if (base64Bytes(req.update) > MAX_DOC_BYTES + MAX_UPDATE_BYTES)
        throw coded.resourceExhausted(
          "marketing_shared_draft_is_too_large",
          "The shared draft is too large",
        );
      let incoming: Uint8Array;
      try {
        incoming = fromBase64(req.update);
      } catch {
        throw coded.invalidArgument("marketing_not_document_update", "not a document update");
      }

      // 1. Merge and keep the state, whatever the projection says.
      const m = await inTenant(a, async (em): Promise<Merged> => {
        await lock(em, a.tenantID);
        const prev = await readDraft(em);
        if (!prev)
          throw coded.failedPrecondition(
            "marketing_open_website_editor_again",
            "Open the website editor again",
          );
        const draft = upgradeSite(prev.draft);
        const live = liveState(draft, prev.version, asLive(await readLive(em)));
        const before = live.state;
        const doc = new Y.Doc();
        const mine = new Y.Doc();
        let incomingSv: Uint8Array;
        try {
          Y.applyUpdate(doc, before);
          Y.applyUpdate(doc, incoming);
          Y.applyUpdate(mine, incoming);
          incomingSv = Y.encodeStateVector(mine);
        } catch {
          throw coded.invalidArgument("marketing_not_document_update", "not a document update");
        }
        if (isEmptySiteDoc(doc))
          throw coded.invalidArgument("marketing_not_website_document", "not a website document");
        // An erased guardian's words come back only through a copy opened before the erasure (its
        // full state, or its edit to the same quotes list): taken out of the merge as edits, so the
        // kept state, the draft projected from it and `lack` (sent to every open copy) lose them.
        await scrubErasedWords(em, tid(em), doc);
        // The size of the state as kept: measured after applying (`mergeUpdates` does not
        // garbage-collect, so a large content swap would look bigger than it is).
        const state = Y.encodeStateAsUpdate(doc);
        if (state.length > MAX_DOC_BYTES)
          throw coded.resourceExhausted(
            "marketing_shared_draft_is_too_large",
            "The shared draft is too large",
          );
        // Nothing the sender lacked (same structs, same deletions): no update goes back.
        const lack = Y.equalSnapshots(Y.snapshot(mine), Y.snapshot(doc))
          ? Y.encodeStateAsUpdate(new Y.Doc())
          : Y.diffUpdate(state, incomingSv);
        mine.destroy();
        await writeLive(em, a, { state, base: live.base }, prev.version);
        return {
          base: prev.version,
          projection: readSite<SiteDocumentV2>(doc),
          draft,
          prev,
          state,
          lack,
        };
      });

      // 2. The checks of a v2 save; the choices re-checked as the member (F6), outside the lock.
      let problem: SiteLiveSaveWire["problem"] = null;
      if (!isSiteV2(m.projection))
        problem = { code: "invalid_argument", message: "schema: must be 2" };
      else {
        const first = siteSafetyProblems(m.projection)[0];
        if (first) problem = { code: "invalid_argument", message: first };
      }
      const changed = !problem && !jsonEqual(m.projection, m.draft);
      if (changed)
        try {
          await recheckChoices(m.projection, m.draft);
        } catch (e) {
          problem = {
            code: e instanceof APIError ? e.code : "permission_denied",
            message: e instanceof APIError ? e.message : "you can't choose that record",
          };
        }

      // 3. Write the draft under the version it was projected from.
      let version = m.base;
      let saved = false;
      if (changed && !problem)
        await inTenant(a, async (em) => {
          // The same lock as step 1: the draft and the state's base move together.
          await lock(em, a.tenantID);
          const [row] = await em.execute<{ version: number }[]>(
            // The first v2 save keeps the last v1 draft for the old editor (read-only, F4).
            `UPDATE site_documents SET draft = ?::jsonb, version = version + 1, updated_by = ?,
               updated_at = now(),
               classic_draft = CASE WHEN draft->>'schema' IS NOT NULL THEN classic_draft ELSE draft END,
               ${JOIN_DRAFT_EDITORS}
             WHERE tenant_id = ?::uuid AND version = ?
             RETURNING version`,
            [
              json(m.projection),
              fromPublicId("user", a.userID),
              fromPublicId("user", a.userID),
              fromPublicId("user", a.userID),
              tid(em),
              m.base,
            ],
          );
          // Someone saved first (another instance's snapshot, the 3a editor): the next snapshot
          // folds theirs in and tries again. Nothing to report.
          if (!row) return;
          version = row.version;
          saved = true;
          await noteDownloadUse(em, fromPublicId("user", a.userID), m.draft, m.projection);
          // The shared state holds this projection (it was merged from it): the next fold of a
          // draft saved elsewhere starts from here.
          await em.execute(
            `UPDATE site_live_documents SET draft_version = ?, draft_base = ?::jsonb
              WHERE tenant_id = ?::uuid AND draft_version = ?`,
            [row.version, json(m.projection), tid(em), m.base],
          );
          const last = new Date(m.prev.updated_at).getTime();
          const publishedSince =
            !!m.prev.published_at && new Date(m.prev.published_at).getTime() >= last;
          if (publishedSince || Date.now() - last > SESSION_GAP_MS)
            await recordAudit(a, a.tenantID, {
              action: "site.draft_saved",
              scopePath: rootOf(a),
              target: { type: "site", id: "website", label: "Website" },
              idempotencyKey: `site-live:${a.tenantID}:${row.version}`,
            });
        });
      if (problem) warn("site live snapshot refused", { tenant: a.tenantID, code: problem.code });

      return {
        version,
        saved,
        // False only when someone saved the draft first: the next snapshot tries again.
        current: !problem && (saved || !changed),
        problem,
        sv: toBase64(Y.encodeStateVectorFromUpdate(m.state)),
        lack: toBase64(m.lack),
      };
    }),
);
