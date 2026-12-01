import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error, warn } from "encore.dev/log";
import { files } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";
import { recordSystemAudit } from "../../../../../../academorix/messaging/src/modules/messaging/functions/audit-publish.function";
import { PostRow, type Post } from "../../../database/entities/entities";
import { announce } from "../../realtime/listeners/fanout.listener";
import {
  awaitsNoticeRecheck,
  NOTICE_HELD_CODE,
  overridesHoldReason,
  recheckOutcome,
} from "./image-hold-lift";
import { imageModerationProvider } from "./image-scan/registry";
import { ImageScanUnavailable, type ImageModerationProvider } from "./image-scan/provider";
import { knownTenants } from "../../data_lifecycle/actions/lifecycle.action";
import { moderatorIds, sendNotices, type Notice } from "./notify.service";
import { getOrm } from "../../../database/orm";
import { postEvent } from "../../realtime/functions/signals.function";
import { MEDIA_PURPOSE, MEDIA_VARIANT } from "./views.service";

/*
 * Automated image moderation (COM-13, ACA-987; CTO decision 26 Nov). Every new post or story with
 * photos is checked by the image moderation provider (`image-scan/`): SafeSearch on GCP, the fake
 * in tests. The rules:
 *
 *   - A scan only HOLDS: a flagged photo puts the post on hold (`holdReason: "image_scan"`) for a
 *     moderator, who approves or removes it as usual. Nothing is deleted, removed or banned here.
 *   - A failed scan holds too: no provider in this environment, or no answer within
 *     IMAGE_SCAN_DEADLINE_MS of posting (the photo never became ready, the provider kept failing).
 *   - Until the check passes, a published post's photos are signed for nobody (`views.ts`), so a
 *     member never sees an unchecked photo; the post's text shows as usual.
 *   - Only the derived, EXIF-free copy members would see is checked, read through a 5-minute
 *     signed link and sent as bytes. Audit, logs and notices carry ids and value-free codes only.
 *
 * `createPost` checks at once when the photos are ready (virus scan done); otherwise the sweep
 * below picks the post up every two minutes.
 *
 * A photo held for a staff photo notice (files' `notice_held_at`, ACA-683 #8c / #8d d2) answers
 * `notice_held`, not "not ready". At the deadline the post is held as before, but the same sweep
 * checks such posts again (`sweepNoticeHeldPosts`), and the hold lifts by itself once the photo
 * hold has lifted and the check passes (`image-hold-lift.ts`): holds clear when their reason does.
 *
 * `posts.image_scan`: null (no photos, or posted before this existed) · `pending` · `clear` ·
 * `held` (the provider flagged a photo) · `failed` (no verdict: held) · `skipped` (the post or its
 * photos went before a verdict).
 */

export type ImageScanState = "pending" | "clear" | "held" | "failed" | "skipped";

/** How long a post may wait for a verdict before the missing verdict holds it. */
export const IMAGE_SCAN_DEADLINE_MS = 30 * 60_000;
/** The derived copy is ≤ 1024 px WebP; anything far larger is not what we asked for. */
const DOWNLOAD_MAX_BYTES = 8 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 8000;
/** Posts checked per academy per sweep. */
const SWEEP_BATCH = 50;

/** One check's answer. `pending`: not decided yet (photos not ready, provider unavailable). */
export interface ImageCheck {
  state: "clear" | "held" | "failed" | "pending";
  /** Value-free: `clear`, `adult`, `violence`, `racy`, `no_provider`, `not_ready`, `http_403` … */
  code: string;
}

type CallAs = { authData: AuthData } | undefined;

const system = (tenantId: string): { authData: AuthData } => ({
  authData: authAs({ tenantID: tenantId, name: "Community image check" }),
});

/** The fields of a post a decided check writes and reads. */
export type ImageCheckTarget = Pick<
  Post,
  "state" | "holdReason" | "imageScan" | "imageScanCode" | "imageScannedAt"
>;

/** Whether a post with these photos starts its life waiting for a check. */
export const needsImageScan = (media: Post["media"]): boolean =>
  media.some((m) => m.kind === "image" && !!m.fileId);

async function download(url: string): Promise<Uint8Array> {
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  } catch {
    throw new ImageScanUnavailable("download");
  }
  if (!res.ok) throw new ImageScanUnavailable("download");
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > DOWNLOAD_MAX_BYTES) throw new ImageScanUnavailable("too_large");
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > DOWNLOAD_MAX_BYTES) throw new ImageScanUnavailable("too_large");
  return bytes;
}

/**
 * Check a post's photos once. Writes nothing. The photos must already be attached to the post
 * (`files.attachFiles`) and be clean with their derived size made; otherwise `pending`.
 */
export async function checkPostImages(
  post: Pick<Post, "id" | "media">,
  as?: CallAs,
  provider: ImageModerationProvider | null = imageModerationProvider(),
): Promise<ImageCheck> {
  const fileIds = post.media.flatMap((m) => (m.kind === "image" && m.fileId ? [m.fileId] : []));
  if (fileIds.length === 0) return { state: "clear", code: "clear" };
  if (!provider) return { state: "failed", code: "no_provider" };
  let urls: Map<string, string>;
  let held: Set<string>;
  try {
    const r = await files.ownedFileUrls(
      {
        items: fileIds.map((fileId) => ({ fileId, ownerId: post.id })),
        purpose: MEDIA_PURPOSE,
        variant: MEDIA_VARIANT,
      },
      as,
    );
    urls = new Map(r.urls.map((u) => [u.fileId, u.url]));
    held = new Set(r.held ?? []);
  } catch {
    return { state: "pending", code: "files_unavailable" };
  }
  // ACA-683 #8d d2: a photo held for a staff photo notice waits for that hold, not for a scan.
  if (fileIds.some((id) => held.has(id))) return { state: "pending", code: NOTICE_HELD_CODE };
  // Still being virus-scanned or sized: decided later. (An infected file never gets a link, so
  // its post is held when the deadline passes.)
  const ready = fileIds.flatMap((fileId) => {
    const url = urls.get(fileId);
    return url ? [{ fileId, url }] : [];
  });
  if (ready.length < fileIds.length) return { state: "pending", code: "not_ready" };
  const verdicts = await Promise.all(
    ready.map(async ({ fileId, url }) => {
      try {
        return await provider.scan({ fileId, load: () => download(url) });
      } catch (e) {
        return e instanceof ImageScanUnavailable ? e.code : "error";
      }
    }),
  );
  const flagged = verdicts.find((v) => typeof v !== "string" && v.outcome === "hold");
  if (flagged && typeof flagged !== "string") return { state: "held", code: flagged.code };
  const failed = verdicts.find((v) => typeof v === "string");
  if (typeof failed === "string") return { state: "pending", code: failed };
  return { state: "clear", code: "clear" };
}

/**
 * Write a decided check onto the post. Answers whether it put a published post on hold now
 * (`held`) and whether the check flagged it at all (`flagged`: held or failed). A post already on
 * hold for pre-moderation or an under-18 author gets the more telling reason; any other hold
 * (reports, child safety, consent, a leaver) keeps its own.
 */
export function applyImageCheck(
  p: ImageCheckTarget,
  check: ImageCheck,
  now = new Date(),
): { held: boolean; flagged: boolean } {
  if (check.state === "pending") return { held: false, flagged: false };
  p.imageScan = check.state;
  p.imageScanCode = check.code;
  p.imageScannedAt = now;
  if (check.state === "clear") return { held: false, flagged: false };
  if (p.state === "published") {
    p.state = "held";
    p.holdReason = "image_scan";
    return { held: true, flagged: true };
  }
  // A notice hold's missing verdict never takes over: lifting it must never skip pre-moderation.
  if (
    p.state === "held" &&
    (p.holdReason === "pre_moderation" || p.holdReason === "minor_author") &&
    overridesHoldReason(check.code)
  )
    p.holdReason = "image_scan";
  return { held: false, flagged: true };
}

/** What a sweep does with one pending post: decide it now, or leave it for the next sweep. */
export function sweepDecision(
  p: Pick<Post, "state" | "mediaPurgedAt" | "createdAt">,
  check: ImageCheck | null,
  now = new Date(),
): ImageCheck | { state: "skipped"; code: string } {
  if (p.state === "removed" || p.mediaPurgedAt) return { state: "skipped", code: "gone" };
  if (!check) return { state: "pending", code: "not_checked" };
  if (check.state === "pending" && now.getTime() - p.createdAt.getTime() > IMAGE_SCAN_DEADLINE_MS)
    return { state: "failed", code: check.code };
  return check;
}

/** One academy's pending posts, checked again. Safe to rerun: only `pending` rows change. */
export async function sweepImageScans(
  tenantId: string,
  now = new Date(),
  provider: ImageModerationProvider | null = imageModerationProvider(),
): Promise<{ checked: number; cleared: number; held: number }> {
  const out = { checked: 0, cleared: 0, held: 0 };
  const orm = await getOrm();
  const as = system(tenantId);
  const pending = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.find(
      PostRow,
      { imageScan: "pending" },
      { limit: SWEEP_BATCH, orderBy: { createdAt: "asc" } },
    ),
  );
  for (const row of pending) {
    out.checked++;
    // The provider is asked outside the transaction; the result is written only if still pending.
    const gone = row.state === "removed" || !!row.mediaPurgedAt;
    const decision = sweepDecision(
      row,
      gone ? null : await checkPostImages(row, as, provider),
      now,
    );
    if (decision.state === "pending") continue;
    const applied = await withTenant(orm, { tenantID: tenantId }, async (em) => {
      const p = await em.findOne(PostRow, { id: row.id });
      if (!p || p.imageScan !== "pending") return null;
      let r = { held: false, flagged: false };
      if (decision.state === "skipped") {
        p.imageScan = "skipped";
        p.imageScanCode = decision.code;
        p.imageScannedAt = now;
      } else r = applyImageCheck(p, decision, now);
      await em.flush();
      return { p, ...r };
    });
    if (!applied) continue;
    if (decision.state === "clear") out.cleared++;
    if (!applied.flagged) {
      // The photos are now signed for members: open streams refresh the post.
      if (decision.state === "clear" && applied.p.state === "published")
        await announce(tenantId, [postEvent(applied.p, undefined)]);
      continue;
    }
    out.held += applied.held ? 1 : 0;
    await afterFlagged(tenantId, applied.p, decision.code, applied.held, as);
  }
  return out;
}

/**
 * One academy's posts whose check waited on a staff photo notice hold (ACA-683 #8d d2), checked
 * again: once the photo hold has lifted and the check passes, a post held for the image check is
 * published again (audited `community_post.released`, ids only) and its photos are signed; a
 * flagged photo holds it for a moderator as usual; anything else waits for the next sweep. The
 * oldest re-check first (`imageScannedAt` marks the last re-check), so no post is starved.
 */
export async function sweepNoticeHeldPosts(
  tenantId: string,
  now = new Date(),
  provider: ImageModerationProvider | null = imageModerationProvider(),
): Promise<{ checked: number; released: number; held: number }> {
  const out = { checked: 0, released: 0, held: 0 };
  const orm = await getOrm();
  const as = system(tenantId);
  const waiting = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.find(
      PostRow,
      {
        imageScan: "failed",
        imageScanCode: NOTICE_HELD_CODE,
        state: { $ne: "removed" },
        mediaPurgedAt: null,
      },
      { limit: SWEEP_BATCH, orderBy: { imageScannedAt: "asc" } },
    ),
  );
  for (const row of waiting) {
    if (!awaitsNoticeRecheck(row)) continue;
    out.checked++;
    const check = await checkPostImages(row, as, provider);
    const outcome = recheckOutcome(row, check);
    const applied = await withTenant(orm, { tenantID: tenantId }, async (em) => {
      const p = await em.findOne(PostRow, { id: row.id });
      // Changed meanwhile (removed, re-checked, purged): nothing to do.
      if (!p || !awaitsNoticeRecheck(p)) return null;
      const r = { lifted: false, held: false, flagged: false };
      if (outcome === null) p.imageScannedAt = now;
      else if (outcome === "flag") Object.assign(r, applyImageCheck(p, check, now));
      else {
        p.imageScan = "clear";
        p.imageScanCode = "clear";
        p.imageScannedAt = now;
        // Recomputed under the lock: only a hold whose reason is the image check lifts.
        if (p.state === "held" && p.holdReason === "image_scan") {
          p.state = "published";
          p.holdReason = null;
          r.lifted = true;
        }
      }
      await em.flush();
      return { p, ...r };
    });
    if (!applied || outcome === null) continue;
    if (applied.flagged) {
      out.held += applied.held ? 1 : 0;
      await afterFlagged(tenantId, applied.p, check.code, applied.held, as);
      continue;
    }
    if (applied.lifted) {
      out.released++;
      await recordSystemAudit(tenantId, "Community image check", {
        action: "community_post.released",
        scopePath: applied.p.scopePath,
        target: { type: "community_post", id: applied.p.id, label: null },
        changes: [
          { field: "imageScan", after: "clear", class: "internal" },
          { field: "liftedHold", after: "image_scan", class: "internal" },
          { field: "cause", after: NOTICE_HELD_CODE, class: "internal" },
        ],
        reason: "Automatic image check",
        dedupeKey: `community.image_scan_released:${applied.p.id}:${now.getTime()}`,
      });
    }
    // The photos are now signed for members: open streams refresh the post.
    if (applied.p.state === "published")
      await announce(tenantId, [postEvent(applied.p, undefined)]);
  }
  return out;
}

/** The audit record, the notices and the stream refresh for a post the check flagged. */
export async function afterFlagged(
  tenantId: string,
  p: Post,
  code: string,
  heldNow: boolean,
  as: { authData: AuthData },
): Promise<void> {
  await recordSystemAudit(tenantId, "Community image check", {
    action: "community_post.held",
    scopePath: p.scopePath,
    target: { type: "community_post", id: p.id, label: null },
    changes: [
      { field: "imageScan", after: p.imageScan, class: "internal" },
      { field: "imageScanCode", after: code, class: "internal" },
      { field: "holdReason", after: p.holdReason, class: "internal" },
      { field: "heldNow", after: heldNow, class: "internal" },
    ],
    reason: "Automatic image check",
    dedupeKey: `community.image_scan:${p.id}`,
  });
  const notices: Notice[] = [
    {
      kind: "moderation_needed",
      recipientUserIds: await moderatorIds(p.authorUserId, p.scopePath, as),
      dedupe: `${p.id}:image_scan`,
      data: { targetType: "post", targetId: p.id },
    },
  ];
  if (heldNow)
    notices.push({
      kind: "post_held",
      recipientUserIds: [p.authorUserId],
      dedupe: `${p.id}:image_scan`,
      data: { postId: p.id },
    });
  await sendNotices(notices, as);
  if (heldNow) await announce(tenantId, [postEvent(p, undefined)]);
}

export const imageScanSweep = api(
  { expose: false, method: "POST", path: "/internal/community/image-scan/sweep" },
  async (): Promise<{ tenants: number; checked: number; held: number }> => {
    const out = { tenants: 0, checked: 0, held: 0 };
    const provider = imageModerationProvider();
    for (const tenantId of await knownTenants()) {
      try {
        const r = await sweepImageScans(tenantId, new Date(), provider);
        // ACA-683 #8d d2: posts whose check waited on a staff photo notice hold, checked again.
        const again = await sweepNoticeHeldPosts(tenantId, new Date(), provider);
        out.checked += r.checked + again.checked;
        out.held += r.held + again.held;
        out.tenants++;
      } catch (e) {
        error("community image check failed for a tenant", {
          tenant: tenantId,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    }
    if (!provider && out.checked > 0)
      warn("community image check: no provider here, photo posts are held for a moderator");
    return out;
  },
);

export const _imageScanSweep = new CronJob("community-image-scan", {
  title:
    "Community: check new photos with the image moderation provider (holds only, never removes)",
  every: "2m",
  endpoint: imageScanSweep,
});
