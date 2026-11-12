import type { CommunityPostView } from "@academorix/api";
import { router } from "expo-router";
import { EllipsisVertical, MessageCircle, Share2, type LucideIcon } from "lucide-react-native";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/ui/icon";
import { relativeFromNow } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { memberText } from "@/lib/member-text";

import { AudienceGlyph } from "./audience-glyph";
import { useReact } from "./hooks";
import { MediaCarousel } from "./media";
import { HeldNotice, SharedEmbed } from "./post-card";
import { FollowAvatar } from "./follow-avatar";
import { ReactButton, ReactionSummary, RollingCount, useFloaters } from "./reaction-ui";

/** One round button of the action rail. Over media it is a dark disc with a white glyph. */
function RailButton({
  icon,
  label,
  count,
  onPress,
  onMedia,
  testID,
}: {
  icon: LucideIcon;
  label: string;
  count?: number;
  onPress: () => void;
  onMedia: boolean;
  testID: string;
}) {
  return (
    <View className="items-center gap-1">
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        hitSlop={6}
        onPress={onPress}
        className={`size-12 items-center justify-center rounded-full border ${
          onMedia ? "border-white/60 bg-black/45" : "border-border bg-surface"
        }`}
      >
        <Icon as={icon} size={22} color="foreground" rawColor={onMedia ? "white" : undefined} />
      </Pressable>
      {count !== undefined ? (
        <View className={onMedia ? "rounded-full bg-black/55 px-2 py-0.5" : ""}>
          <RollingCount
            value={count}
            className={`font-body-semibold text-xs ${onMedia ? "text-white" : "text-foreground"}`}
          />
        </View>
      ) : null}
    </View>
  );
}

/** A caption of at most three lines with "more" / "less". */
function Caption({ body, testID }: { body: string; testID: string }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const [lines, setLines] = useState(0);
  const long = lines > 2 || body.length > 100;
  const text = (
    <Text
      className="font-body text-sm text-white"
      numberOfLines={expanded ? undefined : 2}
      onTextLayout={(e) => setLines(e.nativeEvent.lines.length)}
    >
      {memberText(body)}
    </Text>
  );
  return (
    <View className="gap-0.5">
      {expanded ? <ScrollView style={{ maxHeight: 160 }}>{text}</ScrollView> : text}
      {long ? (
        <Pressable
          testID={`${testID}.more`}
          accessibilityRole="button"
          accessibilityLabel={
            expanded ? t("mobile.community.caption.less") : t("mobile.community.caption.more")
          }
          accessibilityState={{ expanded }}
          hitSlop={8}
          onPress={() => setExpanded((v) => !v)}
          className="self-start"
        >
          <Text className="font-body-semibold text-sm text-white/80">
            {expanded ? t("mobile.community.caption.less") : t("mobile.community.caption.more")}
          </Text>
        </Pressable>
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
  topInset,
  active,
  onMenu,
}: {
  post: CommunityPostView;
  height: number;
  /** Space the floating filter bar takes from the top edge. */
  topInset: number;
  /** This is the visible page: its clip plays. */
  active: boolean;
  onMenu: (post: CommunityPostView) => void;
}) {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const { react, quick } = useReact();
  const tapFloaters = useFloaters();
  const [taps, setTaps] = useState(0);
  const [tapAt, setTapAt] = useState({ x: 0, y: 0 });
  const onMedia = post.media.length > 0;
  const id = `community.post.${post.id}`;

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .runOnJS(true)
    .onEnd((e, ok) => {
      if (!ok || !post.canReact) return;
      setTapAt({ x: e.x, y: e.y });
      tapFloaters.spawn(quick, { count: 3, size: 64, rise: 150, spread: 40 });
      react("post", post.id, quick, post.reactions, { onlyAdd: true });
    });
  const singleTap = Gesture.Tap()
    .numberOfTaps(1)
    .runOnJS(true)
    .onEnd((_e, ok) => {
      if (ok && post.media.some((m) => m.kind === "video")) setTaps((n) => n + 1);
    });
  const longPress = Gesture.LongPress()
    .minDuration(450)
    .runOnJS(true)
    .onStart(() => onMenu(post));
  const gesture = Gesture.Exclusive(doubleTap, singleTap, longPress);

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
            <MediaCarousel
              media={post.media}
              fill
              active={active}
              tapCount={taps}
              overlayTop={topInset + 8}
            />
          ) : (
            <View
              className="flex-1 justify-center gap-4 bg-surface-secondary ps-8 pe-24"
              style={{ paddingTop: topInset, paddingBottom: insets.bottom + 150 }}
            >
              <View className="h-1 w-12 rounded-full bg-accent" />
              {post.body ? (
                <Text className="font-heading-semibold text-3xl leading-10 text-foreground">
                  {memberText(post.body)}
                </Text>
              ) : null}
              {post.sharedPost ? <SharedEmbed shared={post.sharedPost} /> : null}
            </View>
          )}
          <View
            pointerEvents="none"
            style={{ position: "absolute", left: tapAt.x, top: tapAt.y, width: 0, height: 0 }}
          >
            {tapFloaters.element}
          </View>
        </View>
      </GestureDetector>

      {/* Bottom scrim: author, audience, caption. Leaves the rail's side free. */}
      <View
        pointerEvents="box-none"
        className={`absolute inset-x-0 bottom-0 gap-2 pe-20 ps-4 pt-10 ${onMedia ? "bg-black/55" : ""}`}
        style={{ paddingBottom: Math.max(insets.bottom, 12) + 8 }}
      >
        <HeldNotice post={post} />
        <Text className={`font-body-bold text-base ${ink}`} numberOfLines={1}>
          {post.author.name}
        </Text>
        <View className="flex-row items-center gap-2" pointerEvents="none">
          <View
            className={`max-w-[70%] flex-row items-center gap-1 rounded-full px-2.5 py-1 ${
              onMedia ? "bg-black/45" : "bg-surface"
            }`}
          >
            <AudienceGlyph
              audience={post.audience}
              color={onMedia ? "foreground" : "muted"}
              {...(onMedia ? { rawColor: "white" } : {})}
            />
            <Text className={`shrink font-body-semibold text-xs ${ink}`} numberOfLines={1}>
              {post.audience.label}
            </Text>
          </View>
          <Text className={`font-body text-xs ${inkMuted}`} numberOfLines={1}>
            {relativeFromNow(post.createdAt)}
          </Text>
        </View>
        {onMedia && post.body ? <Caption body={post.body} testID={`${id}.caption`} /> : null}
        {post.taggedAthletes.length ? (
          <Text className={`font-body text-xs ${inkMuted}`} numberOfLines={1}>
            {t("mobile.community.with", {
              names: post.taggedAthletes.map((a) => a.name).join(", "),
            })}
          </Text>
        ) : null}
      </View>

      {/* Action rail, trailing edge, centred in the lower half. */}
      <View
        pointerEvents="box-none"
        className="absolute end-3 justify-center"
        style={{ top: height * 0.45, bottom: Math.max(insets.bottom, 12) + 28 }}
      >
        <View className="items-center gap-3.5" accessibilityRole="toolbar">
          <FollowAvatar testID={`${id}.follow`} author={post.author} audience={post.audience} />
          <View className="items-center gap-1">
            <ReactButton
              testID={`${id}.react`}
              targetType="post"
              targetId={post.id}
              reactions={post.reactions}
              canReact={post.canReact}
              onMedia={onMedia}
            />
            <ReactionSummary testID={id} reactions={post.reactions} onMedia={onMedia} />
          </View>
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
    </View>
  );
}
