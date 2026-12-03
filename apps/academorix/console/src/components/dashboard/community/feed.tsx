import type { CommunityPostView } from "@academorix/api";
import { useCommunityFeed, useDeletePost, useSetPostPin } from "@academorix/api/react";
import { Button, Skeleton } from "@heroui/react";
import { useMemo, useState, type ReactNode } from "react";

import { ContextMenu, EmptyState, ErrorState, errorSentence, notify } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { ConfirmDialog } from "../crud";
import { ViewSegment } from "../layout";
import { BlockDialog } from "./blocked";
import { useCommunity, useCommunityOn, type ModerateTarget, type ReportTarget } from "./kit";
import { ModerationSheet } from "./moderation";
import { ExternalShareSheet } from "./external";
import { PinDialog } from "./pin";
import { PostCard, usePostActions } from "./post-card";
import { ReportSheet } from "./report";
import { repinUntil } from "./spaces-model";
import { SpacesNav } from "./spaces-nav";
import { StoryStrip } from "./stories";

/*
 * The feed: a centred single column, newest first, a page at a time, with the member's spaces
 * beside it (ACA-881). Every action on a post is the same in the `•••` menu and on right-click, and
 * each shows only when the server's flag allows it.
 */

export function FeedSkeleton() {
  const t = useT();
  return (
    <div
      aria-busy="true"
      aria-label={t("console.community.loading")}
      className="space-y-4"
      role="status"
    >
      {[0, 1, 2].map((n) => (
        <div key={n} className="space-y-3 rounded-surface border border-separator bg-surface p-4">
          <div className="flex items-center gap-3">
            <Skeleton className="size-10" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3 w-1/3" />
              <Skeleton className="h-3 w-1/4" />
            </div>
          </div>
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-4/5" />
          <Skeleton className="h-40 w-full" />
        </div>
      ))}
    </div>
  );
}

/**
 * Posts with every action wired: share, share outside, pin and unpin, edit, block the author,
 * report, moderate and delete. `pinned` (a space's page) shows first, under its own label.
 */
export function PostList({
  posts,
  pinned = [],
  label,
}: {
  posts: readonly CommunityPostView[];
  pinned?: readonly CommunityPostView[];
  /** The list's accessible name. */
  label: string;
}) {
  const t = useT();
  const { guard, compose } = useCommunity();
  const del = useDeletePost();
  const setPin = useSetPostPin();
  const actionsOf = usePostActions();
  const [deleting, setDeleting] = useState<CommunityPostView | null>(null);
  const [reporting, setReporting] = useState<ReportTarget | null>(null);
  const [moderating, setModerating] = useState<ModerateTarget | null>(null);
  const [sharingOut, setSharingOut] = useState<CommunityPostView | null>(null);
  const [pinning, setPinning] = useState<CommunityPostView | null>(null);
  const [blocking, setBlocking] = useState<CommunityPostView | null>(null);
  const all = useMemo(() => [...pinned, ...posts], [pinned, posts]);

  const unpin = (post: CommunityPostView) => {
    const until = repinUntil(post, new Date());
    return setPin
      .mutateAsync({ postId: post.id, on: false })
      .then(() =>
        notify.success(t("console.community.pin.unpinned"), {
          // Reversible: pin it again, with the end it had while that is still ahead.
          undo: {
            label: t("console.community.pin.undo"),
            onUndo: () =>
              void setPin
                .mutateAsync({
                  postId: post.id,
                  on: true,
                  ...(until ? { until } : {}),
                })
                .catch((e: unknown) => notify.danger(errorSentence(e))),
          },
        }),
      )
      .catch((e: unknown) => notify.danger(errorSentence(e)));
  };

  const run = (post: CommunityPostView, id: string) => {
    if (id === "share") guard(() => compose({ type: "share", post }));
    else if (id === "external") setSharingOut(post);
    else if (id === "pin") setPinning(post);
    else if (id === "unpin") void unpin(post);
    else if (id === "edit") compose({ type: "edit", post });
    else if (id === "block") setBlocking(post);
    else if (id === "delete") setDeleting(post);
    else if (id === "report")
      setReporting({
        targetType: "post",
        targetId: post.id,
        analyticsTarget: post.kind === "story" ? "story" : "post",
        // Its own photo or clip, or a share of a post that has one (a share of a text post has
        // none; the server says the same).
        hasPicture: post.media.length > 0 || (post.sharedPost?.media.length ?? 0) > 0,
      });
    else if (id === "moderate")
      setModerating({ targetType: "post", targetId: post.id, item: null });
  };

  const card = (p: CommunityPostView) => (
    <li key={p.id}>
      <PostCard actions={actionsOf(p)} post={p} onAction={(id) => run(p, id)} />
    </li>
  );

  return (
    <>
      <ContextMenu
        getMenu={(target) => {
          const id = target.closest("[data-post-id]")?.getAttribute("data-post-id");
          const post = all.find((p) => p.id === id);
          if (!post) return null;
          return {
            label: t("console.community.menu.title"),
            actions: actionsOf(post),
            onAction: (action) => run(post, action),
          };
        }}
      >
        <div className="space-y-4">
          {pinned.length ? (
            <ol aria-label={t("console.community.pin.listLabel")} className="space-y-4">
              {pinned.map(card)}
            </ol>
          ) : null}
          <ol aria-label={label} className="space-y-4">
            {posts.map(card)}
          </ol>
        </div>
      </ContextMenu>
      <ConfirmDialog
        isOpen={deleting !== null}
        spec={{
          title: t("console.community.delete.title"),
          body: t("console.community.delete.body"),
          confirmLabel: t("console.community.menu.delete"),
        }}
        onConfirm={() =>
          deleting
            ? del
                .mutateAsync({ postId: deleting.id })
                .then(() => notify.success(t("console.community.delete.done")))
                .catch((e: unknown) => notify.danger(errorSentence(e)))
            : undefined
        }
        onOpenChange={(o) => !o && setDeleting(null)}
      />
      <PinDialog post={pinning} onClose={() => setPinning(null)} />
      <BlockDialog post={blocking} onClose={() => setBlocking(null)} />
      <ReportSheet target={reporting} onClose={() => setReporting(null)} />
      <ModerationSheet target={moderating} onClose={() => setModerating(null)} />
      <ExternalShareSheet post={sharingOut} onClose={() => setSharingOut(null)} />
    </>
  );
}

/** The centred feed column with the member's spaces beside it from 1100 px (above it below that). */
export function FeedColumns({ aside, children }: { aside: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto w-full min-[1100px]:grid min-[1100px]:max-w-[908px] min-[1100px]:grid-cols-[220px_minmax(0,640px)] min-[1100px]:gap-12">
      <div className="hidden min-[1100px]:block">{aside}</div>
      <div className="mx-auto w-full max-w-[640px] space-y-4">{children}</div>
    </div>
  );
}

export function FeedTab() {
  const t = useT();
  const { home, compose } = useCommunity();
  const [filter, setFilter] = useState<"all" | "following">("all");
  const on = useCommunityOn();
  const q = useCommunityFeed({ filter, enabled: on });
  const posts = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data]);

  return (
    <FeedColumns aside={<SpacesNav variant="rail" />}>
      <StoryStrip />
      <div className="min-[1100px]:hidden">
        <SpacesNav variant="row" />
      </div>
      <ViewSegment
        ariaLabel={t("console.community.filter.label")}
        options={[
          { id: "all", label: t("console.community.filter.all") },
          { id: "following", label: t("console.community.filter.following") },
        ]}
        value={filter}
        onChange={setFilter}
      />
      {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
      {q.isPending ? <FeedSkeleton /> : null}
      {q.data && posts.length === 0 ? (
        <EmptyState
          action={
            home.postPaths.length > 0 && filter === "all" ? (
              <Button variant="primary" onPress={() => compose({ type: "create" })}>
                {t("console.community.compose.open")}
              </Button>
            ) : undefined
          }
          illustration="onboarding"
          title={
            filter === "following"
              ? t("console.community.empty.followingTitle")
              : t("console.community.empty.title")
          }
          why={
            filter === "following"
              ? t("console.community.empty.followingBody")
              : home.postPaths.length > 0
                ? t("console.community.empty.postBody")
                : t("console.community.empty.readBody")
          }
        />
      ) : null}
      <PostList label={t("console.community.tab.feed")} posts={posts} />
      {q.hasNextPage ? (
        <div className="flex justify-center">
          <Button
            isPending={q.isFetchingNextPage}
            variant="secondary"
            onPress={() => void q.fetchNextPage()}
          >
            {t("console.community.loadMore")}
          </Button>
        </div>
      ) : null}
    </FeedColumns>
  );
}
