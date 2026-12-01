import type { AcademorixClient } from "../client";
import type Client from "../generated/encore-client";

/*
 * Type-level drift check for `MATCH_ROUTES` (routes-match.ts): the wire each endpoint returns must
 * serve the contract result.
 */

type Out<K extends keyof AcademorixClient> = Awaited<ReturnType<AcademorixClient[K]>>;
type Wire<S extends keyof Client, M extends keyof Client[S]> = Client[S][M] extends (
  ...a: never[]
) => Promise<infer R>
  ? R
  : never;
type Widen<T> = T extends string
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
            ? { [K in keyof T]: Widen<T[K]> }
            : T;
type Serves<W, C> = [W] extends [Widen<C>] ? true : false;
const fits = <T extends true>(v: T) => v;

export const MATCH_ROUTE_SERVES = {
  syncMatchEvents:
    fits<Serves<Wire<"competition", "syncMatchEvents">, Out<"syncMatchEvents">>>(true),
  matchEventLog: fits<Serves<Wire<"competition", "matchEventLog">, Out<"matchEventLog">>>(true),
  voidMatchEvent: fits<Serves<Wire<"competition", "voidMatchEvent">, Out<"voidMatchEvent">>>(true),
  confirmFullTime:
    fits<Serves<Wire<"competition", "confirmFullTime">, Out<"confirmFullTime">>>(true),
  matchLive: fits<Serves<Wire<"competition", "matchLive">, Out<"matchLive">>>(true),
  generateMatchReports:
    fits<Serves<Wire<"assistant", "generateMatchReports">, Out<"generateMatchReports">>>(true),
  matchReports: fits<Serves<Wire<"assistant", "matchReports">, Out<"matchReports">>>(true),
  approveMatchReport:
    fits<Serves<Wire<"assistant", "approveMatchReport">, Out<"approveMatchReport">>>(true),
  discardMatchReport:
    fits<Serves<Wire<"assistant", "discardMatchReport">, Out<"discardMatchReport">>>(true),
  createScoreboardLink:
    fits<Serves<Wire<"competition", "createScoreboardLink">, Out<"createScoreboardLink">>>(true),
  scoreboardLinks:
    fits<Serves<Wire<"competition", "scoreboardLinks">, Out<"scoreboardLinks">>>(true),
  revokeScoreboardLink:
    fits<Serves<Wire<"competition", "revokeScoreboardLink">, Out<"revokeScoreboardLink">>>(true),
  publicScoreboard:
    fits<
      Serves<Wire<"competition", "publicScoreboardLink">["scoreboard"], Out<"publicScoreboard">>
    >(true),
} as const;
