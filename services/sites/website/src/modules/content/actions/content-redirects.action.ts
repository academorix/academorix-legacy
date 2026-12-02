import { fromPublicId, toPublicId, uuidv7, withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";

import { coded, guard } from "#lib/errors";
import { idempotent } from "#lib/idempotency";
import {
  operatorToRead,
  operatorToWrite,
  reasonOf,
} from "../../site_control/services/authority.service";
import { idempotencyStore } from "../../../infra/cache";
import { addContentChange, contentTrail } from "../services/content-authority.service";
import { contentError, contentGuard } from "../services/content-errors.service";
import {
  asRedirectRow,
  checkOf,
  loadGroups,
  loadRedirectRows,
  pageReach,
} from "../services/content-load.service";
import {
  analyseRedirect,
  judgeImport,
  normalizeFrom,
  normalizeTo,
  parseRedirectCsv,
  toPath,
  type RedirectRow,
} from "../functions/content-rule.function";
import { contentStore } from "../services/content-source.service";
import type {
  PublicRedirectHitCounted,
  PublicRedirects,
  WebsiteRedirect,
  WebsiteRedirectCounts,
  WebsiteRedirectImportPreview,
  WebsiteRedirectImportResult,
  WebsiteRedirectLiveCheck,
  WebsiteRedirectRef,
  WebsiteRedirectsList,
} from "../../website/functions/content-wire.function";
import { limited, limitedBeacon } from "../../public_site/services/limit.service";
import { BEACON_RULE, CONTENT_PUBLIC_RULE } from "../../public_site/services/limit-rule.service";
import { getOrm } from "../../../database/orm";

/*
 * Redirects (Ops > Website > Redirects). The table is `website_redirects` (the source of truth, with who
 * added each and how often it is used); the landing edge reads the document `GET /website/public/redirects`
 * (shape: `RedirectRule[]`, cached 60 s). Rules, enforced here:
 *   - a LOOP cannot be saved (a redirect that leads back to its own `from`, directly or through others);
 *   - a second redirect with the same `from` is refused (`website_redirect_exists`);
 *   - a CHAIN (more than one hop) and a TARGET THAT IS NOT PUBLISHED only warn: the check returns the
 *     suggested fix (point the first redirect at the end);
 *   - every write needs `website` + a fresh second factor; a reason (10-500) is optional and kept in the
 *     history when given. The history keeps paths and field names, never anything else.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const LIST_LIMIT = 50;
const CACHE = "public, max-age=60";

interface Row {
  id: string;
  from_path: string;
  to_path: string;
  status: number;
  locales: boolean;
  created_by: string | null;
  created_at: Date;
  updated_at: Date;
}

async function hitsByPath(days: number): Promise<Map<string, number>> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ path: string; hits: number }[]>(
      `SELECT path, sum(hits)::int AS hits FROM website_content_counts
        WHERE kind = 'redirect' AND day >= (current_date - ?::int) GROUP BY path`,
      [days],
    ),
  );
  return new Map(rows.map((r) => [r.path, r.hits]));
}

export function wireOf(
  r: Row,
  all: readonly RedirectRow[],
  reach: (p: string) => boolean,
  hits: ReadonlyMap<string, number>,
): WebsiteRedirect {
  const row = asRedirectRow(r);
  return {
    id: r.id,
    from: r.from_path,
    to: r.to_path,
    status: row.status,
    kind: row.status === 302 ? "temporary" : "permanent",
    locales: r.locales,
    hits30d: hits.get(r.from_path) ?? 0,
    addedBy: r.created_by ? (toPublicId("user", r.created_by) as string) : null,
    addedAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
    check: checkOf(all, row, reach),
  };
}

export const websiteRedirects = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/website/operator/redirects" },
  async (req: {
    q?: Query<string>;
    /** all (default), problems, permanent, temporary. */
    filter?: Query<string>;
    limit?: Query<number>;
    cursor?: Query<string>;
  }): Promise<WebsiteRedirectsList> =>
    contentGuard(async () => {
      const o = await operatorToRead();
      // The pages are read for "target not published"; a content engine that does not answer leaves every
      // target looking fine rather than failing the list (the warning needs the engine, the list does not).
      const groups = await loadGroups(contentStore()).catch(() => null);
      const reach = groups ? pageReach(groups) : () => true;
      const db = await loadRedirectRows();
      const rows = db.map(asRedirectRow);
      const hits = await hitsByPath(30);
      const wired = db.map((r) => wireOf(r, rows, reach, hits));
      const counts: WebsiteRedirectCounts = {
        all: wired.length,
        problems: wired.filter((w) => w.check.state !== "clean").length,
        permanent: wired.filter((w) => w.status === 301).length,
        temporary: wired.filter((w) => w.status === 302).length,
        chains: wired.filter((w) => w.check.state === "chain").length,
        notPublished: wired.filter((w) => w.check.state === "target_not_published").length,
        loops: wired.filter((w) => w.check.state === "loop").length,
      };
      const q = (req.q ?? "").trim().toLowerCase();
      const filtered = wired.filter((w) => {
        if (q && !w.from.toLowerCase().includes(q) && !w.to.toLowerCase().includes(q)) return false;
        if (req.filter === "problems") return w.check.state !== "clean";
        if (req.filter === "permanent") return w.status === 301;
        if (req.filter === "temporary") return w.status === 302;
        return true;
      });
      // Busiest first: the redirects visitors use come before the ones nobody does.
      filtered.sort((a, b) => b.hits30d - a.hits30d || a.from.localeCompare(b.from));
      const limit = Math.min(Math.max(Math.trunc(req.limit ?? LIST_LIMIT), 1), 500);
      const offset = Math.max(Number.parseInt(req.cursor ?? "0", 10) || 0, 0);
      return {
        redirects: filtered.slice(offset, offset + limit),
        counts,
        total: filtered.length,
        next: offset + limit < filtered.length ? String(offset + limit) : null,
        canEdit: o.canEdit,
      };
    }),
);

// --- the live check (as the operator types) ------------------------------------------------------

const ref = (r: RedirectRow | undefined | null): WebsiteRedirectRef | null =>
  r ? { id: r.id, from: r.from, to: r.to } : null;

export async function liveCheck(
  fromRaw: string,
  toRaw: string,
  excludeId: string | undefined,
): Promise<WebsiteRedirectLiveCheck> {
  const from = normalizeFrom(fromRaw);
  const to = normalizeTo(toRaw);
  const invalid: string[] = [];
  if (from === null) invalid.push("from_invalid");
  if (to === null) invalid.push("to_invalid");
  if (from !== null && to !== null && toPath(to) === from) invalid.push("same");
  const none: WebsiteRedirectLiveCheck = {
    valid: false,
    invalid,
    blocked: true,
    loop: false,
    loopPath: [],
    chain: false,
    hops: 0,
    finalTarget: null,
    suggestedTo: null,
    targetPublished: false,
    duplicateOf: null,
    closesLoopWith: null,
  };
  if (from === null || to === null || invalid.length > 0) return none;
  const groups = await loadGroups(contentStore()).catch(() => null);
  const reach = groups ? pageReach(groups) : () => true;
  const rows = (await loadRedirectRows()).map(asRedirectRow);
  const duplicate = rows.find((r) => r.from === from && r.id !== excludeId) ?? null;
  const a = analyseRedirect(rows, { id: excludeId, from, to }, reach);
  const loop = a.state === "loop";
  return {
    valid: true,
    invalid: [],
    blocked: loop || !!duplicate,
    loop,
    loopPath: a.loopPath,
    chain: a.state === "chain",
    hops: a.hops,
    finalTarget: a.finalTarget,
    suggestedTo: a.suggestedTo,
    targetPublished: a.targetPublished,
    duplicateOf: ref(duplicate),
    closesLoopWith: ref(a.closesWith),
  };
}

export const websiteRedirectCheck = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/website/operator/redirects/check",
  },
  async (req: {
    from: Query<string>;
    to: Query<string>;
    /** The redirect being edited (it does not count against itself). */
    excludeId?: Query<string>;
  }): Promise<WebsiteRedirectLiveCheck> =>
    contentGuard(async () => {
      await operatorToRead();
      return liveCheck(req.from ?? "", req.to ?? "", req.excludeId);
    }),
);

// --- writes --------------------------------------------------------------------------------------

const statusOfKind = (kind: string | undefined, fallback: 301 | 302): 301 | 302 =>
  kind === "temporary" ? 302 : kind === "permanent" ? 301 : fallback;

const isUniqueViolation = (e: unknown): boolean =>
  typeof e === "object" && e !== null && (e as { code?: unknown }).code === "23505";

/** Refuses a redirect that cannot be saved; returns the cleaned paths. */
async function mustBeSavable(
  from: string,
  to: string,
  excludeId?: string,
): Promise<{ from: string; to: string }> {
  const c = await liveCheck(from, to, excludeId);
  if (!c.valid)
    throw contentError.redirectInvalid(
      `these paths cannot be used: ${c.invalid.join(", ")} (a site path such as /old-page, and an address that is a site path or https)`,
    );
  if (c.duplicateOf)
    throw contentError.redirectExists(`a redirect from ${normalizeFrom(from)} already exists`);
  if (c.loop)
    throw contentError.redirectInvalid(
      `this would send visitors round in a circle: ${c.loopPath.join(" -> ")}`,
    );
  return { from: normalizeFrom(from)!, to: normalizeTo(to)! };
}

export const createWebsiteRedirect = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/website/operator/redirects",
  },
  async (
    req: Idem & { from: string; to: string; kind?: string; locales?: boolean; reason?: string },
  ): Promise<WebsiteRedirect> =>
    contentGuard(async () => {
      const o = await operatorToWrite({ stepUp: true });
      const reason = req.reason === undefined || req.reason === "" ? null : reasonOf(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `createWebsiteRedirect:${o.userId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const { from, to } = await mustBeSavable(req.from, req.to);
          const status = statusOfKind(req.kind, 301);
          const id = uuidv7();
          try {
            await withGlobal(await getOrm(), async (em) => {
              await em.execute(
                `INSERT INTO website_redirects (id, from_path, to_path, status, locales, created_by, created_at, updated_by, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, now(), ?, now())`,
                [
                  id,
                  from,
                  to,
                  status,
                  req.locales ?? true,
                  fromPublicId("user", o.userId),
                  fromPublicId("user", o.userId),
                ],
              );
              addContentChange(em, o.userId, {
                subject: "redirect",
                key: from,
                id,
                action: "add",
                from: null,
                to,
                fields: ["to", "status"],
                reason,
              });
              await em.flush();
            });
          } catch (e) {
            if (isUniqueViolation(e))
              throw contentError.redirectExists(`a redirect from ${from} already exists`);
            throw e;
          }
          await contentTrail(o, {
            subject: "redirect",
            key: from,
            id,
            action: "add",
            to,
            fields: ["to", "status"],
          });
          return one(id);
        },
      );
    }),
);

async function one(id: string): Promise<WebsiteRedirect> {
  const db = await loadRedirectRows();
  const r = db.find((x) => x.id === id);
  if (!r) throw coded.notFound("website_not_found", "no redirect with that id");
  const groups = await loadGroups(contentStore()).catch(() => null);
  return wireOf(
    r,
    db.map(asRedirectRow),
    groups ? pageReach(groups) : () => true,
    await hitsByPath(30),
  );
}

export const updateWebsiteRedirect = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/website/operator/redirects/:id",
  },
  async (
    req: Idem & {
      id: string;
      from?: string;
      to?: string;
      kind?: string;
      locales?: boolean;
      reason?: string;
    },
  ): Promise<WebsiteRedirect> =>
    contentGuard(async () => {
      const o = await operatorToWrite({ stepUp: true });
      const reason = req.reason === undefined || req.reason === "" ? null : reasonOf(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `updateWebsiteRedirect:${o.userId}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. The operator is authorised above; the not-found is the redirect's
          // own existence.
          const db = await loadRedirectRows();
          const cur = db.find((r) => r.id === req.id);
          if (!cur) throw coded.notFound("website_not_found", "no redirect with that id");
          const { from, to } = await mustBeSavable(
            req.from ?? cur.from_path,
            req.to ?? cur.to_path,
            cur.id,
          );
          const status = statusOfKind(req.kind, cur.status === 302 ? 302 : 301);
          const locales = req.locales ?? cur.locales;
          const fields = [
            ...(from !== cur.from_path ? ["from"] : []),
            ...(to !== cur.to_path ? ["to"] : []),
            ...(status !== cur.status ? ["status"] : []),
            ...(locales !== cur.locales ? ["locales"] : []),
          ];
          if (fields.length === 0) return one(cur.id);
          try {
            await withGlobal(await getOrm(), async (em) => {
              await em.execute(
                `UPDATE website_redirects SET from_path = ?, to_path = ?, status = ?, locales = ?,
                        updated_by = ?, updated_at = now() WHERE id = ?`,
                [from, to, status, locales, fromPublicId("user", o.userId), cur.id],
              );
              addContentChange(em, o.userId, {
                subject: "redirect",
                key: from,
                id: cur.id,
                action: "edit",
                from: cur.to_path,
                to,
                fields,
                reason,
              });
              await em.flush();
            });
          } catch (e) {
            if (isUniqueViolation(e))
              throw contentError.redirectExists(`a redirect from ${from} already exists`);
            throw e;
          }
          await contentTrail(o, {
            subject: "redirect",
            key: from,
            id: cur.id,
            action: "edit",
            to,
            fields,
          });
          return one(cur.id);
        },
      );
    }),
);

export const deleteWebsiteRedirect = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/website/operator/redirects/:id",
  },
  async (
    req: Idem & { id: string; reason?: Query<string> },
  ): Promise<{ removed: boolean; from: string }> =>
    contentGuard(async () => {
      const o = await operatorToWrite({ stepUp: true });
      const reason = req.reason === undefined || req.reason === "" ? null : reasonOf(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `deleteWebsiteRedirect:${o.userId}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. The operator is authorised above; the not-found is the redirect's
          // own existence.
          const gone = await withGlobal(await getOrm(), async (em) => {
            const rows = await em.execute<{ from_path: string; to_path: string }[]>(
              `DELETE FROM website_redirects WHERE id = ? RETURNING from_path, to_path`,
              [req.id],
            );
            const r = rows[0];
            if (!r) throw coded.notFound("website_not_found", "no redirect with that id");
            addContentChange(em, o.userId, {
              subject: "redirect",
              key: r.from_path,
              id: req.id,
              action: "remove",
              from: r.to_path,
              to: null,
              reason,
            });
            await em.flush();
            return r;
          });
          await contentTrail(o, {
            subject: "redirect",
            key: gone.from_path,
            id: req.id,
            action: "remove",
            from: gone.to_path,
          });
          return { removed: true, from: gone.from_path };
        },
      );
    }),
);

// --- CSV import ----------------------------------------------------------------------------------

async function judged(csv: string) {
  if (typeof csv !== "string" || csv.length > 200_000)
    throw contentError.invalid("csv must be text of at most 200 KB");
  const { rows, truncated } = parseRedirectCsv(csv);
  const groups = await loadGroups(contentStore()).catch(() => null);
  const existing = (await loadRedirectRows()).map(asRedirectRow);
  return { out: judgeImport(rows, existing, groups ? pageReach(groups) : () => true), truncated };
}

export const previewWebsiteRedirectImport = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/website/operator/redirects/import-preview",
  },
  async (req: Idem & { csv: string }): Promise<WebsiteRedirectImportPreview> =>
    contentGuard(async () => {
      await operatorToRead();
      const { out, truncated } = await judged(req.csv);
      const n = (s: string) => out.filter((r) => r.state === s).length;
      return {
        rows: out.map((r) => ({
          line: r.line,
          from: r.from,
          to: r.to,
          kind: r.status === 302 ? ("temporary" as const) : ("permanent" as const),
          state: r.state,
        })),
        ready: n("ready"),
        exists: n("exists"),
        loops: n("loop"),
        invalid: n("invalid"),
        repeated: n("repeated_in_file"),
        truncated,
      };
    }),
);

export const importWebsiteRedirects = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/website/operator/redirects/import",
  },
  async (req: Idem & { csv: string; reason?: string }): Promise<WebsiteRedirectImportResult> =>
    contentGuard(async () => {
      const o = await operatorToWrite({ stepUp: true });
      const reason = req.reason === undefined || req.reason === "" ? null : reasonOf(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `importWebsiteRedirects:${o.userId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const { out } = await judged(req.csv);
          const ready = out.filter((r) => r.state === "ready");
          const result: WebsiteRedirectImportResult = {
            added: ready.length,
            skipped: out.filter((r) => r.state === "exists" || r.state === "repeated_in_file")
              .length,
            loops: out.filter((r) => r.state === "loop").length,
            invalid: out.filter((r) => r.state === "invalid").length,
          };
          if (ready.length === 0) return result;
          await withGlobal(await getOrm(), async (em: EntityManager) => {
            for (const r of ready)
              await em.execute(
                `INSERT INTO website_redirects (id, from_path, to_path, status, locales, created_by, created_at, updated_by, updated_at)
                 VALUES (?, ?, ?, ?, true, ?, now(), ?, now()) ON CONFLICT (from_path) DO NOTHING`,
                [
                  uuidv7(),
                  r.from,
                  r.to,
                  r.status,
                  fromPublicId("user", o.userId),
                  fromPublicId("user", o.userId),
                ],
              );
            addContentChange(em, o.userId, {
              subject: "redirect",
              key: "redirects",
              action: "import",
              fields: ["from", "to", "status"],
              version: ready.length,
              reason,
            });
            await em.flush();
          });
          await contentTrail(o, {
            subject: "redirect",
            key: "redirects",
            action: "import",
            version: ready.length,
          });
          return result;
        },
      );
    }),
);

// --- public: the document the landing edge reads, and the use counter ---------------------------

export const publicWebsiteRedirects = api(
  { expose: true, sensitive: true, auth: false, method: "GET", path: "/website/public/redirects" },
  async (): Promise<PublicRedirects> =>
    guard(async () => {
      await limited(CONTENT_PUBLIC_RULE);
      const rows = await loadRedirectRows();
      const newest = rows.reduce((m, r) => Math.max(m, r.updated_at.getTime()), 0);
      return {
        version: `${rows.length}-${newest}`,
        generatedAt: new Date().toISOString(),
        rules: rows.map((r) => ({
          from: r.from_path,
          to: r.to_path,
          status: r.status === 302 ? (302 as const) : (301 as const),
          locales: r.locales,
        })),
        cacheControl: CACHE,
      };
    }),
);

/** The landing edge counts one use of a redirect (no personal data: the path only; an unknown `from` is not counted). */
export const publicWebsiteRedirectHit = api(
  {
    expose: true,
    sensitive: true,
    auth: false,
    method: "POST",
    path: "/website/public/redirect-hit",
  },
  async (req: { from: string }): Promise<PublicRedirectHitCounted> =>
    guard(async () => {
      await limitedBeacon(BEACON_RULE);
      const from = normalizeFrom(req.from);
      if (from === null)
        throw coded.invalidArgument(
          "website_path_invalid",
          "from must be a site path such as /old-page",
        );
      const rows = await withGlobal(await getOrm(), (em) =>
        em.execute<{ hits: number }[]>(
          `INSERT INTO website_content_counts (kind, path, locale, day, hits, first_at, last_at)
           SELECT 'redirect', r.from_path, 'en', current_date, 1, now(), now()
             FROM website_redirects r WHERE r.from_path = ?
           ON CONFLICT (kind, path, locale, day)
             DO UPDATE SET hits = website_content_counts.hits + 1, last_at = now()
           RETURNING hits`,
          [from],
        ),
      );
      return { from, counted: rows.length > 0 };
    }),
);
