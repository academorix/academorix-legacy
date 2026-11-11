import type { Id } from "@academorix/domain";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

/*
 * Academy community (spec 055) hooks. Reads sit under "community"; a write refreshes them, the
 * notification inbox and the audit log. Screens never decide who may see, post, comment or
 * moderate: every `can*` flag is the server's answer. Media URLs are signed for five minutes, so
 * lists go stale after four and refetch on focus. A live session's comments poll every 3 seconds
 * while it is live (a realtime stream is a follow-up, decisions.md CD-15).
 */

const MEDIA_STALE_MS = 4 * 60_000;
const LIVE_POLL_MS = 3_000;

export const communityKeys = {
  home: () => ["community", "home"] as const,
  feed: (filter: "all" | "following" = "all", scopePath = "") =>
    ["community", "feed", filter, scopePath] as const,
  post: (id: string) => ["community", "post", id] as const,
  stories: () => ["community", "stories"] as const,
  taggable: (scopePath: string) => ["community", "taggable", scopePath] as const,
  comments: (targetType: string, targetId: string) =>
    ["community", "comments", targetType, targetId] as const,
  follows: () => ["community", "follows"] as const,
  blocks: () => ["community", "blocks"] as const,
  moderation: () => ["community", "moderation"] as const,
  oversight: (state = "") => ["community", "oversight", state] as const,
  oversightPost: (id: string) => ["community", "oversight", "post", id] as const,
  live: () => ["community", "live"] as const,
  liveSession: (id: string) => ["community", "live", id] as const,
};

type Arg<K extends keyof AcademorixClient> = AcademorixClient[K] extends (
  a: infer A,
  ...r: never[]
) => unknown
  ? A
  : never;
type Result<K extends keyof AcademorixClient> = Awaited<
  ReturnType<Extract<AcademorixClient[K], (...a: never[]) => unknown>>
>;
type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };

function useCommunityWrite<K extends keyof AcademorixClient>(method: K) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WithoutKey<Arg<K>>) => {
      const full = {
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      } as Arg<K>;
      return (api[method] as (a: Arg<K>) => Promise<Result<K>>)(full);
    },
    onSettled: () =>
      Promise.all(
        ["community", "notifications", "audit"].map((r) => qc.invalidateQueries({ queryKey: [r] })),
      ),
  });
}

// --- reads ------------------------------------------------------------------------------------------

/** What the caller may do, the rules state and the moderation contact. */
export const useCommunityHome = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: communityKeys.home(),
    queryFn: () => api.communityHome(),
    enabled,
  });
};

/** The feed, newest first, a page at a time (`fetchNextPage`). */
export const useCommunityFeed = (
  opts: { filter?: "all" | "following"; scopePath?: string; enabled?: boolean } = {},
) => {
  const api = useApi();
  const { filter = "all", scopePath, enabled = true } = opts;
  return useInfiniteQuery({
    queryKey: communityKeys.feed(filter, scopePath ?? ""),
    queryFn: ({ pageParam }) =>
      api.communityFeed({
        filter,
        ...(scopePath ? { scopePath } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: MEDIA_STALE_MS,
    enabled,
  });
};

export const useCommunityPost = (id: Id<"communityPost"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: communityKeys.post(id ?? ""),
    queryFn: () => api.communityPost(id!),
    enabled: !!id,
    staleTime: MEDIA_STALE_MS,
  });
};

/** The story rail: groups with unseen stories first. */
export const useCommunityStories = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: communityKeys.stories(),
    queryFn: () => api.communityStories(),
    staleTime: MEDIA_STALE_MS,
    enabled,
  });
};

/** The athletes the caller may tag for one audience, each with their photo-consent state. */
export const useCommunityTaggable = (scopePath: string | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: communityKeys.taggable(scopePath ?? ""),
    queryFn: () => api.communityTaggable({ scopePath: scopePath! }),
    enabled: !!scopePath,
  });
};

/** Comments with replies; `live: true` polls while a live session is on. */
export const useCommunityComments = (
  target: { targetType: "post" | "live"; targetId: string } | null | undefined,
  opts: { live?: boolean } = {},
) => {
  const api = useApi();
  return useQuery({
    queryKey: communityKeys.comments(target?.targetType ?? "", target?.targetId ?? ""),
    queryFn: () => api.communityComments(target!),
    enabled: !!target,
    placeholderData: keepPreviousData,
    refetchInterval: opts.live ? LIVE_POLL_MS : false,
  });
};

export const useCommunityFollows = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: communityKeys.follows(),
    queryFn: () => api.communityFollows(),
    enabled,
  });
};

export const useCommunityBlocks = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: communityKeys.blocks(),
    queryFn: () => api.communityBlocks(),
    enabled,
  });
};

/** Held items and items with open reports, on the nodes the caller moderates. */
export const useModerationQueue = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: communityKeys.moderation(),
    queryFn: () => api.moderationQueue(),
    staleTime: MEDIA_STALE_MS,
    refetchInterval: 60_000,
    enabled,
  });
};

/** DSL only; each read is logged, so nothing is kept after the screen closes. */
export const useCommunityOversight = (
  opts: { state?: "published" | "held" | "removed"; enabled?: boolean } = {},
) => {
  const api = useApi();
  const { state, enabled = true } = opts;
  return useInfiniteQuery({
    queryKey: communityKeys.oversight(state ?? ""),
    queryFn: ({ pageParam }) =>
      api.communityOversight({
        ...(state ? { state } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    gcTime: 0,
    enabled,
  });
};

export const useCommunityOversightPost = (id: Id<"communityPost"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: communityKeys.oversightPost(id ?? ""),
    queryFn: () => api.communityOversightPost(id!),
    enabled: !!id,
    gcTime: 0,
  });
};

export const useLiveSessions = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: communityKeys.live(),
    queryFn: () => api.liveSessions(),
    refetchInterval: 30_000,
    enabled,
  });
};

/** One session with this member's playback token; refreshed while it is live. */
export const useLiveSession = (id: Id<"communityLive"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: communityKeys.liveSession(id ?? ""),
    queryFn: () => api.liveSession(id!),
    enabled: !!id,
    refetchInterval: (q) => (q.state.data?.state === "live" ? 15_000 : false),
  });
};

// --- writes -----------------------------------------------------------------------------------------

export const useCreatePost = () => useCommunityWrite("createPost");
export const useUpdatePost = () => useCommunityWrite("updatePost");
export const useDeletePost = () => useCommunityWrite("deletePost");
export const useRequestClipUpload = () => useCommunityWrite("requestClipUpload");
export const useAddComment = () => useCommunityWrite("addComment");
export const useDeleteComment = () => useCommunityWrite("deleteComment");
export const useSetReaction = () => useCommunityWrite("setReaction");
export const useSetFollow = () => useCommunityWrite("setFollow");
export const useSetBlock = () => useCommunityWrite("setBlock");
export const useAcceptCommunityRules = () => useCommunityWrite("acceptCommunityRules");
export const useReportContent = () => useCommunityWrite("reportContent");
export const useDecideModeration = () => useCommunityWrite("decideModeration");
export const useStartLiveSession = () => useCommunityWrite("startLiveSession");
export const useEndLiveSession = () => useCommunityWrite("endLiveSession");

/** Mark a story seen (no idempotency key: the server ignores a repeat). */
export const useViewStory = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { postId: Id<"communityPost"> }) => api.viewStory(input),
    onSettled: () => qc.invalidateQueries({ queryKey: communityKeys.stories() }),
  });
};

/** How many athletes of an audience have no photo consent, before going live. */
export const useLivePreflight = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input: { scopePath: string }) => api.livePreflight(input),
  });
};
