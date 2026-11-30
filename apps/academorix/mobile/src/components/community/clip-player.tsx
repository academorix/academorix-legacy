import { communityKeys } from "@academorix/api/react";
import { useQueryClient } from "@tanstack/react-query";
import { useEvent } from "expo";
import { router, useIsFocused } from "expo-router";
import type * as ExpoVideo from "expo-video";

import { expoVideo } from "@/src/functions/community-native.function";
import { Maximize2, Pause, Play, Volume2, VolumeX } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";

import { ChromeChip, ChromeIconButton } from "@/src/components/story/chrome";
import { setClipHandoff } from "@/src/functions/clip-handoff.function";
import {
  pickPlaybackUrl,
  EXPIRY_MARGIN_MS,
  type SignedUrl,
} from "@/src/functions/clip-url.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";

// Read only on a binary that has the native module (callers check `expoVideo` first).
const VideoView = expoVideo?.VideoView as typeof ExpoVideo.VideoView;
const useVideoPlayer = expoVideo?.useVideoPlayer as typeof ExpoVideo.useVideoPlayer;

/**
 * Plays a signed HLS URL (Cloudflare Stream, ADR 0035) with `expo-video`. Autoplays muted while
 * `active` (the visible page of the immersive feed) and pauses when it leaves; with reduced motion
 * it never autoplays, the member presses play. A mute / play button is always on screen (labelled,
 * never colour alone).
 *
 * Signed URLs last a few minutes to an hour, and Cloudflare Stream signs a NEW url on every API
 * read. The player therefore keeps playing the URL it started with and moves to a newer one only
 * when playback errors or the current one is within a minute of expiring (`pickPlaybackUrl`); a
 * clip keeps its position across the switch, a live stream just reloads. When playback fails (or
 * expiry is near) the owner of the URL is asked to refetch once.
 */
function NativeClipPlayer({
  url,
  active,
  loop = true,
  className = "h-full w-full",
  controlsBottom = 12,
  controlsTop,
  testID = "community.clip",
  onPlaybackError,
  tapCount = 0,
  adaptive = false,
  expiresAt,
  live = false,
}: {
  /** When `url` stops working (ISO). Drives the switch to a newer URL near expiry. */
  expiresAt?: string | null;
  /** A live stream: a URL switch reloads instead of resuming a position. */
  live?: boolean;
  /** Each increase toggles play / pause (a tap on the media). */
  tapCount?: number;
  /** Full-screen use: landscape video sits centred on a dark backdrop, portrait covers. */
  adaptive?: boolean;
  /** Refetch whatever handed out the URL (a live session); the default refreshes the feed and stories. */
  onPlaybackError?: () => void;
  url: string;
  active: boolean;
  loop?: boolean;
  className?: string;
  /** Distance of the buttons from the bottom edge (leave room for captions and the rail). */
  controlsBottom?: number;
  /** Put the buttons this far from the top edge instead (start side), clear of a caption below. */
  controlsTop?: number;
  testID?: string;
}) {
  const { t } = useI18n();
  const reduce = useReducedMotion();
  const qc = useQueryClient();
  const [muted, setMuted] = useState(true);
  const [userPlaying, setUserPlaying] = useState(false);
  const refetched = useRef<string | null>(null);
  const focused = useIsFocused();
  const [current, setCurrent] = useState<SignedUrl>({ url, expiresAt });
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const lastTime = useRef(0);

  // The player is built once; a URL change goes through `replaceAsync` so nothing is rebuilt.
  const [first] = useState(url);
  const player = useVideoPlayer(first, (p) => {
    p.loop = loop;
    p.muted = true;
  });
  const playing = ((active && !reduce) || userPlaying) && focused;
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const lastTap = useRef(tapCount);
  useEffect(() => {
    if (tapCount === lastTap.current) return;
    lastTap.current = tapCount;
    setUserPlaying(!playingRef.current);
  }, [tapCount]);
  useEffect(() => {
    if (playing) player.play();
    else player.pause();
  }, [playing, player]);
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    player.timeUpdateEventInterval = 0.25;
    const sub = player.addListener("timeUpdate", (e) => {
      lastTime.current = e.currentTime;
      const d = player.duration;
      setProgress(d > 0 ? Math.min(1, e.currentTime / d) : 0);
    });
    return () => sub.remove();
  }, [player]);
  const track = useEvent(player, "videoTrackChange", { videoTrack: player.videoTrack });
  const size = track.videoTrack?.size;
  const landscape = adaptive && !!size && size.width > size.height;
  useEffect(() => {
    player.muted = muted;
  }, [muted, player]);

  const status = useEvent(player, "statusChange", { status: player.status });
  useEffect(() => {
    if (status.status === "error") {
      setFailed(true);
      if (refetched.current !== current.url) {
        refetched.current = current.url;
        askForFresh();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status.status, current.url]);

  function askForFresh() {
    if (onPlaybackError) onPlaybackError();
    else
      for (const queryKey of [
        communityKeys.feed("all"),
        communityKeys.feed("following"),
        communityKeys.stories(),
      ])
        void qc.invalidateQueries({ queryKey });
  }

  // Near expiry: ask once for a fresh URL, and re-check when the margin is reached.
  useEffect(() => {
    if (!current.expiresAt) return;
    const at = Date.parse(current.expiresAt);
    if (!Number.isFinite(at)) return;
    const wait = Math.max(0, at - EXPIRY_MARGIN_MS - Date.now());
    const id = setTimeout(() => setTick((n) => n + 1), Math.min(wait, 2_147_000_000));
    return () => clearTimeout(id);
  }, [current.expiresAt, current.url]);
  useEffect(() => {
    if (tick > 0 && refetched.current !== current.url) {
      refetched.current = current.url;
      askForFresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

  // Which URL to play: keep the current one unless it failed or is about to expire.
  useEffect(() => {
    const next = pickPlaybackUrl({
      current,
      incoming: { url, expiresAt },
      failed,
      now: Date.now(),
    });
    if (next.url === current.url) return;
    const at = lastTime.current;
    setCurrent(next);
    setFailed(false);
    void (async () => {
      try {
        await player.replaceAsync(next.url);
        if (!live && at > 0) player.currentTime = at;
        if (playingRef.current) player.play();
      } catch {
        // Nothing to log: a failed switch leaves the error state, and the next read retries.
      }
    })();
  }, [url, expiresAt, failed, tick, current, live, player]);

  const openFullScreen = () => {
    setClipHandoff({ url: current.url, at: lastTime.current, muted });
    router.push("/community/player");
  };
  const frameH =
    landscape && size && box.w > 0 ? Math.min(box.h, (box.w * size.height) / size.width) : 0;

  return (
    <View
      className={`${className} ${landscape ? "bg-night" : ""}`}
      testID={testID}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      <VideoView
        player={player}
        nativeControls={false}
        contentFit={landscape ? "contain" : "cover"}
        allowsPictureInPicture={false}
        style={{ width: "100%", height: "100%" }}
        accessibilityLabel={t("mobile.community.media.clip")}
      />
      {status.status === "loading" ? (
        <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
          <ActivityIndicator
            testID={`${testID}.buffering`}
            color="white"
            accessibilityLabel={t("mobile.community.state.clipBuffering")}
          />
        </View>
      ) : null}
      {status.status === "error" ? (
        <View
          pointerEvents="none"
          testID={`${testID}.failed`}
          accessibilityRole="alert"
          className="absolute inset-0 items-center justify-center px-6"
        >
          <Text className="rounded-md bg-black/60 px-3 py-2 text-center font-body text-sm text-white">
            {t("mobile.community.state.clipFailed")}
          </Text>
        </View>
      ) : null}
      {adaptive ? (
        <View
          pointerEvents="none"
          accessibilityRole="progressbar"
          accessibilityLabel={t("mobile.community.clip.progress")}
          accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
          className="absolute inset-x-0 bottom-0 h-0.5 bg-chalk/25"
        >
          <View className="h-full bg-accent" style={{ width: `${progress * 100}%` }} />
        </View>
      ) : null}
      {landscape && frameH > 0 ? (
        <View
          pointerEvents="box-none"
          className="absolute inset-x-0 items-center"
          style={{ top: (box.h + frameH) / 2 + 12 }}
        >
          <ChromeChip
            testID={`${testID}.fullscreen`}
            icon={Maximize2}
            label={t("mobile.community.clip.fullScreen")}
            onPress={openFullScreen}
          />
        </View>
      ) : null}
      <View
        className="absolute start-3 flex-row gap-2"
        style={controlsTop !== undefined ? { top: controlsTop } : { bottom: controlsBottom }}
      >
        <ChromeIconButton
          testID={`${testID}.sound`}
          icon={muted ? VolumeX : Volume2}
          label={muted ? t("mobile.community.clip.soundOn") : t("mobile.community.clip.soundOff")}
          onPress={() => setMuted((m) => !m)}
        />
        <ChromeIconButton
          testID={`${testID}.play`}
          icon={playing ? Pause : Play}
          label={playing ? t("mobile.community.clip.pause") : t("mobile.community.clip.play")}
          onPress={() => setUserPlaying(!playing)}
        />
      </View>
    </View>
  );
}

/**
 * The clip, or — on a binary built before `expo-video` — a card asking to update the app (never a
 * crash: the native module is checked before `expo-video` is loaded).
 */
export function ClipPlayer(props: Parameters<typeof NativeClipPlayer>[0]) {
  if (!expoVideo) return <UpdateForVideo testID={props.testID} />;
  return <NativeClipPlayer {...props} />;
}

export function UpdateForVideo({ testID }: { testID?: string }) {
  const { t } = useI18n();
  return (
    <View
      className="flex-1 items-center justify-center gap-2 bg-surface-secondary p-6"
      testID={testID ? `${testID}.update` : "community.video.update"}
      accessible
      accessibilityLabel={t("mobile.community.video.updateApp")}
    >
      <Text className="text-center font-body text-sm text-muted">
        {t("mobile.community.video.updateApp")}
      </Text>
    </View>
  );
}
