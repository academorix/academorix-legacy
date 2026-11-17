import type { CommunityPostView } from "@academorix/api";
import { useCommunityFeed, useDeletePost } from "@academorix/api/react";
import { Button, Skeleton } from "@heroui/react";
import { useMemo, useState } from "react";

import { ContextMenu, EmptyState, ErrorState, errorSentence, notify } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { ConfirmDialog } from "../crud";
import { ViewSegment } from "../layout";
import { useCommunity, useCommunityOn, type ModerateTarget, type ReportTarget } from "./kit";
import { ModerationSheet } from "./moderation";
import { ExternalShareSheet } from "./external";
import { PostCard, usePostActions } from "./post-card";
import { ReportSheet } from "./report";
import { StoryStrip } from "./stories";

/*
 * The feed: a centred single column, newest first, a page at a time. Every action on a post is the
 * same in the `•••` menu and on right-click, and each shows only when the server's flag allows it.
 */

function FeedSkeleton() {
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
            <Skeleton className="size-10 rounded-md" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3 w-1/3 rounded-sm" />
              <Skeleton className="h-3 w-1/4 rounded-sm" />
            </div>
          </div>
          <Skeleton className="h-3 w-full rounded-sm" />
          <Skeleton className="h-3 w-4/5 rounded-sm" />
          <Skeleton className="h-40 w-full rounded-md" />
        </div>
      ))}
    </div>
  );
}

export function FeedTab() {
  const t = useT();
  const { home, guard, compose } = useCommunity();
  const [filter, setFilter] = useState<"all" | "following">("all");
  const q = useCommunityFeed({ filter, enabled: useCommunityOn() });
  const del = useDeletePost();
  const actionsOf = usePostActions();
  const [deleting, setDeleting] = useState<CommunityPostView | null>(null);
  const [reporting, setReporting] = useState<ReportTarget | null>(null);
  const [moderating, setModerating] = useState<ModerateTarget | null>(null);
  const [sharingOut, setSharingOut] = useState<CommunityPostView | null>(null);
  const posts = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data]);

  const run = (post: CommunityPostView, id: string) => {
    if (id === "share") guard(() => compose({ type: "share", post }));
    else if (id === "external") setSharingOut(post);
    else if (id === "edit") compose({ type: "edit", post });
    else if (id === "delete") setDeleting(post);
    else if (id === "report")
      setReporting({
        targetType: "post",
        targetId: post.id,
        analyticsTarget: post.kind === "story" ? "story" : "post",
      });
    else if (id === "moderate")
      setModerating({ targetType: "post", targetId: post.id, item: null });
  };

  return (
    <div className="mx-auto w-full max-w-[640px] space-y-4">
      <StoryStrip />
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
      <ContextMenu
        getMenu={(target) => {
          const id = target.closest("[data-post-id]")?.getAttribute("data-post-id");
          const post = posts.find((p) => p.id === id);
          if (!post) return null;
          return {
            label: t("console.community.menu.title"),
            actions: actionsOf(post),
            onAction: (action) => run(post, action),
          };
        }}
      >
        <ol aria-label={t("console.community.tab.feed")} className="space-y-4">
          {posts.map((p) => (
            <li key={p.id}>
              <PostCard actions={actionsOf(p)} post={p} onAction={(id) => run(p, id)} />
            </li>
          ))}
        </ol>
      </ContextMenu>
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
      <ConfirmDialog
        isOpen={deleting !== null}
        spec={{
          title: t("console.community.delete.title"),
          body: t("console.community.delete.body"),
          confirmLabel: t("console.community.menu.delete"),
        }}
        onConfirm={() =>
          del
            .mutateAsync({ postId: deleting!.id })
            .then(() => notify.success(t("console.community.delete.done")))
            .catch((e: unknown) => notify.danger(errorSentence(e)))
        }
        onOpenChange={(o) => !o && setDeleting(null)}
      />
      <ReportSheet target={reporting} onClose={() => setReporting(null)} />
      <ModerationSheet target={moderating} onClose={() => setModerating(null)} />
      <ExternalShareSheet post={sharingOut} onClose={() => setSharingOut(null)} />
    </div>
  );
}
