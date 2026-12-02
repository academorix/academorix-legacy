import type { CommunityPostView } from "@academorix/api";
import {
  ArrowShapeTurnUpRight,
  ArrowUpFromSquare,
  Comment,
  Flag,
  Pencil,
  Pin,
  PinSlash,
  ShieldCheck,
  TrashBin,
  PersonXmark,
} from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";

import { Notice, type ContextMenuAction } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { formatDate, formatDateTime } from "../format";
import {
  ActionsMenu,
  Author,
  HoldChip,
  SpaceLink,
  StateChip,
  useCommunity,
  useHoldText,
} from "./kit";
import { MediaGrid, SharedEmbed } from "./media";
import { pinActionOf } from "./spaces-model";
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
    // Pin or unpin on its space (ACA-881): a moderator of that space, the server's answer.
    ...(pinActionOf(post) === "pin"
      ? [{ id: "pin", label: t("console.community.menu.pin"), icon: <Pin aria-hidden /> }]
      : pinActionOf(post) === "unpin"
        ? [
            {
              id: "unpin",
              label: t("console.community.menu.unpin"),
              icon: <PinSlash aria-hidden />,
            },
          ]
        : []),
    ...(post.canEdit
      ? [{ id: "edit", label: t("console.community.menu.edit"), icon: <Pencil aria-hidden /> }]
      : []),
    ...(post.canReport
      ? [{ id: "report", label: t("console.community.menu.report"), icon: <Flag aria-hidden /> }]
      : []),
    // Block the author: the caller's own choice, never shown to the author (no server flag needed).
    ...(!post.mine
      ? [
          {
            id: "block",
            label: t("console.community.menu.block", { name: post.author.name }),
            icon: <PersonXmark aria-hidden />,
          },
        ]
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
      className="space-y-3 rounded-surface border border-separator bg-surface p-4"
      data-post-id={post.id}
    >
      <header className="flex items-start gap-2">
        <Author author={post.author} className="flex min-w-0 flex-1 items-center gap-2" />
        <div className="flex shrink-0 items-center gap-1">
          {post.pinned ? <PinnedChip until={post.pinnedUntil} /> : null}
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
        <SpaceLink label={post.audience.label} path={post.audience.scopePath} /> ·{" "}
        {formatDateTime(post.createdAt)}
        {post.editedAt ? ` · ${t("console.community.post.edited")}` : ""}
        {post.kind === "story" ? ` · ${t("console.community.compose.kindStory")}` : ""}
      </p>
      {held ? <Notice kind="warning">{holdText(post.holdReason)}</Notice> : null}
      {post.state === "removed" && post.removedReason ? (
        <Notice kind="info">
          {t("console.community.post.removedBecause", { reason: post.removedReason })}
        </Notice>
      ) : null}
      {post.posterTitle ? (
        <h3
          className="type-h2 rounded-surface bg-surface-secondary px-4 py-3 [overflow-wrap:anywhere]"
          dir="auto"
        >
          {post.posterTitle}
        </h3>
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

/** A pinned post's chip: "Pinned", and until when when the pin ends (the server's answer). */
export function PinnedChip({ until }: { until: string | null }) {
  const t = useT();
  return (
    <Chip color="accent" size="sm" variant="soft">
      <Pin aria-hidden className="size-3" />
      <Chip.Label>
        {until
          ? t("console.community.pin.chipUntil", { date: formatDate(until) })
          : t("console.community.pin.chip")}
      </Chip.Label>
    </Chip>
  );
}
