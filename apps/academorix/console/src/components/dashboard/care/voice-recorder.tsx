import { formatDuration, MAX_VOICE_NOTE_SECONDS } from "@academorix/domain";
import { Microphone, PaperPlane, Xmark } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useRef, useState } from "react";

import { useT } from "@/components/i18n/i18n";

import { BITS_PER_SECOND, recordType, voiceNoteFile } from "./voice-note-model";

export { canRecordVoice } from "./voice-note-model";

/*
 * Voice messages recorded in the console (MSG-6, row 2.70). The recorder replaces the composer's
 * buttons while it runs: it asks the browser for the microphone, records up to five minutes and
 * hands back a named audio file the thread uploads through the files service (which checks type,
 * size and length again, scans it, and only then lets it play) and sends at once.
 *
 * Nothing is kept in the browser: the recording lives in this component's memory only, the
 * microphone is released the moment recording stops, and leaving or discarding drops it.
 */

type Phase = "starting" | "recording" | "finishing";

/**
 * Records one voice message; it starts on mount. `onDone` gets the file and its length,
 * `onCancel` an optional sentence to show (microphone refused, recording failed).
 */
export function VoiceRecorder({
  onDone,
  onCancel,
}: {
  onDone: (file: File, seconds: number) => void;
  onCancel: (reason?: string) => void;
}) {
  const tr = useT();
  const [phase, setPhase] = useState<Phase>("starting");
  const [elapsedMs, setElapsedMs] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  // What the stop handler does with the recording: hand it over, or drop it.
  const keep = useRef(false);
  const close = useRef({ onDone, onCancel, tr });
  useEffect(() => {
    close.current = { onDone, onCancel, tr };
  });

  useEffect(() => {
    let live = true;
    const release = () => {
      for (const track of stream.current?.getTracks() ?? []) track.stop();
      stream.current = null;
    };
    void (async () => {
      try {
        const media = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!live) {
          for (const track of media.getTracks()) track.stop();
          return;
        }
        stream.current = media;
        const type = recordType();
        const rec = new MediaRecorder(media, {
          ...(type ? { mimeType: type } : {}),
          audioBitsPerSecond: BITS_PER_SECOND,
        });
        rec.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.current.push(e.data);
        };
        rec.onstop = () => {
          release();
          const parts = chunks.current;
          chunks.current = [];
          if (!keep.current || !live) return;
          const took = Date.now() - startedAt.current;
          const made = voiceNoteFile(new Blob(parts, { type: rec.mimeType || type }), took);
          const c = close.current;
          if (made.ok) c.onDone(made.file, made.seconds);
          else c.onCancel(c.tr(`console.care.care.messages.voice.${made.reason}`));
        };
        rec.onerror = () => {
          keep.current = false;
          release();
          if (live)
            close.current.onCancel(close.current.tr("console.care.care.messages.voice.failed"));
        };
        recorder.current = rec;
        startedAt.current = Date.now();
        rec.start(1000);
        setPhase("recording");
      } catch (e) {
        release();
        if (!live) return;
        const denied =
          e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError");
        const c = close.current;
        c.onCancel(
          c.tr(
            denied
              ? "console.care.care.messages.voice.micDenied"
              : "console.care.care.messages.voice.failed",
          ),
        );
      }
    })();
    return () => {
      // Left mid-recording (thread closed, page left): the recording is dropped, the mic freed.
      live = false;
      keep.current = false;
      const rec = recorder.current;
      if (rec && rec.state !== "inactive") rec.stop();
      release();
      chunks.current = [];
    };
  }, []);

  // The clock, and the length bound: stop and hand over at five minutes.
  useEffect(() => {
    if (phase !== "recording") return;
    const id = window.setInterval(() => {
      const ms = Date.now() - startedAt.current;
      setElapsedMs(ms);
      if (ms >= MAX_VOICE_NOTE_SECONDS * 1000) finish();
    }, 250);
    return () => window.clearInterval(id);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `finish` reads refs only
  }, [phase]);

  function finish() {
    const rec = recorder.current;
    if (!rec || rec.state === "inactive") return;
    keep.current = true;
    setPhase("finishing");
    rec.stop();
  }

  const cancel = () => {
    keep.current = false;
    const rec = recorder.current;
    if (rec && rec.state !== "inactive") rec.stop();
    onCancel();
  };

  const elapsed = formatDuration(elapsedMs / 1000);
  const of = tr("console.care.care.messages.voice.elapsed", {
    elapsed,
    max: formatDuration(MAX_VOICE_NOTE_SECONDS),
  });
  return (
    <div className="flex flex-1 items-center gap-2">
      <Button
        isIconOnly
        aria-label={tr("console.care.care.messages.voice.discard")}
        isDisabled={phase === "finishing"}
        size="sm"
        variant="secondary"
        onPress={cancel}
      >
        <Xmark aria-hidden className="size-4" />
      </Button>
      <div
        aria-label={`${tr("console.care.care.messages.voice.recording")}. ${of}`}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-surface bg-surface-secondary px-3 py-1.5"
        role="timer"
      >
        <Microphone
          aria-hidden
          className={
            phase === "recording" ? "size-4 animate-pulse text-danger" : "size-4 text-muted"
          }
        />
        <span className="type-small flex-1 truncate">
          {phase === "starting"
            ? tr("console.care.care.messages.voice.starting")
            : tr("console.care.care.messages.voice.recording")}
        </span>
        <span className="type-small tabular-nums text-muted">{of}</span>
      </div>
      <Button
        aria-label={tr("console.care.care.messages.voice.sendRecording")}
        isDisabled={phase !== "recording"}
        size="sm"
        variant="primary"
        onPress={finish}
      >
        <PaperPlane aria-hidden className="size-4 rtl:-scale-x-100" />
        {tr("console.care.care.messages.voice.sendShort")}
      </Button>
    </div>
  );
}
