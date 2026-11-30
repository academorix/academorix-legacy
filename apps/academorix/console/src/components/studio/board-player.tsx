import {
  keyframeTimes,
  patchesAt,
  positionsAt,
  resolveKeyframes,
  resolvePatches,
  totalDuration,
  type BoardContent,
} from "@academorix/domain";
import { ArrowLeft, ArrowRight, Pause, Play } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useMemo, useState } from "react";

import { useT } from "@/components/i18n/i18n";

import { SurfaceSvg } from "./surface-svg";

/**
 * Animated playback component for field boards in the drill library.
 * Auto-plays when the board has frames; shows static SVG for boards with no frames.
 * Respects prefers-reduced-motion by never auto-advancing.
 */
export function BoardPlayer({
  content,
  label,
  className,
}: {
  content: BoardContent;
  label: string;
  className?: string;
}) {
  const tr = useT();
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);

  // Memoize keyframes and patches once per content
  const keys = useMemo(() => resolveKeyframes(content), [content]);
  const patches = useMemo(() => resolvePatches(content), [content]);
  const duration = useMemo(() => totalDuration(content), [content]);
  const times = useMemo(() => keyframeTimes(content.frames), [content.frames]);
  const hasFrames = content.frames.length > 0;

  // Check reduced motion preference once
  const reducedMotion = useMemo(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    [],
  );

  // Playback animation loop
  useEffect(() => {
    if (!playing || !hasFrames) return;

    // When reduced motion is on, never auto-advance. Play button jumps to next keyframe instead.
    if (reducedMotion) return;

    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      setTime((t) => {
        const next = Math.max(0, t) + Math.max(0, now - last);
        if (next >= duration) {
          setPlaying(false);
          return 0; // Reset to beginning at end
        }
        return next;
      });
      last = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, duration, hasFrames, reducedMotion]);

  // Current step index (0-based)
  const stepIndex = useMemo(() => {
    let i = 0;
    while (i < times.length - 1 && times[i + 1]! <= time) i++;
    return i;
  }, [time, times]);

  // Jump to previous keyframe
  const goPrev = () => {
    setPlaying(false);
    const prevTime = times[Math.max(0, stepIndex - 1)] ?? 0;
    setTime(prevTime);
  };

  // Jump to next keyframe
  const goNext = () => {
    setPlaying(false);
    const nextTime = times[Math.min(times.length - 1, stepIndex + 1)] ?? duration;
    setTime(nextTime);
    if (nextTime >= duration) setTime(0); // Wrap around
  };

  // Toggle play/pause
  const togglePlay = () => {
    if (!hasFrames) return;

    if (playing) {
      setPlaying(false);
    } else {
      // If at end, start from beginning
      if (time >= duration) setTime(0);

      if (reducedMotion) {
        // Reduced motion: Play jumps to next keyframe instead of animating
        const nextIdx = stepIndex + 1;
        if (nextIdx >= times.length) {
          setTime(0); // Wrap to start
        } else {
          setTime(times[nextIdx] ?? duration);
        }
      } else {
        setPlaying(true);
      }
    }
  };

  // Current playback state
  const { positions, keyframe } = positionsAt(content, time, undefined, keys);
  const currentPatches = patchesAt(content, time, undefined, patches);

  return (
    <div className={clsx("flex flex-col gap-2", className)}>
      <SurfaceSvg
        content={content}
        label={label}
        positions={positions}
        keyframe={keyframe}
        patches={currentPatches}
      />
      {hasFrames && (
        <div
          className="flex items-center justify-center gap-2"
          role="group"
          aria-label={tr("console.studio.player.controls")}
        >
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            onPress={goPrev}
            aria-label={tr("console.studio.timeline.prev")}
          >
            <ArrowLeft className="rtl:-scale-x-100" />
          </Button>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            onPress={togglePlay}
            aria-label={tr(
              playing ? "console.studio.timeline.pause" : "console.studio.timeline.play",
            )}
          >
            {playing ? <Pause /> : <Play />}
          </Button>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            onPress={goNext}
            aria-label={tr("console.studio.timeline.next")}
          >
            <ArrowRight className="rtl:-scale-x-100" />
          </Button>
          <span className="ms-2 type-small text-muted" aria-live="polite">
            {tr("console.studio.timeline.stepOf", { n: stepIndex + 1, total: times.length })}
          </span>
        </div>
      )}
    </div>
  );
}
