import type { CommunityAuthor, CommunityPostView, CommunitySharedPost } from "@academorix/api";
import type { AvatarRole } from "@academorix/domain";
import { router } from "expo-router";
import { Button } from "heroui-native";
import {
  EllipsisVertical,
  Lock,
  MessageCircle,
  Share2,
  ShieldAlert,
  Users,
} from "lucide-react-native";
import { Pressable, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { RoleAvatar } from "@/components/ui/role-avatar";
import { relativeFromNow } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

import { HOLD_TEXT } from "./labels";
import { MediaCarousel } from "./media";
import { ReactionBar } from "./reaction-bar";
import { myReaction, useReact } from "./hooks";

export const avatarRoleOf = (kind: CommunityAuthor["kind"]): AvatarRole =>
  kind === "staff" ? "coach" : kind;

export function AuthorAvatar({
  author,
  className = "size-10",
}: {
  author: CommunityAuthor;
  className?: string;
}) {
  return (
    <RoleAvatar
      name={author.name}
      role={avatarRoleOf(author.kind)}
      seed={author.userId}
      shape="circle"
      className={className}
    />
  );
}

/** "Waiting for approval" for my own held post, with the reason in plain words. */
export function HeldNotice({ post }: { post: CommunityPostView }) {
  const { t } = useI18n();
  if (post.state !== "held" || !post.mine) return null;
  const reason = post.holdReason
    ? t(HOLD_TEXT[post.holdReason])
    : t("mobile.community.hold.generic");
  return (
    <View
      testID={`community.post.${post.id}.held`}
      className="gap-2 rounded-md bg-surface-secondary p-3"
      accessible
      accessibilityLabel={`${t("mobile.community.hold.chip")}. ${reason}`}
    >
      <Pill label={t("mobile.community.hold.chip")} tone="warning" />
      <Text className="font-body text-sm text-foreground">{reason}</Text>
    </View>
  );
}

/** A post that was shared: its author and words, or a plain "isn't available". */
export function SharedEmbed({ shared }: { shared: CommunitySharedPost }) {
  const { t } = useI18n();
  if (!shared.available)
    return (
      <View
        className="flex-row items-center gap-2 rounded-md border border-border bg-surface-secondary p-3"
        accessible
        accessibilityLabel={t("mobile.community.shared.unavailable")}
      >
        <Icon as={Lock} size={16} color="muted" />
        <Text className="flex-1 font-body text-sm text-muted">
          {t("mobile.community.shared.unavailable")}
        </Text>
      </View>
    );
  return (
    <View className="gap-2 overflow-hidden rounded-md border border-border bg-surface-secondary p-3">
      {shared.author ? (
        <View className="flex-row items-center gap-2">
          <AuthorAvatar author={shared.author} className="size-8" />
          <Text className="flex-1 font-body-semibold text-sm text-foreground">
            {shared.author.name}
          </Text>
        </View>
      ) : null}
      {shared.body ? (
        <Text className="font-body text-sm text-foreground">{shared.body}</Text>
      ) : null}
      <MediaCarousel media={shared.media} />
    </View>
  );
}

/** The card view of the feed: author, words, photos, reactions, comments and the `•••` menu. */
export function PostCard({
  post,
  onMenu,
}: {
  post: CommunityPostView;
  onMenu: (post: CommunityPostView) => void;
}) {
  const { t } = useI18n();
  const { react, quickAll } = useReact();
  const open = () => router.push({ pathname: "/community/[id]", params: { id: post.id } });
  const id = `community.post.${post.id}`;
  return (
    <Pressable
      testID={id}
      accessibilityRole="button"
      accessibilityLabel={t("mobile.community.post.open", { name: post.author.name })}
      accessibilityHint={t("mobile.community.menu.hint")}
      onPress={open}
      onLongPress={() => onMenu(post)}
      className="gap-3 rounded-md border border-border bg-surface p-4"
    >
      <View className="flex-row items-center gap-3">
        <AuthorAvatar author={post.author} />
        <View className="flex-1 gap-0.5">
          <Text className="font-body-semibold text-base text-foreground">{post.author.name}</Text>
          <View className="flex-row items-center gap-1.5">
            <Icon as={Users} size={12} color="muted" />
            <Text className="flex-1 font-body text-xs text-muted" numberOfLines={1}>
              {post.audience.label} · {relativeFromNow(post.createdAt)}
              {post.editedAt ? ` · ${t("mobile.community.edited")}` : ""}
            </Text>
          </View>
        </View>
        <Button
          variant="ghost"
          isIconOnly
          size="sm"
          testID={`${id}.menu`}
          accessibilityLabel={t("mobile.community.menu.open")}
          onPress={() => onMenu(post)}
        >
          <Icon as={EllipsisVertical} size={20} color="muted" />
        </Button>
      </View>
      <HeldNotice post={post} />
      {post.state === "removed" && post.removedReason ? (
        <View className="flex-row items-start gap-2 rounded-md bg-surface-secondary p-3">
          <Icon as={ShieldAlert} size={16} color="muted" />
          <Text className="flex-1 font-body text-sm text-foreground">{post.removedReason}</Text>
        </View>
      ) : null}
      {post.body ? <Text className="font-body text-base text-foreground">{post.body}</Text> : null}
      {post.taggedAthletes.length ? (
        <Text className="font-body text-xs text-muted">
          {t("mobile.community.with", { names: post.taggedAthletes.map((a) => a.name).join(", ") })}
        </Text>
      ) : null}
      <MediaCarousel media={post.media} />
      {post.sharedPost ? <SharedEmbed shared={post.sharedPost} /> : null}
      <ReactionBar
        testID={id}
        reactions={post.reactions}
        quick={quickAll}
        canReact={post.canReact}
        onReact={(e) => react("post", post.id, e, post.reactions)}
        onMore={() =>
          router.push({
            pathname: "/community/emoji",
            params: {
              targetType: "post",
              targetId: post.id,
              current: myReaction(post.reactions) ?? "",
            },
          })
        }
      />
      <View className="flex-row items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          testID={`${id}.comments`}
          accessibilityLabel={t("mobile.community.comments.open", { count: post.commentCount })}
          onPress={open}
        >
          <Icon as={MessageCircle} size={18} color="muted" />
          <Button.Label className="font-body text-sm">{post.commentCount}</Button.Label>
        </Button>
        {post.canShare ? (
          <Button
            variant="ghost"
            size="sm"
            testID={`${id}.share`}
            accessibilityLabel={t("mobile.community.menu.share")}
            onPress={() =>
              router.push({ pathname: "/community/share", params: { postId: post.id } })
            }
          >
            <Icon as={Share2} size={18} color="muted" />
          </Button>
        ) : null}
      </View>
    </Pressable>
  );
}
