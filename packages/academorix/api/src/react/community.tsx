import type { Id } from "@academorix/domain";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import type { AcademorixClient } from "../client";
import type { CommunityEvent } from "../http/community-stream";
import type { Realtime } from "../http/realtime";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";
import { useRealtime } from "./collaboration";
import { withoutGone } from "./gone";
import { optimisticUpdate } from "./optimistic";

/*
 * Academy community (spec 055) hooks. Reads sit under "community"; a write refreshes them, the
 * notification inbox and the audit log. Screens never decide who may see, post, comment or
 * moderate: every `can*` flag is the server's answer. Media URLs are signed for five minutes, so
 * lists go stale after four and refetch on focus. Live comments, reactions, live sessions and the
 * feed follow `/community/stream` (a frame says "refetch", with ids only); while that socket is
 * down, or there is no realtime connection (fixture builds), they poll instead: a live session's
 * comments every 3 seconds while it is live (decisions.md CD-15).
 */

const MEDIA_STALE_MS = 4 * 60_000;
const LIVE_POLL_MS = 3_000;
const LIVE_SESSION_POLL_MS = 15_000;
const LIVE_LIST_POLL_MS = 30_000;

/**
 * Open the community stream and return how to leave it. With `enabled` false (the academy's
 * `community` module is off, or the caller has nothing to follow) nothing is opened: the server
 * refuses the stream while the module is off, and a refused socket is retried forever.
 */
export function followCommunityStream(
  realtime: Pick<Realtime, "community"> | null,
  enabled: boolean,
  handlers: { event: (e: CommunityEvent) => void; live: (open: boolean) => void },
): () => void {
  if (!realtime || !enabled) return () => undefined;
  try {
    return realtime.community().subscribe(handlers);
  } catch {
    // no stream on this build: the hooks poll
    return () => undefined;
  }
}

/**
 * Follow the community stream while mounted and `enabled`: `onEvent` per frame, and once more
 * (with null) on every (re)connect, since frames sent while the socket was down were missed.
 * Returns whether the socket is open; callers poll while it isn't. `enabled` is the module's
 * answer (`moduleOn("community")` in the apps): pass false and no socket is opened.
 */
export function useCommunityStream(
  onEvent: (e: CommunityEvent | null) => void,
  enabled: boolean,
): boolean {
  const realtime = useRealtime();
  const [live, setLive] = useState(false);
  const handler = useRef(onEvent);
  useEffect(() => {
    handler.current = onEvent;
  });
  useEffect(() => {
    const off = followCommunityStream(realtime, enabled, {
      event: (e) => handler.current(e),
      live: (open) => {
        setLive(open);
        if (open) handler.current(null);
      },
    });
    return () => {
      off();
      setLive(false);
    };
  }, [realtime, enabled]);
  return live;
}

export const communityKeys = {
  home: () => ["community", "home"] as const,
  readiness: () => ["community", "readiness"] as const,
  feed: (filter: "all" | "following" = "all", scopePath = "") =>
    ["community", "feed", filter, scopePath] as const,
  feedRoot: () => ["community", "feed"] as const,
  /** Every cached list or item under one root (`feed`, `post`, `stories`, …). */
  root: (r: string) => ["community", r] as const,
  post: (id: string) => ["community", "post", id] as const,
  stories: () => ["community", "stories"] as const,
  spaces: () => ["community", "spaces"] as const,
  space: (scopePath: string) => ["community", "space", scopePath] as const,
  album: (scopePath: string) => ["community", "album", scopePath] as const,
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
  external: () => ["community", "external"] as const,
  externalCheck: (postId: string) => ["community", "external", "post", postId] as const,
  externalPublications: () => ["community", "external", "publications"] as const,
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

function useCommunityWrite<K extends keyof AcademorixClient>(
  method: K,
  optimistic?: ReturnType<typeof optimisticUpdate<WithoutKey<Arg<K>>>>,
) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    ...optimistic,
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

/** What the academy still needs before members can post (works while the module is off). */
export const useCommunityReadiness = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: communityKeys.readiness(),
    queryFn: () => api.communityReadiness(),
    enabled,
  });
};

/** The feed, newest first, a page at a time (`fetchNextPage`). */
export const useCommunityFeed = (
  opts: { filter?: "all" | "following"; scopePath?: string; enabled?: boolean } = {},
) => {
  const api = useApi();
  const { filter = "all", scopePath, enabled = true } = opts;
  const qc = useQueryClient();
  // A post or story published, edited, held or removed somewhere the caller can see.
  useCommunityStream((e) => {
    if (!e || e.kind === "post") void qc.invalidateQueries({ queryKey: communityKeys.feedRoot() });
  }, enabled);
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

export const useCommunityPost = (id: Id<"communityPost"> | null | undefined, enabled = true) => {
  const api = useApi();
  const qc = useQueryClient();
  const on = enabled && !!id;
  useCommunityStream((e) => {
    if (id && (!e || (e.targetType === "post" && e.targetId === id)))
      void qc.invalidateQueries({ queryKey: communityKeys.post(id) });
  }, on);
  // Removed, or hidden from this member by their own report: the earlier copy goes too.
  return withoutGone(
    useQuery({
      queryKey: communityKeys.post(id ?? ""),
      queryFn: () => api.communityPost(id!),
      enabled: on,
      staleTime: MEDIA_STALE_MS,
    }),
  );
};

/** The spaces the caller may open (ACA-881): scope nodes inside their reach, in tree order. */
export const useCommunitySpaces = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: communityKeys.spaces(),
    queryFn: () => api.communitySpaces(),
    enabled,
  });
};

/** One space's header (name, nodes above and below, follow / post / moderate answers). */
export const useCommunitySpace = (scopePath: string | null | undefined, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: communityKeys.space(scopePath ?? ""),
    queryFn: () => api.communitySpace({ scopePath: scopePath ?? "" }),
    enabled: enabled && !!scopePath,
  });
};

/**
 * A space's photo album (ACA-700), newest first, a page at a time. Signed links last five minutes,
 * so it goes stale after four; a post published, held or removed refetches it.
 */
export const useCommunityAlbum = (scopePath: string | null | undefined, enabled = true) => {
  const api = useApi();
  const qc = useQueryClient();
  const on = enabled && !!scopePath;
  useCommunityStream((e) => {
    if (scopePath && (!e || e.kind === "post"))
      void qc.invalidateQueries({ queryKey: communityKeys.album(scopePath) });
  }, on);
  return useInfiniteQuery({
    queryKey: communityKeys.album(scopePath ?? ""),
    queryFn: ({ pageParam }) =>
      api.communityAlbum({
        scopePath: scopePath ?? "",
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: MEDIA_STALE_MS,
    enabled: on,
  });
};

/** The story rail: groups with unseen stories first. */
export const useCommunityStories = (enabled = true) => {
  const api = useApi();
  const qc = useQueryClient();
  useCommunityStream((e) => {
    if (!e || e.kind === "post") void qc.invalidateQueries({ queryKey: communityKeys.stories() });
  }, enabled);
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

/**
 * Comments with replies. A `comment` or `reaction` frame for this item refetches them; with
 * `live: true` they poll every 3 seconds while the stream is down (a live session's chat must
 * not stall), and never while it is up.
 */
export const useCommunityComments = (
  target: { targetType: "post" | "live"; targetId: string } | null | undefined,
  opts: { live?: boolean; enabled?: boolean } = {},
) => {
  const api = useApi();
  const qc = useQueryClient();
  const key = communityKeys.comments(target?.targetType ?? "", target?.targetId ?? "");
  const on = (opts.enabled ?? true) && !!target;
  const streaming = useCommunityStream((e) => {
    if (
      target &&
      (!e ||
        (e.kind !== "post" && e.targetType === target.targetType && e.targetId === target.targetId))
    )
      void qc.invalidateQueries({ queryKey: key });
  }, on);
  return useQuery({
    queryKey: key,
    queryFn: () => api.communityComments(target!),
    enabled: on,
    placeholderData: keepPreviousData,
    refetchInterval: opts.live && !streaming ? LIVE_POLL_MS : false,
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

/**
 * Held items and items with open reports, on the nodes the caller moderates. Report notes are
 * special category (safeguarding): nothing is kept after the screen closes (review L3).
 */
export const useModerationQueue = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: communityKeys.moderation(),
    queryFn: () => api.moderationQueue(),
    staleTime: MEDIA_STALE_MS,
    gcTime: 0,
    refetchInterval: 60_000,
    enabled,
  });
};

// --- sharing to the academy's public social channels (decisions.md CD-22) ----------------------------

/** Is sharing to social channels on, is Buffer connected, and which channels does it reach? */
export const useCommunityExternalStatus = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: communityKeys.external(),
    queryFn: () => api.communityExternalStatus(),
    // A missing permission or a closed community is an answer, not something to retry.
    retry: false,
    enabled,
  });
};

/** Whether one post can go out, every reason it can't, and where it already went. */
export const useCommunityExternalCheck = (postId: Id<"communityPost"> | null) => {
  const api = useApi();
  return useQuery({
    queryKey: communityKeys.externalCheck(postId ?? ""),
    queryFn: () => api.communityExternalCheck(postId!),
    // Consent can change at any moment: always ask again when the dialog opens.
    staleTime: 0,
    gcTime: 0,
    enabled: postId !== null,
  });
};

/** What was shared to social channels, newest first. */
export const useCommunityExternalPublications = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: communityKeys.externalPublications(),
    queryFn: () => api.communityExternalPublications(),
    retry: false,
    enabled,
  });
};

/** Send one published post's text to the chosen channels (the server checks every rule again). */
export const usePublishPostExternal = () => useCommunityWrite("publishPostExternal");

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
  const qc = useQueryClient();
  const streaming = useCommunityStream((e) => {
    if (!e || e.kind === "live" || (e.kind === "reaction" && e.targetType === "live"))
      void qc.invalidateQueries({ queryKey: communityKeys.live() });
  }, enabled);
  return useQuery({
    queryKey: communityKeys.live(),
    queryFn: () => api.liveSessions(),
    refetchInterval: streaming ? false : LIVE_LIST_POLL_MS,
    enabled,
  });
};

/** One session with this member's playback token; refreshed while it is live. */
export const useLiveSession = (id: Id<"communityLive"> | null | undefined, enabled = true) => {
  const api = useApi();
  const qc = useQueryClient();
  const on = enabled && !!id;
  // The session changing (started, ended, removed) or its reactions moving refetches it.
  const streaming = useCommunityStream((e) => {
    if (id && (!e || (e.targetType === "live" && e.targetId === id && e.kind !== "comment")))
      void qc.invalidateQueries({ queryKey: communityKeys.liveSession(id) });
  }, on);
  // Removed, or hidden from this member by their own report: the earlier copy (and its playback
  // URL, which would keep the video running) goes too.
  return withoutGone(
    useQuery({
      queryKey: communityKeys.liveSession(id ?? ""),
      queryFn: () => api.liveSession(id!),
      enabled: on,
      // The playback token is refreshed while live even with a stream: it expires.
      refetchInterval: (q) =>
        q.state.data?.state === "live" ? (streaming ? 10 * 60_000 : LIVE_SESSION_POLL_MS) : false,
    }),
  );
};

// --- writes -----------------------------------------------------------------------------------------

export const useCreatePost = () => useCommunityWrite("createPost");
export const useUpdatePost = () => useCommunityWrite("updatePost");
export const useDeletePost = () => useCommunityWrite("deletePost");
/** Pin a post on its space (or unpin it): moderators of the space, at most three pins there. */
export const useSetPostPin = () => useCommunityWrite("setPostPin");
export const useRequestClipUpload = () => useCommunityWrite("requestClipUpload");
export const useAddComment = () => useCommunityWrite("addComment");
export const useDeleteComment = () => useCommunityWrite("deleteComment");
/*
 * A reaction answers at once: the summary on the post, comment or live session is patched in every
 * cached list (feed, post, stories, comments, live) before the server replies; an error puts the
 * snapshot back, and the usual invalidation then settles on the server's numbers.
 */
interface ReactionSummaryLike {
  emoji: string;
  count: number;
  mine: boolean;
}

/** Move my reaction to `emoji` (or remove it with `null`) in one summary list. */
export function withMyReaction<T extends ReactionSummaryLike>(
  list: readonly T[],
  emoji: string | null,
): T[] {
  const out: T[] = [];
  for (const r of list) {
    if (r.mine) {
      if (r.count > 1) out.push({ ...r, count: r.count - 1, mine: false });
    } else out.push(r);
  }
  if (emoji) {
    const i = out.findIndex((r) => r.emoji === emoji);
    if (i >= 0) out[i] = { ...out[i]!, count: out[i]!.count + 1, mine: true };
    else out.push({ emoji, count: 1, mine: true } as T);
  }
  return out;
}

/** Rebuild `data` with `patch` applied to every object carrying `id` and `reactions`; same ref when untouched. */
function patchReactions(data: unknown, id: string, emoji: string | null): unknown {
  if (Array.isArray(data)) {
    let changed = false;
    const next = data.map((d) => {
      const n = patchReactions(d, id, emoji);
      if (n !== d) changed = true;
      return n;
    });
    return changed ? next : data;
  }
  if (data && typeof data === "object") {
    const o = data as Record<string, unknown>;
    let changed = false;
    const next: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o)) {
      const n = patchReactions(v, id, emoji);
      if (n !== v) changed = true;
      next[k] = n;
    }
    if (o.id === id && Array.isArray(o.reactions)) {
      next.reactions = withMyReaction(o.reactions as ReactionSummaryLike[], emoji);
      changed = true;
    }
    return changed ? next : data;
  }
  return data;
}

export const useSetReaction = () => {
  const qc = useQueryClient();
  return useCommunityWrite(
    "setReaction",
    optimisticUpdate(
      qc,
      [
        ["community", "feed"],
        ["community", "post"],
        ["community", "stories"],
        ["community", "comments"],
        ["community", "live"],
      ],
      (input: WithoutKey<Arg<"setReaction">>) => {
        const roots = ["feed", "post", "stories", "comments", "live"];
        for (const r of roots)
          qc.setQueriesData({ queryKey: communityKeys.root(r) }, (old: unknown) =>
            old === undefined ? old : patchReactions(old, input.targetId, input.emoji ?? null),
          );
      },
    ),
  );
};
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
