import { VIDEO_REVIEW_STATES, VIDEO_SET_PIECE_TYPES, VIDEO_TAG_COLOURS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import type {
  VideoReviewStateWire,
  VideoSetPieceWire,
  VideoTagColourWire,
} from "../modules/video_analysis/functions/wire.function";

/*
 * The wire's match-data unions are written out in wire.ts (Encore's parser can't resolve an indexed
 * access type from the domain's lists). This keeps them equal to the lists, both ways: a value of
 * each list must be assignable to its union (checked by the compiler) and the lists below are the
 * unions' full contents (checked here).
 */

const reviewStates = [
  "confirmed",
  "needs_review",
  "detected",
] as const satisfies readonly VideoReviewStateWire[];
const setPieces = [
  "corner",
  "free_kick",
  "throw_in",
  "penalty",
  "goal_kick",
  "kick_off",
] as const satisfies readonly VideoSetPieceWire[];
const colours = [
  "default",
  "accent",
  "success",
  "warning",
  "danger",
] as const satisfies readonly VideoTagColourWire[];

describe("the wire's match-data unions", () => {
  it("are the domain's closed lists", () => {
    expect([...VIDEO_REVIEW_STATES].sort()).toEqual([...reviewStates].sort());
    expect([...VIDEO_SET_PIECE_TYPES].sort()).toEqual([...setPieces].sort());
    expect([...VIDEO_TAG_COLOURS].sort()).toEqual([...colours].sort());
  });
});
