import {
  newsBodyImageKeys,
  siteImageDeclarations,
  siteNewsLive,
  strictestDeclaration,
  SITE_NEWS_LIMITS,
  type SiteImage,
  type SiteImageDeclaration,
  type SiteLink,
  type SiteNewsAuthor,
  type SiteNewsStatus,
  type SiteText,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import { getOrm } from "../../../database/orm";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * The news posts as the site picture path reads them (site-news.ts writes them): the live posts
 * of an academy, and the pictures every post uses with the strictest declaration they make. Apart
 * from site-news.ts so the picture path (site-images.ts) and the news endpoints, which read each
 * other's helpers, never import each other.
 */

/** A stored post (`site_news_posts`). */
export interface NewsRow {
  id: string;
  slug: string;
  status: SiteNewsStatus;
  title: SiteText;
  topic: string;
  body: SiteText;
  cover: SiteImage | null;
  images: SiteImage[];
  author: SiteNewsAuthor | null;
  links: SiteLink[];
  publish_at: Date | null;
  published_at: Date | null;
  version: number;
  updated_by: string;
  updated_at: Date;
}

export const NEWS_COLUMNS =
  "id, slug, status, title, topic, body, cover, images, author, links, publish_at, published_at, version, updated_by, updated_at";

export const isoOf = (d: Date | string | null): string | null =>
  d ? new Date(d).toISOString() : null;

/** Every live post of the academy (published, or scheduled and due), newest first. */
export async function livePosts(tenantId: string): Promise<NewsRow[]> {
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<NewsRow[]>(
      `SELECT ${NEWS_COLUMNS} FROM site_news_posts
        WHERE tenant_id = ?::uuid AND status <> 'draft' AND published_at IS NOT NULL
        ORDER BY published_at DESC, id LIMIT ?`,
      [tid(em), SITE_NEWS_LIMITS.posts],
    ),
  );
  const now = new Date();
  return rows.filter((r) =>
    siteNewsLive({ status: r.status, publishAt: isoOf(r.publish_at) }, now),
  );
}

/**
 * Every picture the academy's posts use (drafts included), with the strictest declaration they
 * make: the picture sweep counts these as used (a post's picture is never deleted as unused) and
 * reads their athlete tags for a withdrawal. Runs inside the caller's `withTenant`.
 */
export async function newsImageDeclarations(
  em: EntityManager,
): Promise<Map<string, SiteImageDeclaration>> {
  const rows = await em.execute<{ cover: SiteImage | null; images: SiteImage[] }[]>(
    `SELECT cover, images FROM site_news_posts WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  const out = new Map<string, SiteImageDeclaration>();
  for (const r of rows)
    for (const [k, v] of siteImageDeclarations([r.cover, r.images]))
      out.set(k, strictestDeclaration(out.get(k), v)!);
  return out;
}

/**
 * The live posts' pictures a visitor can see now (`GET /sites/image` serves an `img_` key of a
 * live post as it serves one of the document), with each one's declaration from the posts.
 */
export async function liveNewsImages(tenantId: string): Promise<Map<string, SiteImageDeclaration>> {
  const rows = await livePosts(tenantId);
  const out = new Map<string, SiteImageDeclaration>();
  for (const r of rows) {
    const used = new Set([...(r.cover ? [r.cover.key] : []), ...newsBodyImageKeys(r.body)]);
    const decl = siteImageDeclarations([r.cover, r.images]);
    for (const [k, v] of decl) if (used.has(k)) out.set(k, strictestDeclaration(out.get(k), v)!);
  }
  return out;
}
