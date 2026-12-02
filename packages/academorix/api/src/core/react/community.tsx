import type { Id } from "@academorix/domain";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import {
  useCommunityCommentsFor,
  useCommunityPostFor,
  useCommunityStoriesFor,
  useInfiniteCommunityOversightFor,
  useLiveSessionFor,
  useLiveSessionsFor,
  useSetReactionMutation,
} from "../generated/hooks/community";
import { endpointKeys } from "../generated/query-keys";
import type { CommunityEvent } from "../http/community-stream";
import type { Realtime } from "../http/realtime";
import type { AcademorixClient } from "../client";
import { useApi } from "./api-context";
import { useRealtime } from "./collaboration";
import { withoutGone } from "./gone";
import { useIdempotentWrite } from "./idempotent-write";
import { optimisticUpdate } from "./optimistic";

/*
 * Academy community (spec 055) hooks. Reads sit under "community"; a write refreshes them, the
 * notification inbox and the audit log. Screens never decide who may see, post, comment or
 * moderate: every `can*` flag is the server's answer. Media URLs are signed for five minutes, so
 * lists go stale after four and refetch on focus. Live comments, reactions, live sessions and the
 * feed follow `/community/stream` (a frame says "refetch", with ids only); while that socket is
 * down, or there is no realtime connection (fixture builds), they poll instead: a live session's
 * comments every 3 seconds while it is live (decisions.md CD-15).
 *
 * Generated (ACA-183): the reads (home, readiness, stories, a post, comments, follows, blocks, the
 * moderation queue, the social sharing reads, the DSL oversight, the live sessions) and every write
 * that carries a key and no target scope come from `generated/hooks/community.ts` (`pnpm gen:hooks`;
 * resource "community" in services/endpoints.json, the "community" domain of hooks.config.json). The
 * reads keep the "community" root; a write refreshes it, the notification inbox and the audit log.
 * The moderation queue and the DSL oversight are `specialCategory`: never kept once unused. The hooks below
 * that follow the stream add it to the generated read (`refetchInterval` from the socket's state).
 *
 * Stays here, with its reason:
 *   - `useCommunityFeed`, `useCommunityTaggable`, `useCreatePost`, `useSetFollow`,
 *     `useStartLiveSession`, `useLivePreflight`, `useCommunitySpaces`, `useCommunitySpace`,
 *     `useCommunityAlbum` (ACA-881): they carry an audience (`scopePath`), a target scope
 *     that the tenant-and-scope rule refuses as a generated parameter until the owner says how a
 *     target scope may be sent.
 *   - `useViewStory`: the server takes no idempotency key (a repeat is ignored).
 *   - `useSetReaction`: the generated write with the optimistic patch of every cached list.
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
  feed: (filter: "all" | "following" = "all", scopePath = "") =>
    ["community", "feed", filter, scopePath] as const,
  feedRoot: () => ["community", "feed"] as const,
  /** Every cached list or item under one root (`feed`, `post`, `stories`, …). */
  root: (r: string) => ["community", r] as const,
  post: (id: string) => endpointKeys.community.communityPostFor(id),
  stories: () => endpointKeys.community.communityStoriesFor(),
  spaces: () => ["community", "spaces"] as const,
  space: (scopePath: string) => ["community", "space", scopePath] as const,
  album: (scopePath: string) => ["community", "album", scopePath] as const,
  taggable: (scopePath: string) => ["community", "taggable", scopePath] as const,
  comments: (targetType: string, targetId: string) =>
    endpointKeys.community.communityCommentsFor({ targetType, targetId }),
  /** The session list, and every one session (the list's key is not a prefix of theirs). */
  live: () => endpointKeys.community.liveSessionsFor(),
  liveSessionRoot: () => ["community", "live"] as const,
  /** The academy's three quick reactions (ACA-1839). */
  quickReactions: () => ["community", "quick-reactions"] as const,
  /** The academy's crest as a reaction (ACA-1840). */
  crestReaction: () => ["community", "crest-reaction"] as const,
};

/** What a hand-written community write refreshes: the community, the notification inbox, the audit log. */
const COMMUNITY_WRITE_ROOTS = ["community", "notifications", "audit"];

export {
  useCommunityBlocks,
  useCommunityExternalCheck,
  useCommunityExternalPublications,
  useCommunityExternalStatus,
  useCommunityFollows,
  useCommunityHome,
  useCommunityOversightPost,
  useCommunityReadiness,
  useAcceptCommunityRulesMutation as useAcceptCommunityRules,
  useAddCommentMutation as useAddComment,
  useDecideModerationMutation as useDecideModeration,
  useDeleteCommentMutation as useDeleteComment,
  useDeletePostMutation as useDeletePost,
  useEndLiveSessionMutation as useEndLiveSession,
  useModerationQueue,
  usePublishPostExternalMutation as usePublishPostExternal,
  useReportContentMutation as useReportContent,
  useRequestClipUploadMutation as useRequestClipUpload,
  useSetBlockMutation as useSetBlock,
  /** Pin a post on its space (or unpin it): moderators of the space, at most three pins there. */
  useSetPostPinMutation as useSetPostPin,
  useUpdatePostMutation as useUpdatePost,
} from "../generated/hooks/community";

// --- reads ------------------------------------------------------------------------------------------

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
  const qc = useQueryClient();
  const on = enabled && !!id;
  useCommunityStream((e) => {
    if (id && (!e || (e.targetType === "post" && e.targetId === id)))
      void qc.invalidateQueries({ queryKey: communityKeys.post(id) });
  }, on);
  // Removed, or hidden from this member by their own report: the earlier copy goes too.
  return withoutGone(useCommunityPostFor(id, on));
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
  const qc = useQueryClient();
  useCommunityStream((e) => {
    if (!e || e.kind === "post") void qc.invalidateQueries({ queryKey: communityKeys.stories() });
  }, enabled);
  return useCommunityStoriesFor(enabled);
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
  return useCommunityCommentsFor(target, on, {
    refetchInterval: opts.live && !streaming ? LIVE_POLL_MS : false,
  });
};

/** DSL only; each read is logged, so nothing is kept after the screen closes. */
export const useCommunityOversight = (
  opts: { state?: "published" | "held" | "removed"; enabled?: boolean } = {},
) => {
  const { state, enabled = true } = opts;
  return useInfiniteCommunityOversightFor(state ? { state } : undefined, enabled);
};

export const useLiveSessions = (enabled = true) => {
  const qc = useQueryClient();
  const streaming = useCommunityStream((e) => {
    if (!e || e.kind === "live" || (e.kind === "reaction" && e.targetType === "live")) {
      void qc.invalidateQueries({ queryKey: communityKeys.live() });
      void qc.invalidateQueries({ queryKey: communityKeys.liveSessionRoot() });
    }
  }, enabled);
  return useLiveSessionsFor(enabled, { refetchInterval: streaming ? false : LIVE_LIST_POLL_MS });
};

/** One session with this member's playback token; refreshed while it is live. */
export const useLiveSession = (id: Id<"communityLive"> | null | undefined, enabled = true) => {
  const qc = useQueryClient();
  const on = enabled && !!id;
  // The session changing (started, ended, removed) or its reactions moving refetches it.
  const streaming = useCommunityStream((e) => {
    if (id && (!e || (e.targetType === "live" && e.targetId === id && e.kind !== "comment")))
      void qc.invalidateQueries({
        queryKey: endpointKeys.community.liveSessionFor(id),
      });
  }, on);
  // Removed, or hidden from this member by their own report: the earlier copy (and its playback
  // URL, which would keep the video running) goes too.
  return withoutGone(
    useLiveSessionFor(id, on, {
      // The playback token is refreshed while live even with a stream: it expires.
      refetchInterval: (data) =>
        data?.state === "live" ? (streaming ? 10 * 60_000 : LIVE_SESSION_POLL_MS) : false,
    }),
  );
};

// --- writes -----------------------------------------------------------------------------------------

type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };

/**
 * The posts, follows and live sessions that name an audience (`scopePath`): see the note above. The
 * shared idempotent write adds the key and refreshes the community, the inbox and the audit log.
 */
export const useCreatePost = () =>
  useIdempotentWrite("createPost", { roots: COMMUNITY_WRITE_ROOTS });

export const useSetFollow = () => useIdempotentWrite("setFollow", { roots: COMMUNITY_WRITE_ROOTS });

export const useStartLiveSession = () =>
  useIdempotentWrite("startLiveSession", { roots: COMMUNITY_WRITE_ROOTS });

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
  return useSetReactionMutation(
    optimisticUpdate(
      qc,
      [
        ["community", "feed"],
        ["community", "post"],
        ["community", "stories"],
        ["community", "comments"],
        ["community", "live"],
      ],
      (input: WithoutKey<Parameters<AcademorixClient["setReaction"]>[0]>) => {
        const roots = ["feed", "post", "stories", "comments", "live"];
        for (const r of roots)
          qc.setQueriesData({ queryKey: communityKeys.root(r) }, (old: unknown) =>
            old === undefined ? old : patchReactions(old, input.targetId, input.emoji ?? null),
          );
      },
    ),
  );
};
/**
 * The academy's three quick reactions in the Community, the list to pick from and `canManage`
 * (ACA-1839). Pass `enabled = false` unless the `comms.quickReactions` flag is on: the server
 * refuses while it is off. Reaction bars read `communityHome.quickReactions`, which follows too.
 */
export const useCommunityQuickReactions = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: communityKeys.quickReactions(),
    queryFn: () => api.communityQuickReactions(),
    // Off, or a refusal: an answer, not something to retry.
    retry: false,
    enabled,
  });
};

/**
 * Staff with `settings.tenant.edit` set the three (ACA-1839). Carries an idempotency key; the
 * refresh covers the home, so every reaction bar follows.
 */
export const useUpdateCommunityQuickReactions = () =>
  useIdempotentWrite("updateCommunityQuickReactions", { roots: COMMUNITY_WRITE_ROOTS });
/**
 * The academy's crest as a reaction in the Community (ACA-1840): the token, whether the academy
 * has a crest and its signed image. Pass `enabled = false` unless the `comms.crestReaction` flag is
 * on: the server refuses while it is off. The image address works for five minutes, so the answer
 * is fresh for four and read again after that.
 */
export const useCommunityCrestReaction = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: communityKeys.crestReaction(),
    queryFn: () => api.communityCrestReaction(),
    // Off, or a refusal: an answer, not something to retry.
    retry: false,
    staleTime: 4 * 60_000,
    refetchInterval: 4 * 60_000,
    enabled,
  });
};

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
