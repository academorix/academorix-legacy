import type { AcademorixClient } from "../client";
import type Client from "../generated/encore-client";

/*
 * Type-level drift check for `COMMUNITY_ROUTES` (routes-community.ts): the wire each endpoint
 * returns must serve the contract result — every contract field present, with the same kind of
 * value (the wire widens ids and literal unions to strings). Regenerate the client first:
 * `pnpm --filter @academorix/backend gen:client`. Rows whose contract narrows a wire boolean to
 * the literal `true` (`deletePost`, `viewStory`, `reportContent`, `acceptCommunityRules`,
 * `deleteComment`) have no row: the wire says `boolean`, always true on success.
 */

type Out<K extends keyof AcademorixClient> = Awaited<ReturnType<AcademorixClient[K]>>;
type Wire<M extends keyof Client["community"]> = Client["community"][M] extends (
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

export const COMMUNITY_ROUTE_SERVES = {
  communityHome: fits<Serves<Wire<"communityHome">, Out<"communityHome">>>(true),
  communityReadiness: fits<Serves<Wire<"communityReadiness">, Out<"communityReadiness">>>(true),
  communityFeed: fits<Serves<Wire<"communityFeed">, Out<"communityFeed">>>(true),
  communityAlbum: fits<Serves<Wire<"communityAlbum">, Out<"communityAlbum">>>(true),
  communityPost: fits<Serves<Wire<"communityPost">, Out<"communityPost">>>(true),
  communitySpaces: fits<Serves<Wire<"communitySpaces">["spaces"], Out<"communitySpaces">>>(true),
  communitySpace: fits<Serves<Wire<"communitySpace">, Out<"communitySpace">>>(true),
  setPostPin: fits<Serves<Wire<"setPostPin">, Out<"setPostPin">>>(true),
  communityStories: fits<Serves<Wire<"communityStories">["groups"], Out<"communityStories">>>(true),
  communityTaggable:
    fits<Serves<Wire<"communityTaggable">["athletes"], Out<"communityTaggable">>>(true),
  createPost: fits<Serves<Wire<"createPost">, Out<"createPost">>>(true),
  updatePost: fits<Serves<Wire<"updatePost">, Out<"updatePost">>>(true),
  requestClipUpload: fits<Serves<Wire<"requestClipUpload">, Out<"requestClipUpload">>>(true),
  communityComments:
    fits<Serves<Wire<"communityComments">["comments"], Out<"communityComments">>>(true),
  addComment: fits<Serves<Wire<"addComment">, Out<"addComment">>>(true),
  setReaction: fits<Serves<Wire<"setReaction">, Out<"setReaction">>>(true),
  communityQuickReactions:
    fits<Serves<Wire<"communityQuickReactions">, Out<"communityQuickReactions">>>(true),
  updateCommunityQuickReactions:
    fits<Serves<Wire<"updateCommunityQuickReactions">, Out<"updateCommunityQuickReactions">>>(true),
  communityCrestReaction:
    fits<Serves<Wire<"communityCrestReaction">, Out<"communityCrestReaction">>>(true),
  communityFollows:
    fits<Serves<Wire<"communityFollows">["scopePaths"], Out<"communityFollows">>>(true),
  setFollow: fits<Serves<Wire<"setFollow">["scopePaths"], Out<"setFollow">>>(true),
  communityBlocks: fits<Serves<Wire<"communityBlocks">["blocked"], Out<"communityBlocks">>>(true),
  setBlock: fits<Serves<Wire<"setBlock">["blocked"], Out<"setBlock">>>(true),
  moderationQueue: fits<Serves<Wire<"moderationQueue">, Out<"moderationQueue">>>(true),
  decideModeration: fits<Serves<Wire<"decideModeration">, Out<"decideModeration">>>(true),
  communityOversight: fits<Serves<Wire<"communityOversight">, Out<"communityOversight">>>(true),
  communityOversightPost:
    fits<Serves<Wire<"communityOversightPost">, Out<"communityOversightPost">>>(true),
  liveSessions: fits<Serves<Wire<"liveSessions">, Out<"liveSessions">>>(true),
  liveSession: fits<Serves<Wire<"liveSession">, Out<"liveSession">>>(true),
  livePreflight: fits<Serves<Wire<"livePreflight">, Out<"livePreflight">>>(true),
  startLiveSession: fits<Serves<Wire<"startLiveSession">, Out<"startLiveSession">>>(true),
  endLiveSession: fits<Serves<Wire<"endLiveSession">, Out<"endLiveSession">>>(true),
  communityExternalStatus:
    fits<Serves<Wire<"communityExternalStatus">, Out<"communityExternalStatus">>>(true),
  communityExternalCheck:
    fits<Serves<Wire<"communityExternalCheck">, Out<"communityExternalCheck">>>(true),
  publishPostExternal: fits<Serves<Wire<"publishPostExternal">, Out<"publishPostExternal">>>(true),
  communityExternalPublications:
    fits<
      Serves<Wire<"communityExternalPublications">["items"], Out<"communityExternalPublications">>
    >(true),
};
