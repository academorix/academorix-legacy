import type { MapEventView, StudioPlayer } from "@academorix/api";
import { useFileDownloadUrl } from "@academorix/api/react";
import type { EventMapConfig } from "@academorix/domain";
import { ArrowDownToLine, ArrowRotateLeft, Pause, Play } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import {
  REPLAY_CAMERAS,
  replayDuration,
  replayFigures,
  replayOrder,
  replaySvg,
  type ReplayCamera,
  type ReplayFigure,
} from "./replay-model";
import { SelectInput, toastError } from "./studio-kit";

/*
 * Studio Replay (row 12.24): the filtered events replayed on a 2.5D court with a camera
 * choice, play / pause / restart, and a video export of the same frames (MP4 where the browser
 * records it, else WebM). With reduced motion it opens on the finished picture and plays only
 * when asked. The frame is an image of our own SVG (no markup injected into the page).
 *
 * Figures (row 12.25): whoever took the latest event stands on its spot as their stylised
 * avatar — only for a player the squad answers with a render (photo consent stands). The figure
 * is HTML over the frame (a signed picture can't go into the SVG image), so the exported video
 * keeps the anonymous dots.
 */
export function ReplayView({
  config,
  events,
  title,
  players = [],
}: {
  config: EventMapConfig;
  events: readonly MapEventView[];
  title: string;
  /** The squad (with consented avatar renders) for the figures. */
  players?: readonly StudioPlayer[];
}) {
  const t = useT();
  const reduce = useReducedMotion();
  const ordered = useMemo(() => replayOrder(events), [events]);
  const duration = replayDuration(ordered.length);
  const [camera, setCamera] = useState<ReplayCamera>("corner");
  const [ms, setMs] = useState(() => (reduce ? duration : 0));
  const [playing, setPlaying] = useState(!reduce);
  const [exporting, setExporting] = useState(false);
  const frame = useRef(0);

  useEffect(() => {
    if (!playing) return;
    const from = performance.now() - ms;
    const tick = (now: number) => {
      const next = Math.min(duration, now - from);
      setMs(next);
      if (next < duration) frame.current = requestAnimationFrame(tick);
      else setPlaying(false);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
    // `ms` is read once when playing starts; the loop owns it after that.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, duration]);

  if (!ordered.length)
    return (
      <EmptyState
        className="py-6"
        title={t("console.studio.eventMap.noEvents")}
        why={t("console.studio.eventMap.noEventsBody")}
      />
    );

  const svg = replaySvg(config, ordered, ms, camera);
  const avatars = new Map(players.map((pl) => [pl.athleteId as string, pl]));
  const figures = replayFigures(config, ordered, ms, camera).filter(
    (f) => avatars.get(f.athleteId)?.avatarFileId,
  );
  const done = ms >= duration;
  const exportClip = async () => {
    setExporting(true);
    try {
      // The encoder loads when the export is asked for, not with the replay.
      const { exportVideo } = await import("./video-export");
      const ok = await exportVideo({
        svgAt: (at) => replaySvg(config, ordered, at, camera),
        durationMs: duration,
        title,
      });
      if (!ok) notify.warning(t("console.studio.board.exportVideoUnsupported"));
    } catch (e) {
      toastError(t("console.studio.eventMap.exportFailed"), e);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <SelectInput<ReplayCamera>
          className="w-44"
          label={t("console.studio.eventMap.replay.camera")}
          options={REPLAY_CAMERAS.map((c) => ({
            id: c,
            label: t.dynamic(`console.studio.eventMap.replay.camera.${c}`, c),
          }))}
          value={camera}
          onChange={setCamera}
        />
        <Button
          size="sm"
          variant="secondary"
          onPress={() => {
            if (done) setMs(0);
            setPlaying((p) => !p);
          }}
        >
          {playing ? (
            <Pause aria-hidden className="size-4" />
          ) : (
            <Play aria-hidden className="size-4" />
          )}
          {playing
            ? t("console.studio.eventMap.replay.pause")
            : t("console.studio.eventMap.replay.play")}
        </Button>
        <Button
          size="sm"
          variant="tertiary"
          onPress={() => {
            setMs(0);
            setPlaying(true);
          }}
        >
          <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
          {t("console.studio.eventMap.replay.restart")}
        </Button>
        <Button
          isPending={exporting}
          size="sm"
          variant="tertiary"
          onPress={() => void exportClip()}
        >
          <ArrowDownToLine aria-hidden className="size-4" />
          {t("console.studio.board.exportVideo")}
        </Button>
      </div>
      <div className="relative overflow-hidden rounded-surface" dir="ltr">
        <img
          alt={t("console.studio.eventMap.replay.label", {
            count: String(ordered.length),
            camera: t.dynamic(`console.studio.eventMap.replay.camera.${camera}`, camera),
          })}
          className="block h-auto w-full"
          src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
        />
        {figures.map((f) => {
          const pl = avatars.get(f.athleteId)!;
          return <Figure key={f.id} f={f} fileId={pl.avatarFileId!} name={pl.name} />;
        })}
      </div>
      <p className="type-small text-muted">{t("console.studio.eventMap.replay.note")}</p>
    </div>
  );
}

/** A shooter's stylised avatar standing on the event's spot (feet at the point). */
function Figure({
  f,
  fileId,
  name,
}: {
  f: ReplayFigure;
  fileId: NonNullable<StudioPlayer["avatarFileId"]>;
  name: string;
}) {
  const t = useT();
  const signed = useFileDownloadUrl(fileId);
  if (!signed.data?.url) return null;
  return (
    <img
      alt={t("console.studio.eventMap.replay.figure", { name })}
      className="pointer-events-none absolute -translate-x-1/2 -translate-y-full rounded-full border-2 border-white object-cover shadow-md" // rtl-physical: the frame's coordinates are physical
      draggable={false}
      src={signed.data.url}
      style={{ left: `${f.x}%`, top: `${f.y}%`, width: `${f.size}%`, aspectRatio: "1" }} // rtl-physical: the frame's coordinates are physical
    />
  );
}
