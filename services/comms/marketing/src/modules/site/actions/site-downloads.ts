import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

import {
  SITE_IMAGE_PURGE_DAYS,
  isSiteDownloadKey,
  isSiteDownloadName,
  safePublicSiteView,
  siteDownloadsOf,
  upgradeSite,
  type PublicDownloadSection,
  type SiteDocument,
  type SiteDocumentV2,
  type SiteDownloadLookup,
} from "@academorix/domain";
import { fromPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error, warn } from "encore.dev/log";
import { config, files, tenancy } from "~encore/clients";

import { requirePermission } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { idempotent, idempotencyActor } from "../../../../../../lib/idempotency";
import { consume, refusedRaw, writeRateLimited } from "../../../../../../lib/rate-limit";
import { authAs } from "../../../../../../lib/synthetic-auth";
import {
  recordAudit,
  recordSystemAudit,
  rootPathOf,
} from "../../marketing/functions/audit-publish";
import { idempotencyStore, sendLimits } from "../../../infra/cache";
import { knownTenants } from "../../campaigns/services/campaigns";
import { getOrm } from "../../../database/orm";
import { inTenant, me, namesOf, rootOf, type Caller } from "../../campaigns/services/shared";
import { liveDocument } from "../functions/site-live-document";
import { purgeSiteCache } from "../services/site-purge";
import { siteAccessOf, siteOpenTo } from "../services/site-visibility-gate";
import { tid } from "../../campaigns/services/tenant-sql";

/*
 * Downloads on an academy website (sites revamp wave 3f, canvas EditorEmbedBlocks: "Download: a
 * PDF from your files, like a camp timetable"). The bytes live in platform/files (purpose
 * `site_download`: PDF only, at most 10 MB, scan-gated, owner = the academy's site); this file
 * keeps which PDFs the site has (`site_downloads`) and serves them to visitors.
 *
 *   POST /marketing/site/v2/downloads            an editor registers an uploaded PDF for the draft
 *   GET  /marketing/site/v2/downloads            … lists the site's PDFs (state, size, removal)
 *   GET  /sites/download/:key?host=              PUBLIC: 302 to a short-lived signed URL of the PDF
 *
 * The sites Worker serves the last one same-origin at `/~dl/<key>` (a thin proxy that follows the
 * redirect server side and streams the bytes with `Content-Disposition: attachment` and the
 * file's name, which it reads from the public document), so no bucket host reaches the visitor.
 *
 * A key is served only while a download section a visitor can see names it on the live v2 site
 * (`safePublicSiteView`, hidden pages and sections out) and its file is a clean PDF. A PDF no
 * document uses is deleted 30 days later (hourly sweep). Tenant from the session (editor) or from
 * the host (public), never from the request. Audit carries keys and counts only.
 */

/** platform/files owner id of every website download (files are tenant-scoped by RLS). */
export const SITE_DOWNLOAD_OWNER = "site";

const PURPOSE = "site_download";

/** Per visitor IP: a page offers a handful of files; the Worker caches them for 5 minutes. */
export const DOWNLOAD_IP = { bucket: "site-download-ip", max: 600, windowMs: 600_000 };
/** Per academy, like /sites/image's academy budget. */
export const DOWNLOAD_TENANT = { bucket: "site-download-tenant", max: 10_000, windowMs: 600_000 };

const DAY_MS = 24 * 60 * 60 * 1000;

const pgArray = (xs: readonly string[]): string => `{${xs.join(",")}}`;

const system = (tenantId: string) => ({
  authData: authAs({ tenantID: tenantId, name: "Website" }),
});

/** An opaque per-site key: `dl_` + 16 URL-safe characters. */
const newKey = (): string => `dl_${randomBytes(12).toString("base64url")}`;

// --- rows ------------------------------------------------------------------------------------

interface DownloadRow {
  key: string;
  file_id: string;
  name: string;
  bytes: number | null;
  unused_since: Date | null;
  purged_at: Date | null;
  created_by: string;
  created_at: Date;
  removed_at: Date | null;
  removed_by: string | null;
}

const COLUMNS =
  "key, file_id, name, bytes, unused_since, purged_at, created_by, created_at, removed_at, removed_by";

async function rowsByKey(em: EntityManager, keys: readonly string[]): Promise<DownloadRow[]> {
  const ok = keys.filter(isSiteDownloadKey);
  if (!ok.length) return [];
  return em.execute<DownloadRow[]>(
    `SELECT ${COLUMNS} FROM site_downloads WHERE tenant_id = ?::uuid AND key = ANY(?::text[])`,
    [tid(em), pgArray(ok)],
  );
}

export type SiteDownloadState = "checking" | "ready" | "failed";

/**
 * Where rows without a size stand, asked from files; a clean PDF's size is copied onto the row so
 * later reads need not ask again.
 */
async function settle(
  tenantId: string,
  rows: DownloadRow[],
): Promise<Map<string, SiteDownloadState>> {
  const state = new Map<string, SiteDownloadState>();
  const open: DownloadRow[] = [];
  for (const r of rows) {
    if (r.purged_at) state.set(r.key, "failed");
    else if (r.bytes) state.set(r.key, "ready");
    else open.push(r);
  }
  if (!open.length) return state;
  const { files: found } = await files.fileInfo(
    { fileIds: open.map((r) => r.file_id) },
    system(tenantId),
  );
  const byFile = new Map(found.map((f) => [f.id, f]));
  const sized: DownloadRow[] = [];
  for (const r of open) {
    const f = byFile.get(r.file_id);
    if (!f || f.purpose !== PURPOSE || f.status === "infected" || f.status === "unscannable")
      state.set(r.key, "failed");
    else if (f.status === "clean" && f.sizeBytes > 0) {
      r.bytes = f.sizeBytes;
      sized.push(r);
      state.set(r.key, "ready");
    } else state.set(r.key, "checking");
  }
  if (sized.length)
    await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
      for (const r of sized)
        await em.execute(
          `UPDATE site_downloads SET bytes = ? WHERE tenant_id = ?::uuid AND key = ?`,
          [r.bytes, tid(em), r.key],
        );
    });
  return state;
}

// --- the public view's helper ----------------------------------------------------------------

/**
 * The lookup `publicSiteView` / `safePublicSiteView` take for downloads: each PDF a visitor could
 * see in `doc`, its size when it may be public now (registered here, not removed, a clean PDF),
 * else null so the projection leaves the section without its file. Fails closed.
 */
export async function siteDownloadLookup(
  tenantId: string,
  doc: SiteDocumentV2,
): Promise<SiteDownloadLookup> {
  const shown = siteDownloadsOf(doc, { shown: true });
  if (!shown.length) return () => null;
  try {
    const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      rowsByKey(
        em,
        shown.map((f) => f.key),
      ),
    );
    const live = rows.filter((r) => !r.purged_at);
    const state = await settle(tenantId, live);
    const byKey = new Map(live.map((r) => [r.key, r]));
    return (file) => {
      const r = byKey.get(file.key);
      return r && r.bytes && state.get(r.key) === "ready" ? { bytes: r.bytes } : null;
    };
  } catch (e) {
    warn("site downloads: lookup failed; the site shows no files this time", {
      error: e instanceof Error ? e.message : "unknown",
    });
    return () => null;
  }
}

/**
 * The `dl_` keys a document names that this academy never registered (the save check: a draft
 * may only use its own files). A removed file still counts as registered.
 */
export async function unregisteredSiteDownloads(
  tenantId: string,
  doc: SiteDocumentV2,
): Promise<string[]> {
  const keys = siteDownloadsOf(doc).map((f) => f.key);
  if (!keys.length) return [];
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    rowsByKey(em, keys),
  );
  const have = new Set(rows.map((r) => r.key));
  return keys.filter((k) => !have.has(k));
}

// --- editor endpoints ------------------------------------------------------------------------

export interface SiteDownloadWire {
  key: string;
  /** The file name the visitor saves. */
  name: string;
  /** The PDF's size once scanned clean; null before. */
  bytes: number | null;
  state: SiteDownloadState;
  /** Set when the file was deleted (unused for 30 days). */
  removed: boolean;
  /** When the PDF was added (ISO instant) and by whom (a name as identity has it now). */
  addedAt: string;
  addedByName: string | null;
  /** When a draft stopped naming it (ISO instant) and who saved that; null while it is in use. */
  removedAt: string | null;
  removedByName: string | null;
}

const iso = (d: Date | string): string => new Date(d).toISOString();

const wire = (
  r: DownloadRow,
  state: SiteDownloadState | undefined,
  names: ReadonlyMap<string, string>,
): SiteDownloadWire => ({
  key: r.key,
  name: r.name,
  bytes: r.bytes ?? null,
  state: r.purged_at ? "failed" : (state ?? "checking"),
  removed: !!r.purged_at,
  addedAt: iso(r.created_at),
  addedByName: names.get(toPublicId("user", r.created_by)) ?? null,
  removedAt: r.removed_at ? iso(r.removed_at) : r.purged_at ? iso(r.purged_at) : null,
  removedByName: r.removed_by ? (names.get(toPublicId("user", r.removed_by)) ?? null) : null,
});

/** The names of whoever added or removed these files, as identity has them now. */
const namesFor = (rows: readonly DownloadRow[]): Promise<Map<string, string>> =>
  namesOf(
    rows.flatMap((r) => [
      toPublicId("user", r.created_by),
      ...(r.removed_by ? [toPublicId("user", r.removed_by)] : []),
    ]),
  ).catch(() => new Map<string, string>());

/**
 * A draft was saved: a PDF the stored draft named and the new one no longer does is "removed" by
 * the member who saved it (the board's "Removed 15 Nov 2026, 11:20 by Mariam Saleh"); one the new
 * draft names is back. A file registered but not yet named anywhere is never "removed". Runs in the
 * save's own transaction (`em`). The file itself is deleted 30 days after no document uses it.
 */
export async function noteDownloadUse(
  em: EntityManager,
  userUuid: string,
  before: SiteDocumentV2 | null,
  after: SiteDocumentV2,
): Promise<void> {
  const keys = siteDownloadsOf(after).map((f) => f.key);
  const dropped = siteDownloadsOf(before ?? after)
    .map((f) => f.key)
    .filter((k) => !keys.includes(k));
  if (dropped.length)
    await em.execute(
      `UPDATE site_downloads SET removed_at = now(), removed_by = ?::uuid
        WHERE tenant_id = ?::uuid AND purged_at IS NULL AND removed_at IS NULL
          AND key = ANY(?::text[])`,
      [userUuid, tid(em), pgArray(dropped.filter(isSiteDownloadKey))],
    );
  if (keys.length)
    await em.execute(
      `UPDATE site_downloads SET removed_at = NULL, removed_by = NULL
        WHERE tenant_id = ?::uuid AND removed_at IS NOT NULL AND key = ANY(?::text[])`,
      [tid(em), pgArray(keys.filter(isSiteDownloadKey))],
    );
}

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

/**
 * Register an uploaded PDF for the website (the editor then puts its key and name in a download
 * section). The file must be the caller's own clean or still-scanning `site_download` upload; it
 * is attached to the site for good. `name` is what the visitor saves (ends `.pdf`).
 */
export const registerSiteDownload = api(
  { expose: true, auth: true, method: "POST", path: "/marketing/site/v2/downloads" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    fileId: string;
    name: string;
  }): Promise<SiteDownloadWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      if (!tryFromPublicId("file", req.fileId))
        throw coded.notFound("marketing_site_not_found", "file not found");
      const name = String(req.name ?? "").trim();
      if (!isSiteDownloadName(name))
        throw coded.invalidArgument(
          "marketing_site_invalid_input",
          "Name the file with letters or numbers, ending .pdf",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "registerSiteDownload",
          key: req.idempotencyKey,
        },
        async () => {
          // Files checks the uploader, the purpose (a PDF uploaded as `site_download`) and the
          // scan; a file already on the site answers not_found (it belongs to its site for good).
          await files.attachFiles({
            fileIds: [req.fileId],
            ownerId: SITE_DOWNLOAD_OWNER,
            readers: [],
            purposes: [PURPOSE],
          });
          const out = await inTenant(a, async (em) => {
            const [r] = await em.execute<DownloadRow[]>(
              `INSERT INTO site_downloads (tenant_id, key, file_id, name, created_by, created_at)
               VALUES (?::uuid, ?, ?, ?, ?::uuid, now())
               ON CONFLICT (tenant_id, file_id) DO NOTHING
               RETURNING ${COLUMNS}`,
              [tid(em), newKey(), req.fileId, name, fromPublicId("user", a.userID)],
            );
            if (r) return { row: r, created: true };
            const [existing] = await em.execute<DownloadRow[]>(
              `SELECT ${COLUMNS} FROM site_downloads WHERE tenant_id = ?::uuid AND file_id = ?`,
              [tid(em), req.fileId],
            );
            return { row: existing!, created: false };
          });
          if (out.created)
            await recordAudit(a, a.tenantID, {
              action: "site_download.registered",
              scopePath: rootOf(a),
              target: { type: "site", id: out.row.key, label: "Website download" },
              idempotencyKey: req.idempotencyKey,
            });
          const [state, names] = await Promise.all([
            settle(a.tenantID, [out.row]),
            namesFor([out.row]),
          ]);
          return wire(out.row, state.get(out.row.key), names);
        },
      );
    }),
);

/** The site's PDFs, newest first (removed ones too, so the editor can say why). */
export const listSiteDownloads = api(
  { expose: true, auth: true, method: "GET", path: "/marketing/site/v2/downloads" },
  async (): Promise<{ downloads: SiteDownloadWire[] }> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      const rows = await inTenant(a, (em) =>
        em.execute<DownloadRow[]>(
          `SELECT ${COLUMNS} FROM site_downloads WHERE tenant_id = ?::uuid
            ORDER BY created_at DESC LIMIT 200`,
          [tid(em)],
        ),
      );
      const [state, names] = await Promise.all([settle(a.tenantID, rows), namesFor(rows)]);
      return { downloads: rows.map((r) => wire(r, state.get(r.key), names)) };
    }),
);

// --- the public path -------------------------------------------------------------------------

export type DownloadServe =
  | { status: "redirect"; url: string; name: string }
  | { status: "not_found" }
  | { status: "limited" };

const NOT_FOUND = { status: "not_found" } as const;

/**
 * The keys of the files the public projection would show (pure; exported for tests): a download
 * section a visitor can see under today's safety rules.
 */
export function shownDownloadKeys(doc: SiteDocumentV2): Map<string, string> {
  const keys = new Map<string, string>();
  const safe = safePublicSiteView(doc, undefined, {
    downloads: () => ({ bytes: 1 }),
  });
  for (const p of safe?.view.pages ?? [])
    for (const s of p.sections)
      if (s.kind === "download") {
        const f = (s as PublicDownloadSection).file;
        if (f) keys.set(f.key, f.name);
      }
  return keys;
}

/**
 * What `GET /sites/download/:key` answers (exported for tests): a signed URL of the PDF, or the
 * same `not_found` for every miss — a malformed key, an unknown host, a site not live or live on
 * the classic renderer, a file no visible download section names, a file removed or not a clean
 * PDF, or a site whose visibility keeps it from this visitor (`q.access`, their access value;
 * site-visibility-gate.ts). `budget` counts the academy's allowance once the host resolved (false:
 * over it).
 */
export async function serveSiteDownload(
  q: { host: string; key: string; access?: string | null },
  budget: (tenantId: string) => Promise<boolean> = async () => true,
): Promise<DownloadServe> {
  const host = q.host.slice(0, 253);
  if (!host || !isSiteDownloadKey(q.key)) return NOT_FOUND;
  const { academy } = await tenancy.academyProfile({ siteHost: host });
  if (!academy) return NOT_FOUND;
  // The site's visibility first, as for a page: closed to this visitor is the same miss.
  if (!(await siteOpenTo(academy.id, q.access?.slice(0, 80) ?? null))) return NOT_FOUND;
  const [row] = await withTenant(await getOrm(), { tenantID: academy.id }, (em) =>
    em.execute<Parameters<typeof liveDocument>[0][]>(
      `SELECT published, published_at, published_renderer, classic_published
         FROM site_documents WHERE tenant_id = ?::uuid`,
      [tid(em)],
    ),
  );
  if (!row?.published || !liveDocument(row, true)?.v2) return NOT_FOUND;
  const shown = shownDownloadKeys(upgradeSite(row.published as SiteDocument | SiteDocumentV2));
  if (!shown.has(q.key)) return NOT_FOUND;
  if (!(await budget(academy.id))) return { status: "limited" };
  const [file] = await withTenant(await getOrm(), { tenantID: academy.id }, (em) =>
    rowsByKey(em, [q.key]),
  );
  if (!file || file.purged_at) return NOT_FOUND;
  try {
    const signed = await files.ownedFileUrl(
      { fileId: file.file_id, ownerId: SITE_DOWNLOAD_OWNER, purpose: PURPOSE },
      system(academy.id),
    );
    return { status: "redirect", url: signed.url, name: shown.get(q.key) ?? file.name };
  } catch {
    // Not clean yet, or gone: the same answer as any miss.
    return NOT_FOUND;
  }
}

function writeNotFound(res: ServerResponse): void {
  res.statusCode = 404;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify({ code: "not_found", message: "file not found", details: null }));
}

/**
 * `GET /sites/download/:key?host=` — PUBLIC on purpose: a PDF the academy put on its live
 * website. 302 to a signed URL that lives a few minutes, `Cache-Control: private, max-age=60`,
 * and `X-Site-Download-Name` (the file name, URI-encoded) for the Worker's
 * `Content-Disposition`. A password-mode site's file only with the visitor's access value
 * (`X-Site-Access`, forwarded by the Worker's `/~dl` route), else the same 404 as any miss; no
 * audience header, so the Worker never caches it. Rate-limited per IP and per academy; never sets
 * or reads a cookie.
 */
export const siteDownload = api.raw(
  { expose: true, auth: false, method: "GET", path: "/sites/download/:key" },
  async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader("Referrer-Policy", "no-referrer");
    try {
      if (req.method !== "GET" && req.method !== "HEAD") return writeNotFound(res);
      if (await refusedRaw(sendLimits, DOWNLOAD_IP, req.headers, res)) return;
      const u = new URL(req.url ?? "/", "http://api.invalid");
      // A malformed % sequence is a miss like any other (the same uniform 404, never a 500).
      let key: string;
      try {
        key = decodeURIComponent(u.pathname.split("/").pop() ?? "");
      } catch {
        return writeNotFound(res);
      }
      let retryAfter = 0;
      const r = await serveSiteDownload(
        {
          host: u.searchParams.get("host") ?? "",
          key,
          access: siteAccessOf(req.headers["x-site-access"]),
        },
        async (tenantId) => {
          const d = await consume(sendLimits, DOWNLOAD_TENANT, tenantId);
          retryAfter = d.retryAfter;
          return d.allowed;
        },
      );
      if (r.status === "limited") return writeRateLimited(res, retryAfter);
      if (r.status !== "redirect") return writeNotFound(res);
      res.writeHead(302, {
        Location: r.url,
        "Cache-Control": "private, max-age=60",
        "X-Site-Download-Name": encodeURIComponent(r.name),
      });
      res.end();
    } catch (e) {
      error("site downloads: serving failed", {
        error: e instanceof Error ? e.message : "unknown",
      });
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader("Cache-Control", "no-store");
      }
      res.end();
    }
  },
);

// --- removal: unused files after 30 days ------------------------------------------------------

/** Delete these files (bucket and all), mark the rows removed, drop the cache, one audit entry. */
export async function removeSiteDownloads(
  tenantId: string,
  keys: readonly string[],
): Promise<number> {
  if (!keys.length) return 0;
  const orm = await getOrm();
  const { rows, scope } = await withTenant(orm, { tenantID: tenantId }, async (em) => ({
    rows: (await rowsByKey(em, keys)).filter((r) => !r.purged_at),
    scope: await rootPathOf(em),
  }));
  if (!rows.length) return 0;
  await files.removeOwnedFiles(
    { ownerId: SITE_DOWNLOAD_OWNER, purpose: PURPOSE, fileIds: rows.map((r) => r.file_id) },
    system(tenantId),
  );
  await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(
      `UPDATE site_downloads SET purged_at = now()
        WHERE tenant_id = ?::uuid AND key = ANY(?::text[]) AND purged_at IS NULL`,
      [tid(em), pgArray(rows.map((r) => r.key))],
    ),
  );
  await recordSystemAudit(
    tenantId,
    {
      action: "site_download.removed",
      target: { type: "site", id: "website", label: "Website downloads" },
      changes: [{ field: "files", after: rows.length, class: "internal" }],
      dedupeKey: `site-download-removed:${rows
        .map((r) => r.key)
        .sort()
        .join(",")}`,
    },
    scope,
  );
  await purgeSiteCache(tenantId);
  return rows.length;
}

/**
 * One academy's pass: a PDF neither document uses starts its 30 days, one used again stops them,
 * and one unused for 30 days is deleted.
 */
export async function sweepSiteDownloads(tenantId: string, now = new Date()): Promise<number> {
  const orm = await getOrm();
  const { rows, used } = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [doc] = await em.execute<
      {
        draft: SiteDocument | SiteDocumentV2 | null;
        published: SiteDocument | SiteDocumentV2 | null;
      }[]
    >(`SELECT draft, published FROM site_documents WHERE tenant_id = ?::uuid`, [tid(em)]);
    const keys = new Set<string>();
    for (const d of [doc?.draft, doc?.published])
      if (d) for (const f of siteDownloadsOf(upgradeSite(d))) keys.add(f.key);
    return {
      rows: await em.execute<DownloadRow[]>(
        `SELECT ${COLUMNS} FROM site_downloads WHERE tenant_id = ?::uuid AND purged_at IS NULL`,
        [tid(em)],
      ),
      used: keys,
    };
  });
  if (!rows.length) return 0;
  const back = rows.filter((r) => used.has(r.key) && r.unused_since).map((r) => r.key);
  const unusedNow = rows.filter((r) => !used.has(r.key) && !r.unused_since).map((r) => r.key);
  const cutoff = now.getTime() - SITE_IMAGE_PURGE_DAYS * DAY_MS;
  const expired = rows
    .filter(
      (r) => !used.has(r.key) && r.unused_since && new Date(r.unused_since).getTime() <= cutoff,
    )
    .map((r) => r.key);
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    if (back.length)
      await em.execute(
        `UPDATE site_downloads SET unused_since = NULL WHERE tenant_id = ?::uuid AND key = ANY(?::text[])`,
        [tid(em), pgArray(back)],
      );
    if (unusedNow.length)
      await em.execute(
        `UPDATE site_downloads SET unused_since = ?
          WHERE tenant_id = ?::uuid AND key = ANY(?::text[]) AND unused_since IS NULL`,
        [now, tid(em), pgArray(unusedNow)],
      );
  });
  return removeSiteDownloads(tenantId, expired);
}

/** Internal: the hourly pass over every academy this service knows. */
export const runSiteDownloadSweep = api(
  { expose: false, method: "POST", path: "/internal/marketing/site-downloads/sweep" },
  async (): Promise<{ tenants: number; removed: number }> => {
    const out = { tenants: 0, removed: 0 };
    for (const tenantId of await knownTenants())
      try {
        out.removed += await sweepSiteDownloads(tenantId);
        out.tenants++;
      } catch (e) {
        error("site downloads: sweep failed for an academy", {
          tenant: tenantId,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    return out;
  },
);

export const _siteDownloadSweep = new CronJob("marketing-site-downloads-sweep", {
  title: "Website downloads: delete PDFs no website document has used for 30 days",
  every: "1h",
  endpoint: runSiteDownloadSweep,
});
