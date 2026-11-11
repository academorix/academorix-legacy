import { useTrack } from "@academorix/analytics/native";
import { useCommunityComments, useEndLiveSession, useLiveSession } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Flag, Radio, SmilePlus, SquareX, Video, type LucideIcon } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ClipPlayer } from "@/components/community/clip-player";
import { CommentComposer } from "@/components/community/comments";
import { HeartBurst } from "@/components/community/heart-burst";
import { myReaction, useReact } from "@/components/community/hooks";
import { errorText } from "@/components/safety/labels";
import { Icon } from "@/components/ui/icon";
import { QueryState } from "@/components/ui/screen";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

function Rail({
  icon,
  glyph,
  label,
  count,
  onPress,
  testID,
  selected,
  danger,
}: {
  icon?: LucideIcon;
  glyph?: string;
  label: string;
  count?: number;
  onPress: () => void;
  testID: string;
  selected?: boolean;
  danger?: boolean;
}) {
  return (
    <View className="items-center gap-1">
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: !!selected }}
        hitSlop={6}
        onPress={onPress}
        className={`size-12 items-center justify-center rounded-full border bg-black/45 ${
          danger ? "border-danger" : "border-white/60"
        } ${selected ? "border-2" : ""}`}
      >
        {glyph ? <Text className="text-2xl">{glyph}</Text> : null}
        {icon ? <Icon as={icon} size={22} rawColor="white" /> : null}
      </Pressable>
      {count !== undefined ? (
        <Text className="font-body-semibold text-xs text-white">{count}</Text>
      ) : null}
    </View>
  );
}

/*
 * A live session, in the immersive style: a full-bleed player (expo-video, Cloudflare Stream HLS; a
 * neutral card while there is no playback URL), live comments floating over the lower
 * third, a reaction burst, and a report button that is always visible to a viewer.
 */
export default function LiveSession() {
  const { t } = useI18n();
  const { toast } = useToast();
  const insets = useSafeAreaInsets();
  const track = useTrack();
  const { id } = useLocalSearchParams<{ id: string }>();
  const liveId = id as Id<"communityLive">;
  const session = useLiveSession(liveId);
  const comments = useCommunityComments(
    session.data ? { targetType: "live", targetId: liveId } : null,
    { live: session.data?.state === "live" },
  );
  const end = useEndLiveSession();
  const { react, quick } = useReact();
  const [burst, setBurst] = useState(0);
  const joined = useRef(false);

  const state = session.data?.state;
  useEffect(() => {
    if (!state || state === "scheduled" || joined.current) return;
    joined.current = true;
    track("community_live_joined", { state: state === "live" ? "live" : "replay" });
  }, [state, track]);

  const flat = (comments.data ?? [])
    .flatMap((c) => [c, ...c.replies])
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(-6);

  return (
    <QueryState query={session}>
      {(s) => {
        const mine = myReaction(s.reactions);
        const total = s.reactions.reduce((n, r) => n + r.count, 0);
        return (
          <View className="flex-1 bg-black" testID="community.live.screen">
            <Stack.Screen options={{ title: s.title }} />
            {/* Player area: the stream or replay (a signed HLS URL, at most an hour); a neutral card while it is not ready. */}
            {s.playback && s.state !== "scheduled" ? (
              <View className="absolute inset-0 bg-black">
                <ClipPlayer
                  url={s.playback.url}
                  active
                  loop={false}
                  controlsBottom={insets.bottom + 140}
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
                  accessibilityLabel={t("mobile.community.live.noPlayer")}
                >
                  <Icon as={Video} size={32} color="muted" />
                  <Text className="text-center font-heading-semibold text-lg text-foreground">
                    {t("mobile.community.live.noPlayer")}
                  </Text>
                  <Text className="text-center font-body text-sm text-muted">
                    {t("mobile.community.live.noPlayerBody")}
                  </Text>
                </View>
              </View>
            )}
            <HeartBurst burst={burst} />

            <View
              pointerEvents="none"
              className="absolute inset-x-0 top-0 gap-1 bg-black/45 px-4 pb-3"
              style={{ paddingTop: insets.top + 56 }}
            >
              <View className="flex-row items-center gap-2">
                <View className="flex-row items-center gap-1 rounded-full bg-danger px-2.5 py-1">
                  <Icon as={Radio} size={12} rawColor="white" />
                  <Text className="font-body-bold text-xs text-white">
                    {t(`mobile.community.live.state.${s.state}`)}
                  </Text>
                </View>
                <Text className="flex-1 font-body text-xs text-white/80" numberOfLines={1}>
                  {s.audience.label} ·{" "}
                  {t("mobile.community.live.startedBy", { name: s.startedByName })}
                </Text>
              </View>
              <Text className="font-heading-semibold text-lg text-white" numberOfLines={2}>
                {s.title}
              </Text>
            </View>

            {/* Live comments float over the lower third; the rail sits on the end side. */}
            <View
              pointerEvents="none"
              className="absolute inset-x-0 gap-1.5 pe-20 ps-4"
              style={{ bottom: insets.bottom + 84 }}
            >
              {flat.map((c) => (
                <View key={c.id} className="self-start rounded-md bg-black/50 px-3 py-1.5">
                  <Text className="font-body text-sm text-white">
                    <Text className="font-body-bold">{c.author.name} </Text>
                    {c.body}
                  </Text>
                </View>
              ))}
            </View>

            <View
              className="absolute end-3 gap-4"
              style={{ bottom: insets.bottom + 92 }}
              accessibilityRole="toolbar"
            >
              <Rail
                testID="community.live.react"
                glyph={mine ?? quick}
                count={total}
                selected={!!mine}
                label={
                  mine
                    ? t("mobile.community.react.remove", { emoji: mine, count: total })
                    : t("mobile.community.react.add", { emoji: quick, count: total })
                }
                onPress={() => {
                  setBurst((b) => b + 1);
                  react("live", s.id, mine ?? quick, s.reactions);
                }}
              />
              <Rail
                testID="community.live.react.more"
                icon={SmilePlus}
                label={t("mobile.community.react.more")}
                onPress={() =>
                  router.push({
                    pathname: "/community/emoji",
                    params: { targetType: "live", targetId: s.id, current: mine ?? "" },
                  })
                }
              />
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
                                void Haptics.notificationAsync(
                                  Haptics.NotificationFeedbackType.Error,
                                );
                                toast.show({ variant: "danger", label: errorText(t, e) });
                              }),
                        },
                      ],
                    )
                  }
                />
              ) : null}
            </View>

            <View
              className="absolute inset-x-0 bottom-0 bg-background/95 px-4 pt-3"
              style={{ paddingBottom: insets.bottom + 8 }}
            >
              {s.state === "ended" ? (
                <Text className="font-body text-sm text-muted">
                  {t("mobile.community.live.endedNote")}
                </Text>
              ) : (
                <CommentComposer
                  target={{ targetType: "live", targetId: s.id }}
                  canComment={s.canComment}
                  blockedText={null}
                />
              )}
            </View>
          </View>
        );
      }}
    </QueryState>
  );
}
