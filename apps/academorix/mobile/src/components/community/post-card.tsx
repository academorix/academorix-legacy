import type { CommunityAuthor, CommunityPostView, CommunitySharedPost } from "@academorix/api";
import type { AvatarRole } from "@academorix/domain";
import { router } from "expo-router";
import { Button } from "heroui-native";
import {
  EllipsisVertical,
  Lock,
  MessageCircle,
  Pin,
  Share2,
  ShieldAlert,
} from "lucide-react-native";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { Notice } from "@/src/components/ui/notice";
import { GlassTag, MediaStage } from "@/src/components/ui/media-stage";
import { Pill } from "@/src/components/ui/pill";
import { personKindOf } from "@/src/components/ui/avatar";
import { PersonAvatar } from "@/src/components/ui/person-avatar";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { relativeFromNow, shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { programmeOf } from "@/src/functions/programme.function";

import { AudienceGlyph } from "./audience-glyph";
import { HOLD_TEXT } from "./labels";
import { MediaCarousel } from "./media";
import * as Haptics from "@/src/functions/haptics.function";
import { memberText } from "@/src/functions/member-text.function";

import { myReaction, useReact } from "./hooks";
import { ReactButton, ReactionSummary, ReactionTray } from "./reaction-ui";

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
    <PersonAvatar
      kind={personKindOf(avatarRoleOf(author.kind))}
      name={author.name}
      publicId={author.userId}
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
    <Notice
      tone="warning"
      icon={false}
      compact
      bordered={false}
      role="none"
      header={<Pill label={t("mobile.community.hold.chip")} tone="warning" />}
      testID={`community.post.${post.id}.held`}
      accessibilityLabel={`${t("mobile.community.hold.chip")}. ${reason}`}
    >
      {reason}
    </Notice>
  );
}

/**
 * A post's pictures. One ready photo sits on a media stage (the tone ground shows while it is
 * still being prepared); several photos and clips keep the paged carousel, on rounded corners.
 */
function PostMedia({ post }: { post: CommunityPostView }) {
  const { t } = useI18n();
  const media = post.media;
  const only = media.length === 1 ? media[0] : undefined;
  const programme = post.audience.sportKey ? programmeOf(post.audience.sportKey) : undefined;
  if (!media.length) return null;
  if (only && only.kind === "image") {
    const ready = only.ready && !!only.url;
    return (
      <MediaStage
        testID={`community.post.${post.id}.media`}
        rounded
        ratio="4:5"
        programme={programme}
        label={t("mobile.community.media.photoOf", { n: 1, total: 1 })}
        uri={ready ? only.url : null}
        bottomStart={ready ? undefined : <GlassTag label={t("mobile.community.media.preparing")} />}
      />
    );
  }
  return (
    <View className="overflow-hidden rounded-lg">
      <MediaCarousel media={media} slotClass="aspect-[4/5]" />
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
            {memberText(shared.author.name)}
          </Text>
        </View>
      ) : null}
      {shared.body ? (
        <Text className="font-body text-sm text-foreground">{memberText(shared.body)}</Text>
      ) : null}
      <MediaCarousel media={shared.media} />
    </View>
  );
}

/** The card view of the feed: author, words, photos, reactions, comments and the `•••` menu. */
/** The small footer buttons are under 44 pt: the touch area grows without growing the look. */
const HIT = { top: 8, bottom: 8, left: 4, right: 4 } as const;

export function PostCard({
  post,
  onMenu,
}: {
  post: CommunityPostView;
  onMenu: (post: CommunityPostView) => void;
}) {
  const { t } = useI18n();
  const { react, quickAll } = useReact();
  const [tray, setTray] = useState(false);
  const mine = myReaction(post.reactions);
  const open = () => router.push({ pathname: "/community/[id]", params: { id: post.id } });
  const id = `community.post.${post.id}`;
  const programme = post.audience.sportKey ? programmeOf(post.audience.sportKey) : undefined;
  return (
    <StripeRow
      testID={id}
      programme={programme}
      title={memberText(post.author.name)}
      subtitle={`${memberText(post.audience.label)} · ${relativeFromNow(post.createdAt)}${
        post.editedAt ? ` · ${t("mobile.community.edited")}` : ""
      }`}
      leading={<AuthorAvatar author={post.author} />}
      trailing={<AudienceGlyph audience={post.audience} />}
      accessibilityLabel={t("mobile.community.post.open", { name: post.author.name })}
      accessibilityHint={t("mobile.community.menu.hint")}
      onPress={() => (tray ? setTray(false) : open())}
      pressableProps={{
        onLongPress: () => {
          // A long-press on the card offers the reaction tray (pick one); the menu is the `•••` button.
          if (!post.canReact) return onMenu(post);
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          setTray(true);
        },
      }}
      footer={
        <>
          <HeldNotice post={post} />
          {post.pinned ? (
            // Pinned on its space by a moderator (ACA-881): the server's answer, a word and an icon.
            <View className="flex-row" testID={`${id}.pinned`}>
              <Pill
                icon={Pin}
                label={
                  post.pinnedUntil
                    ? t("mobile.community.pinnedUntil", { date: shortDate(post.pinnedUntil) })
                    : t("mobile.community.pinned")
                }
                tone="info"
              />
            </View>
          ) : null}
          {post.posterTitle ? (
            // A poster post's headline, shown large (staff posts only, set on the server).
            <Text
              accessibilityRole="header"
              className="font-heading text-2xl text-foreground"
              testID={`${id}.poster`}
            >
              {memberText(post.posterTitle)}
            </Text>
          ) : null}
          {post.state === "removed" && post.removedReason ? (
            <View className="flex-row items-start gap-2 rounded-lg bg-surface-secondary p-3">
              <Icon as={ShieldAlert} size={16} color="muted" />
              <Text className="flex-1 font-body text-sm text-foreground">
                {memberText(post.removedReason)}
              </Text>
            </View>
          ) : null}
          {post.body ? (
            <Text className="font-body text-base text-foreground">{memberText(post.body)}</Text>
          ) : null}
          {post.taggedAthletes.length ? (
            <Text className="font-body text-xs text-muted">
              {t("mobile.community.with", {
                names: memberText(post.taggedAthletes.map((a) => a.name).join(", ")),
              })}
            </Text>
          ) : null}
          <PostMedia post={post} />
          {post.sharedPost ? <SharedEmbed shared={post.sharedPost} /> : null}
          <View className="flex-row items-center gap-2">
            <ReactButton
              testID={`${id}.react`}
              targetType="post"
              targetId={post.id}
              reactions={post.reactions}
              canReact={post.canReact}
              size={36}
              trayAlign="start"
            />
            <ReactionSummary testID={id} reactions={post.reactions} />
            <View className="flex-1" />
            <Button
              variant="ghost"
              size="sm"
              testID={`${id}.comments`}
              accessibilityLabel={t("mobile.community.comments.open", {
                count: post.commentCount,
              })}
              onPress={open}
              hitSlop={HIT}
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
                hitSlop={HIT}
                onPress={() =>
                  router.push({ pathname: "/community/share", params: { postId: post.id } })
                }
              >
                <Icon as={Share2} size={18} color="muted" />
              </Button>
            ) : null}
            <Button
              variant="ghost"
              isIconOnly
              size="sm"
              testID={`${id}.menu`}
              accessibilityLabel={t("mobile.community.menu.open")}
              hitSlop={HIT}
              onPress={() => onMenu(post)}
            >
              <Icon as={EllipsisVertical} size={20} color="muted" />
            </Button>
          </View>
          {tray ? (
            // Over the body, media and buttons only while the tray is open: a tap there closes it
            // (the header row already does). The tray sits above it, so the picks still work.
            <Pressable
              testID={`${id}.tray-dismiss`}
              accessibilityRole="button"
              accessibilityLabel={t("mobile.community.close")}
              className="absolute inset-0 z-10"
              onPress={() => setTray(false)}
            />
          ) : null}
          {tray ? (
            <View className="absolute bottom-14 start-5 z-20">
              <ReactionTray
                emojis={quickAll}
                hover={-1}
                mine={mine}
                testID={id}
                onPick={(e) => {
                  setTray(false);
                  react("post", post.id, e, post.reactions, { strong: true });
                }}
                onMore={() => {
                  setTray(false);
                  router.push({
                    pathname: "/community/emoji",
                    params: { targetType: "post", targetId: post.id, current: mine ?? "" },
                  });
                }}
              />
            </View>
          ) : null}
        </>
      }
    />
  );
}
