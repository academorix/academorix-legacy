import {
  embedLinkProblem,
  parseVideoLink,
  previewableUrl,
  socialService,
  type SiteImagePeople,
  type SiteVideoService,
  type SiteSocialService,
} from "@academorix/domain";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config, files } from "~encore/clients";

import { requirePermission } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { guardedGet, GuardedFetchTooLarge, type Hop } from "../../../../../../lib/guarded-fetch";
import { idempotent, idempotencyActor } from "../../../../../../lib/idempotency";
import { hit } from "../../../../../../lib/rate-limit";
import { idempotencyStore, sendLimits } from "../../../infra/cache";
import { me, type Caller } from "../../campaigns/services/shared";
import {
  SITE_IMAGE_OWNER,
  checkDeclaration,
  copiedImageOf,
  registerCopiedImage,
  type SiteImageWire,
} from "./site-images";

/*
 * The picture of a video or social post block (sites revamp wave 3f, canvas EditorEmbedBlocks:
 * "Each block is drawn by us from a link, with its picture copied"). No outside script or frame
 * ever runs on an academy's site, and nothing loads from the service until the visitor presses
 * the block: the picture is fetched ONCE by this server, never by a browser, under the same guard
 * as every server-side fetch of a third party's address (`guardedGet`: https on 443, public
 * addresses on every hop, redirects re-validated, a timeout and a size cap; the same private
 * address rule as "Check my site"), stored in platform/files as a website picture (UAE bucket,
 * scan-gated, EXIF-free widths) and registered like an uploaded one: the editor declares who is in
 * it, the photo rule and the purge apply unchanged. The section keeps it as a `SiteImage`.
 *
 *   POST /marketing/site/v2/link-picture   copy the picture of a YouTube / Vimeo link (oEmbed's
 *                                          thumbnail) or a post link (the page's og:image)
 *
 * The copy is made when the editor sets the link (so the preview shows it) and is what publishing
 * puts live; the same link again reuses the copy. Tenant from the session; the third party sees
 * one GET from the server, no cookie, no referrer, a fixed user agent.
 */

/** A copied picture: at most 10 MB (the website picture limit), JPEG / PNG / WebP by its bytes. */
export const LINK_PICTURE_MAX_BYTES = 10 * 1024 * 1024;
/** oEmbed answers and post pages are read up to this size. */
const PAGE_MAX_BYTES = 1024 * 1024;
const USER_AGENT = "Academorix-Website/1";
/** Copies per academy per 10 minutes (each is up to three outbound GETs). */
export const LINK_TENANT = { bucket: "site-link-picture", max: 60, windowMs: 600_000 };

const TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
type PictureMime = (typeof TYPES)[number];

/** The image type from its first bytes, or null (the header is never trusted). */
export function pictureMime(b: Buffer): PictureMime | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    return "image/png";
  if (
    b.length > 12 &&
    b.subarray(0, 4).toString("latin1") === "RIFF" &&
    b.subarray(8, 12).toString("latin1") === "WEBP"
  )
    return "image/webp";
  return null;
}

/** The oEmbed address of a video link (YouTube or Vimeo), on the service's own host (pure). */
export function oembedUrl(link: string): string | null {
  const v = parseVideoLink(link);
  if (!v) return null;
  const canonical =
    v.service === "youtube"
      ? `https://www.youtube.com/watch?v=${v.id}`
      : `https://vimeo.com/${v.id}`;
  return v.service === "youtube"
    ? `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(canonical)}`
    : `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(canonical)}`;
}

/** YouTube's own still when oEmbed does not answer (pure). */
export const youtubeStill = (id: string): string => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

/** `thumbnail_url` and `title` of an oEmbed answer, or nulls (pure). */
export function fromOembed(body: string): { picture: string | null; title: string | null } {
  try {
    const j = JSON.parse(body) as { thumbnail_url?: unknown; title?: unknown };
    const picture =
      typeof j.thumbnail_url === "string" && previewableUrl(j.thumbnail_url)
        ? j.thumbnail_url
        : null;
    const title = typeof j.title === "string" ? j.title.trim().slice(0, 80) || null : null;
    return { picture, title };
  } catch {
    return { picture: null, title: null };
  }
}

/** A post page's `og:image` (either attribute order), resolved against the page (pure). */
export function ogImage(html: string, base: string): string | null {
  const metas = html.slice(0, PAGE_MAX_BYTES).match(/<meta\b[^>]*>/gi) ?? [];
  for (const m of metas) {
    const prop = /\b(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(m)?.[1]?.toLowerCase();
    if (prop !== "og:image" && prop !== "og:image:secure_url" && prop !== "twitter:image") continue;
    const content = /\bcontent\s*=\s*["']([^"']+)["']/i.exec(m)?.[1];
    if (!content) continue;
    try {
      const u = new URL(content.replace(/&amp;/g, "&"), base).toString();
      if (previewableUrl(u)) return u;
    } catch {
      /* next */
    }
  }
  return null;
}

/** The network, a holder so tests answer for the internet. */
export const linkNet: { hop: Hop | undefined } = { hop: undefined };

async function getText(url: string, accept: string): Promise<string | null> {
  try {
    const got = await guardedGet(
      url,
      { accept, maxBytes: PAGE_MAX_BYTES, userAgent: USER_AGENT, timeoutMs: 5_000 },
      linkNet.hop,
    );
    return got ? got.body.toString("utf8") : null;
  } catch {
    return null;
  }
}

export type LinkPictureFetch =
  | {
      ok: true;
      mime: PictureMime;
      bytes: Buffer;
      title: string | null;
      service: SiteVideoService | SiteSocialService;
    }
  | { ok: false; reason: "bad_link" | "no_picture" | "too_large" | "wrong_type" };

/** Find and download the picture of a video or post link under the guard (no storage). */
export async function fetchLinkPicture(
  kind: "video" | "social",
  link: string,
): Promise<LinkPictureFetch> {
  if (embedLinkProblem(kind, link)) return { ok: false, reason: "bad_link" };
  let picture: string | null = null;
  let title: string | null = null;
  let service: SiteVideoService | SiteSocialService;
  if (kind === "video") {
    const v = parseVideoLink(link);
    const o = oembedUrl(link);
    if (!v || !o) return { ok: false, reason: "bad_link" };
    service = v.service;
    const body = await getText(o, "application/json");
    ({ picture, title } = body ? fromOembed(body) : { picture: null, title: null });
    if (!picture && v.service === "youtube") picture = youtubeStill(v.id);
  } else {
    const s = socialService(link);
    if (!s) return { ok: false, reason: "bad_link" };
    service = s;
    const html = await getText(link.trim(), "text/html");
    picture = html ? ogImage(html, link.trim()) : null;
  }
  if (!picture) return { ok: false, reason: "no_picture" };
  let got: Awaited<ReturnType<typeof guardedGet>>;
  try {
    got = await guardedGet(
      picture,
      {
        accept: TYPES.join(", "),
        maxBytes: LINK_PICTURE_MAX_BYTES,
        userAgent: USER_AGENT,
        timeoutMs: 8_000,
      },
      linkNet.hop,
    );
  } catch (e) {
    return { ok: false, reason: e instanceof GuardedFetchTooLarge ? "too_large" : "no_picture" };
  }
  if (!got || got.body.length === 0) return { ok: false, reason: "no_picture" };
  const mime = pictureMime(got.body);
  if (!mime) return { ok: false, reason: "wrong_type" };
  return { ok: true, mime, bytes: got.body, title, service };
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

const WHY: Record<Exclude<LinkPictureFetch, { ok: true }>["reason"], string> = {
  bad_link: "Paste the video's or post's own link",
  no_picture: "We couldn't copy the picture from that link. Try again, or upload a picture.",
  too_large: "That picture is larger than 10 MB. Upload a smaller one instead.",
  wrong_type: "That link's picture isn't a JPEG, PNG or WebP image. Upload one instead.",
};

export interface LinkPictureWire {
  /** The copied picture, registered on the site (put its key in the section's `image`). */
  image: SiteImageWire;
  /** The service the link belongs to ("youtube", "instagram" …). */
  service: SiteVideoService | SiteSocialService;
  /** The video's title as its service gives it (a suggestion for the block's title), or null. */
  title: string | null;
}

/**
 * `POST /marketing/site/v2/link-picture` — copy the picture of a video or post link into the
 * site's pictures, under the editor's declaration of who is in it (audited). The same link again
 * reuses the copy (its declaration updated).
 */
export const copyLinkPicture = api(
  { expose: true, auth: true, method: "POST", path: "/marketing/site/v2/link-picture" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    kind: "video" | "social";
    url: string;
    people: SiteImagePeople;
    /** Every athlete in the picture when `people` is "athletes" (at most 40). */
    athletes?: string[];
  }): Promise<LinkPictureWire> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      if (req.kind !== "video" && req.kind !== "social")
        throw coded.invalidArgument("marketing_site_invalid_input", "Choose video or social post");
      const url = String(req.url ?? "").trim();
      const problem = url.length > 500 ? "That link is too long" : embedLinkProblem(req.kind, url);
      if (!url || problem)
        throw coded.invalidArgument("marketing_site_invalid_input", problem ?? WHY.bad_link);
      const declaration = await checkDeclaration(a.tenantID, req);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "copyLinkPicture",
          key: req.idempotencyKey,
        },
        async (): Promise<LinkPictureWire> => {
          const service = req.kind === "video" ? parseVideoLink(url)!.service : socialService(url)!;
          if (await copiedImageOf(a, url)) {
            const image = await registerCopiedImage(a, {
              fileId: null,
              source: url,
              declaration,
              idempotencyKey: req.idempotencyKey,
            });
            return { image, service, title: null };
          }
          await hit(sendLimits, LINK_TENANT, a.tenantID);
          const got = await fetchLinkPicture(req.kind, url);
          if (!got.ok) {
            warn("site links: picture not copied", { reason: got.reason, service });
            throw coded.failedPrecondition("marketing_site_not_allowed_now", WHY[got.reason]);
          }
          // Stored as the editor (files checks the academy's storage allowance), owned by the site.
          const { file } = await files.storeGenerated({
            purpose: "site_image",
            ownerId: SITE_IMAGE_OWNER,
            name: `${got.service}-picture.${got.mime.split("/")[1]}`,
            mime: got.mime,
            base64: got.bytes.toString("base64"),
          });
          const image = await registerCopiedImage(a, {
            fileId: file.id,
            source: url,
            declaration,
            idempotencyKey: req.idempotencyKey,
          });
          return { image, service: got.service, title: got.title };
        },
      );
    }),
);
