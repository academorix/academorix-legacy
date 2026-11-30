import { isApiError } from "@academorix/api";
import { useFileDownloadUrl } from "@academorix/api/react";
import {
  formatDuration,
  MAX_VOICE_NOTE_SECONDS,
  type FileDraft,
  type StoredFile,
} from "@academorix/domain";
import { Button } from "heroui-native";
import { Mic, Pause, Play, Send, X } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";

import {
  rememberAudio,
  useRememberedAudioPlayer,
  useRememberedAudioPlayerStatus,
} from "@/src/components/messages/audio-player-hooks";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { discardRecording, voiceNoteDraft, type AudioModule } from "@/src/functions/voice.function";

/*
 * Voice messages (row 2.70). The recorder replaces the composer row while it runs: it asks for
 * the microphone, records up to five minutes and hands back a file draft the composer sends
 * like any other attachment. The player fetches a signed URL only when Play is pressed (the
 * files service refuses one until the malware scan has passed) and never caches the audio.
 */

/**
 * Records one voice message. Mounted only while recording; it starts on mount. `onDone` gets
 * the draft, `onCancel` an optional reason to show (microphone refused, recording failed).
 */
export function VoiceRecorder({
  audio,
  onDone,
  onCancel,
}: {
  audio: AudioModule;
  onDone: (draft: FileDraft) => void;
  onCancel: (reason?: string) => void;
}) {
  const { t: tr } = useI18n();
  const recorder = audio.useAudioRecorder(audio.RecordingPresets.HIGH_QUALITY);
  const state = audio.useAudioRecorderState(recorder, 250);
  const [phase, setPhase] = useState<"starting" | "recording" | "finishing">("starting");
  const uri = useRef<string | null>(null);
  const handedOver = useRef(false);
  const close = useRef({ onDone, onCancel });
  useEffect(() => {
    close.current = { onDone, onCancel };
  });

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const permission = await audio.requestRecordingPermissionsAsync();
        if (!live) return;
        if (!permission.granted) {
          close.current.onCancel(tr("mobile.messages.voice.micDenied"));
          return;
        }
        await audio.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        if (!live) return;
        uri.current = recorder.uri;
        recorder.record();
        setPhase("recording");
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      } catch {
        if (live) close.current.onCancel(tr("mobile.messages.voice.failed"));
      }
    })();
    return () => {
      live = false;
      // Left mid-recording (navigated away, cancelled): nothing stays on the device.
      if (!handedOver.current) discardRecording(uri.current);
      void audio.setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    };
    // Starts once per mount; the recorder and module are stable for the component's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = async () => {
    if (phase !== "recording") return;
    setPhase("finishing");
    const millis = state.durationMillis;
    try {
      await recorder.stop();
      const at = recorder.uri ?? uri.current;
      const draft = at ? voiceNoteDraft(at, millis) : null;
      if (!draft) {
        close.current.onCancel(tr("mobile.messages.voice.empty"));
        return;
      }
      handedOver.current = true;
      close.current.onDone(draft);
    } catch {
      close.current.onCancel(tr("mobile.messages.voice.failed"));
    }
  };

  const cancel = async () => {
    if (phase === "finishing") return;
    setPhase("finishing");
    try {
      await recorder.stop();
    } catch {
      // not started yet
    }
    close.current.onCancel();
  };

  // The length bound: stop and hand over at five minutes.
  const atLimit = phase === "recording" && state.durationMillis >= MAX_VOICE_NOTE_SECONDS * 1000;
  useEffect(() => {
    if (atLimit) void finish();
    // `finish` reads the latest recorder state; it only needs to run when the limit is reached.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atLimit]);

  const elapsed = formatDuration(state.durationMillis / 1000);
  return (
    <View className="flex-row items-center gap-3">
      <Button
        isIconOnly
        variant="secondary"
        testID="messagesThread.voice.cancel"
        accessibilityLabel={tr("mobile.messages.voice.cancel")}
        isDisabled={phase === "finishing"}
        onPress={() => void cancel()}
      >
        <Icon as={X} size={18} color="foreground" />
      </Button>
      <View
        className="flex-1 flex-row items-center gap-2 rounded-md bg-surface-secondary px-3 py-2.5"
        accessible
        accessibilityRole="timer"
        accessibilityLabel={`${tr("mobile.messages.voice.recording")}. ${tr("mobile.messages.voice.elapsed", { elapsed, max: formatDuration(MAX_VOICE_NOTE_SECONDS) })}`}
      >
        <Icon as={Mic} size={16} color="danger" />
        <Text className="flex-1 font-body-semibold text-sm text-foreground">
          {tr("mobile.messages.voice.recording")}
        </Text>
        <Text className="font-body text-sm text-muted">
          {tr("mobile.messages.voice.elapsed", {
            elapsed,
            max: formatDuration(MAX_VOICE_NOTE_SECONDS),
          })}
        </Text>
      </View>
      <Button
        isIconOnly
        testID="messagesThread.voice.send"
        accessibilityLabel={tr("mobile.messages.voice.send")}
        isDisabled={phase !== "recording" || state.durationMillis < 1000}
        onPress={() => void finish()}
      >
        {phase === "finishing" ? (
          <ButtonSpinner />
        ) : (
          <Icon as={Send} mirror size={18} color="accent-foreground" />
        )}
      </Button>
    </View>
  );
}

/**
 * A voice message inside a bubble: Play, the length, and (while playing) the position. The
 * signed URL is asked for on Play and dropped when playback ends, so a replay gets a fresh one.
 */
export function VoiceNote({
  audio,
  file,
}: {
  audio: AudioModule | null | undefined;
  file: StoredFile;
}) {
  const { t: tr } = useI18n();
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const signed = useFileDownloadUrl(open && !url ? file.id : null);
  const length = formatDuration(file.durationSeconds ?? 0);

  // Keep the first signed URL for the whole playback: a refreshed one would restart the audio.
  const fresh = signed.data?.url ?? null;
  if (open && !url && fresh) setUrl(fresh);

  const stop = () => {
    setOpen(false);
    setUrl(null);
  };

  const problem = !open
    ? null
    : audio === null
      ? tr("mobile.messages.voice.unavailable")
      : signed.isError
        ? tr(
            isApiError(signed.error, "failed_precondition")
              ? "mobile.messages.fileChecking"
              : "mobile.messages.fileUnavailable",
          )
        : null;

  return (
    <View className="gap-1 rounded-md bg-background px-2 py-1.5">
      {open && url && audio ? (
        <VoicePlayback
          audio={audio}
          url={url}
          fileId={file.id}
          length={file.durationSeconds ?? 0}
          onEnded={stop}
        />
      ) : (
        <View className="flex-row items-center gap-2">
          <Button
            isIconOnly
            size="sm"
            variant="secondary"
            testID={`messages.voice.play.${file.id}`}
            accessibilityLabel={
              open && !problem
                ? tr("mobile.messages.voice.loading")
                : tr("mobile.messages.voice.play", { duration: length })
            }
            accessibilityState={{ busy: open && !problem }}
            onPress={() => {
              if (problem) return stop();
              setOpen(true);
            }}
            className="size-11"
          >
            {open && !problem ? <ButtonSpinner /> : <Icon as={Play} size={16} color="foreground" />}
          </Button>
          <Icon as={Mic} size={14} color="muted" />
          <Text className="flex-1 font-body text-sm text-foreground">
            {tr("mobile.messages.voice.label")}
          </Text>
          <Text className="font-body text-xs text-muted">{length}</Text>
        </View>
      )}
      {problem ? (
        <Text className="font-body text-xs text-muted" accessibilityLiveRegion="polite">
          {problem}
        </Text>
      ) : null}
    </View>
  );
}

function VoicePlayback({
  audio,
  url,
  length,
  onEnded,
  fileId,
}: {
  audio: AudioModule;
  url: string;
  fileId: string;
  length: number;
  onEnded: () => void;
}) {
  const { t: tr } = useI18n();
  // The player hooks come from the loaded module: remember it before the first of them runs. Doing
  // it here (not on the Play press) covers a Play pressed before the lazy import resolved. Idempotent.
  rememberAudio(audio);
  const player = useRememberedAudioPlayer(url);
  const status = useRememberedAudioPlayerStatus(player);
  const ended = useRef(onEnded);
  useEffect(() => {
    ended.current = onEnded;
  });

  // Plays as soon as it mounts (the member pressed Play), also with the ringer switch off.
  useEffect(() => {
    let live = true;
    void audio
      .setAudioModeAsync({ playsInSilentMode: true })
      .catch(() => undefined)
      .then(() => {
        if (live) player.play();
      });
    return () => {
      live = false;
    };
  }, [audio, player]);

  useEffect(() => {
    if (status.didJustFinish) ended.current();
  }, [status.didJustFinish]);

  const total = status.duration > 0 ? status.duration : length;
  const done = total > 0 ? Math.min(1, status.currentTime / total) : 0;
  return (
    <View className="gap-1.5">
      <View className="flex-row items-center gap-2">
        <Button
          isIconOnly
          size="sm"
          variant="secondary"
          testID={`messages.voice.toggle.${fileId}`}
          accessibilityLabel={
            status.playing
              ? tr("mobile.messages.voice.pause")
              : tr("mobile.messages.voice.play", { duration: formatDuration(total) })
          }
          onPress={() => (status.playing ? player.pause() : player.play())}
          className="size-11"
        >
          <Icon as={status.playing ? Pause : Play} size={16} color="foreground" />
        </Button>
        <Text className="flex-1 font-body text-sm text-foreground">
          {tr("mobile.messages.voice.label")}
        </Text>
        <Text className="font-body text-xs text-muted">
          {formatDuration(status.currentTime)} / {formatDuration(total)}
        </Text>
      </View>
      <View
        className="h-1 overflow-hidden rounded-full bg-border"
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: 100, now: Math.round(done * 100) }}
      >
        <View className="h-1 rounded-full bg-accent" style={{ width: `${done * 100}%` }} />
      </View>
    </View>
  );
}
