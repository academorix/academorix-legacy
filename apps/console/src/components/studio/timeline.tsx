import {
  keyframeTimes,
  totalDuration,
  type BoardCommand,
  type BoardContent,
  type BoardFrame,
} from "@academorix/domain";
import { ChevronLeft, ChevronRight, PauseFill, PlayFill, Plus, TrashBin } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";

import { useT } from "@/components/i18n/i18n";

import { compactFieldClass } from "./studio-kit";

/**
 * Keyframes + playback. Step 0 is the board as drawn; each added step records where
 * players move next (drag them while the step is selected). Play animates through.
 */
export function Timeline({
  content,
  active,
  onActive,
  playing,
  time,
  onPlay,
  onScrub,
  readOnly,
  exec,
  newFrameId,
}: {
  content: BoardContent;
  active: number;
  onActive: (k: number) => void;
  playing: boolean;
  time: number;
  onPlay: () => void;
  onScrub: (t: number) => void;
  readOnly: boolean;
  exec: (cmd: BoardCommand) => void;
  newFrameId: () => string;
}) {
  const t = useT();
  const total = totalDuration(content);
  const times = keyframeTimes(content.frames);
  const setFrames = (frames: BoardFrame[]) =>
    exec({ type: "replace", content: { ...content, frames } });

  const addStep = () => {
    const f: BoardFrame = { id: newFrameId(), durationMs: 1500, positions: {}, label: null };
    setFrames([...content.frames, f]);
    onActive(content.frames.length + 1);
  };
  const removeStep = (k: number) => {
    const frames = content.frames.filter((_, i) => i !== k - 1);
    // Arrows that appeared at later steps shift down with them.
    exec({
      type: "replace",
      content: {
        ...content,
        frames,
        arrows: content.arrows.map((a) =>
          a.appearsAt >= k ? { ...a, appearsAt: Math.max(0, a.appearsAt - 1) } : a,
        ),
      },
    });
    onActive(Math.min(active, frames.length));
  };
  const patchFrame = (k: number, p: Partial<BoardFrame>) =>
    setFrames(content.frames.map((f, i) => (i === k - 1 ? { ...f, ...p } : f)));

  const activeFrame = active > 0 ? content.frames[active - 1] : undefined;

  return (
    <section
      aria-label={t("console.studio.timeline.timeline")}
      className="rounded-surface border border-border bg-surface p-2.5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button
          isDisabled={active === 0}
          isIconOnly
          aria-label={t("console.studio.timeline.prev")}
          size="sm"
          variant="ghost"
          onPress={() => onActive(active - 1)}
        >
          <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
        </Button>
        <Button
          isDisabled={!content.frames.length}
          isIconOnly
          aria-label={
            playing ? t("console.studio.timeline.pause") : t("console.studio.timeline.play")
          }
          size="sm"
          variant={playing ? "secondary" : "primary"}
          onPress={onPlay}
        >
          {playing ? (
            <PauseFill aria-hidden className="size-4" />
          ) : (
            <PlayFill aria-hidden className="size-4" />
          )}
        </Button>
        <Button
          isDisabled={active === content.frames.length}
          isIconOnly
          aria-label={t("console.studio.timeline.next")}
          size="sm"
          variant="ghost"
          onPress={() => onActive(active + 1)}
        >
          <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
        </Button>
        <span aria-live="polite" className="type-data type-data text-muted tabular-nums">
          {t("console.studio.timeline.stepOf", {
            n: active + 1,
            total: content.frames.length + 1,
          })}
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <ol
          aria-label={t("console.studio.timeline.steps")}
          className="flex min-w-0 flex-1 flex-wrap items-center gap-1"
        >
          {[0, ...content.frames.map((_, i) => i + 1)].map((k) => {
            const f = k > 0 ? content.frames[k - 1] : undefined;
            return (
              <li key={k}>
                <button
                  aria-current={active === k ? "step" : undefined}
                  className={clsx(
                    "rounded-control border px-2 py-1 type-data tabular-nums transition-colors",
                    active === k
                      ? "border-(--lit-edge) bg-accent-soft font-semibold! text-accent-soft-foreground"
                      : "border-border hover:bg-surface-secondary",
                  )}
                  type="button"
                  onClick={() => onActive(k)}
                >
                  {k === 0
                    ? t("console.studio.timeline.start")
                    : (f?.label ?? t("console.studio.timeline.step", { n: k }))}
                </button>
              </li>
            );
          })}
          {!readOnly ? (
            <li>
              <Button size="sm" variant="ghost" onPress={addStep}>
                <Plus aria-hidden className="size-4" /> {t("console.studio.timeline.addStep")}{" "}
                <kbd className="ms-1 text-[10px] text-muted">K</kbd>
              </Button>
            </li>
          ) : null}
        </ol>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <label className="sr-only" htmlFor="studio-scrub">
          {t("console.studio.timeline.playbackPosition")}
        </label>
        <input
          className="h-1.5 flex-1 accent-(--accent)"
          disabled={!total}
          id="studio-scrub"
          max={total}
          min={0}
          step={10}
          type="range"
          value={Math.min(time, total)}
          onChange={(e) => onScrub(Number(e.target.value))}
        />
        <span className="type-data w-20 text-end type-data text-muted tabular-nums">
          {(Math.min(time, total) / 1000).toFixed(1)} / {(total / 1000).toFixed(1)} s
        </span>
      </div>
      {activeFrame && !readOnly ? (
        <div className="mt-2 flex flex-wrap items-end gap-2 border-t border-border pt-2">
          <p className="type-small me-auto text-muted">
            {t("console.studio.timeline.stepHint", {
              n: active,
              start: (times[active - 1]! / 1000).toFixed(1),
            })}
          </p>
          <label className="flex items-center gap-1 type-caption">
            <span className="text-muted">{t("console.studio.timeline.label")}</span>
            <input
              className={`w-32 ${compactFieldClass}`}
              maxLength={40}
              value={activeFrame.label ?? ""}
              onChange={(e) => patchFrame(active, { label: e.target.value || null })}
            />
          </label>
          <label className="flex items-center gap-1 type-caption">
            <span className="text-muted">{t("console.studio.timeline.duration")}</span>
            <input
              className={`w-16 tabular-nums ${compactFieldClass}`}
              max={20}
              min={0.1}
              step={0.1}
              type="number"
              value={activeFrame.durationMs / 1000}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v))
                  patchFrame(active, {
                    durationMs: Math.round(Math.max(0.1, Math.min(20, v)) * 1000),
                  });
              }}
            />
            <span className="text-muted">s</span>
          </label>
          <Button size="sm" variant="danger-soft" onPress={() => removeStep(active)}>
            <TrashBin aria-hidden className="size-4" /> {t("console.studio.timeline.removeStep")}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
