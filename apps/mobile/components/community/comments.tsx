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
import { useCallback, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Text, View } from "react-native";
import Animated, {
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { errorText } from "@/components/safety/labels";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState } from "@/components/ui/screen";
import { playCommunitySound } from "@/lib/community-sound";
import { useIsOnline } from "@/lib/connectivity";
import { relativeFromNow } from "@/lib/format";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useReducedMotion } from "@/lib/motion";
import { useToast } from "@/lib/toast";
import { memberText } from "@/lib/member-text";

import { useActionMenu } from "./action-menu";
import { useRulesGate } from "./hooks";
import { useCommunityOn } from "./on";
import { HOLD_TEXT } from "./labels";
import { AuthorAvatar } from "./post-card";
import { useBlockMember } from "./post-menu";
import { ReactButton, ReactionSummary } from "./reaction-ui";

export type CommentTarget = { targetType: "post" | "live"; targetId: string };

type Row = CommunityReply | CommunityCommentView;

/** A comment I just sent, shown greyed at once until the server has confirmed it. */
export interface PendingComment {
  key: string;
  body: string;
  parentId: string | null;
}

export function usePendingComments() {
  const [pending, setPending] = useState<PendingComment[]>([]);
  const add = useCallback((p: PendingComment) => setPending((c) => [...c, p]), []);
  const remove = useCallback(
    (key: string) => setPending((c) => c.filter((p) => p.key !== key)),
    [],
  );
  return { pending, add, remove };
}
type Pending = ReturnType<typeof usePendingComments>;

/** The comment composer: disabled with the server's own words when the caller can't comment. */
export function CommentComposer({
  target,
  canComment,
  blockedText,
  replyTo,
  onCancelReply,
  onSent,
  pending,
  pill = false,
}: {
  pill?: boolean;
  pending?: Pending;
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
  const online = useIsOnline();
  const [body, setBody] = useState("");
  const limit = home.data?.limits.commentChars ?? 500;

  const sendScale = useSharedValue(1);
  const reduce = useReducedMotion();
  const sendStyle = useAnimatedStyle(() => ({ transform: [{ scale: sendScale.value }] }));

  const send = () =>
    guard(() => {
      const text = body.trim();
      if (!text) return;
      const key = `pending-${Date.now()}`;
      const parent = replyTo;
      if (!reduce)
        sendScale.value = withSequence(
          withTiming(0.8, { duration: 80 }),
          withSpring(1, { damping: 6 }),
        );
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      // Optimistic: the words leave the field and show up greyed in the list straight away.
      pending?.add({ key, body: text, parentId: parent?.id ?? null });
      setBody("");
      onCancelReply?.();
      add
        .mutateAsync({
          ...target,
          body: text,
          ...(parent ? { parentCommentId: parent.id } : {}),
        })
        .then(() => {
          playCommunitySound("postSent");
          pending?.remove(key);
          onSent?.();
        })
        .catch((e: unknown) => {
          pending?.remove(key);
          setBody((cur) => cur || text);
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
            {t("mobile.community.comments.replyingTo", { name: memberText(replyTo.name) })}
          </Text>
          <Button
            variant="ghost"
            size="sm"
            isIconOnly
            className="size-11"
            accessibilityLabel={t("mobile.community.comments.cancelReply")}
            onPress={onCancelReply}
          >
            <Icon as={X} size={16} color="muted" />
          </Button>
        </View>
      ) : null}
      <View className="flex-row items-end gap-2">
        <Input
          className={`flex-1 font-body ${pill ? "rounded-3xl" : ""}`}
          value={body}
          onChangeText={setBody}
          maxLength={limit}
          multiline
          numberOfLines={1}
          style={{ maxHeight: 4 * 22 + 24 }}
          testID="community.comment.input"
          placeholder={t("mobile.community.comments.placeholder")}
          accessibilityLabel={t("mobile.community.comments.inputLabel")}
        />
        <Animated.View style={sendStyle}>
          <Button
            isIconOnly
            className="size-11"
            isDisabled={!body.trim() || !online}
            testID="community.comment.send"
            accessibilityLabel={t("mobile.community.comments.send")}
            onPress={send}
          >
            <Icon as={Send} mirror size={18} color="accent-foreground" />
          </Button>
        </Animated.View>
      </View>
      {!online ? (
        <Text
          testID="community.comment.offline"
          className={`mt-1 px-1 font-body text-xs ${pill ? "text-white/90" : "text-muted"}`}
        >
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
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
  const id = `community.comment.${c.id}`;
  const canReply = "canReply" in c && c.canReply;
  return (
    <View testID={id} className="gap-2">
      <View className="flex-row items-start gap-3">
        <AuthorAvatar author={c.author} className={reply ? "size-7" : "size-9"} />
        <View className="flex-1 gap-1">
          <View className="flex-row items-center gap-2">
            <Text className="flex-1 font-body-semibold text-sm text-foreground" numberOfLines={1}>
              {memberText(c.author.name)}
              <Text className="font-body text-xs text-muted">
                {" "}
                · {relativeFromNow(c.createdAt)}
              </Text>
            </Text>
            <Button
              variant="ghost"
              size="sm"
              isIconOnly
              className="size-11"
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
          <Text className="font-body text-base text-foreground">{memberText(c.body)}</Text>
          <View className="flex-row items-center gap-2">
            <ReactButton
              testID={`${id}.react`}
              targetType="comment"
              targetId={c.id}
              reactions={c.reactions}
              size={32}
              trayAlign="start"
            />
            <ReactionSummary testID={id} reactions={c.reactions} />
            <View className="flex-1" />
            {canReply && onReply ? (
              <Button
                variant="ghost"
                size="sm"
                className="min-h-11"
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
    </View>
  );
}

function PendingLine({ p }: { p: PendingComment }) {
  const { t } = useI18n();
  const reduce = useReducedMotion();
  return (
    <Animated.View
      entering={reduce ? undefined : FadeInDown.duration(220)}
      testID={`community.comment.${p.key}`}
      accessible
      accessibilityLabel={`${t("mobile.community.comments.sending")}. ${p.body}`}
      className="flex-row items-start gap-3 opacity-50"
    >
      <View className="size-9 items-center justify-center rounded-full bg-surface-secondary">
        <Icon as={Send} mirror size={14} color="muted" />
      </View>
      <View className="flex-1 gap-1">
        <Text className="font-body-semibold text-sm text-foreground">
          {t("mobile.community.comments.you")}
          <Text className="font-body text-xs text-muted">
            {" "}
            · {t("mobile.community.comments.sending")}
          </Text>
        </Text>
        <Text className="font-body text-base text-foreground">{memberText(p.body)}</Text>
      </View>
    </Animated.View>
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
  const q = useCommunityComments(target, { live, enabled: useCommunityOn() });
  const del = useDeleteComment();
  const menu = useActionMenu();
  const block = useBlockMember();
  const online = useIsOnline();
  const pending = usePendingComments();
  const [replyTo, setReplyTo] = useState<{ id: Id<"communityComment">; name: string } | null>(null);

  const open = (c: Row) => {
    const options = [
      ...(c.canDelete
        ? [
            {
              key: "delete",
              label: t("mobile.community.menu.delete"),
              destructive: true,
              disabled: !online,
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
        <QueryState query={q} title={t("mobile.queryState.title.comments")}>
          {(comments) =>
            comments.length === 0 && pending.pending.length === 0 ? (
              <Empty
                compact
                illustration="team-pennant"
                title={t("mobile.community.comments.emptyTitle")}
                // Why a member can't comment is said once, by the composer's place below
                // (walkthrough defect 11: the sentence showed twice).
                description={canComment ? t("mobile.community.comments.emptyBody") : undefined}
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
                    {c.replies.length || pending.pending.some((p) => p.parentId === c.id) ? (
                      <View
                        className="ms-4 gap-4 border-s-2 border-border ps-4"
                        testID={`community.comment.${c.id}.replies`}
                      >
                        {c.replies.map((r) => (
                          <CommentLine key={r.id} c={r} reply onMenu={open} />
                        ))}
                        {pending.pending
                          .filter((p) => p.parentId === c.id)
                          .map((p) => (
                            <PendingLine key={p.key} p={p} />
                          ))}
                      </View>
                    ) : null}
                  </View>
                ))}
                {pending.pending
                  .filter((p) => !p.parentId)
                  .map((p) => (
                    <PendingLine key={p.key} p={p} />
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
        pending={pending}
        replyTo={replyTo}
        onCancelReply={() => setReplyTo(null)}
      />
      {menu.element}
    </View>
  );
}
