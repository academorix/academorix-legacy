import { newPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { ShowcaseTakedownReason } from "@academorix/domain";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import { athleteUpdated } from "../../../../../../academorix/people/src/infra/topics";
import { consentChanged } from "../../../../../../care/safety/src/infra/topics";
import { recordSystemAudit } from "../functions/audit-publish";
import { ACTOR, systemAuth } from "../functions/authz";
import {
  HandoffRow,
  OutputRow,
  OutputSourceRow,
  PieceSourceRow,
  RenderJobRow,
  type OutputEntity,
} from "../../../database/entities/entities";
import { pid } from "../functions/ids";
import {
  hideOutputFiles,
  holdOutputFiles,
  libraryListing,
  listedItems,
  noticeHideOn,
  noticeHoldOutputFiles,
  notify,
  postsUnderReview,
  publishers,
  removeCommunityPost,
  standingPosts,
} from "../services/media";
import { getOrm } from "../../../database/orm";
import { readRoster } from "../services/roster";
import {
  jobTakenDown,
  noticeHideChange,
  noticeHideWanted,
  reviewHoldChange,
  takedownReason,
} from "../functions/rules";

/*
 * Take-down reaches every rendered output (spec 059 requirement 6), within 5 minutes:
 *
 *   - a picture the media library no longer lists (taken down by staff or by a family's consent
 *     withdrawal: `hidden_at`, or its owner's consent check failing) → `source_taken_down`;
 *   - an athlete shown whose consent for that output is gone (photo for all, video for a video
 *     format, marketing for the website), or who is archived or erased → `consent_withdrawn` /
 *     `athlete_archived`;
 *   - the community post an output was published as removed, held or reported → `post_removed`.
 *
 * Each output carrying it is taken down at once (signed for nobody, its file hidden in files with
 * every copy made from it, its community post removed through the community's own path), every
 * queued or rendering job using it is taken down, and a draft's picture is marked taken down.
 * Final: nothing is re-rendered automatically. Owners and admins are told in a fixed sentence.
 *
 * Driven by `safety.consent-changed` and `people.athlete-updated` at once, and by a sweep every 5
 * minutes for everything else (a library take-down, a lost event). A sweep that can't read the
 * library acts on nothing that run (a take-down is final, so it never acts on an answer it didn't
 * get); reads keep failing closed meanwhile. Every list is asked in chunks under the other
 * service's cap, and an athlete a capped roster leaves out is unknown, not archived: nothing past
 * a cap is ever read as gone. A failed hand-off is retried every 15 minutes.
 *
 * Review hold (requirement 6.6, spec 055 CD-19): a taken-down output whose community post is under
 * an open report, a child-safety hold or an escalation to the safeguarding lead is kept, hidden —
 * its row here (retention skips it) and its objects in files with every copy made from them
 * (`files_hold`) — until the review closes; the release (`files_release`) starts the 30-day window
 * again from the close. A safeguarding case reaches an output through that post: an output never
 * published has no route by which a case or a review can point at it.
 */

export interface SweepResult {
  outputs: number;
  jobs: number;
  pictures: number;
}

const HANDOFF_RETRY_MS = 15 * 60_000;

export async function sweepTenant(tenantId: string): Promise<SweepResult> {
  const out = await takeDownTenant(tenantId);
  await reviewHolds(tenantId);
  await noticeHides(tenantId);
  return out;
}

async function takeDownTenant(tenantId: string): Promise<SweepResult> {
  const orm = await getOrm();
  const as = { authData: systemAuth(tenantId) };
  const t = { tenantID: tenantId };
  const state = await withTenant(orm, t, async (em) => {
    const outputs = await em.find(OutputRow, { state: { $ne: "taken_down" } });
    const carried = outputs.length
      ? await em.find(OutputSourceRow, { outputId: { $in: outputs.map((o) => o.id) } })
      : [];
    const jobs = await em.find(RenderJobRow, { state: { $in: ["queued", "rendering"] } });
    const pictures = await em.find(PieceSourceRow, { takenDownAt: null });
    return { outputs, carried, jobs, pictures };
  });
  const out: SweepResult = { outputs: 0, jobs: 0, pictures: 0 };
  if (state.outputs.length === 0 && state.jobs.length === 0 && state.pictures.length === 0)
    return out;
  const fileIds = [
    ...state.carried.filter((c) => c.kind === "file").map((c) => c.refId),
    ...state.jobs.flatMap((j) => j.spec.sources.map((s) => s.fileId)),
    ...state.pictures.map((p) => p.fileId),
  ];
  const listedMap = await listedItems(fileIds, as);
  if (!listedMap) return out;
  const listed = new Set(listedMap.keys());
  const roster = await readRoster(as);
  const postIds = state.outputs
    .filter((o) => o.state === "published" && o.communityPostId)
    .map((o) => o.communityPostId ?? "");
  const standing = await standingPosts(postIds, as);

  const down = new Map<string, ShowcaseTakedownReason>();
  for (const o of state.outputs) {
    const mine = state.carried.filter((c) => c.outputId === o.id);
    const r = takedownReason(o, mine, listed, roster, standing);
    if (r) down.set(o.id, r);
  }
  const jobsDown = state.jobs.filter((j) =>
    jobTakenDown(
      {
        format: j.format,
        fileIds: j.spec.sources.map((s) => s.fileId),
        athleteIds: j.spec.athleteIds,
      },
      listed,
      roster,
    ),
  );
  const picturesDown = state.pictures.filter((p) => !listed.has(p.fileId));
  if (down.size === 0 && jobsDown.length === 0 && picturesDown.length === 0) return out;

  const now = new Date();
  const changed = await withTenant(orm, t, async (em) => {
    const rows = down.size
      ? await em.find(OutputRow, {
          id: { $in: [...down.keys()].map((id) => pid("showcaseOutput", id)) },
        })
      : [];
    const taken: OutputEntity[] = [];
    for (const o of rows) {
      if (o.state === "taken_down") continue;
      o.state = "taken_down";
      o.takedownReason = down.get(o.id) ?? "source_taken_down";
      o.takenDownAt = now;
      o.updatedAt = now;
      o.version += 1;
      taken.push(o);
      // The hand-offs this take-down owes, kept until each lands.
      em.create(HandoffRow, {
        id: newPublicId("showcaseHandoff"),
        tenantId: pid("tenant", tenantId),
        outputId: o.id,
        kind: "files_hide",
        attempts: 0,
        nextAt: now,
        doneAt: null,
        createdAt: now,
      });
      if (o.communityPostId)
        em.create(HandoffRow, {
          id: newPublicId("showcaseHandoff"),
          tenantId: pid("tenant", tenantId),
          outputId: o.id,
          kind: "community_remove",
          attempts: 0,
          nextAt: now,
          doneAt: null,
          createdAt: now,
        });
    }
    let jobs = 0;
    for (const j of jobsDown) {
      const row = await em.findOne(RenderJobRow, { id: j.id });
      if (!row || (row.state !== "queued" && row.state !== "rendering")) continue;
      row.state = "taken_down";
      row.finishedAt = now;
      row.updatedAt = now;
      row.version += 1;
      jobs += 1;
    }
    await em.flush();
    if (picturesDown.length)
      await em.nativeUpdate(
        PieceSourceRow,
        { id: { $in: picturesDown.map((p) => p.id) }, takenDownAt: null },
        { takenDownAt: now },
      );
    return { taken, jobs };
  });
  out.outputs = changed.taken.length;
  out.jobs = changed.jobs;
  out.pictures = picturesDown.length;
  if (changed.taken.length > 0) {
    await runHandoffs(tenantId);
    for (const o of changed.taken)
      await recordSystemAudit(tenantId, ACTOR, {
        action: "showcase_output.taken_down",
        scopePath: "",
        target: { type: "showcase_output", id: o.id, label: o.format },
        changes: [
          { field: "reason", after: o.takedownReason ?? "", class: "internal" },
          { field: "wasPublished", after: o.communityPostId !== null, class: "internal" },
        ],
        dedupeKey: `showcase_output.taken_down:${o.id}`,
      });
    const recipients = await publishers(as);
    const pieces = new Set(changed.taken.map((o) => o.pieceId ?? ""));
    for (const pieceId of pieces)
      await notify("showcase_taken_down", recipients, pieceId, `${pieceId}:${now.getTime()}`, as);
  }
  return out;
}

/**
 * Hold or release taken-down outputs whose community post's review opened or closed
 * (requirement 6.6). Community not answering changes nothing this run (no hold is dropped on an
 * answer it didn't get); the next sweep asks again. Returns how many outputs changed.
 */
export async function reviewHolds(tenantId: string): Promise<number> {
  const orm = await getOrm();
  const as = { authData: systemAuth(tenantId) };
  const t = { tenantID: tenantId };
  const outputs = await withTenant(orm, t, (em) =>
    em.find(OutputRow, { state: "taken_down", communityPostId: { $ne: null } }),
  );
  if (outputs.length === 0) return 0;
  const review = await postsUnderReview(
    outputs.map((o) => o.communityPostId ?? ""),
    as,
  );
  if (!review) return 0;
  const changes = new Map<string, "hold" | "release">();
  for (const o of outputs) {
    const c = reviewHoldChange(!!o.reviewHeldAt, review.has(o.communityPostId ?? ""));
    if (c) changes.set(o.id, c);
  }
  if (changes.size === 0) return 0;
  const now = new Date();
  const changed = await withTenant(orm, t, async (em) => {
    const rows = await em.find(OutputRow, {
      id: { $in: [...changes.keys()].map((id) => pid("showcaseOutput", id)) },
      state: "taken_down",
    });
    let n = 0;
    for (const o of rows) {
      const c = changes.get(o.id);
      if (!c || reviewHoldChange(!!o.reviewHeldAt, c === "hold") !== c) continue;
      const kind = c === "hold" ? "files_hold" : "files_release";
      const opposite = c === "hold" ? "files_release" : "files_hold";
      // A hand-off of the other kind still waiting is superseded by this one.
      const stale = await em.find(HandoffRow, { outputId: o.id, kind: opposite, doneAt: null });
      for (const h of stale) h.doneAt = now;
      if (c === "hold") o.reviewHeldAt = now;
      else {
        o.reviewHeldAt = null;
        o.reviewClosedAt = now;
      }
      o.updatedAt = now;
      o.version += 1;
      const open = await em.findOne(HandoffRow, { outputId: o.id, kind, doneAt: null });
      if (!open)
        em.create(HandoffRow, {
          id: newPublicId("showcaseHandoff"),
          tenantId: pid("tenant", tenantId),
          outputId: o.id,
          kind,
          attempts: 0,
          nextAt: now,
          doneAt: null,
          createdAt: now,
        });
      n += 1;
    }
    await em.flush();
    return n;
  });
  if (changed > 0) await runHandoffs(tenantId);
  return changed;
}

/**
 * Staff photo notice (ACA-683 promotion #8c, ACA-2964; flag `staffPhoto.hideUnacknowledgedPublished`,
 * off everywhere, read for this academy: #8d d4b): hide every published output that
 * carries a staff photo whose staff member has not acknowledged the notice line (or a copy held
 * for one) from families, and restore it by itself once nothing it carries waits (or the flag is
 * off). Hide = files holds its community copies (signed for nobody); never a take-down, nothing is
 * deleted, the post stays. Files first: a hold that didn't land changes nothing here, so the next
 * sweep tries again. No answer (flag or library), no change. Audited with output ids only.
 * Returns how many outputs changed.
 */
export async function noticeHides(tenantId: string, flag?: boolean | null): Promise<number> {
  const orm = await getOrm();
  const as = { authData: systemAuth(tenantId) };
  const t = { tenantID: tenantId };
  const { outputs, carried } = await withTenant(orm, t, async (em) => {
    const os = await em.find(OutputRow, { state: "published" });
    const cs = os.length
      ? await em.find(OutputSourceRow, { outputId: { $in: os.map((o) => o.id) }, kind: "file" })
      : [];
    return { outputs: os, carried: cs };
  });
  if (outputs.length === 0) return 0;
  const flagOn = flag === undefined ? await noticeHideOn(tenantId) : flag;
  let pending: ReadonlySet<string> | null = new Set();
  if (flagOn) {
    const l = await libraryListing(
      carried.map((c) => c.refId),
      as,
    );
    pending = l.listed ? l.noticePending : null;
  }
  const hide: string[] = [];
  const restore: string[] = [];
  for (const o of outputs) {
    const mine = carried.filter((c) => c.outputId === o.id).map((c) => c.refId);
    const c = noticeHideChange(!!o.noticeHiddenAt, noticeHideWanted(o, mine, pending, flagOn));
    if (c === "hide") hide.push(o.id);
    else if (c === "restore") restore.push(o.id);
  }
  if (hide.length === 0 && restore.length === 0) return 0;
  const landed: { id: string; change: "hide" | "restore" }[] = [];
  for (const [ids, change] of [
    [hide, "hide"],
    [restore, "restore"],
  ] as const) {
    if (ids.length === 0) continue;
    try {
      await noticeHoldOutputFiles(ids, change === "hide", as);
      for (const id of ids) landed.push({ id, change });
    } catch (e) {
      warn("showcase: a staff photo notice hold did not land; tried again next sweep", {
        change,
        error: e instanceof Error ? e.name : "unknown",
      });
    }
  }
  if (landed.length === 0) return 0;
  const now = new Date();
  const changed = await withTenant(orm, t, async (em) => {
    const by = new Map(landed.map((l) => [l.id, l.change]));
    const rows = await em.find(OutputRow, {
      id: { $in: [...by.keys()].map((id) => pid("showcaseOutput", id)) },
    });
    const done: OutputEntity[] = [];
    for (const o of rows) {
      const c = by.get(o.id);
      if (c === "hide" && !o.noticeHiddenAt) o.noticeHiddenAt = now;
      else if (c === "restore" && o.noticeHiddenAt) o.noticeHiddenAt = null;
      else continue;
      o.updatedAt = now;
      o.version += 1;
      done.push(o);
    }
    await em.flush();
    return done;
  });
  for (const o of changed) {
    const hidden = o.noticeHiddenAt !== null && o.noticeHiddenAt !== undefined;
    const action = hidden ? "showcase_output.notice_hidden" : "showcase_output.notice_restored";
    await recordSystemAudit(tenantId, ACTOR, {
      action,
      scopePath: "",
      target: { type: "showcase_output", id: o.id, label: o.format },
      changes: [
        { field: "noticeHidden", after: hidden, class: "internal" },
        { field: "communityPost", after: o.communityPostId ?? "", class: "internal" },
      ],
      dedupeKey: `${action}:${o.id}:${now.getTime()}`,
    });
  }
  return changed.length;
}

/**
 * Run the hand-offs due for one academy, oldest first (a hold lands after the hide it follows).
 * A failure waits 15 minutes and is tried again.
 */
export async function runHandoffs(tenantId: string): Promise<{ done: number; waiting: number }> {
  const orm = await getOrm();
  const as = { authData: systemAuth(tenantId) };
  const t = { tenantID: tenantId };
  const due = await withTenant(orm, t, (em) =>
    em.find(
      HandoffRow,
      { doneAt: null, nextAt: { $lte: new Date() } },
      { limit: 200, orderBy: { createdAt: "asc" } },
    ),
  );
  let done = 0;
  let waiting = 0;
  for (const h of due) {
    const output = await withTenant(orm, t, (em) => em.findOne(OutputRow, { id: h.outputId }));
    let ok = true;
    try {
      if (h.kind === "files_hide")
        await hideOutputFiles([h.outputId], output?.takedownReason ?? "source_taken_down", as);
      else if (h.kind === "files_hold" || h.kind === "files_release")
        await holdOutputFiles([h.outputId], h.kind === "files_hold", as);
      else if (output?.communityPostId)
        await removeCommunityPost(output.communityPostId, output.publishedBy ?? null, as);
    } catch (e) {
      ok = false;
      warn("showcase: a take-down hand-off failed; tried again in 15 minutes", {
        kind: h.kind,
        error: e instanceof Error ? e.name : "unknown",
      });
    }
    await withTenant(orm, t, async (em) => {
      const row = await em.findOne(HandoffRow, { id: h.id });
      if (!row || row.doneAt) return;
      const now = new Date();
      // The post id stays on the output after its removal: the review hold asks about it.
      if (ok) row.doneAt = now;
      else {
        row.attempts += 1;
        row.nextAt = new Date(now.getTime() + HANDOFF_RETRY_MS);
      }
      await em.flush();
    });
    if (ok) done += 1;
    else waiting += 1;
  }
  return { done, waiting };
}

/** Every academy holding Showcase records (tenant ids only). */
export async function showcaseTenants(): Promise<string[]> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ showcase_tenants: string }[]>(`SELECT showcase_tenants()`),
  );
  return rows.map((r) => toPublicId("tenant", r.showcase_tenants));
}

/** The sweep over every academy (cron, every 5 minutes). */
export async function sweepAll(): Promise<{ tenants: number; outputs: number }> {
  let tenants = 0;
  let outputs = 0;
  for (const tenantId of await showcaseTenants()) {
    try {
      const r = await sweepTenant(tenantId);
      tenants += 1;
      outputs += r.outputs;
    } catch (e) {
      warn("showcase: a take-down sweep failed for an academy", {
        tenant: tenantId,
        error: e instanceof Error ? e.name : "unknown",
      });
    }
  }
  return { tenants, outputs };
}

/** The hand-offs over every academy (cron, every 15 minutes). */
export async function handoffsAll(): Promise<{ done: number; waiting: number }> {
  const out = { done: 0, waiting: 0 };
  for (const tenantId of await showcaseTenants()) {
    const r = await runHandoffs(tenantId);
    out.done += r.done;
    out.waiting += r.waiting;
  }
  return out;
}

// --- at once, on a consent change ------------------------------------------------------------------

const MEDIA_KINDS = new Set(["photo", "video", "marketing"]);

export const _consentChanged = new Subscription(consentChanged, "showcase-consent-changed", {
  handler: async (m) => {
    if (m.version !== 1 || m.granted || !MEDIA_KINDS.has(m.kind)) return;
    await sweepTenant(m.tenantId);
  },
});

export const _athleteUpdated = new Subscription(athleteUpdated, "showcase-athlete-updated", {
  handler: async (m) => {
    if (m.version !== 1 || (m.photoConsent && m.status === "active")) return;
    await sweepTenant(m.tenantId);
  },
});
