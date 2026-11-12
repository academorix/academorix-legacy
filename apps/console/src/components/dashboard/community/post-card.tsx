import type { CommunityPostView } from "@academorix/api";
import {
  ArrowShapeTurnUpRight,
  ArrowUpFromSquare,
  Comment,
  Flag,
  Pencil,
  ShieldCheck,
  TrashBin,
} from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";

import type { ContextMenuAction } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { formatDateTime } from "../format";
import {
  ActionsMenu,
  AudienceLabel,
  Author,
  HoldChip,
  StateChip,
  useCommunity,
  useHoldText,
} from "./kit";
import { MediaGrid, SharedEmbed } from "./media";
import { ReactionBar } from "./reactions";

/*
 * Post actions, each only when the server's flag allows: the `•••` menu and the right-click menu
 * are built from this one list. There is no "message the author" and no public link.
 */
export function usePostActions() {
  const t = useT();
  const { home } = useCommunity();
  return (post: CommunityPostView): ContextMenuAction[] => [
    ...(post.canShare
      ? [
          {
            id: "share",
            label: t("console.community.menu.share"),
            icon: <ArrowShapeTurnUpRight aria-hidden className="rtl:-scale-x-100" />,
          },
        ]
      : []),
    // To the academy's own public channels (CD-22): only when the server says this member may.
    // Whether this post can go out, and why not, is the server's answer in the sheet.
    ...(home.externalPublishing && post.kind === "post" && post.state === "published"
      ? [
          {
            id: "external",
            label: t("console.community.menu.external"),
            icon: <ArrowUpFromSquare aria-hidden />,
          },
        ]
      : []),
    ...(post.canEdit
      ? [{ id: "edit", label: t("console.community.menu.edit"), icon: <Pencil aria-hidden /> }]
      : []),
    ...(post.canReport
      ? [{ id: "report", label: t("console.community.menu.report"), icon: <Flag aria-hidden /> }]
      : []),
    ...(post.canModerate
      ? [
          {
            id: "moderate",
            label: t("console.community.menu.moderate"),
            icon: <ShieldCheck aria-hidden />,
          },
        ]
      : []),
    ...(post.canDelete
      ? [
          {
            id: "delete",
            label: t("console.community.menu.delete"),
            icon: <TrashBin aria-hidden />,
            tone: "danger" as const,
          },
        ]
      : []),
  ];
}

export function PostCard({
  post,
  actions,
  onAction,
  showState,
  readOnly,
}: {
  post: CommunityPostView;
  actions?: readonly ContextMenuAction[];
  onAction?: (id: string) => void;
  /** Content only: no menu, reactions or comments (a moderator's or the DSL's reading view). */
  readOnly?: boolean;
  /** Show the state chip for every item (the oversight view); the feed shows it only when held. */
  showState?: boolean;
}) {
  const t = useT();
  const { comments } = useCommunity();
  const holdText = useHoldText();
  const names = post.taggedAthletes.map((a) => a.name);
  const held = post.state === "held";
  return (
    <article
      aria-label={t("console.community.post.by", { name: post.author.name })}
      className="space-y-3 rounded-lg border border-separator bg-surface p-4"
      data-post-id={post.id}
    >
      <header className="flex items-start gap-2">
        <Author author={post.author} className="flex min-w-0 flex-1 items-center gap-2" />
        <div className="flex shrink-0 items-center gap-1">
          {held ? <HoldChip /> : null}
          {!held && showState ? <StateChip state={post.state} /> : null}
          {readOnly ? null : (
            <ActionsMenu
              actions={actions ?? []}
              label={t("console.community.menu.open")}
              onAction={(id) => onAction?.(id)}
            />
          )}
        </div>
      </header>
      <p className="type-small text-muted">
        <AudienceLabel label={post.audience.label} path={post.audience.scopePath} /> ·{" "}
        {formatDateTime(post.createdAt)}
        {post.editedAt ? ` · ${t("console.community.post.edited")}` : ""}
        {post.kind === "story" ? ` · ${t("console.community.compose.kindStory")}` : ""}
      </p>
      {held ? (
        <p className="type-small rounded-md bg-surface-secondary px-3 py-2">
          {holdText(post.holdReason)}
        </p>
      ) : null}
      {post.state === "removed" && post.removedReason ? (
        <p className="type-small rounded-md bg-surface-secondary px-3 py-2">
          {t("console.community.post.removedBecause", { reason: post.removedReason })}
        </p>
      ) : null}
      {post.body ? (
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]" dir="auto">
          {post.body}
        </p>
      ) : null}
      <MediaGrid media={post.media} />
      {post.sharedPost ? <SharedEmbed post={post.sharedPost} /> : null}
      {names.length ? (
        <p className="type-small text-muted">
          {t("console.community.post.with", { names: names.join(", ") })}
        </p>
      ) : null}
      {readOnly ? null : (
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-separator pt-2">
          <ReactionBar
            canReact={post.canReact}
            reactions={post.reactions}
            targetId={post.id}
            targetType="post"
          />
          {post.commentsOff && post.commentCount === 0 ? (
            <Chip size="sm" variant="soft">
              <Chip.Label>{t("console.community.comments.off")}</Chip.Label>
            </Chip>
          ) : (
            <Button
              aria-label={t("console.community.comments.open", { count: post.commentCount })}
              size="sm"
              variant="ghost"
              onPress={() => comments(post)}
            >
              <Comment aria-hidden className="size-4" />
              <span className="tabular-nums">{post.commentCount}</span>
            </Button>
          )}
        </footer>
      )}
    </article>
  );
}
