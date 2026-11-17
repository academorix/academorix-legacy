// Academorix file contract:
// Purpose: Handles the messaging-unfurl topic: fetches up to three public https links per message under SSRF guards, stores title, description, site name and a private image copy, and announces the update.
// Boundary: what unfurl.listener declares and nothing the rest of the messaging module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { createHash, randomUUID } from "node:crypto";
import { lookup } from "node:dns";
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";

import {
  extractLinks,
  isPrivateAddress,
  parseLinkPreview,
  previewableUrl,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { appMeta } from "encore.dev";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { files } from "~encore/clients";

import { authAs } from "../../../../../../lib/synthetic-auth";
import { unfurlCache, type UnfurlCacheEntry } from "../../../../cache";
import { EditRow, LinkRow, MemberRow, MessageRow } from "../../../../entities";
import { messagingUnfurl, type MessagingUnfurlV1 } from "../events/messaging-topics.event";
import { announceThreadEvent } from "../services/thread-fanout.service";
import { getOrm } from "../../../../orm";

/*
 * Link previews (2.70, spec 054 OD-3). After a message with an https link commits, this worker
 * fetches the page and keeps its title, description, site name and (optionally) its image.
 *
 * What the third party receives: one GET for the URL that was typed, from the server. No
 * cookie, no referrer, no academy, thread or member identifier, a fixed user agent.
 *
 * SSRF guards (every hop, page and image alike):
 *   - only `https://` on port 443 with a public-looking host name (`previewableUrl`);
 *   - the socket connects only to addresses that resolve public (`publicLookup` runs inside
 *     the connection, so a DNS answer cannot change between the check and the connect);
 *   - redirects are followed by hand (at most 3) and re-validated; nothing else is followed;
 *   - a timeout, a body cap (256 KB of HTML, 1 MB of image) and a content-type check.
 *
 * The image is copied into the academy's private files (`link_preview`, owned by the message,
 * readable by the thread's members): a client never loads a third-party URL.
 */

const TIMEOUT_MS = 5_000;
const MAX_REDIRECTS = 3;
const MAX_HTML_BYTES = 256 * 1024;
const MAX_IMAGE_BYTES = 1024 * 1024;
const USER_AGENT = "Academorix-LinkPreview/1";

/** DNS for the outgoing socket: refuses a name with any non-public address. */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 0);
    const list = addresses as { address: string; family: number }[];
    if (list.length === 0 || list.some((x) => isPrivateAddress(x.address)))
      return callback(new Error("address not allowed"), "", 0);
    if (options.all) return callback(null, list);
    callback(null, list[0]!.address, list[0]!.family);
  });
};

export interface Fetched {
  /** The URL that answered (after redirects). */
  url: string;
  contentType: string;
  body: Buffer;
}

/** The network as the unfurler uses it; a test passes its own. */
export interface UnfurlNetwork {
  get(url: string, accept: string, maxBytes: number, truncate: boolean): Promise<Fetched | null>;
}

function getOnce(
  url: string,
  accept: string,
  maxBytes: number,
  truncate: boolean,
): Promise<{ status: number; location: string | null; contentType: string; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      url,
      {
        method: "GET",
        lookup: publicLookup,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { accept, "accept-encoding": "identity", "user-agent": USER_AGENT },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const location = typeof res.headers.location === "string" ? res.headers.location : null;
        const contentType = String(res.headers["content-type"] ?? "").toLowerCase();
        if (status < 200 || status >= 300) {
          res.resume();
          return resolve({ status, location, contentType, body: Buffer.alloc(0) });
        }
        const chunks: Buffer[] = [];
        let size = 0;
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          resolve({ status, location, contentType, body: Buffer.concat(chunks) });
        };
        res.on("data", (c: Buffer) => {
          if (settled) return;
          if (size + c.length > maxBytes) {
            if (!truncate) {
              settled = true;
              req.destroy();
              return reject(new Error("response too large"));
            }
            chunks.push(c.subarray(0, maxBytes - size));
            size = maxBytes;
            finish();
            req.destroy();
            return;
          }
          chunks.push(c);
          size += c.length;
        });
        res.on("end", finish);
        res.on("error", (e) => (settled ? undefined : reject(e)));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

/** The real network: guarded GET with hand-followed, re-validated redirects. */
export const network: UnfurlNetwork = {
  async get(start, accept, maxBytes, truncate) {
    let url = previewableUrl(start);
    for (let hop = 0; url && hop <= MAX_REDIRECTS; hop++) {
      const r = await getOnce(url, accept, maxBytes, truncate);
      if (r.status >= 300 && r.status < 400 && r.location) {
        let next: string;
        try {
          next = new URL(r.location, url).toString();
        } catch {
          return null;
        }
        url = previewableUrl(next);
        continue;
      }
      if (r.status < 200 || r.status >= 300) return null;
      return { url, contentType: r.contentType, body: r.body };
    }
    return null;
  },
};

/** The image type from its first bytes; the server's content-type header is not trusted. */
function imageMime(b: Buffer): string | null {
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

const EXT: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const NOTHING = (url: string): UnfurlCacheEntry => ({
  found: false,
  url,
  host: "",
  title: "",
  description: "",
  siteName: "",
  image: "",
});

/** The preview text of one link: from the academy's cache, else fetched (and cached). */
async function previewOf(tenantId: string, url: string, net: UnfurlNetwork) {
  const key = {
    tenant: tenantId,
    hash: createHash("sha256").update(url).digest("hex").slice(0, 40),
  };
  const hit = await unfurlCache.get(key).catch(() => undefined);
  if (hit) return hit;
  let entry = NOTHING(url);
  try {
    const page = await net.get(url, "text/html,application/xhtml+xml", MAX_HTML_BYTES, true);
    if (page && /^(text\/html|application\/xhtml\+xml)\b/.test(page.contentType)) {
      const p = parseLinkPreview(page.body.toString("utf8"), page.url);
      if (p)
        entry = {
          found: true,
          url,
          host: p.host,
          title: p.title,
          description: p.description ?? "",
          siteName: p.siteName ?? "",
          image: p.image ?? "",
        };
    }
  } catch {
    // Unreachable, refused, too slow or not a page: remembered as nothing to preview.
  }
  await unfurlCache.set(key, entry).catch(() => undefined);
  return entry;
}

/**
 * Builds (or rebuilds, after an edit) the link previews of one message. Idempotent: a
 * redelivered job that finds the same links already stored does nothing.
 */
export async function unfurlMessage(
  job: MessagingUnfurlV1,
  net: UnfurlNetwork = network,
): Promise<{ links: number }> {
  const orm = await getOrm();
  const tenant = { tenantID: job.tenantId };
  const state = await withTenant(orm, tenant, async (em) => {
    const m = await em.findOne(MessageRow, { id: job.messageId as never });
    if (!m || m.threadId !== job.threadId) return null;
    const [edit] = await em.find(
      EditRow,
      { messageId: m.id as never },
      { orderBy: { editedAt: "desc" }, limit: 1 },
    );
    const existing = await em.find(
      LinkRow,
      { messageId: m.id as never },
      { orderBy: { position: "asc" } },
    );
    const members = await em.find(MemberRow, { threadId: m.threadId as never });
    return {
      body: edit?.body ?? m.body,
      sender: m.senderUserId as string,
      retainUntil: m.retainUntil,
      existing: existing.map((l) => ({ url: l.url, image: l.imageFileId as string | null })),
      memberIds: members.map((x) => x.userId as string),
    };
  });
  if (!state) return { links: 0 };

  const found: UnfurlCacheEntry[] = [];
  for (const url of extractLinks(state.body)) {
    const p = await previewOf(job.tenantId, url, net);
    if (p.found) found.push(p);
  }
  const same =
    found.length === state.existing.length &&
    found.every((p, i) => state.existing[i]!.url === p.url);
  if (same) return { links: found.length };

  // The image is the sender's file (they shared the link), readable by the thread's members.
  const as = {
    authData: authAs({ tenantID: job.tenantId, userID: state.sender, name: "Link preview" }),
  };
  if (state.existing.some((l) => l.image))
    await files
      .removeOwnedFiles({ ownerId: job.messageId, purpose: "link_preview" }, as)
      .catch((e) => warn("messaging: old link preview image not removed", { error: String(e) }));

  const images: (string | null)[] = [];
  for (const p of found) {
    let fileId: string | null = null;
    if (p.image) {
      try {
        const img = await net.get(
          p.image,
          "image/jpeg,image/png,image/webp",
          MAX_IMAGE_BYTES,
          false,
        );
        const mime = img ? imageMime(img.body) : null;
        if (img && mime) {
          const { file } = await files.storeGenerated(
            {
              purpose: "link_preview",
              ownerId: job.messageId,
              name: `link-preview.${EXT[mime]}`,
              mime,
              base64: img.body.toString("base64"),
            },
            as,
          );
          await files.attachFiles(
            { fileIds: [file.id], ownerId: job.messageId, readers: state.memberIds },
            as,
          );
          fileId = file.id;
        }
      } catch {
        // No image (too large, refused, not a picture, no storage room): the text still shows.
        fileId = null;
      }
    }
    images.push(fileId);
  }

  const at = new Date();
  await withTenant(orm, tenant, async (em) => {
    await em.nativeDelete(LinkRow, { messageId: job.messageId as never });
    found.forEach((p, position) =>
      em.create(LinkRow, {
        id: randomUUID(),
        messageId: job.messageId as never,
        threadId: job.threadId as never,
        tenantId: job.tenantId as never,
        position,
        url: p.url,
        host: p.host,
        title: p.title,
        description: p.description || null,
        siteName: p.siteName || null,
        imageFileId: images[position] as never,
        fetchedAt: at,
        retainUntil: state.retainUntil,
      }),
    );
    await em.flush();
  });
  await announceThreadEvent(job.tenantId, {
    kind: "update",
    threadId: job.threadId,
    messageId: job.messageId,
    recipientUserIds: state.memberIds,
    at: at.toISOString(),
  });
  return { links: found.length };
}

export const messagingUnfurlFetch = new Subscription(messagingUnfurl, "messaging-unfurl-fetch", {
  handler: async (job: MessagingUnfurlV1) => {
    // Tests never reach a real site.
    if (appMeta().environment.type === "test") return;
    try {
      await unfurlMessage(job);
    } catch (e) {
      // A preview is a nicety: log and drop, never redeliver into a retry loop.
      warn("messaging: link preview failed", {
        tenant: job.tenantId,
        message: job.messageId,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  },
});
