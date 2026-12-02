import type { StudioBoardView } from "@academorix/api";
import {
  keyframeTimes,
  totalDuration,
  type BoardCommand,
  type BoardContent,
  type BoardFrame,
} from "@academorix/domain";
import { PauseFill, PlayFill, Plus, TrashBin } from "@gravity-ui/icons";
import { Button, Chip, Label, Link, Slider } from "@heroui/react";
import { ItemCard } from "@heroui-pro/react/item-card";
import { NumberStepper } from "@heroui-pro/react/number-stepper";
import { clsx } from "clsx";

import { Pressable } from "@/components/platform/pressable";
import { useT } from "@/components/i18n/i18n";

import { TextInput } from "../studio-kit";
import { minutesWord, phaseWord } from "../studio-words";

/*
 * The session strip under the board on the approved canvas (CoachStudioBoard "Session strip"):
 *
 * - the session this drill's board belongs to (the server's `plan`, `boardPlanContext`): "Session
 *   35 of 75 min", each block's phase · minutes and title, the one drawn here marked "On this
 *   board" (words, not colour), and a link to the plan;
 * - the board's steps as Pro ItemCards ("2 · Press · starts 1.5 s"), Play (Enter) and a HeroUI
 *   Slider scrubber said as "4.0 of 12.0 s", Add step (K), and the step being edited: its name,
 *   its length as a Pro NumberStepper, Remove step.
 *
 * Every tool of the old Timeline stays reachable (step back / forward is the arrow keys on the
 * cards, and the board's own keys).
 */
export function StepStrip({
  content,
  plan,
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
  plan: StudioBoardView["plan"];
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
  const seconds = (ms: number) => (ms / 1000).toFixed(1);
  const steps = [0, ...content.frames.map((_, i) => i + 1)];
  const stepName = (k: number) =>
    k === 0
      ? t("console.studio.timeline.start")
      : (content.frames[k - 1]?.label ?? t("console.studio.timeline.step", { n: k }));
  const onCardKey = (e: { key: string; preventDefault: () => void }, k: number) => {
    const rtl = document.dir === "rtl";
    const next = e.key === (rtl ? "ArrowLeft" : "ArrowRight");
    const prev = e.key === (rtl ? "ArrowRight" : "ArrowLeft");
    if (next && k < content.frames.length) {
      e.preventDefault();
      onActive(k + 1);
    } else if (prev && k > 0) {
      e.preventDefault();
      onActive(k - 1);
    }
  };

  return (
    <div className="flex flex-col gap-2 px-3 py-2" data-slot="studio-step-strip">
      {plan ? (
        <section aria-labelledby="strip-session" className="space-y-1.5">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="type-label" id="strip-session">
              {t("console.studio.strip.session", { title: plan.title })}
            </h2>
            <span className="type-caption text-muted tabular-nums">
              {t("console.studio.strip.minutes", { minutes: minutesWord(t, plan.minutes) })}
            </span>
            <Link
              className="type-small ms-auto font-semibold text-link"
              href={`/studio/plans/${plan.planId}`}
            >
              {t("console.studio.strip.openPlan")}
            </Link>
          </div>
          <ol className="flex gap-1.5 overflow-x-auto pb-1" data-slot="strip-blocks">
            {plan.blocks.map((b) => (
              <li
                key={b.id}
                aria-current={b.onThisBoard ? "true" : undefined}
                className={clsx(
                  "group shrink-0 rounded-control border px-2.5 py-1.5",
                  b.onThisBoard
                    ? "border-(--lit-edge) bg-accent-soft"
                    : "border-separator bg-surface",
                )}
              >
                <p className="type-caption text-muted tabular-nums">
                  {phaseWord(t, b.phase)} · {minutesWord(t, b.durationMin)}
                </p>
                <p className="type-small max-w-48 truncate font-medium group-aria-[current=true]:font-semibold">
                  {b.title}
                </p>
                {b.onThisBoard ? (
                  <p className="type-caption font-semibold">
                    {t("console.studio.strip.onThisBoard")}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <section aria-label={t("console.studio.timeline.timeline")} className="space-y-2">
        <div className="flex items-center gap-2">
          <Button
            aria-keyshortcuts="Enter"
            aria-label={
              playing ? t("console.studio.timeline.pause") : t("console.studio.timeline.play")
            }
            isDisabled={!content.frames.length}
            isIconOnly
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
          <Slider
            aria-label={t("console.studio.timeline.playbackPosition")}
            className="min-w-0 flex-1"
            isDisabled={!total}
            maxValue={Math.max(total, 1)}
            minValue={0}
            step={100}
            value={Math.min(time, total)}
            onChange={(v) => typeof v === "number" && onScrub(v)}
          >
            <Slider.Track>
              <Slider.Fill />
              <Slider.Thumb />
            </Slider.Track>
          </Slider>
          <span
            aria-live="polite"
            className="type-data w-24 shrink-0 text-end text-muted tabular-nums"
          >
            {t("console.studio.strip.timeOf", {
              now: seconds(Math.min(time, total)),
              total: seconds(total),
            })}
          </span>
        </div>
        <ol
          aria-label={t("console.studio.timeline.steps")}
          className="flex gap-1.5 overflow-x-auto pb-1"
        >
          {steps.map((k) => (
            <li key={k} className="w-44 shrink-0">
              <ItemCard className="relative" variant={active === k ? "secondary" : "default"}>
                <ItemCard.Content>
                  <ItemCard.Title>
                    <span className="tabular-nums">{k + 1}</span> · {stepName(k)}
                  </ItemCard.Title>
                  <ItemCard.Description>
                    {t("console.studio.strip.startsAt", {
                      s: seconds(k === 0 ? 0 : (times[k - 1] ?? 0)),
                    })}
                  </ItemCard.Description>
                </ItemCard.Content>
                <Pressable
                  aria-current={active === k ? "step" : undefined}
                  aria-label={t("console.studio.strip.goToStep", { n: k + 1, name: stepName(k) })}
                  className="absolute inset-0 rounded-control"
                  onKeyDown={(e) => onCardKey(e, k)}
                  onPress={() => onActive(k)}
                />
              </ItemCard>
            </li>
          ))}
          {!readOnly ? (
            <li className="shrink-0 self-center">
              <Button aria-keyshortcuts="K" size="sm" variant="ghost" onPress={addStep}>
                <Plus aria-hidden className="size-4" /> {t("console.studio.timeline.addStep")}
              </Button>
            </li>
          ) : null}
        </ol>
        {activeFrame && !readOnly ? (
          <div className="flex flex-wrap items-end gap-3 border-t border-separator pt-2">
            <Chip size="sm" variant="soft">
              <Chip.Label className="tabular-nums">
                {t("console.studio.timeline.stepHint", {
                  n: active,
                  start: seconds(times[active - 1] ?? 0),
                })}
              </Chip.Label>
            </Chip>
            <TextInput
              className="w-40"
              label={t("console.studio.timeline.label")}
              maxLength={40}
              value={activeFrame.label ?? ""}
              onChange={(v) => patchFrame(active, { label: v || null })}
            />
            <NumberStepper
              className="flex-col items-start gap-1"
              maxValue={20}
              minValue={0.1}
              size="sm"
              step={0.1}
              value={activeFrame.durationMs / 1000}
              onChange={(v) =>
                Number.isFinite(v) &&
                patchFrame(active, {
                  durationMs: Math.round(Math.max(0.1, Math.min(20, v)) * 1000),
                })
              }
            >
              <Label className="type-label text-muted">
                {t("console.studio.strip.lengthSeconds")}
              </Label>
              <NumberStepper.Group>
                <NumberStepper.DecrementButton aria-label={t("console.studio.strip.shorter")} />
                <NumberStepper.Value />
                <NumberStepper.IncrementButton aria-label={t("console.studio.strip.longer")} />
              </NumberStepper.Group>
            </NumberStepper>
            <Button
              className="ms-auto"
              size="sm"
              variant="danger-soft"
              onPress={() => removeStep(active)}
            >
              <TrashBin aria-hidden className="size-4" /> {t("console.studio.timeline.removeStep")}
            </Button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
