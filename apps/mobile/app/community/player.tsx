import type * as ExpoVideo from "expo-video";
import { router } from "expo-router";
import { expoVideo } from "@/lib/community-native";
import { Pause, Play, Volume2, VolumeX, X } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { BackHandler, Pressable, View, useWindowDimensions } from "react-native";

import { Icon } from "@/components/ui/icon";
import { clearClipHandoff, peekClipHandoff } from "@/lib/clip-handoff";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useReducedMotion } from "@/lib/motion";
import { UpdateForVideo } from "@/components/community/clip-player";

// Read only on a binary that has the native module (callers check `expoVideo` first).
const VideoView = expoVideo?.VideoView as typeof ExpoVideo.VideoView;
const useVideoPlayer = expoVideo?.useVideoPlayer as typeof ExpoVideo.useVideoPlayer;

/*
 * Full-screen player for a landscape clip (spec 055). `expo-screen-orientation` is not a
 * dependency, so the app stays in portrait and the video is turned a quarter turn inside a
 * full-screen modal; the controls turn with it. Play / pause, mute, a progress bar (adjustable
 * by screen-reader swipe: +/- 10 s) and a close button; Android back closes it too. The clip
 * arrives through `lib/clip-handoff` (never a route param: it is a signed URL). With reduced
 * motion it does not autoplay.
 */
const SKIP_SECONDS = 10;

function NativeClipFullScreen() {
  const { t } = useI18n();
  const reduce = useReducedMotion();
  const { width: W, height: H } = useWindowDimensions();
  const handoff = useRef(peekClipHandoff()).current;
  const [muted, setMuted] = useState(handoff?.muted ?? false);
  const [playing, setPlaying] = useState(!reduce);
  const [progress, setProgress] = useState(0);

  const player = useVideoPlayer(handoff?.url ?? null, (p) => {
    p.loop = false;
    p.muted = handoff?.muted ?? false;
    if (handoff && handoff.at > 0) p.currentTime = handoff.at;
    if (!reduce) p.play();
  });

  const close = () => {
    clearClipHandoff();
    if (router.canGoBack()) router.back();
    else router.replace("/community");
  };
  useEffect(() => {
    if (!handoff) close();
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    player.timeUpdateEventInterval = 0.25;
    const a = player.addListener("timeUpdate", (e) => {
      const d = player.duration;
      setProgress(d > 0 ? Math.min(1, e.currentTime / d) : 0);
    });
    const b = player.addListener("playToEnd", () => setPlaying(false));
    return () => {
      a.remove();
      b.remove();
    };
  }, [player]);
  useEffect(() => {
    player.muted = muted;
  }, [muted, player]);
  useEffect(() => {
    if (playing) player.play();
    else player.pause();
  }, [playing, player]);

  const seek = (by: number) => {
    const d = player.duration;
    player.currentTime = Math.max(0, Math.min(d > 0 ? d : Infinity, player.currentTime + by));
  };

  if (!handoff) return <View className="flex-1 bg-black" />;
  return (
    <View className="flex-1 bg-black" testID="community.player">
      <View
        style={{
          position: "absolute",
          width: H,
          height: W,
          left: (W - H) / 2,
          top: (H - W) / 2,
          transform: [{ rotate: "90deg" }],
        }}
      >
        <VideoView
          player={player}
          nativeControls={false}
          contentFit="contain"
          allowsPictureInPicture={false}
          style={{ width: "100%", height: "100%" }}
          accessibilityLabel={t("mobile.community.media.clip")}
        />
        <Pressable
          testID="community.player.close"
          accessibilityRole="button"
          accessibilityLabel={t("mobile.community.clip.closeFullScreen")}
          hitSlop={10}
          onPress={() => {
            void Haptics.selectionAsync();
            close();
          }}
          className="absolute end-4 top-4 size-11 items-center justify-center rounded-full bg-black/60"
        >
          <Icon as={X} size={22} rawColor="white" />
        </Pressable>
        <View className="absolute inset-x-4 bottom-4 gap-3">
          <View className="flex-row items-center gap-3">
            <Pressable
              testID="community.player.play"
              accessibilityRole="button"
              accessibilityLabel={
                playing ? t("mobile.community.clip.pause") : t("mobile.community.clip.play")
              }
              hitSlop={8}
              onPress={() => setPlaying((p) => !p)}
              className="size-11 items-center justify-center rounded-full bg-black/60"
            >
              <Icon as={playing ? Pause : Play} size={22} rawColor="white" />
            </Pressable>
            <Pressable
              testID="community.player.sound"
              accessibilityRole="button"
              accessibilityLabel={
                muted ? t("mobile.community.clip.soundOn") : t("mobile.community.clip.soundOff")
              }
              hitSlop={8}
              onPress={() => setMuted((m) => !m)}
              className="size-11 items-center justify-center rounded-full bg-black/60"
            >
              <Icon as={muted ? VolumeX : Volume2} size={22} rawColor="white" />
            </Pressable>
            <View
              testID="community.player.progress"
              accessible
              accessibilityRole="adjustable"
              accessibilityLabel={t("mobile.community.clip.progress")}
              accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
              accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
              onAccessibilityAction={(e) =>
                seek(e.nativeEvent.actionName === "increment" ? SKIP_SECONDS : -SKIP_SECONDS)
              }
              className="h-1.5 flex-1 overflow-hidden rounded-full"
              style={{ backgroundColor: "rgba(255,255,255,0.3)" }}
            >
              <View className="h-full bg-accent" style={{ width: `${progress * 100}%` }} />
            </View>
          </View>
        </View>
      </View>
    </View>
  );
}

export default function ClipFullScreen() {
  if (!expoVideo) return <UpdateForVideo />;
  return <NativeClipFullScreen />;
}
