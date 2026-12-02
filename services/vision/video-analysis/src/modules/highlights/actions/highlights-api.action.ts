import { fromPublicId } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { tenantCaller } from "#lib/authz";
import { guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { requireVideoOn } from "../../match_analysis/services/access.service";
import { idempotencyStore } from "../../../infra/cache";
import {
  approveReel,
  coachQueue,
  cutReels,
  fixtureHighlights,
  playReel,
  rejectReel,
  requireHighlightsOn,
  reviewReel,
} from "../services/highlights.service";
import { coachedMatchFor } from "../services/highlights-access.service";
import type {
  FixtureHighlightsWire,
  HighlightCutWire,
  HighlightPlayWire,
  HighlightReelWire,
  HighlightReviewWire,
} from "../../video_analysis/functions/highlight-wire.function";

/*
 * Player highlight reel endpoints (video.highlights; needs video.analysis too). Off: every one is
 * not_found and nothing is cut. Coach endpoints answer only the coach of the match's fixture team
 * (competition's answer, as the caller); families read their own child's approved reel.
 * Tenant and scope come from the session.
 */

type Caller = ReturnType<typeof tenantCaller>;

async function caller(): Promise<Caller> {
  const a = tenantCaller();
  await requireVideoOn(a);
  await requireHighlightsOn(a);
  return a;
}

const once = <T>(a: Caller, op: string, key: string, fn: () => Promise<T>) =>
  idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key }, fn);

/** Cut (or cut again, for players without a live reel) the reels of an approved match. */
export const cutMatchHighlights = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/video/matches/:id/highlights",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<HighlightCutWire> =>
    guard(async () => {
      const a = await caller();
      const { m, fixture } = await coachedMatchFor(a, req.id);
      return once(a, "cutMatchHighlights", req.idempotencyKey, () => cutReels(a, m.id, fixture));
    }),
);

/** Reels waiting for the caller's approval (pending reels of the teams they coach). */
export const highlightQueue = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/video/highlights/queue" },
  async (): Promise<{ reels: HighlightReelWire[] }> =>
    guard(async () => {
      const a = await caller();
      return { reels: await coachQueue(a) };
    }),
);

/** The coach's review of one reel; a fresh single-use approval token while it waits. */
export const highlightReview = api(
  { expose: true, auth: true, method: "GET", path: "/video/highlights/:id", sensitive: true },
  async ({ id }: { id: string }): Promise<HighlightReviewWire> =>
    guard(async () => {
      const a = await caller();
      return reviewReel(a, id);
    }),
);

/** Share the reel with the player's family (the token from this coach's review, once). */
export const approveHighlight = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/video/highlights/:id/approve",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    approvalToken: string;
  }): Promise<HighlightReelWire> =>
    guard(async () => {
      const a = await caller();
      return once(a, "approveHighlight", req.idempotencyKey, () =>
        approveReel(a, req.id, req.approvalToken),
      );
    }),
);

/** Not for the family: the reel's files are deleted. */
export const rejectHighlight = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/video/highlights/:id/reject",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<HighlightReelWire> =>
    guard(async () => {
      const a = await caller();
      return once(a, "rejectHighlight", req.idempotencyKey, () => rejectReel(a, req.id));
    }),
);

/** A five-minute signed link to watch the reel (the coach, or the player's own family). */
export const playHighlight = api(
  { expose: true, auth: true, sensitive: true, method: "POST", path: "/video/highlights/:id/play" },
  async ({ id }: { id: string }): Promise<HighlightPlayWire> =>
    guard(async () => {
      const a = await caller();
      return playReel(a, id);
    }),
);

/** The approved reels of a fixture for the caller's persona (Match Day and the family app). */
export const fixtureHighlightReels = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/video/fixtures/:fixtureId/highlights",
  },
  async ({ fixtureId }: { fixtureId: string }): Promise<FixtureHighlightsWire> =>
    guard(async () => {
      const a = await caller();
      fromPublicId("fixture", fixtureId);
      return fixtureHighlights(a, fixtureId);
    }),
);
