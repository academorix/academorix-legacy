import type { AcademorixClient } from "../client";
import type Client from "../generated/encore-client";

/*
 * Type-level drift check for `STORIES_ROUTES` (routes-stories.ts): the wire each endpoint returns
 * must serve the contract result.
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

export const STORIES_ROUTE_SERVES = {
  storyDrafts: fits<Serves<Wire<"assistant", "storyDrafts">, Out<"storyDrafts">>>(true),
  createStoryDraft:
    fits<Serves<Wire<"assistant", "createStoryDraft">, Out<"createStoryDraft">>>(true),
  editStoryDraft: fits<Serves<Wire<"assistant", "editStoryDraft">, Out<"editStoryDraft">>>(true),
  approveStoryDraft:
    fits<Serves<Wire<"assistant", "approveStoryDraft">, Out<"approveStoryDraft">>>(true),
  discardStoryDraft:
    fits<Serves<Wire<"assistant", "discardStoryDraft">, Out<"discardStoryDraft">>>(true),
} as const;
