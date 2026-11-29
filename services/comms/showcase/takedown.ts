import { newPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import {
  isShowcaseFormat,
  isShowcaseVideoFormat,
  showcaseAthleteRefusals,
  type ShowcaseTakedownReason,
} from "@academorix/domain";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import { athleteUpdated } from "../../academy/people/events";
import { consentChanged } from "../../care/safety/events";
import { recordSystemAudit } from "./audit-publish";
import { ACTOR, systemAuth } from "./authz";
import {
  HandoffRow,
  OutputRow,
  OutputSourceRow,
  PieceSourceRow,
  RenderJobRow,
  type OutputEntity,
} from "./entities";
import { pid } from "./ids";
import {
  hideOutputFiles,
  listedItems,
  notify,
  publishers,
  removeCommunityPost,
  standingPosts,
} from "./media";
import { getOrm } from "./orm";
import { readRoster } from "./roster";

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
 * get); reads keep failing closed meanwhile. A failed hand-off is retried every 15 minutes.
 */

export interface SweepResult {
  outputs: number;
  jobs: number;
  pictures: number;
}

const HANDOFF_RETRY_MS = 15 * 60_000;

function reasonFor(
  o: OutputEntity,
  files: readonly string[],
  athletes: readonly string[],
  listed: ReadonlySet<string>,
  roster: Awaited<ReturnType<typeof readRoster>>,
  standing: ReadonlySet<string> | null,
): ShowcaseTakedownReason | null {
  if (files.some((f) => !listed.has(f))) return "source_taken_down";
  if (roster.ok) {
    const video = isShowcaseFormat(o.format) && isShowcaseVideoFormat(o.format);
    const destination = o.destination === "website" ? "website" : "community";
    for (const a of athletes) {
      const f = roster.facts.get(a);
      if (!f || f.status !== "active") return "athlete_archived";
      if (showcaseAthleteRefusals(f, { video, destination }).length > 0) return "consent_withdrawn";
    }
  }
  if (o.state === "published" && o.communityPostId && standing && !standing.has(o.communityPostId))
    return "post_removed";
  return null;
}

export async function sweepTenant(tenantId: string): Promise<SweepResult> {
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
    const r = reasonFor(
      o,
      mine.filter((c) => c.kind === "file").map((c) => c.refId),
      mine.filter((c) => c.kind === "athlete").map((c) => c.refId),
      listed,
      roster,
      standing,
    );
    if (r) down.set(o.id, r);
  }
  const jobsDown = state.jobs.filter((j) => {
    if (!j.spec.sources.every((s) => listed.has(s.fileId))) return true;
    if (!roster.ok) return false;
    const video = isShowcaseFormat(j.format) && isShowcaseVideoFormat(j.format);
    return j.spec.athleteIds.some(
      (a) =>
        showcaseAthleteRefusals(roster.facts.get(a), { video, destination: "community" }).length >
        0,
    );
  });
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

/** Run the hand-offs due for one academy. A failure waits 15 minutes and is tried again. */
export async function runHandoffs(tenantId: string): Promise<{ done: number; waiting: number }> {
  const orm = await getOrm();
  const as = { authData: systemAuth(tenantId) };
  const t = { tenantID: tenantId };
  const due = await withTenant(orm, t, (em) =>
    em.find(HandoffRow, { doneAt: null, nextAt: { $lte: new Date() } }, { limit: 200 }),
  );
  let done = 0;
  let waiting = 0;
  for (const h of due) {
    const output = await withTenant(orm, t, (em) => em.findOne(OutputRow, { id: h.outputId }));
    let ok = true;
    try {
      if (h.kind === "files_hide")
        await hideOutputFiles([h.outputId], output?.takedownReason ?? "source_taken_down", as);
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
      if (!row) return;
      const now = new Date();
      if (ok) {
        row.doneAt = now;
        if (row.kind === "community_remove") {
          const o = await em.findOne(OutputRow, { id: row.outputId });
          if (o) o.communityPostId = null;
        }
      } else {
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
