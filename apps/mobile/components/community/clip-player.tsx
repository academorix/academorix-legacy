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
  testID = "community.clip",
  onPlaybackError,
}: {
  /** Refetch whatever handed out the URL (a live session); the default refreshes the feed and stories. */
  onPlaybackError?: () => void;
  url: string;
  active: boolean;
  loop?: boolean;
  className?: string;
  /** Distance of the buttons from the bottom edge (leave room for captions and the rail). */
  controlsBottom?: number;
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
  useEffect(() => {
    if (playing) player.play();
    else player.pause();
  }, [playing, player]);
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
    <View className={className} testID={testID}>
      <VideoView
        player={player}
        nativeControls={false}
        contentFit="cover"
        allowsPictureInPicture={false}
        style={{ width: "100%", height: "100%" }}
        accessibilityLabel={t("mobile.community.media.clip")}
      />
      <View className="absolute start-3 flex-row gap-2" style={{ bottom: controlsBottom }}>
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
