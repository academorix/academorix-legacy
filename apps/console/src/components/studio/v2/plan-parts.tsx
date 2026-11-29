import type { StudioDrillView } from "@academorix/api";
import { type IntensityLevel, type PlanBlock, type PlanPhase } from "@academorix/domain";
import { useDraggable } from "@dnd-kit/core";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Grip, Plus, TrashBin } from "@gravity-ui/icons";
import { Button, Chip, Label, Link, Slider, Tooltip } from "@heroui/react";
import { NumberStepper } from "@heroui-pro/react/number-stepper";
import { clsx } from "clsx";

import { formatTime } from "@/components/dashboard/format";
import { DRAG_HANDLE_DRAGGING, DRAG_HANDLE_STATES } from "@/components/platform/drag-handle";
import { SummaryTable } from "@/components/platform/summary-table";
import { SortHandle } from "@/components/website/section-list";
import { useT } from "@/components/i18n/i18n";

import { TextInput } from "../studio-kit";
import { clockAt, type PlanFit, type TimelineSegment } from "./plan-model";
import { intensityWord, phaseWord } from "../studio-words";

/*
 * The session plan's parts on the approved canvas (StudioSessionPlan): the proportional timeline
 * bar with clock times and the fit line, a block card (time range, phase word, title, drill line,
 * Open the board, minutes as a Pro NumberStepper, intensity as a five-step Slider said in words),
 * the over-time table, and a drill tile for the start column. Colour is never the only sign: every
 * phase and intensity carries its word.
 */

// Phase marks: the chart series tokens (a data series, never a status tone such as warning). They
// only ever draw an edge or a stripe beside foreground text on the surface, so the academy's accent,
// light or dark, never decides whether the phase word can be read; the word carries the meaning.
export const PHASE_STRIPE: Record<PlanPhase, string> = {
  warm_up: "bg-[var(--chart-4)]",
  drill: "bg-[var(--chart-2)]",
  game: "bg-[var(--chart-1)]",
  cool_down: "bg-[var(--chart-5)]",
};
const PHASE_EDGE: Record<PlanPhase, string> = {
  warm_up: "border-t-[var(--chart-4)]",
  drill: "border-t-[var(--chart-2)]",
  game: "border-t-[var(--chart-1)]",
  cool_down: "border-t-[var(--chart-5)]",
};

/** "16:30" from the session start, else the minute offset ("15 min"). */
function useClock(startsAt: string | null) {
  const t = useT();
  return (minutes: number) =>
    startsAt
      ? formatTime(clockAt(startsAt, minutes))
      : t("console.studio.plan.minutesShort", { minutes });
}

export function PlanTimelineBar({
  segments,
  fit,
  startsAt,
}: {
  segments: readonly TimelineSegment[];
  fit: PlanFit;
  startsAt: string | null;
}) {
  const t = useT();
  const clock = useClock(startsAt);
  const described = segments
    .map((s) =>
      t("console.studio.planV2.segment", { phase: phaseWord(t, s.phase), minutes: s.minutes }),
    )
    .join(", ");
  const fitLine =
    fit.kind === "noSession"
      ? t("console.studio.planV2.totalAlone", { total: fit.total })
      : t("console.studio.planV2.total", { total: fit.total, session: fit.session });
  return (
    <section aria-labelledby="plan-timeline" className="space-y-2" data-slot="plan-timeline">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="type-h3" id="plan-timeline">
          {t("console.studio.planV2.timeline")}
        </h2>
        <p className="type-small flex items-center gap-2 tabular-nums">
          <span className="font-semibold">{fitLine}</span>
          {fit.kind === "fits" ? (
            <Chip color="success" size="sm" variant="soft">
              <Chip.Label>{t("console.studio.planV2.fits")}</Chip.Label>
            </Chip>
          ) : fit.kind === "over" ? (
            <Chip color="warning" size="sm" variant="soft">
              <Chip.Label>{t("console.studio.planV2.over", { minutes: fit.by })}</Chip.Label>
            </Chip>
          ) : fit.kind === "short" ? (
            <Chip size="sm" variant="soft">
              <Chip.Label>{t("console.studio.planV2.short", { minutes: fit.by })}</Chip.Label>
            </Chip>
          ) : null}
        </p>
      </div>
      <div
        aria-label={`${described}. ${fitLine}.`}
        className="flex h-8 overflow-hidden rounded-control border border-separator bg-surface-secondary"
        role="img"
      >
        {segments.map((s) => (
          <span
            key={s.id}
            className={clsx(
              "flex min-w-0 items-center overflow-hidden border-e border-t-4 border-e-separator bg-surface px-1.5 type-caption font-semibold text-foreground last:border-e-0",
              PHASE_EDGE[s.phase],
            )}
            style={{ width: `${s.share * 100}%` }}
            title={t("console.studio.planV2.segmentTitle", {
              phase: phaseWord(t, s.phase),
              title: s.title,
              minutes: s.minutes,
            })}
          >
            <span className="truncate">{phaseWord(t, s.phase)}</span>
          </span>
        ))}
      </div>
      {segments.length ? (
        <ol aria-hidden className="flex type-caption text-muted tabular-nums">
          {segments.map((s) => (
            <li key={s.id} className="min-w-0 truncate" style={{ width: `${s.share * 100}%` }}>
              {clock(s.start)}
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}

export function PlanFitTable({
  rows,
  blocks,
}: {
  rows: readonly { id: string; now: number; after: number }[];
  blocks: readonly PlanBlock[];
}) {
  const t = useT();
  const byId = new Map(blocks.map((b) => [b.id, b]));
  return (
    <SummaryTable
      caption={t("console.studio.planV2.fitCaption")}
      columns={[
        {
          id: "block",
          header: t("console.studio.plan.block"),
          cell: (r) => {
            const b = byId.get(r.id);
            return b ? (
              <span>
                <span className="text-muted">{phaseWord(t, b.phase)}</span> {b.title}
              </span>
            ) : null;
          },
        },
        { id: "now", header: t("console.studio.planV2.now"), align: "end", cell: (r) => r.now },
        {
          id: "after",
          header: t("console.studio.planV2.afterFit"),
          align: "end",
          cell: (r) => <span className="font-semibold">{r.after}</span>,
        },
      ]}
      getRowId={(r) => r.id}
      minWidth={320}
      rows={rows}
    />
  );
}

export function PlanBlockCard({
  block,
  start,
  startsAt,
  drill,
  readOnly,
  flagged,
  onChange,
  onRemove,
}: {
  block: PlanBlock;
  start: number;
  startsAt: string | null;
  drill: StudioDrillView | undefined;
  readOnly: boolean;
  flagged: boolean;
  onChange: (b: PlanBlock) => void;
  onRemove: () => void;
}) {
  const t = useT();
  const clock = useClock(startsAt);
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: block.id,
    data: { type: "block", block },
    disabled: readOnly,
  });
  const intensity = Math.min(5, Math.max(1, block.intensity)) as IntensityLevel;
  return (
    <li
      ref={setNodeRef}
      className={clsx(
        "relative flex gap-2 rounded-surface border bg-surface p-3 ps-4",
        flagged ? "border-warning" : "border-separator",
        isDragging && "opacity-70 shadow-overlay",
      )}
      data-slot="plan-block"
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <span
        aria-hidden
        className={clsx("absolute inset-y-3 start-1 w-1 rounded-full", PHASE_STRIPE[block.phase])}
      />
      {!readOnly ? (
        <SortHandle
          activatorRef={setActivatorNodeRef}
          attributes={attributes}
          className={clsx("self-start p-1", DRAG_HANDLE_STATES, isDragging && DRAG_HANDLE_DRAGGING)}
          label={t("console.studio.plan.reorder", { title: block.title })}
          listeners={listeners}
        >
          <Grip aria-hidden className="size-4" />
        </SortHandle>
      ) : null}
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="type-data text-muted tabular-nums">
            {t("console.studio.planV2.range", {
              from: clock(start),
              to: clock(start + block.durationMin),
            })}
          </span>
          <Chip size="sm" variant="soft">
            <Chip.Label>{phaseWord(t, block.phase)}</Chip.Label>
          </Chip>
        </div>
        <TextInput
          hideLabel
          disabled={readOnly}
          label={t("console.studio.plan.block")}
          maxLength={80}
          value={block.title}
          onChange={(title) => onChange({ ...block, title })}
        />
        <p className="type-small flex flex-wrap items-center gap-x-2 text-muted">
          {drill ? (
            <>
              <span>
                {drill.source === "own"
                  ? t("console.studio.planV2.myDrill")
                  : drill.source === "academy"
                    ? t("console.studio.planV2.academyDrill")
                    : t("console.studio.planV2.starterDrill")}
              </span>
              {drill.boardId ? (
                <Link
                  aria-label={t("console.studio.planV2.openBoardNamed", { title: drill.title })}
                  className="font-semibold text-link"
                  href={`/studio/boards/${drill.boardId}`}
                >
                  {t("console.studio.planV2.openBoard")}
                </Link>
              ) : null}
            </>
          ) : (
            <span>{t("console.studio.planV2.noDrill")}</span>
          )}
        </p>
        <div className="flex flex-wrap items-end gap-4">
          <NumberStepper
            className="flex-col items-start gap-1"
            isDisabled={readOnly}
            maxValue={180}
            minValue={1}
            size="sm"
            value={block.durationMin}
            onChange={(v) =>
              Number.isFinite(v) && onChange({ ...block, durationMin: Math.round(v) })
            }
          >
            <Label className="type-label text-muted">{t("console.studio.plan.minutes")}</Label>
            <NumberStepper.Group>
              <NumberStepper.DecrementButton aria-label={t("console.studio.planV2.minuteLess")} />
              <NumberStepper.Value />
              <NumberStepper.IncrementButton aria-label={t("console.studio.planV2.minuteMore")} />
            </NumberStepper.Group>
          </NumberStepper>
          <Slider
            className="w-44"
            isDisabled={readOnly}
            maxValue={5}
            minValue={1}
            step={1}
            value={intensity}
            onChange={(v) => typeof v === "number" && onChange({ ...block, intensity: v })}
          >
            <Label className="type-label text-muted">{t("console.studio.plan.intensity")}</Label>
            <Slider.Output>
              {t("console.studio.planV2.intensityValue", {
                level: intensity,
                word: intensityWord(t, intensity),
              })}
            </Slider.Output>
            <Slider.Track>
              <Slider.Fill />
              <Slider.Thumb />
            </Slider.Track>
          </Slider>
          {!readOnly ? (
            <Tooltip delay={300}>
              <Button
                isIconOnly
                aria-label={t("console.studio.plan.remove", { title: block.title })}
                className="ms-auto"
                size="sm"
                variant="ghost"
                onPress={onRemove}
              >
                <TrashBin aria-hidden className="size-4" />
              </Button>
              <Tooltip.Content>
                {t("console.studio.plan.remove", { title: block.title })}
              </Tooltip.Content>
            </Tooltip>
          ) : null}
        </div>
      </div>
    </li>
  );
}

/** A drill in the start column: drag it into the plan, or press its Add button. */
export function PlanDrillTile({
  drill,
  inPlan,
  disabled,
  onAdd,
}: {
  drill: StudioDrillView;
  inPlan: boolean;
  disabled: boolean;
  onAdd: () => void;
}) {
  const t = useT();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `drill:${drill.id}`,
    data: { type: "drill", drill },
    disabled,
  });
  const source =
    drill.source === "own"
      ? t("console.studio.planV2.mine")
      : drill.source === "academy"
        ? t("console.studio.plan.sourceAcademy")
        : t("console.studio.planV2.starterSet");
  return (
    <li className="flex items-start gap-1">
      <div
        ref={setNodeRef}
        aria-label={t("console.studio.plan.drillTileLabel", {
          title: drill.title,
          minutes: drill.durationMin,
        })}
        className={clsx(
          "min-w-0 flex-1 rounded-control border border-separator bg-surface p-2",
          !disabled && "cursor-grab active:cursor-grabbing",
          isDragging && "opacity-40",
        )}
        {...attributes}
        {...listeners}
      >
        <p className="type-small truncate font-semibold">{drill.title}</p>
        <p className="type-caption text-muted">
          {t(inPlan ? "console.studio.planV2.tileMetaInPlan" : "console.studio.planV2.tileMeta", {
            minutes: drill.durationMin,
            source,
          })}
        </p>
      </div>
      {!disabled ? (
        <Tooltip delay={300}>
          <Button
            isIconOnly
            aria-label={t("console.studio.planV2.addDrill", { title: drill.title })}
            size="sm"
            variant="ghost"
            onPress={onAdd}
          >
            <Plus aria-hidden className="size-4" />
          </Button>
          <Tooltip.Content>
            {t("console.studio.planV2.addDrill", { title: drill.title })}
          </Tooltip.Content>
        </Tooltip>
      ) : null}
    </li>
  );
}
