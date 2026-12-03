import type { CommunityCommentView, CommunityReply } from "@academorix/api";
import { useAddComment, useCommunityComments, useDeleteComment } from "@academorix/api/react";
import { ArrowShapeTurnUpLeft, Flag, ShieldCheck, TrashBin } from "@gravity-ui/icons";
import { Button, TextArea } from "@heroui/react";
import { useState } from "react";

import { EmptyState, ErrorState, errorSentence, notify } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { ConfirmDialog } from "../crud";
import { formatDateTime } from "../format";
import { RowsSkeleton } from "../ui";
import { ModerationSheet } from "./moderation";
import {
  ActionsMenu,
  Author,
  HoldChip,
  useCommunity,
  useCommunityOn,
  type ModerateTarget,
  type ReportTarget,
} from "./kit";
import { ReactionBar } from "./reactions";
import { ReportSheet } from "./report";

/*
 * Comments with one level of replies (a reply is visible to the item's audience; there is no
 * private reply). The composer is replaced by the server's own sentence when the member can't
 * comment. A live session polls every 3 seconds while it is on (`live`).
 */

type Item = CommunityCommentView | CommunityReply;

export function CommentsPanel({
  target,
  live,
  canComment,
  blockedText,
}: {
  target: { targetType: "post" | "live"; targetId: string };
  live?: boolean;
  canComment: boolean;
  /** The server's sentence for why the member can't comment. */
  blockedText: string | null;
}) {
  const t = useT();
  const { home, guard } = useCommunity();
  const q = useCommunityComments(target, { live, enabled: useCommunityOn() });
  const add = useAddComment();
  const del = useDeleteComment();
  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState<{ id: CommunityCommentView["id"]; name: string } | null>(
    null,
  );
  const [deleting, setDeleting] = useState<Item | null>(null);
  const [reporting, setReporting] = useState<ReportTarget | null>(null);
  const [moderating, setModerating] = useState<ModerateTarget | null>(null);

  const send = () =>
    guard(() => {
      const text = body.trim();
      if (!text) return;
      add
        .mutateAsync({
          ...target,
          body: text,
          ...(replyTo ? { parentCommentId: replyTo.id } : {}),
        })
        .then(() => {
          setBody("");
          setReplyTo(null);
        })
        .catch((e: unknown) => notify.danger(errorSentence(e)));
    });

  const actionsFor = (c: Item, top: CommunityCommentView | null) => [
    ...(top?.canReply
      ? [
          {
            id: "reply",
            label: t("console.community.comments.reply"),
            icon: <ArrowShapeTurnUpLeft aria-hidden className="rtl:-scale-x-100" />,
          },
        ]
      : []),
    ...(c.canReport
      ? [{ id: "report", label: t("console.community.menu.report"), icon: <Flag aria-hidden /> }]
      : []),
    ...(c.canModerate
      ? [
          {
            id: "moderate",
            label: t("console.community.menu.moderate"),
            icon: <ShieldCheck aria-hidden />,
          },
        ]
      : []),
    ...(c.canDelete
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

  const onAction = (c: Item, top: CommunityCommentView, id: string) => {
    if (id === "reply") setReplyTo({ id: top.id, name: c.author.name });
    else if (id === "report")
      setReporting({
        targetType: "comment",
        targetId: c.id,
        analyticsTarget: "comment",
        hasPicture: false,
      });
    else if (id === "moderate")
      setModerating({
        targetType: "comment",
        targetId: c.id,
        item: null,
        fallback: { body: c.body, authorName: c.author.name },
      });
    else if (id === "delete") setDeleting(c);
  };

  const row = (c: Item, top: CommunityCommentView, reply: boolean) => (
    <li key={c.id} className={reply ? "ms-8 border-s border-separator ps-3" : ""}>
      <div className="space-y-1.5 py-2">
        <div className="flex items-start gap-2">
          <Author author={c.author} className="flex min-w-0 flex-1 items-center gap-2" />
          {c.state === "held" ? <HoldChip /> : null}
          <ActionsMenu
            actions={actionsFor(c, top)}
            label={t("console.community.comments.menu")}
            onAction={(id) => onAction(c, top, id)}
          />
        </div>
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]" dir="auto">
          {c.body}
        </p>
        <p className="type-small text-muted">{formatDateTime(c.createdAt)}</p>
        <ReactionBar
          compact
          canReact={home.canComment}
          reactions={c.reactions}
          targetId={c.id}
          targetType="comment"
        />
      </div>
    </li>
  );

  return (
    <div className="flex min-h-0 flex-col gap-3">
      {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
      {q.isPending ? (
        <RowsSkeleton label={t("console.community.comments.loading")} rows={4} />
      ) : null}
      {q.data?.length === 0 ? (
        <EmptyState
          className="py-8"
          pictogram="message"
          title={t("console.community.comments.emptyTitle")}
          why={t("console.community.comments.emptyBody")}
        />
      ) : null}
      <ul aria-label={t("console.community.comments.title")} className="divide-y divide-separator">
        {q.data?.map((c) => (
          <li key={c.id} className="list-none">
            <ul>
              {row(c, c, false)}
              {c.replies.map((r) => row(r, c, true))}
            </ul>
          </li>
        ))}
      </ul>
      {canComment ? (
        <form
          className="space-y-2 border-t border-separator pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          {replyTo ? (
            <p className="type-small flex items-center justify-between gap-2 text-muted">
              {t("console.community.comments.replyingTo", { name: replyTo.name })}
              <Button size="sm" variant="ghost" onPress={() => setReplyTo(null)}>
                {t("console.community.comments.cancelReply")}
              </Button>
            </p>
          ) : null}
          <TextArea
            aria-label={t("console.community.comments.inputLabel")}
            className="w-full"
            maxLength={home.limits.commentChars}
            placeholder={t("console.community.comments.placeholder")}
            rows={2}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
          <div className="flex justify-end">
            <Button
              isDisabled={!body.trim()}
              isPending={add.isPending}
              type="submit"
              variant="primary"
            >
              {t("console.community.comments.send")}
            </Button>
          </div>
        </form>
      ) : (
        <p className="type-small border-t border-separator pt-3 text-muted">
          {blockedText ?? t("console.community.comments.blocked")}
        </p>
      )}
      <ConfirmDialog
        isOpen={deleting !== null}
        spec={{
          title: t("console.community.comments.deleteTitle"),
          body: t("console.community.comments.deleteBody"),
          confirmLabel: t("console.community.menu.delete"),
        }}
        onConfirm={() =>
          del.mutateAsync({ commentId: deleting!.id }).catch((e: unknown) => {
            notify.danger(errorSentence(e));
          })
        }
        onOpenChange={(o) => !o && setDeleting(null)}
      />
      <ReportSheet target={reporting} onClose={() => setReporting(null)} />
      <ModerationSheet target={moderating} onClose={() => setModerating(null)} />
    </div>
  );
}
