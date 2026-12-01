import type { FixtureResult } from "@academorix/domain";

import type { AcademorixClient } from "../client";
import type Client from "../generated/encore-client";
import type { competition } from "../generated/encore-client";

/*
 * Type-level drift check for `COMPETITION_ROUTES` (routes-competition.ts): the wire each endpoint
 * returns must serve the contract result. The two load reports are joined in the route (names
 * from tenancy / scheduling), so they are checked field by field in the contract scenarios.
 */

type Out<K extends keyof AcademorixClient> = Awaited<ReturnType<AcademorixClient[K]>>;
type Wire<S extends keyof Client, M extends keyof Client[S]> = Client[S][M] extends (
  ...a: never[]
) => Promise<infer R>
  ? R
  : never;
/** Records keyed by a closed union (categories, channels, personas…) travel as `Record<string, …>`. */
type Widen<T> = T extends FixtureResult
  ? competition.FixtureResultWire // the union travels as one object with optional parts (see services/academorix/coaching/competitions/src/modules/competition/functions/wire.function.ts)
  : T extends string
    ? string
    : T extends number
      ? number
      : T extends boolean
        ? boolean
        : T extends null | undefined
          ? T
          : T extends readonly (infer U)[]
            ? readonly Widen<U>[]
            : T extends object
              ? string extends keyof T
                ? Record<string, Widen<T[keyof T]>>
                : [keyof T] extends [string]
                  ? IsClosedRecord<T> extends true
                    ? Record<string, Widen<T[keyof T]>>
                    : { [K in keyof T]: Widen<T[K]> }
                  : { [K in keyof T]: Widen<T[K]> }
              : T;
/** A record whose keys are a union of many literals with one value type (e.g. per category). */
type IsClosedRecord<T> = [keyof T] extends [RecordKeys] ? true : false;
type RecordKeys = never;
type Serves<W, C> = [W] extends [Widen<C>] ? true : false;
const fits = <T extends true>(v: T) => v;

export const COMPETITION_ROUTE_SERVES = {
  competitions:
    fits<Serves<Wire<"competition", "competitions">["competitions"], Out<"competitions">>>(true),
  competition: fits<Serves<Wire<"competition", "competition">, Out<"competition">>>(true),
  createCompetition:
    fits<Serves<Wire<"competition", "createCompetition">, Out<"createCompetition">>>(true),
  fixtures: fits<Serves<Wire<"competition", "fixtures">["fixtures"], Out<"fixtures">>>(true),
  fixture: fits<Serves<Wire<"competition", "fixture">, Out<"fixture">>>(true),
  rescheduleFixture:
    fits<Serves<Wire<"competition", "rescheduleFixture">, Out<"rescheduleFixture">>>(true),
  cancelFixture: fits<Serves<Wire<"competition", "cancelFixture">, Out<"cancelFixture">>>(true),
  archiveCompetition:
    fits<Serves<Wire<"competition", "archiveCompetition">, Out<"archiveCompetition">>>(true),
  addCompetitionEntry:
    fits<Serves<Wire<"competition", "addCompetitionEntry">, Out<"addCompetitionEntry">>>(true),
  withdrawCompetitionEntry:
    fits<Serves<Wire<"competition", "withdrawCompetitionEntry">, Out<"withdrawCompetitionEntry">>>(
      true,
    ),
  enterFixtureResult:
    fits<Serves<Wire<"competition", "enterFixtureResult">, Out<"enterFixtureResult">>>(true),
  // Ladders (row 2.34).
  ladders: fits<Serves<Wire<"competition", "ladders">["ladders"], Out<"ladders">>>(true),
  ladder: fits<Serves<Wire<"competition", "ladder">, Out<"ladder">>>(true),
  createLadder: fits<Serves<Wire<"competition", "createLadder">, Out<"createLadder">>>(true),
  updateLadder: fits<Serves<Wire<"competition", "updateLadder">, Out<"updateLadder">>>(true),
  archiveLadder: fits<Serves<Wire<"competition", "archiveLadder">, Out<"archiveLadder">>>(true),
  addLadderPlayer:
    fits<Serves<Wire<"competition", "addLadderPlayer">, Out<"addLadderPlayer">>>(true),
  removeLadderPlayer:
    fits<Serves<Wire<"competition", "removeLadderPlayer">, Out<"removeLadderPlayer">>>(true),
  reorderLadder: fits<Serves<Wire<"competition", "reorderLadder">, Out<"reorderLadder">>>(true),
  challengeLadderPlayer:
    fits<Serves<Wire<"competition", "challengeLadderPlayer">, Out<"challengeLadderPlayer">>>(true),
  enterLadderResult:
    fits<Serves<Wire<"competition", "enterLadderResult">, Out<"enterLadderResult">>>(true),
  forfeitLadderChallenge:
    fits<Serves<Wire<"competition", "forfeitLadderChallenge">, Out<"forfeitLadderChallenge">>>(
      true,
    ),
  withdrawLadderChallenge:
    fits<Serves<Wire<"competition", "withdrawLadderChallenge">, Out<"withdrawLadderChallenge">>>(
      true,
    ),
};
