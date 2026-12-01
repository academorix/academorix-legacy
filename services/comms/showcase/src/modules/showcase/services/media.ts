import { showcaseOutputName, type ShowcaseFormat } from "@academorix/domain";
import { warn } from "encore.dev/log";
import { community, config, development, files, iam, notifications } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { inChunks, withoutNoticePending } from "../functions/rules";

/*
 * Every call Showcase makes to another service, in one place. No bytes are kept here and no URL
 * is stored: a picture is read through the media library (files) for the render only and dropped;
 * an output is a `showcase_output` file signed for 5 minutes only after Showcase's own checks.
 *
 *   files        the library as Showcase may read it (`showcase.edit`, no `media.manage`), which
 *                items are still listed (consent and take-down), a derived copy's bytes for the
 *                worker, storing and signing outputs, hiding outputs (a take-down), holding a
 *                hidden output's objects past their window while a review is open, and the
 *                community copy of an output
 *   community    the athletes a community photo is tagged with and its post's audience, the post
 *                made from an output (its own gates), its removal on a take-down, whether it
 *                stands, and whether it is under review (spec 055 CD-19)
 *
 * Files and community answer at most 500 ids a call: every list here is asked in chunks under
 * that (`inChunks`), so an id past the cap is never read as "not listed" or "not standing".
 *   development  the athlete a goal check-in photo belongs to
 *   iam, notifications   who is told, and the fixed sentences
 *   config       the flag `staffPhoto.hideUnacknowledgedPublished`, per academy (#8c, #8d d4b)
 */

export type As = { authData: AuthData } | undefined;

export const OUTPUT_PURPOSE = "showcase_output";

export interface ListedItem {
  fileId: string;
  purpose: string;
  ownerId: string;
}

/** The library's answer for some file ids (see `libraryListing`). */
export interface Listing {
  /** The listed items by file id; `null` when the library couldn't be read. */
  listed: Map<string, ListedItem> | null;
  /**
   * Listed staff photos whose staff member has not acknowledged the notice line yet (ACA-683
   * promotion #8b, `staff.photo.requireAcknowledgement`): never added, rendered or published.
   */
  noticePending: Set<string>;
}

/**
 * The library items among `fileIds` that the library lists right now (clean, attached, not taken
 * down, its owner's consent check passing), and which of them wait for a staff notice
 * acknowledgement. A failed call answers `listed: null`: the caller decides whether that means
 * "refuse" (a check) or "try again later" (the take-down sweep).
 */
export async function libraryListing(fileIds: readonly string[], as?: As): Promise<Listing> {
  if (fileIds.length === 0) return { listed: new Map(), noticePending: new Set() };
  try {
    const answers = await inChunks(fileIds, async (chunk) => {
      const r = await files.libraryMediaShown({ fileIds: chunk }, as);
      return [r];
    });
    return {
      listed: new Map(answers.flatMap((r) => r.items).map((i) => [i.fileId, i])),
      noticePending: new Set(answers.flatMap((r) => r.noticePending)),
    };
  } catch (e) {
    warn("showcase: the media library check failed", { error: errName(e) });
    return { listed: null, noticePending: new Set() };
  }
}

/**
 * The listed items as staff may see them (a staff photo waiting for its notice acknowledgement
 * included): the take-down sweep, which must never read that wait as a take-down, and the staff
 * reads of outputs and pieces.
 */
export async function listedItems(
  fileIds: readonly string[],
  as?: As,
): Promise<Map<string, ListedItem> | null> {
  return (await libraryListing(fileIds, as)).listed;
}

/**
 * The listing for a moment whose result reaches families (adding a picture, queueing, the worker's
 * start, publishing): a staff photo waiting for its notice acknowledgement counts as not listed,
 * and is named in `noticePending` so the refusal can say why (ACA-683 promotion #8b).
 */
export async function familyListing(fileIds: readonly string[], as?: As): Promise<Listing> {
  return withoutNoticePending(await libraryListing(fileIds, as));
}

/** The athletes each picture carries (a post's tags, a goal photo's athlete) and its audience. */
export async function picturePeople(
  items: readonly ListedItem[],
  as?: As,
): Promise<Map<string, { athleteIds: string[]; scopePath: string | null }>> {
  const out = new Map<string, { athleteIds: string[]; scopePath: string | null }>();
  const posts = items.filter((i) => i.purpose === "community_media");
  const goals = items.filter((i) => i.purpose === "goal_photo");
  if (posts.length > 0) {
    const r = await community.communityMediaTags(
      { items: posts.map((i) => ({ fileId: i.fileId, ownerId: i.ownerId })) },
      as,
    );
    for (const x of r.items)
      out.set(x.fileId, { athleteIds: x.athleteIds, scopePath: x.scopePath });
  }
  if (goals.length > 0) {
    const r = await development.goalPhotoAthletes(
      { items: goals.map((i) => ({ fileId: i.fileId, ownerId: i.ownerId })) },
      as,
    );
    for (const x of r.items) out.set(x.fileId, { athleteIds: [x.athleteId], scopePath: null });
  }
  for (const i of items)
    if (i.purpose === "staff_official_photo")
      out.set(i.fileId, { athleteIds: [], scopePath: null });
  return out;
}

/** 256 px thumbnails of listed pictures, signed for 5 minutes (only ever derived copies). */
export async function thumbnails(
  items: readonly ListedItem[],
  as?: As,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const byPurpose = new Map<string, ListedItem[]>();
  for (const i of items) byPurpose.set(i.purpose, [...(byPurpose.get(i.purpose) ?? []), i]);
  for (const [purpose, list] of byPurpose) {
    try {
      const { urls } = await files.ownedFileUrls(
        {
          items: list.map((i) => ({ fileId: i.fileId, ownerId: i.ownerId })),
          purpose,
          variant: "256",
        },
        as,
      );
      for (const u of urls) out.set(u.fileId, u.url);
    } catch (e) {
      warn("showcase: thumbnails could not be signed", { purpose, error: errName(e) });
    }
  }
  return out;
}

/** A derived (EXIF-free, 1024 px) copy's bytes for the worker; never stored or logged. */
export async function pictureBytes(fileId: string, as: As): Promise<Buffer> {
  const r = await files.libraryMediaContent({ fileId }, as);
  return Buffer.from(r.base64, "base64");
}

/** Store one rendered file as a private `showcase_output` slot owned by the output. */
export async function storeOutput(
  outputId: string,
  format: ShowcaseFormat,
  file: { mime: string; ext: string; bytes: Buffer },
  as: As,
): Promise<string> {
  const r = await files.storeGenerated(
    {
      purpose: OUTPUT_PURPOSE,
      ownerId: outputId,
      name: showcaseOutputName(outputId, format, file.ext),
      mime: file.mime,
      base64: file.bytes.toString("base64"),
    },
    as,
  );
  return r.file.id;
}

/** Remove an output's files for good (an unpublished output past its retention). */
export async function removeOutputFiles(outputId: string, as: As): Promise<void> {
  await files.removeOwnedFiles({ ownerId: outputId, purpose: OUTPUT_PURPOSE }, as);
}

/** A 5-minute link to an output, after Showcase's own checks; null when it can't be signed. */
export async function outputUrl(
  fileId: string,
  outputId: string,
  as?: As,
): Promise<{ url: string; expiresAt: string } | null> {
  try {
    return await files.ownedFileUrl({ fileId, ownerId: outputId, purpose: OUTPUT_PURPOSE }, as);
  } catch {
    return null;
  }
}

/** Hide outputs' files at once everywhere (and every copy made from them), deleted later. */
export async function hideOutputFiles(outputIds: readonly string[], reason: string, as: As) {
  if (outputIds.length === 0) return;
  await files.takeDownShowcaseOutputs({ outputIds: [...outputIds], reason }, as);
}

/**
 * Hold (or release) the objects of taken-down outputs and every copy made from them while a review
 * is open (requirement 6.6): files keeps them past `files.media.takedownDays` until released, and
 * a release starts the window again from the close (spec 055 CD-19).
 */
export async function holdOutputFiles(outputIds: readonly string[], held: boolean, as: As) {
  if (outputIds.length === 0) return;
  await files.holdShowcaseOutputs({ outputIds: [...outputIds], held }, as);
}

/**
 * Hide (or restore) published outputs from families for a staff photo notice (ACA-683 promotion
 * #8c, ACA-2964): files holds the community copies made from them (and any copy of those), so they
 * are signed for nobody, and releases them on restore. Never a take-down: nothing is deleted.
 */
export async function noticeHoldOutputFiles(outputIds: readonly string[], held: boolean, as: As) {
  if (outputIds.length === 0) return;
  await files.noticeHoldShowcaseOutputs({ outputIds: [...outputIds], held }, as);
}

/** The flag gating the staff photo notice hide (off everywhere until verified; per academy). */
const NOTICE_HIDE_FLAG = "staffPhoto.hideUnacknowledgedPublished";

/**
 * The flag for THIS academy (ACA-683 #8d d4b, CTO 1 Dec: per academy, a pilot academy first; OFF
 * at the global or the academy level is off, config's `academyCapabilityFlag`); `null` when the
 * flag store did not answer (the sweep then changes nothing: a hide is never placed or dropped on
 * an answer it didn't get).
 */
export async function noticeHideOn(tenantId: string): Promise<boolean | null> {
  try {
    const f = await config.academyCapabilityFlag({ key: NOTICE_HIDE_FLAG, tenantId });
    return f.source === "store" ? f.on : null;
  } catch (e) {
    warn("showcase: the staff photo notice flag could not be read", { error: errName(e) });
    return null;
  }
}

/** The community copy of an output, uploaded as the caller, remembering its source. */
export async function copyForCommunity(fileId: string, outputId: string): Promise<string> {
  const r = await files.copyShowcaseOutput({ fileId, outputId });
  return r.file.id;
}

/** Make the community post (spec 055's tag, consent, audience and moderation gates run there). */
export async function postToCommunity(input: {
  idempotencyKey: string;
  scopePath: string;
  body: string;
  fileIds: string[];
  athleteIds: string[];
  noAthletesConfirmed: boolean;
}): Promise<{ postId: string; state: string }> {
  const p = await community.createPost({
    idempotencyKey: input.idempotencyKey,
    kind: "post",
    scopePath: input.scopePath,
    body: input.body,
    fileIds: input.fileIds,
    taggedAthleteIds: input.athleteIds,
    noAthletesConfirmed: input.noAthletesConfirmed,
  });
  return { postId: p.id, state: p.state };
}

/** Take the community post made from an output down (spec 055's removal path). */
export async function removeCommunityPost(postId: string, removedBy: string | null, as: As) {
  await community.removeShowcasePost({ postId, removedBy }, as);
}

/** Which of these community posts still stand (published, not held, removed or reported). */
export async function standingPosts(
  postIds: readonly string[],
  as: As,
): Promise<Set<string> | null> {
  if (postIds.length === 0) return new Set();
  try {
    const ids = await inChunks(postIds, async (chunk) => {
      const r = await community.showcasePostsStanding({ postIds: chunk }, as);
      return r.postIds;
    });
    return new Set(ids);
  } catch (e) {
    warn("showcase: the community post check failed", { error: errName(e) });
    return null;
  }
}

/**
 * Which of these community posts are under review now (an open report, a child-safety hold or an
 * escalation no decision has closed), removed or not. A failed call answers `null`: no hold is
 * changed and no row is deleted on that answer.
 */
export async function postsUnderReview(
  postIds: readonly string[],
  as: As,
): Promise<Set<string> | null> {
  if (postIds.length === 0) return new Set();
  try {
    const ids = await inChunks(postIds, async (chunk) => {
      const r = await community.showcasePostsUnderReview({ postIds: chunk }, as);
      return r.postIds;
    });
    return new Set(ids);
  } catch (e) {
    warn("showcase: the community review check failed", { error: errName(e) });
    return null;
  }
}

// --- notifications: fixed sentences, ids only -------------------------------------------------

export type ShowcaseNoticeKind =
  | "showcase_render_ready"
  | "showcase_render_failed"
  | "showcase_taken_down";

const COPY: Record<ShowcaseNoticeKind, { title: string; body: string }> = {
  showcase_render_ready: { title: "Your render is ready", body: "Open Showcase to see it." },
  showcase_render_failed: { title: "A render failed", body: "Open Showcase to try again." },
  showcase_taken_down: {
    title: "A Showcase piece was taken down",
    body: "A Showcase piece was taken down because a consent changed.",
  },
};

/** Tell these people in a fixed sentence (no name, caption or picture). Never throws. */
export async function notify(
  kind: ShowcaseNoticeKind,
  recipientUserIds: readonly string[],
  pieceId: string,
  dedupe: string,
  as: As,
): Promise<boolean> {
  const to = [...new Set(recipientUserIds)];
  if (to.length === 0) return true;
  const { title, body } = COPY[kind];
  try {
    await notifications.emitIntents(
      {
        intents: to.map((userId) => ({
          category: "staff",
          kind,
          dedupeKey: `staff.${kind}:${dedupe}:${userId}`,
          recipientUserId: userId,
          athleteId: null,
          title,
          body,
          createdAt: new Date().toISOString(),
          data: { pieceId },
        })),
      },
      as,
    );
    return true;
  } catch (e) {
    warn("showcase: notification hand-off failed", { kind, error: errName(e) });
    return false;
  }
}

/** The academy's owners and admins (the holders of `showcase.publish`). */
export async function publishers(as: As): Promise<string[]> {
  try {
    const r = await iam.permissionHolders({ permission: "showcase.publish" }, as);
    return r.holders.map((h) => h.userId);
  } catch (e) {
    warn("showcase: the publishers could not be read", { error: errName(e) });
    return [];
  }
}

const errName = (e: unknown): string => (e instanceof Error ? e.name : "unknown");
