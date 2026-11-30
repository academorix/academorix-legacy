import { useEvent } from "expo";
import { router } from "expo-router";
import type * as ExpoVideo from "expo-video";

import { expoVideo } from "@/src/functions/community-native.function";
import { Pause, Play, Volume2, VolumeX, X } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, Text, View, useWindowDimensions } from "react-native";

import { ChromeIconButton } from "@/src/components/story/chrome";
import { AlwaysDark } from "@/src/components/story/dark";
import { clearClipHandoff, peekClipHandoff } from "@/src/functions/clip-handoff.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";
import { UpdateForVideo } from "@/src/components/community/clip-player";

// Read only on a binary that has the native module (callers check `expoVideo` first).
const VideoView = expoVideo?.VideoView as typeof ExpoVideo.VideoView;
const useVideoPlayer = expoVideo?.useVideoPlayer as typeof ExpoVideo.useVideoPlayer;

/*
 * Full-screen player for a landscape clip (spec 055), always dark. `expo-screen-orientation` is not a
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

  const status = useEvent(player, "statusChange", { status: player.status });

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

  if (!handoff) return <View className="flex-1 bg-night" />;
  return (
    <View className="flex-1 bg-night" testID="community.player">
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
        {status.status === "loading" ? (
          <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
            <ActivityIndicator
              testID="community.player.buffering"
              color="white"
              accessibilityLabel={t("mobile.community.state.clipBuffering")}
            />
          </View>
        ) : null}
        {status.status === "error" ? (
          <View
            pointerEvents="none"
            testID="community.player.failed"
            accessibilityRole="alert"
            className="absolute inset-0 items-center justify-center px-6"
          >
            <Text className="rounded-md bg-black/60 px-3 py-2 text-center font-body text-sm text-white">
              {t("mobile.community.state.clipFailed")}
            </Text>
          </View>
        ) : null}
        <View className="absolute end-4 top-4">
          <ChromeIconButton
            testID="community.player.close"
            icon={X}
            label={t("mobile.community.clip.closeFullScreen")}
            onPress={() => {
              void Haptics.selectionAsync();
              close();
            }}
          />
        </View>
        <View className="absolute inset-x-4 bottom-4 gap-3">
          <View className="flex-row items-center gap-3">
            <ChromeIconButton
              testID="community.player.play"
              icon={playing ? Pause : Play}
              label={playing ? t("mobile.community.clip.pause") : t("mobile.community.clip.play")}
              onPress={() => setPlaying((p) => !p)}
            />
            <ChromeIconButton
              testID="community.player.sound"
              icon={muted ? VolumeX : Volume2}
              label={
                muted ? t("mobile.community.clip.soundOn") : t("mobile.community.clip.soundOff")
              }
              onPress={() => setMuted((m) => !m)}
            />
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
              className="h-1.5 flex-1 overflow-hidden rounded-full bg-chalk/30"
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
  return <AlwaysDark>{expoVideo ? <NativeClipFullScreen /> : <UpdateForVideo />}</AlwaysDark>;
}
