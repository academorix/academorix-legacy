import { communityKeys } from "@academorix/api/react";
import { useQueryClient } from "@tanstack/react-query";
import { useEvent } from "expo";
import { VideoView, useVideoPlayer } from "expo-video";
import { Pause, Play, Volume2, VolumeX } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { useI18n } from "@/lib/i18n";
import { useReducedMotion } from "@/lib/motion";

/**
 * Plays a signed HLS URL (Cloudflare Stream, ADR 0035) with `expo-video`. Autoplays muted while
 * `active` (the visible page of the immersive feed) and pauses when it leaves; with reduced motion
 * it never autoplays, the member presses play. A mute / play button is always on screen (labelled,
 * never colour alone). Signed URLs last a few minutes to an hour: when playback fails, the
 * community queries are refetched once for a fresh URL.
 */
export function ClipPlayer({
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
}: {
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

  const player = useVideoPlayer(url, (p) => {
    p.loop = loop;
    p.muted = true;
  });
  const playing = (active && !reduce) || userPlaying;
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
    if (status.status === "error" && refetched.current !== url) {
      refetched.current = url;
      if (onPlaybackError) onPlaybackError();
      else
        for (const queryKey of [
          communityKeys.feed("all"),
          communityKeys.feed("following"),
          communityKeys.stories(),
        ])
          void qc.invalidateQueries({ queryKey });
    }
  }, [status.status, url, qc, onPlaybackError]);

  return (
    <View className={`${className} ${landscape ? "bg-black" : ""}`} testID={testID}>
      <VideoView
        player={player}
        nativeControls={false}
        contentFit={landscape ? "contain" : "cover"}
        allowsPictureInPicture={false}
        style={{ width: "100%", height: "100%" }}
        accessibilityLabel={t("mobile.community.media.clip")}
      />
      {adaptive ? (
        <View
          pointerEvents="none"
          accessibilityRole="progressbar"
          accessibilityLabel={t("mobile.community.clip.progress")}
          accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
          className="absolute inset-x-0 bottom-0 h-0.5"
          style={{ backgroundColor: "rgba(255,255,255,0.25)" }}
        >
          <View className="h-full bg-accent" style={{ width: `${progress * 100}%` }} />
        </View>
      ) : null}
      <View
        className="absolute start-3 flex-row gap-2"
        style={controlsTop !== undefined ? { top: controlsTop } : { bottom: controlsBottom }}
      >
        <Pressable
          testID={`${testID}.sound`}
          accessibilityRole="button"
          accessibilityLabel={
            muted ? t("mobile.community.clip.soundOn") : t("mobile.community.clip.soundOff")
          }
          hitSlop={8}
          onPress={() => setMuted((m) => !m)}
          className="size-10 items-center justify-center rounded-full bg-black/55"
        >
          <Icon as={muted ? VolumeX : Volume2} size={20} rawColor="white" />
        </Pressable>
        <Pressable
          testID={`${testID}.play`}
          accessibilityRole="button"
          accessibilityLabel={
            playing ? t("mobile.community.clip.pause") : t("mobile.community.clip.play")
          }
          hitSlop={8}
          onPress={() => setUserPlaying(!playing)}
          className="size-10 items-center justify-center rounded-full bg-black/55"
        >
          <Icon as={playing ? Pause : Play} size={20} rawColor="white" />
        </Pressable>
      </View>
    </View>
  );
}
