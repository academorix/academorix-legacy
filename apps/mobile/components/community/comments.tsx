import type { CommunityCommentView, CommunityReply } from "@academorix/api";
import {
  useAddComment,
  useCommunityComments,
  useCommunityHome,
  useDeleteComment,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router } from "expo-router";
import { Button, Input } from "heroui-native";
import { EllipsisVertical, Reply, Send, X } from "lucide-react-native";
import { useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Text, View } from "react-native";

import { errorText } from "@/components/safety/labels";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState } from "@/components/ui/screen";
import { playCommunitySound } from "@/lib/community-sound";
import { relativeFromNow } from "@/lib/format";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

import { useActionMenu } from "./action-menu";
import { myReaction, useReact, useRulesGate } from "./hooks";
import { HOLD_TEXT } from "./labels";
import { AuthorAvatar } from "./post-card";
import { useBlockMember } from "./post-menu";
import { ReactionBar } from "./reaction-bar";

export type CommentTarget = { targetType: "post" | "live"; targetId: string };

type Row = CommunityReply | CommunityCommentView;

/** The comment composer: disabled with the server's own words when the caller can't comment. */
export function CommentComposer({
  target,
  canComment,
  blockedText,
  replyTo,
  onCancelReply,
  onSent,
}: {
  target: CommentTarget;
  canComment: boolean;
  blockedText?: string | null;
  replyTo?: { id: Id<"communityComment">; name: string } | null;
  onCancelReply?: () => void;
  onSent?: () => void;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const home = useCommunityHome();
  const add = useAddComment();
  const guard = useRulesGate();
  const [body, setBody] = useState("");
  const limit = home.data?.limits.commentChars ?? 500;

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
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          playCommunitySound("postSent");
          setBody("");
          onCancelReply?.();
          onSent?.();
        })
        .catch((e: unknown) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: t("mobile.community.comments.notSent"),
            description: errorText(t, e),
          });
        });
    });

  if (!canComment)
    return (
      <View
        testID="community.comment.blocked"
        className="rounded-md bg-surface-secondary p-3"
        accessible
        accessibilityLabel={blockedText ?? t("mobile.community.comments.blocked")}
      >
        <Text className="font-body text-sm text-muted">
          {blockedText ?? t("mobile.community.comments.blocked")}
        </Text>
      </View>
    );
  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}>
      {replyTo ? (
        <View className="mb-2 flex-row items-center gap-2 rounded-md bg-surface-secondary px-3 py-2">
          <Text className="flex-1 font-body text-sm text-foreground">
            {t("mobile.community.comments.replyingTo", { name: replyTo.name })}
          </Text>
          <Button
            variant="ghost"
            size="sm"
            isIconOnly
            accessibilityLabel={t("mobile.community.comments.cancelReply")}
            onPress={onCancelReply}
          >
            <Icon as={X} size={16} color="muted" />
          </Button>
        </View>
      ) : null}
      <View className="flex-row items-center gap-2">
        <Input
          className="flex-1 font-body"
          value={body}
          onChangeText={setBody}
          maxLength={limit}
          multiline
          testID="community.comment.input"
          placeholder={t("mobile.community.comments.placeholder")}
          accessibilityLabel={t("mobile.community.comments.inputLabel")}
        />
        <Button
          isIconOnly
          isDisabled={!body.trim() || add.isPending}
          testID="community.comment.send"
          accessibilityLabel={t("mobile.community.comments.send")}
          onPress={send}
        >
          <Icon as={Send} mirror size={18} color="accent-foreground" />
        </Button>
      </View>
    </KeyboardAvoidingView>
  );
}

function CommentLine({
  c,
  reply,
  onReply,
  onMenu,
}: {
  c: Row;
  reply: boolean;
  onReply?: () => void;
  onMenu: (c: Row) => void;
}) {
  const { t } = useI18n();
  const { react, quick } = useReact();
  const id = `community.comment.${c.id}`;
  const canReply = "canReply" in c && c.canReply;
  return (
    <View testID={id} className={`gap-2 ${reply ? "ms-10" : ""}`}>
      <View className="flex-row items-start gap-3">
        <AuthorAvatar author={c.author} className={reply ? "size-7" : "size-9"} />
        <View className="flex-1 gap-1">
          <View className="flex-row items-center gap-2">
            <Text className="flex-1 font-body-semibold text-sm text-foreground" numberOfLines={1}>
              {c.author.name}
              <Text className="font-body text-xs text-muted">
                {" "}
                · {relativeFromNow(c.createdAt)}
              </Text>
            </Text>
            <Button
              variant="ghost"
              size="sm"
              isIconOnly
              testID={`${id}.menu`}
              accessibilityLabel={t("mobile.community.menu.open")}
              onPress={() => onMenu(c)}
            >
              <Icon as={EllipsisVertical} size={16} color="muted" />
            </Button>
          </View>
          {c.state === "held" && c.mine ? (
            <View className="items-start gap-1">
              <Pill label={t("mobile.community.hold.chip")} tone="warning" />
              <Text className="font-body text-xs text-muted">
                {c.holdReason ? t(HOLD_TEXT[c.holdReason]) : t("mobile.community.hold.generic")}
              </Text>
            </View>
          ) : null}
          <Text className="font-body text-base text-foreground">{c.body}</Text>
          <ReactionBar
            testID={id}
            reactions={c.reactions}
            quick={[quick]}
            canReact
            onReact={(e) => react("comment", c.id, e, c.reactions)}
            onMore={() =>
              router.push({
                pathname: "/community/emoji",
                params: {
                  targetType: "comment",
                  targetId: c.id,
                  current: myReaction(c.reactions) ?? "",
                },
              })
            }
          />
          {canReply && onReply ? (
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              testID={`${id}.reply`}
              accessibilityLabel={t("mobile.community.comments.replyTo", { name: c.author.name })}
              onPress={onReply}
            >
              <Icon as={Reply} mirror size={16} color="muted" />
              <Button.Label className="font-body-semibold text-sm">
                {t("mobile.community.comments.reply")}
              </Button.Label>
            </Button>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/**
 * Comments with one level of replies, plus the composer. A reply is visible to the post's
 * audience: there is no private reply or message to the author anywhere here.
 */
export function CommentsPanel({
  target,
  canComment,
  blockedText,
  live = false,
  bare = false,
}: {
  target: CommentTarget;
  canComment: boolean;
  blockedText?: string | null;
  live?: boolean;
  /** Composer only, no list header text (the sheet has its own title). */
  bare?: boolean;
}) {
  void bare;
  const { t } = useI18n();
  const { toast } = useToast();
  const q = useCommunityComments(target, { live });
  const del = useDeleteComment();
  const menu = useActionMenu();
  const block = useBlockMember();
  const [replyTo, setReplyTo] = useState<{ id: Id<"communityComment">; name: string } | null>(null);

  const open = (c: Row) => {
    const options = [
      ...(c.canDelete
        ? [
            {
              key: "delete",
              label: t("mobile.community.menu.delete"),
              destructive: true,
              run: () =>
                Alert.alert(
                  t("mobile.community.comments.deleteTitle"),
                  t("mobile.community.comments.deleteBody"),
                  [
                    { text: t("mobile.community.cancel"), style: "cancel" },
                    {
                      text: t("mobile.community.menu.delete"),
                      style: "destructive",
                      onPress: () =>
                        void del
                          .mutateAsync({ commentId: c.id })
                          .then(() =>
                            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning),
                          )
                          .catch((e: unknown) => {
                            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                            toast.show({ variant: "danger", label: errorText(t, e) });
                          }),
                    },
                  ],
                ),
            },
          ]
        : []),
      ...(c.canReport
        ? [
            {
              key: "report",
              label: t("mobile.community.menu.report"),
              destructive: true,
              run: () =>
                router.push({
                  pathname: "/community/report",
                  params: { targetType: "comment", targetId: c.id, kind: "comment" },
                }),
            },
          ]
        : []),
      ...(!c.mine
        ? [
            {
              key: "block",
              label: t("mobile.community.menu.block"),
              destructive: true,
              run: () => block(c.author.userId, c.author.name),
            },
          ]
        : []),
      ...(c.canModerate
        ? [
            {
              key: "moderate",
              label: t("mobile.community.menu.moderate"),
              run: () =>
                router.push({
                  pathname: "/community/decide",
                  params: { targetType: "comment", targetId: c.id },
                }),
            },
          ]
        : []),
    ];
    menu.open(t("mobile.community.comments.menuTitle"), options);
  };

  return (
    <View className="flex-1 gap-4">
      <View className="flex-1">
        <QueryState query={q}>
          {(comments) =>
            comments.length === 0 ? (
              <Empty
                compact
                illustration="team-pennant"
                title={t("mobile.community.comments.emptyTitle")}
                description={
                  canComment
                    ? t("mobile.community.comments.emptyBody")
                    : (blockedText ?? t("mobile.community.comments.blocked"))
                }
              />
            ) : (
              <View className="gap-5">
                {comments.map((c) => (
                  <View key={c.id} className="gap-4">
                    <CommentLine
                      c={c}
                      reply={false}
                      onMenu={open}
                      onReply={() => setReplyTo({ id: c.id, name: c.author.name })}
                    />
                    {c.replies.map((r) => (
                      <CommentLine key={r.id} c={r} reply onMenu={open} />
                    ))}
                  </View>
                ))}
              </View>
            )
          }
        </QueryState>
      </View>
      <CommentComposer
        target={target}
        canComment={canComment}
        blockedText={blockedText}
        replyTo={replyTo}
        onCancelReply={() => setReplyTo(null)}
      />
      {menu.element}
    </View>
  );
}
