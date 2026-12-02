import { api, type Header } from "encore.dev/api";

import { tenantCaller } from "../../../../../../platform/service-kit/authz";
import { guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { idempotencyStore } from "../../../infra/cache";
import {
  agreeToSeasonReel,
  remakeReelFor,
  requireSeasonReelOn,
  seasonReelState,
  withdrawReelFor,
} from "./season-reel";
import type { SeasonReelStateWire } from "./season-reel-wire";

/*
 * The season in review reel (L-C1, ACA-1452; `video.seasonReel`). Off: every endpoint is
 * not_found and nothing is made. Families only: the child's guardian, or an adult athlete for
 * themself (`season-reel.ts` rule 1); the athlete id names whose reel, and the server answers
 * whether the caller is related, never the client. Tenant and scope come from the session.
 */

type Caller = ReturnType<typeof tenantCaller>;

async function caller(): Promise<Caller> {
  const a = tenantCaller();
  await requireSeasonReelOn(a);
  return a;
}

const once = <T>(a: Caller, op: string, key: string, fn: () => Promise<T>) =>
  idempotent(idempotencyStore, { tenant: a.tenantID, actor: idempotencyActor(a), op, key }, fn);

/** The child's season reel: sessions so far, the agreement, and the reel once made. */
export const seasonReel = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/video/season-reel/:athleteId",
  },
  async ({ athleteId }: { athleteId: string }): Promise<SeasonReelStateWire> =>
    guard(async () => {
      const a = await caller();
      return seasonReelState(a, athleteId);
    }),
);

/** A guardian agrees, against the words they read (`textVersion`), and the reel is made. */
export const agreeSeasonReel = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/video/season-reel/:athleteId/agree",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    athleteId: string;
    textVersion: string;
  }): Promise<SeasonReelStateWire> =>
    guard(async () => {
      const a = await caller();
      return once(a, "agreeSeasonReel", req.idempotencyKey, () =>
        agreeToSeasonReel(a, req.athleteId, req.textVersion),
      );
    }),
);

/** Make the reel again ("Try again", or to bring it up to date); the agreement must stand. */
export const remakeSeasonReel = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/video/season-reel/:athleteId/make",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    athleteId: string;
  }): Promise<SeasonReelStateWire> =>
    guard(async () => {
      const a = await caller();
      return once(a, "remakeSeasonReel", req.idempotencyKey, () => remakeReelFor(a, req.athleteId));
    }),
);

/** Withdraw: every reel of the child is deleted at once and no new one is made. */
export const withdrawSeasonReel = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/video/season-reel/:athleteId/withdraw",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    athleteId: string;
  }): Promise<SeasonReelStateWire> =>
    guard(async () => {
      const a = await caller();
      return once(a, "withdrawSeasonReel", req.idempotencyKey, () =>
        withdrawReelFor(a, req.athleteId),
      );
    }),
);
