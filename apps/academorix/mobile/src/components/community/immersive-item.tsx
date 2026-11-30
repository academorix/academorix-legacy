import type { CommunityPostView } from "@academorix/api";
import { router } from "expo-router";
import { EllipsisVertical, MessageCircle, Share2, type LucideIcon } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ChromeIconButton } from "@/src/components/story/chrome";
import { AlwaysDark, useChalk } from "@/src/components/story/dark";
import { ToneGround } from "@/src/components/ui/media-stage";
import { PressableScale } from "@/src/components/ui/press";
import { exclusiveGestures, longPressGesture, tapGesture } from "@/src/functions/gestures.function";
import { relativeFromNow } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { programmeOf } from "@/src/functions/programme.function";

import { AudienceGlyph } from "./audience-glyph";
import { useReact } from "./hooks";
import { MediaCarousel } from "./media";
import { HeldNotice, SharedEmbed } from "./post-card";
import { FollowAvatar } from "./follow-avatar";
import { ReactButton, ReactionSummary, RollingCount, useFloaters } from "./reaction-ui";

/** One round button of the action rail: a dark disc with a chalk glyph, the count under it. */
function RailButton({
  icon,
  label,
  count,
  onPress,
  testID,
}: {
  icon: LucideIcon;
  label: string;
  count?: number;
  onPress: () => void;
  testID: string;
}) {
  return (
    <View className="items-center gap-1">
      <ChromeIconButton testID={testID} icon={icon} label={label} onPress={onPress} />
      {count !== undefined ? (
        <View className="rounded-full bg-ink/55 px-2 py-0.5">
          <RollingCount value={count} className="font-body-semibold text-xs text-chalk" />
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
      className="font-body text-sm text-chalk"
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
        <PressableScale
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
          <Text className="font-body-semibold text-sm text-chalk/80">
            {expanded ? t("mobile.community.caption.less") : t("mobile.community.caption.more")}
          </Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

/**
 * One post on one screen (the immersive feed), always dark. Full-bleed media (or a designed card on
 * the programme's tone ground for words only), author and caption over a bottom scrim, and a rail on the trailing edge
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
  const chalk = useChalk();
  const { react, quick } = useReact();
  const tapFloaters = useFloaters();
  const [taps, setTaps] = useState(0);
  const [tapAt, setTapAt] = useState({ x: 0, y: 0 });
  const onMedia = post.media.length > 0;
  const id = `community.post.${post.id}`;

  const doubleTap = tapGesture()
    .numberOfTaps(2)
    .runOnJS(true)
    .onEnd((e, ok) => {
      if (!ok || !post.canReact) return;
      setTapAt({ x: e.x, y: e.y });
      tapFloaters.spawn(quick, { count: 3, size: 64, rise: 150, spread: 40 });
      react("post", post.id, quick, post.reactions, { onlyAdd: true });
    });
  const singleTap = tapGesture()
    .numberOfTaps(1)
    .runOnJS(true)
    .onEnd((_e, ok) => {
      if (ok && post.media.some((m) => m.kind === "video")) setTaps((n) => n + 1);
    });
  const longPress = longPressGesture()
    .minDuration(450)
    .runOnJS(true)
    .onStart(() => onMenu(post));
  const gesture = exclusiveGestures(doubleTap, singleTap, longPress);

  const programme = post.audience.sportKey ? programmeOf(post.audience.sportKey) : undefined;

  return (
    <AlwaysDark>
      <View style={{ height }} className="bg-night" testID={id}>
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
                className="flex-1 justify-center gap-4 ps-8 pe-24"
                style={{ paddingTop: topInset, paddingBottom: insets.bottom + 150 }}
              >
                <ToneGround programme={programme} />
                <View className="h-1 w-12 rounded-full bg-accent" />
                {post.body ? (
                  <Text className="font-heading-semibold text-3xl leading-10 text-chalk">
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
          className={`absolute inset-x-0 bottom-0 gap-2 pe-20 ps-4 pt-10 ${onMedia ? "bg-ink/55" : ""}`}
          style={{ paddingBottom: Math.max(insets.bottom, 12) + 8 }}
        >
          <HeldNotice post={post} />
          <Text className="font-body-bold text-base text-chalk" numberOfLines={1}>
            {memberText(post.author.name)}
          </Text>
          <View className="flex-row items-center gap-2" pointerEvents="none">
            <View className="max-w-[70%] flex-row items-center gap-1 rounded-full bg-ink/55 px-2.5 py-1">
              <AudienceGlyph audience={post.audience} color="foreground" rawColor={chalk} />
              <Text className="shrink font-body-semibold text-xs text-chalk" numberOfLines={1}>
                {memberText(post.audience.label)}
              </Text>
            </View>
            <Text className="font-body text-xs text-chalk/80" numberOfLines={1}>
              {relativeFromNow(post.createdAt)}
            </Text>
          </View>
          {onMedia && post.body ? <Caption body={post.body} testID={`${id}.caption`} /> : null}
          {post.taggedAthletes.length ? (
            <Text className="font-body text-xs text-chalk/80" numberOfLines={1}>
              {t("mobile.community.with", {
                names: memberText(post.taggedAthletes.map((a) => a.name).join(", ")),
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
                onMedia
              />
              <ReactionSummary testID={id} reactions={post.reactions} onMedia />
            </View>
            <RailButton
              testID={`${id}.comments`}
              icon={MessageCircle}
              label={t("mobile.community.comments.open", { count: post.commentCount })}
              count={post.commentCount}
              onPress={() =>
                router.push({ pathname: "/community/comments", params: { postId: post.id } })
              }
            />
            {post.canShare ? (
              <RailButton
                testID={`${id}.share`}
                icon={Share2}
                label={t("mobile.community.menu.share")}
                onPress={() =>
                  router.push({ pathname: "/community/share", params: { postId: post.id } })
                }
              />
            ) : null}
            <RailButton
              testID={`${id}.menu`}
              icon={EllipsisVertical}
              label={t("mobile.community.menu.open")}
              onPress={() => onMenu(post)}
            />
          </View>
        </View>
      </View>
    </AlwaysDark>
  );
}
