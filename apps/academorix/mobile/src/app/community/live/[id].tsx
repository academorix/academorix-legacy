import type { CommunityAuthor } from "@academorix/api";
import { useTrack } from "@academorix/analytics/native";
import { useCommunityComments, useEndLiveSession, useLiveSession } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Button } from "heroui-native";
import { router, Stack, useLocalSearchParams, type ErrorBoundaryProps } from "expo-router";
import { Flag, SquareX, Video, X, type LucideIcon } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AuthorAvatar } from "@/src/components/community/post-card";
import { PersonAvatar } from "@/src/components/ui/person-avatar";
import { ClipPlayer } from "@/src/components/community/clip-player";
import { CommentComposer, usePendingComments } from "@/src/components/community/comments";
import { myReaction } from "@/src/components/community/hooks";
import { LiveStatePill } from "@/src/components/community/live-pill";
import { liveRoomId } from "@/src/components/community/live-room";
import { useCommunityOn } from "@/src/components/community/on";
import { ReactButton, ReactionSummary, useFloaters } from "@/src/components/community/reaction-ui";
import { toastFailure } from "@/src/components/commerce/feedback";
import { Icon } from "@/src/components/ui/icon";
import { MessageScreen } from "@/src/components/ui/message-screen";
import { QueryState } from "@/src/components/ui/screen";
import { playCommunitySound } from "@/src/functions/community-sound.function";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { reportError } from "@/src/functions/error-reporting.function";
import { useReducedMotion } from "@/src/components/motion/motion";
import { useToast } from "@/src/functions/toast.function";
import { memberText } from "@/src/functions/member-text.function";

function Rail({
  icon,
  label,
  onPress,
  testID,
  danger,
  disabled,
  hint,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  testID: string;
  danger?: boolean;
  /** Not usable right now (offline): dimmed, not pressable. */
  disabled?: boolean;
  hint?: string;
}) {
  return (
    <Button
      isIconOnly
      variant="ghost"
      testID={testID}
      accessibilityLabel={label}
      {...(hint ? { accessibilityHint: hint } : {})}
      isDisabled={!!disabled}
      hitSlop={6}
      onPress={onPress}
      className={`size-11 min-h-11 min-w-11 rounded-full ${danger ? "border border-danger" : ""}`}
      background={<Button.Background className="rounded-full bg-black/50" />}
    >
      <Icon as={icon} size={22} rawColor="white" />
    </Button>
  );
}

/*
 * A live session, in the immersive style: a full-bleed player (expo-video, Cloudflare Stream HLS; a
 * neutral card while there is no playback URL), live comments floating over the lower
 * third, a reaction burst, and a report button that is always visible to a viewer.
 */
function LiveRoom({ liveId }: { liveId: Id<"communityLive"> }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const insets = useSafeAreaInsets();
  const track = useTrack();
  const on = useCommunityOn();
  const session = useLiveSession(liveId, on);
  const comments = useCommunityComments(
    session.data ? { targetType: "live", targetId: liveId } : null,
    { live: session.data?.state === "live", enabled: on },
  );
  const end = useEndLiveSession();
  const online = useIsOnline();
  const joined = useRef(false);
  const [composerH, setComposerH] = useState(80);
  const pending = usePendingComments();
  const reduce = useReducedMotion();
  const stream = useFloaters();
  const prevReactions = useRef<Map<string, number> | null>(null);
  const prevMine = useRef<string | null>(null);

  // When the total grows between polls, stream the emoji that increased up the trailing edge.
  const liveReactions = session.data?.reactions;
  useEffect(() => {
    if (!liveReactions) return;
    const now = new Map(liveReactions.map((r) => [r.emoji, r.count]));
    const mineNow = myReaction(liveReactions);
    const before = prevReactions.current;
    if (before) {
      for (const [emoji, count] of now) {
        // My own tap already floats from the button: do not count it twice.
        const own = mineNow === emoji && prevMine.current !== emoji ? 1 : 0;
        const delta = count - (before.get(emoji) ?? 0) - own;
        if (delta > 0)
          stream.spawn(emoji, { count: Math.min(delta, 6), size: 26, rise: 220, spread: 14 });
      }
    }
    prevReactions.current = now;
    prevMine.current = mineNow;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveReactions]);

  const state = session.data?.state;
  useEffect(() => {
    if (!state || state === "scheduled" || joined.current) return;
    joined.current = true;
    track("community_live_joined", { state: state === "live" ? "live" : "replay" });
    if (state === "live") playCommunitySound("liveStart");
  }, [state, track]);

  const flat: {
    id: string;
    name: string;
    body: string;
    pending: boolean;
    canReport: boolean;
    author: CommunityAuthor | null;
  }[] = [
    ...(comments.data ?? [])
      .flatMap((c) => [c, ...c.replies])
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((c) => ({
        id: c.id as string,
        name: c.author.name,
        body: c.body,
        pending: false,
        author: c.author,
        canReport: c.canReport,
      })),
    ...pending.pending.map((p) => ({
      id: p.key,
      name: t("mobile.community.comments.you"),
      body: p.body,
      pending: true,
      author: null,
      canReport: false,
    })),
  ].slice(-6);

  return (
    <>
      {/* Not showing the room (loading, or gone for this member after their own report): the
          header and its back button return, since the room's own close button is not there. */}
      {session.data === undefined ? <Stack.Screen options={{ headerShown: true }} /> : null}
      <QueryState query={session} title={t("mobile.queryState.title.liveSession")}>
        {(s) => {
          return (
            <View className="flex-1 bg-black" testID="community.live.screen">
              <Stack.Screen options={{ headerShown: false }} />
              {/* Player area: the stream or replay (a signed HLS URL that lasts 15 minutes); a neutral card while it is not ready. */}
              {s.playback && s.state !== "scheduled" ? (
                <View className="absolute inset-0 bg-black">
                  <ClipPlayer
                    url={s.playback.url}
                    expiresAt={s.playback.expiresAt}
                    live={s.state === "live"}
                    active
                    loop={false}
                    controlsTop={insets.top + 56 + 108}
                    testID="community.live.player"
                    onPlaybackError={() => void session.refetch()}
                  />
                </View>
              ) : (
                <View className="absolute inset-0 items-center justify-center bg-surface-secondary px-8">
                  <View
                    testID="community.live.placeholder"
                    className="items-center gap-3 rounded-md border border-border bg-surface p-6"
                    accessible
                    accessibilityLabel={
                      s.paused
                        ? t("mobile.community.live.paused")
                        : t("mobile.community.live.noPlayer")
                    }
                  >
                    <Icon as={Video} size={32} color="muted" />
                    <Text className="text-center font-heading-semibold text-lg text-foreground">
                      {s.paused
                        ? t("mobile.community.live.paused")
                        : t("mobile.community.live.noPlayer")}
                    </Text>
                    <Text className="text-center font-body text-sm text-muted">
                      {s.paused
                        ? t("mobile.community.live.pausedBody")
                        : t("mobile.community.live.noPlayerBody")}
                    </Text>
                  </View>
                </View>
              )}

              {/* Top: the host, a LIVE pill, the audience and a close button. */}
              <View
                className="absolute inset-x-0 top-0 flex-row items-center gap-3 bg-black/45 px-4 pb-3"
                style={{ paddingTop: insets.top + 8 }}
              >
                <View pointerEvents="none" className="flex-1 flex-row items-center gap-3">
                  <PersonAvatar
                    kind="staff"
                    name={s.startedByName}
                    publicId={s.id}
                    className="size-11"
                  />
                  <View className="flex-1 gap-0.5">
                    <View className="flex-row items-center gap-2">
                      <Text
                        className="shrink font-body-bold text-base text-white"
                        numberOfLines={1}
                      >
                        {memberText(s.startedByName)}
                      </Text>
                      {/* Paused for review never reads as live (walkthrough defect 8). */}
                      <LiveStatePill state={s.state} paused={s.paused} />
                    </View>
                    <Text className="font-body text-xs text-white/90" numberOfLines={1}>
                      {memberText(s.audience.label)}
                    </Text>
                    <Text className="font-heading-semibold text-sm text-white" numberOfLines={1}>
                      {memberText(s.title)}
                    </Text>
                  </View>
                </View>
                <Button
                  isIconOnly
                  variant="ghost"
                  testID="community.live.close"
                  accessibilityLabel={t("mobile.community.live.close")}
                  hitSlop={8}
                  onPress={() => router.back()}
                  className="size-11 min-h-11 min-w-11 rounded-full"
                  background={<Button.Background className="rounded-full bg-black/50" />}
                >
                  <Icon as={X} size={22} rawColor="white" />
                </Button>
              </View>

              {/*
                The safeguarding lead still gets the video of a paused stream: this says it is
                paused, and that nobody else is watching (walkthrough defect 9).
              */}
              {s.paused && s.playback ? (
                <View
                  testID="community.live.pausedNotice"
                  accessible
                  accessibilityRole="alert"
                  accessibilityLabel={`${t("mobile.community.live.paused")}. ${t("mobile.community.live.pausedLead")}`}
                  className="absolute inset-x-4 gap-0.5 rounded-md bg-black/75 p-3"
                  style={{ top: insets.top + 96 }}
                >
                  <Text className="font-body-bold text-sm text-white">
                    {t("mobile.community.live.paused")}
                  </Text>
                  <Text className="font-body text-sm text-white/90">
                    {t("mobile.community.live.pausedLead")}
                  </Text>
                </View>
              ) : null}

              {/* Live comments float up the lower third, newest at the bottom, the oldest fading out. */}
              {/* Long-press a comment to report it (every comment has Report, also here). */}
              <View
                pointerEvents="box-none"
                className="absolute inset-x-0 gap-1.5 pe-20 ps-4"
                style={{ bottom: composerH + 8 }}
              >
                {flat.map((c, i) => (
                  <Animated.View
                    key={c.id}
                    entering={reduce ? undefined : FadeInDown.duration(260)}
                    style={{ opacity: c.pending ? 0.55 : 0.35 + 0.65 * ((i + 1) / flat.length) }}
                    className="self-start"
                  >
                    <Pressable
                      disabled={!c.canReport}
                      testID={`community.live.comment.${c.id}`}
                      accessibilityRole={c.canReport ? "button" : undefined}
                      accessibilityLabel={`${c.name}: ${c.body}`}
                      accessibilityHint={
                        c.canReport ? t("mobile.community.live.reportCommentHint") : undefined
                      }
                      accessibilityActions={
                        c.canReport
                          ? [{ name: "longpress", label: t("mobile.community.menu.report") }]
                          : undefined
                      }
                      onAccessibilityAction={() =>
                        router.push({
                          pathname: "/community/report",
                          params: { targetType: "comment", targetId: c.id, kind: "comment" },
                        })
                      }
                      onLongPress={() => {
                        void Haptics.selectionAsync();
                        router.push({
                          pathname: "/community/report",
                          params: { targetType: "comment", targetId: c.id, kind: "comment" },
                        });
                      }}
                      className="flex-row items-start gap-2"
                    >
                      {c.author ? (
                        <AuthorAvatar author={c.author} className="size-8" />
                      ) : (
                        <PersonAvatar
                          kind="athlete"
                          name={c.name}
                          publicId={c.id}
                          className="size-8"
                        />
                      )}
                      <View className="shrink rounded-2xl bg-black/50 px-3 py-1.5">
                        <Text className="font-body-bold text-xs text-white/90">
                          {memberText(c.name)}
                        </Text>
                        <Text className="font-body text-sm text-white">{memberText(c.body)}</Text>
                      </View>
                    </Pressable>
                  </Animated.View>
                ))}
              </View>

              <View
                className="absolute end-3 gap-3.5"
                style={{ bottom: composerH + 16 }}
                accessibilityRole="toolbar"
              >
                {/* No reactions while paused: the server refuses them (walkthrough defect 8). */}
                {s.paused ? null : (
                  <View className="items-center gap-1">
                    <ReactButton
                      testID="community.live.react"
                      targetType="live"
                      targetId={s.id}
                      reactions={s.reactions}
                      onMedia
                    />
                    <ReactionSummary testID="community.live" reactions={s.reactions} onMedia />
                  </View>
                )}
                {s.canReport ? (
                  <Rail
                    testID="community.live.report"
                    icon={Flag}
                    label={t("mobile.community.menu.report")}
                    onPress={() =>
                      router.push({
                        pathname: "/community/report",
                        params: { targetType: "live", targetId: s.id, kind: "live" },
                      })
                    }
                  />
                ) : null}
                {s.canEnd ? (
                  <Rail
                    testID="community.live.end"
                    icon={SquareX}
                    danger
                    disabled={!online}
                    {...(!online ? { hint: t("mobile.offline.needsConnection") } : {})}
                    label={t("mobile.community.live.end")}
                    onPress={() =>
                      Alert.alert(
                        t("mobile.community.live.endTitle"),
                        t("mobile.community.live.endBody"),
                        [
                          { text: t("mobile.community.cancel"), style: "cancel" },
                          {
                            text: t("mobile.community.live.end"),
                            style: "destructive",
                            onPress: () =>
                              void end
                                .mutateAsync({ liveId: s.id })
                                .then(() => {
                                  void Haptics.notificationAsync(
                                    Haptics.NotificationFeedbackType.Warning,
                                  );
                                  toast.show({ label: t("mobile.community.live.ended") });
                                })
                                .catch((e: unknown) => {
                                  toastFailure(toast, t("mobile.feedback.wentWrong"), e);
                                }),
                          },
                        ],
                      )
                    }
                  />
                ) : null}
              </View>

              {/* The emoji stream, up the trailing edge. */}
              <View
                pointerEvents="none"
                className="absolute end-6 w-0"
                style={{ bottom: composerH + 16 + 150, height: 0 }}
              >
                {stream.element}
              </View>

              <View
                className="absolute inset-x-0 bottom-0 bg-black/60 px-4 pt-3"
                onLayout={(e) => setComposerH(e.nativeEvent.layout.height)}
                style={{ paddingBottom: insets.bottom + 8 }}
              >
                {s.state === "ended" ? (
                  <Text className="font-body text-sm text-white/90">
                    {t("mobile.community.live.endedNote")}
                  </Text>
                ) : (
                  <>
                    {comments.isError ? (
                      <View
                        testID="community.live.commentsPaused"
                        accessibilityRole="alert"
                        className="mb-2 self-start rounded-full bg-black/60 px-3 py-1"
                      >
                        <Text className="font-body text-xs text-white">
                          {t("mobile.community.state.commentsPaused")}
                        </Text>
                      </View>
                    ) : null}
                    <CommentComposer
                      target={{ targetType: "live", targetId: s.id }}
                      canComment={s.canComment}
                      pending={pending}
                      pill
                      blockedText={null}
                    />
                  </>
                )}
              </View>
            </View>
          );
        }}
      </QueryState>
    </>
  );
}

/*
 * The route (walkthrough defect 7, COM-14): a "live now" push tapped while the arrival journey is
 * open, or a link with no usable id, or the community switched off for this academy, shows a calm
 * message with a way back; the room itself only mounts with a valid id and the module on. The
 * route's `ErrorBoundary` below catches anything the room still throws (a native player that
 * can't start), so the journey underneath is never taken down with it.
 */
export default function LiveSession() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const liveId = liveRoomId(id);
  const on = useCommunityOn();
  if (!on)
    return (
      <MessageScreen
        shell="plain"
        calm
        testID="community.live.off"
        illustration="error"
        title={t("mobile.queryState.notAvailable.title")}
        description={t("mobile.queryState.notAvailable.description")}
        action={{
          label: t("mobile.queryState.back"),
          testID: "community.live.off.back",
          onPress: () => (router.canGoBack() ? router.back() : router.replace("/")),
        }}
      />
    );
  if (liveId === null)
    return (
      <MessageScreen
        shell="plain"
        calm
        testID="community.live.invalid"
        illustration="error"
        title={t("mobile.queryState.notFound.title")}
        description={t("mobile.queryState.notFound.description")}
        action={{
          label: t("mobile.queryState.back"),
          testID: "community.live.invalid.back",
          onPress: () => (router.canGoBack() ? router.back() : router.replace("/")),
        }}
      />
    );
  return <LiveRoom liveId={liveId as Id<"communityLive">} />;
}

/** A calm state instead of a crash: the room failed to draw; try again or go back. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const { t } = useI18n();
  // This boundary catches before the root one, so report it here (a value-free context only).
  useEffect(() => {
    reportError(error, { area: "community.live" });
  }, [error]);
  return (
    <MessageScreen
      shell="plain"
      calm
      testID="community.live.failed"
      illustration="error"
      title={t("mobile.queryState.error.title")}
      description={t("mobile.queryState.error.server")}
      action={{
        label: t("mobile.queryState.retry"),
        testID: "community.live.failed.retry",
        onPress: () => void retry(),
      }}
      secondaryAction={{
        label: t("mobile.queryState.back"),
        testID: "community.live.failed.back",
        onPress: () => (router.canGoBack() ? router.back() : router.replace("/")),
      }}
    />
  );
}
