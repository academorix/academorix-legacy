import type { CommunityPostView } from "@academorix/api";
import { router } from "expo-router";
import {
  EllipsisVertical,
  MessageCircle,
  Share2,
  SmilePlus,
  Users,
  type LucideIcon,
} from "lucide-react-native";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/ui/icon";
import { relativeFromNow } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

import { HeartBurst } from "./heart-burst";
import { myReaction, useReact } from "./hooks";
import { MediaCarousel } from "./media";
import { AuthorAvatar, HeldNotice, SharedEmbed } from "./post-card";

/** One round button of the action rail. Over media it is a dark disc with a white glyph. */
function RailButton({
  icon,
  label,
  count,
  onPress,
  onMedia,
  disabled,
  testID,
  glyph,
  selected,
}: {
  icon?: LucideIcon;
  glyph?: string;
  label: string;
  count?: number;
  onPress: () => void;
  onMedia: boolean;
  disabled?: boolean;
  testID: string;
  selected?: boolean;
}) {
  return (
    <View className="items-center gap-1">
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: !!disabled, selected: !!selected }}
        disabled={disabled}
        hitSlop={6}
        onPress={onPress}
        className={`size-12 items-center justify-center rounded-full border ${
          onMedia ? "border-white/60 bg-black/45" : "border-border bg-surface"
        } ${selected ? "border-2" : ""} ${disabled ? "opacity-50" : ""}`}
      >
        {glyph ? (
          <Text className="text-2xl">{glyph}</Text>
        ) : icon ? (
          <Icon
            as={icon}
            size={22}
            color={onMedia ? "foreground" : "foreground"}
            rawColor={onMedia ? "white" : undefined}
          />
        ) : null}
      </Pressable>
      {count !== undefined ? (
        <Text
          className={`font-body-semibold text-xs ${onMedia ? "text-white" : "text-foreground"}`}
        >
          {count}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * One post on one screen (the immersive feed). Full-bleed media (or a designed card on a token
 * surface for words only), author and caption over a bottom scrim, and a rail on the trailing edge
 * (`end-*` flips in RTL): react, comments, share, more. Double-tap reacts with the first quick
 * reaction; long-press opens the same menu as `•••`. Every rail button is labelled.
 */
export function ImmersiveItem({
  post,
  height,
  active,
  onMenu,
}: {
  post: CommunityPostView;
  height: number;
  /** This is the visible page: its clip plays. */
  active: boolean;
  onMenu: (post: CommunityPostView) => void;
}) {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const { react, quick } = useReact();
  const [burst, setBurst] = useState(0);
  const onMedia = post.media.length > 0;
  const mine = myReaction(post.reactions);
  const id = `community.post.${post.id}`;
  const total = post.reactions.reduce((n, r) => n + r.count, 0);

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .runOnJS(true)
    .onEnd((_e, ok) => {
      if (!ok || !post.canReact) return;
      setBurst((b) => b + 1);
      react("post", post.id, quick, post.reactions, { onlyAdd: true });
    });
  const longPress = Gesture.LongPress()
    .minDuration(450)
    .runOnJS(true)
    .onStart(() => onMenu(post));
  const gesture = Gesture.Exclusive(doubleTap, longPress);

  const ink = onMedia ? "text-white" : "text-foreground";
  const inkMuted = onMedia ? "text-white/80" : "text-muted";

  return (
    <View style={{ height }} className="bg-background" testID={id}>
      <GestureDetector gesture={gesture}>
        <View
          className="absolute inset-0"
          accessible
          accessibilityRole="button"
          accessibilityLabel={t("mobile.community.post.open", { name: post.author.name })}
          accessibilityHint={t("mobile.community.immersive.hint")}
          accessibilityActions={[
            {
              name: "activate",
              label: t("mobile.community.comments.open", { count: post.commentCount }),
            },
            { name: "longpress", label: t("mobile.community.menu.open") },
          ]}
          onAccessibilityAction={(e) => {
            if (e.nativeEvent.actionName === "longpress") onMenu(post);
            else router.push({ pathname: "/community/[id]", params: { id: post.id } });
          }}
        >
          {onMedia ? (
            <MediaCarousel media={post.media} fill active={active} />
          ) : (
            <View className="flex-1 justify-center gap-4 bg-surface-secondary px-8 pb-40 pt-16">
              <View className="h-1 w-12 rounded-full bg-accent" />
              {post.body ? (
                <Text className="font-heading-semibold text-3xl leading-10 text-foreground">
                  {post.body}
                </Text>
              ) : null}
              {post.sharedPost ? <SharedEmbed shared={post.sharedPost} /> : null}
            </View>
          )}
          <HeartBurst burst={burst} />
        </View>
      </GestureDetector>

      {/* Bottom scrim: author, audience, caption. Leaves the rail's side free. */}
      <View
        pointerEvents="box-none"
        className={`absolute inset-x-0 bottom-0 gap-2 pe-20 ps-4 pt-10 ${onMedia ? "bg-black/55" : ""}`}
        style={{ paddingBottom: Math.max(insets.bottom, 12) + 8 }}
      >
        <HeldNotice post={post} />
        <View className="flex-row items-center gap-2.5" pointerEvents="none">
          <AuthorAvatar author={post.author} className="size-9" />
          <View className="flex-1">
            <Text className={`font-body-semibold text-base ${ink}`} numberOfLines={1}>
              {post.author.name}
            </Text>
            <View className="flex-row items-center gap-1.5">
              <Icon
                as={Users}
                size={12}
                color={onMedia ? "foreground" : "muted"}
                rawColor={onMedia ? "white" : undefined}
              />
              <Text className={`flex-1 font-body text-xs ${inkMuted}`} numberOfLines={1}>
                {post.audience.label} · {relativeFromNow(post.createdAt)}
              </Text>
            </View>
          </View>
        </View>
        {onMedia && post.body ? (
          <Text className="font-body text-sm text-white" numberOfLines={4}>
            {post.body}
          </Text>
        ) : null}
        {post.taggedAthletes.length ? (
          <Text className={`font-body text-xs ${inkMuted}`} numberOfLines={1}>
            {t("mobile.community.with", {
              names: post.taggedAthletes.map((a) => a.name).join(", "),
            })}
          </Text>
        ) : null}
      </View>

      {/* Action rail, trailing edge. */}
      <View
        className="absolute end-3 gap-4"
        style={{ bottom: Math.max(insets.bottom, 12) + 16 }}
        accessibilityRole="toolbar"
      >
        <RailButton
          testID={`${id}.react`}
          glyph={mine ?? quick}
          label={
            mine
              ? t("mobile.community.react.remove", { emoji: mine, count: total })
              : t("mobile.community.react.add", { emoji: quick, count: total })
          }
          count={total}
          selected={!!mine}
          disabled={!post.canReact}
          onMedia={onMedia}
          onPress={() => react("post", post.id, mine ?? quick, post.reactions)}
        />
        <RailButton
          testID={`${id}.react.more`}
          icon={SmilePlus}
          label={t("mobile.community.react.more")}
          disabled={!post.canReact}
          onMedia={onMedia}
          onPress={() =>
            router.push({
              pathname: "/community/emoji",
              params: { targetType: "post", targetId: post.id, current: mine ?? "" },
            })
          }
        />
        <RailButton
          testID={`${id}.comments`}
          icon={MessageCircle}
          label={t("mobile.community.comments.open", { count: post.commentCount })}
          count={post.commentCount}
          onMedia={onMedia}
          onPress={() =>
            router.push({ pathname: "/community/comments", params: { postId: post.id } })
          }
        />
        {post.canShare ? (
          <RailButton
            testID={`${id}.share`}
            icon={Share2}
            label={t("mobile.community.menu.share")}
            onMedia={onMedia}
            onPress={() =>
              router.push({ pathname: "/community/share", params: { postId: post.id } })
            }
          />
        ) : null}
        <RailButton
          testID={`${id}.menu`}
          icon={EllipsisVertical}
          label={t("mobile.community.menu.open")}
          onMedia={onMedia}
          onPress={() => onMenu(post)}
        />
      </View>
    </View>
  );
}
