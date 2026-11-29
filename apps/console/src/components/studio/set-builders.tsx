import { formatNumber } from "@/components/dashboard/format";
import type { StudioPlayer } from "@academorix/api";
import {
  formatSendOff,
  formatSwimSet,
  parseSwimSet,
  sequenceSeconds,
  SWIM_ZONE_LABEL,
  SWIM_ZONES,
  swimTotals,
  TECHNIQUES,
  techniqueName,
  type BoardCommand,
  type BoardContent,
  type SwimPlan,
  type TechniqueSequence,
  type TechniqueStep,
} from "@academorix/domain";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Grip, Plus, TrashBin } from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useState } from "react";

import { MetricKpi } from "@/components/dashboard/analytics/metric-kpi";
import { clsx } from "clsx";
import { DRAG_HANDLE_DRAGGING, DRAG_HANDLE_STATES } from "@/components/platform/drag-handle";
import { FillMeter } from "@/components/platform/fill-meter";
import { useT } from "@/components/i18n/i18n";

import { NumberInput, SelectInput, TextInput } from "./studio-kit";

/** Swim-set notation the parser reads — kept in English in every language. */
const SWIM_SET_EXAMPLE = "8x50 free on 1:00 EN2";

const uid = (prefix: string, used: readonly { id: string }[]) => {
  let n = used.length + 1;
  while (used.some((u) => u.id === `${prefix}${n}`)) n++;
  return `${prefix}${n}`;
};

/** Swimming: a set builder instead of a field — blocks of sets, lanes, zone totals. */
export function SwimSetBuilder({
  content,
  squad,
  readOnly,
  exec,
}: {
  content: BoardContent;
  squad: readonly StudioPlayer[];
  readOnly: boolean;
  exec: (cmd: BoardCommand, coalesceKey?: string) => void;
}) {
  const t = useT();
  const plan = content.swim!;
  const set = (next: SwimPlan, key?: string) =>
    exec({ type: "replace", content: { ...content, swim: next } }, key);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState<Record<string, string>>({});
  const totals = swimTotals(plan);
  const allSets = plan.blocks.flatMap((b) => b.sets);

  const addSet = (blockId: string) => {
    const text = drafts[blockId]?.trim() ?? "";
    const parsed = parseSwimSet(text, uid("s", allSets));
    if (!parsed) {
      setError({
        ...error,
        [blockId]: t("console.studio.sets.parseError", { example: SWIM_SET_EXAMPLE }),
      });
      return;
    }
    setError({ ...error, [blockId]: "" });
    setDrafts({ ...drafts, [blockId]: "" });
    set({
      ...plan,
      blocks: plan.blocks.map((b) => (b.id === blockId ? { ...b, sets: [...b.sets, parsed] } : b)),
    });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
      <div className="space-y-3">
        {plan.blocks.map((b) => (
          <Card key={b.id} className="gap-2 p-3">
            <div className="flex flex-wrap items-end gap-2">
              <TextInput
                className="flex-1"
                disabled={readOnly}
                label={t("console.studio.sets.block")}
                value={b.title}
                onChange={(v) =>
                  v &&
                  set(
                    {
                      ...plan,
                      blocks: plan.blocks.map((x) => (x.id === b.id ? { ...x, title: v } : x)),
                    },
                    `title:${b.id}`,
                  )
                }
              />
              <NumberInput
                className="w-24"
                disabled={readOnly}
                label={t("console.studio.sets.rounds")}
                max={20}
                min={1}
                suffix="×"
                value={b.rounds}
                onChange={(v) =>
                  set({
                    ...plan,
                    blocks: plan.blocks.map((x) =>
                      x.id === b.id
                        ? { ...x, rounds: Math.max(1, Math.min(20, Math.round(v))) }
                        : x,
                    ),
                  })
                }
              />
            </div>
            <ul className="divide-y divide-border">
              {b.sets.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-2 py-1.5">
                  <span className="type-data min-w-48 flex-1 type-small">{formatSwimSet(s)}</span>
                  <SelectInput
                    hideLabel
                    className="w-40"
                    disabled={readOnly}
                    label={t("console.studio.sets.zone")}
                    options={SWIM_ZONES.map((z) => ({
                      id: z,
                      label: `${z} · ${SWIM_ZONE_LABEL[z]}`,
                    }))}
                    value={s.zone}
                    onChange={(z) =>
                      set({
                        ...plan,
                        blocks: plan.blocks.map((x) =>
                          x.id === b.id
                            ? {
                                ...x,
                                sets: x.sets.map((y) => (y.id === s.id ? { ...y, zone: z } : y)),
                              }
                            : x,
                        ),
                      })
                    }
                  />
                  {!readOnly ? (
                    <Button
                      isIconOnly
                      aria-label={t("console.studio.sets.removeSet", { set: formatSwimSet(s) })}
                      size="sm"
                      variant="ghost"
                      onPress={() =>
                        set({
                          ...plan,
                          blocks: plan.blocks.map((x) =>
                            x.id === b.id ? { ...x, sets: x.sets.filter((y) => y.id !== s.id) } : x,
                          ),
                        })
                      }
                    >
                      <TrashBin aria-hidden className="size-4" />
                    </Button>
                  ) : null}
                </li>
              ))}
              {!b.sets.length ? (
                <li className="type-small py-2 text-muted">{t("console.studio.sets.noSets")}</li>
              ) : null}
            </ul>
            {!readOnly ? (
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  addSet(b.id);
                }}
              >
                <TextInput
                  className="flex-1"
                  label={t("console.studio.sets.addSet")}
                  placeholder={SWIM_SET_EXAMPLE}
                  value={drafts[b.id] ?? ""}
                  onChange={(v) => setDrafts({ ...drafts, [b.id]: v })}
                />
                <Button size="sm" type="submit">
                  <Plus aria-hidden className="size-4" /> {t("console.studio.sets.add")}
                </Button>
                {error[b.id] ? (
                  <p className="type-small w-full text-danger" role="alert">
                    {error[b.id]}
                  </p>
                ) : null}
              </form>
            ) : null}
          </Card>
        ))}
        {!readOnly ? (
          <Button
            size="sm"
            variant="secondary"
            onPress={() =>
              set({
                ...plan,
                blocks: [
                  ...plan.blocks,
                  {
                    id: uid("b", plan.blocks),
                    title: t("console.studio.sets.newBlock"),
                    rounds: 1,
                    sets: [],
                  },
                ],
              })
            }
          >
            <Plus aria-hidden className="size-4" /> {t("console.studio.sets.addBlock")}
          </Button>
        ) : null}
      </div>
      <aside className="space-y-3">
        <Card className="gap-1 p-3">
          {/* Session distance on the KPI primitive (E23); time in the water is its detail line. */}
          <MetricKpi
            className="-mx-3 -mt-3"
            detail={t("console.studio.sets.inWater", {
              time: formatSendOff(totals.seconds),
              pool: plan.poolLength,
            })}
            display={`${formatNumber(totals.distance)} m`}
            label={t("console.studio.sets.totals")}
            value={totals.distance}
          />
          <ul className="mt-2 space-y-1">
            {SWIM_ZONES.filter((z) => totals.byZone[z] > 0).map((z) => (
              <li key={z} className="flex items-center gap-2 type-caption">
                <span className="w-10 font-semibold">{z}</span>
                <FillMeter
                  className="flex-1"
                  label={t("console.studio.sets.zoneShare", { zone: z })}
                  max={totals.distance}
                  value={totals.byZone[z]}
                  valueText={t("console.studio.sets.zoneShareValue", {
                    metres: totals.byZone[z],
                    total: totals.distance,
                  })}
                />
                <span className="w-14 text-end tabular-nums">{totals.byZone[z]} m</span>
              </li>
            ))}
          </ul>
          <SelectInput
            className="mt-2"
            disabled={readOnly}
            label={t("console.studio.sets.pool")}
            options={[
              { id: "25", label: "25 m" },
              { id: "50", label: "50 m" },
            ]}
            value={String(plan.poolLength) as "25" | "50"}
            onChange={(v) => set({ ...plan, poolLength: v === "50" ? 50 : 25 })}
          />
        </Card>
        <Card className="gap-2 p-3">
          <p className="type-label text-muted">{t("console.studio.sets.lanes")}</p>
          {plan.lanes.map((l) => (
            <div key={l.id} className="space-y-1">
              <p className="type-small font-semibold">
                {l.name}{" "}
                <span className="type-small text-muted">
                  {t("console.studio.sets.sendOff", { sec: l.intervalOffsetSec })}
                </span>
              </p>
              <p className="type-small text-muted">
                {l.athleteIds
                  .map(
                    (id) =>
                      squad.find((p) => p.athleteId === id)?.name ??
                      t("console.studio.sets.swimmer"),
                  )
                  .join(", ") || t("console.studio.sets.nobody")}
              </p>
            </div>
          ))}
          {!readOnly && squad.length ? (
            <div className="space-y-1 border-t border-border pt-2">
              {squad.map((p) => {
                const lane = plan.lanes.find((l) => l.athleteIds.includes(p.athleteId));
                return (
                  <SelectInput
                    key={p.athleteId}
                    label={p.name}
                    options={[
                      { id: "", label: t("console.studio.sets.noLane") },
                      ...plan.lanes.map((l) => ({ id: l.id, label: l.name })),
                    ]}
                    value={lane?.id ?? ""}
                    onChange={(laneId) =>
                      set({
                        ...plan,
                        lanes: plan.lanes.map((l) => ({
                          ...l,
                          athleteIds:
                            l.id === laneId
                              ? [...l.athleteIds.filter((a) => a !== p.athleteId), p.athleteId]
                              : l.athleteIds.filter((a) => a !== p.athleteId),
                        })),
                      })
                    }
                  />
                );
              })}
            </div>
          ) : null}
          {!readOnly && plan.lanes.length < 10 ? (
            <Button
              size="sm"
              variant="ghost"
              onPress={() =>
                set({
                  ...plan,
                  lanes: [
                    ...plan.lanes,
                    {
                      id: uid("l", plan.lanes),
                      name: t("console.studio.sets.laneName", { n: plan.lanes.length + 1 }),
                      intervalOffsetSec: plan.lanes.length * 5,
                      athleteIds: [],
                    },
                  ],
                })
              }
            >
              <Plus aria-hidden className="size-4" /> {t("console.studio.sets.addLane")}
            </Button>
          ) : null}
        </Card>
      </aside>
    </div>
  );
}

function SortableStep({
  step,
  index,
  readOnly,
  onChange,
  onRemove,
}: {
  step: TechniqueStep;
  index: number;
  readOnly: boolean;
  onChange: (s: TechniqueStep) => void;
  onRemove: () => void;
}) {
  const t = useT();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: step.id,
    disabled: readOnly,
  });
  return (
    <li
      ref={setNodeRef}
      className={clsx(
        "flex flex-wrap items-end gap-2 rounded-surface border border-border bg-surface p-2",
        isDragging && "relative z-10 shadow-overlay",
      )}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.6 : 1,
      }}
    >
      {!readOnly ? (
        <button
          aria-label={t("console.studio.sets.reorderStep", { n: index + 1 })}
          className={clsx(
            "self-center p-1",
            DRAG_HANDLE_STATES,
            isDragging && DRAG_HANDLE_DRAGGING,
          )}
          type="button"
          {...attributes}
          {...listeners}
        >
          <Grip aria-hidden className="size-4" />
        </button>
      ) : null}
      <span className="type-data self-center type-data text-muted tabular-nums">{index + 1}.</span>
      <SelectInput
        className="min-w-52 flex-1"
        disabled={readOnly}
        label={t("console.studio.sets.technique")}
        options={[
          ...TECHNIQUES.map((tq) => ({ id: tq.key, label: tq.name })),
          ...(TECHNIQUES.some((tq) => tq.key === step.technique)
            ? []
            : [{ id: step.technique, label: step.technique }]),
        ]}
        value={step.technique}
        onChange={(v) => onChange({ ...step, technique: v })}
      />
      <SelectInput
        className="w-28"
        disabled={readOnly}
        label={t("console.studio.sets.side")}
        options={[
          { id: "", label: "—" },
          { id: "left", label: t("console.studio.sets.left") },
          { id: "right", label: t("console.studio.sets.right") },
          { id: "both", label: t("console.studio.sets.both") },
        ]}
        value={step.side ?? ""}
        onChange={(v) => onChange({ ...step, side: v ? (v as "left" | "right" | "both") : null })}
      />
      <NumberInput
        className="w-20"
        disabled={readOnly}
        label={t("console.studio.sets.reps")}
        max={200}
        min={1}
        value={step.reps}
        onChange={(v) => onChange({ ...step, reps: Math.max(1, Math.min(200, Math.round(v))) })}
      />
      <TextInput
        className="min-w-40 flex-1"
        disabled={readOnly}
        label={t("console.studio.sets.cue")}
        maxLength={140}
        value={step.cue ?? ""}
        onChange={(v) => onChange({ ...step, cue: v || null })}
      />
      {!readOnly ? (
        <Button
          isIconOnly
          aria-label={t("console.studio.sets.removeStep", { n: index + 1 })}
          size="sm"
          variant="ghost"
          onPress={onRemove}
        >
          <TrashBin aria-hidden className="size-4" />
        </Button>
      ) : null}
    </li>
  );
}

/** Martial arts: technique sequences, reorderable with dnd-kit. */
export function SequenceBuilder({
  content,
  readOnly,
  exec,
}: {
  content: BoardContent;
  readOnly: boolean;
  exec: (cmd: BoardCommand, coalesceKey?: string) => void;
}) {
  const t = useT();
  const seq = content.sequence!;
  const set = (next: TechniqueSequence, key?: string) =>
    exec({ type: "replace", content: { ...content, sequence: next } }, key);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = seq.steps.findIndex((s) => s.id === e.active.id);
    const to = seq.steps.findIndex((s) => s.id === e.over!.id);
    set({ ...seq, steps: arrayMove(seq.steps, from, to) });
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <TextInput
          className="min-w-60 flex-1"
          disabled={readOnly}
          label={t("console.studio.sets.sequence")}
          value={seq.title}
          onChange={(v) => v && set({ ...seq, title: v }, "seq-title")}
        />
        <TextInput
          className="w-40"
          disabled={readOnly}
          label={t("console.studio.sets.fromBelt")}
          value={seq.beltLevel ?? ""}
          onChange={(v) => set({ ...seq, beltLevel: v || null }, "seq-belt")}
        />
        <NumberInput
          className="w-28"
          disabled={readOnly}
          label={t("console.studio.sets.tempo")}
          max={30}
          min={0.5}
          step={0.5}
          suffix="s/rep"
          value={seq.tempoSec}
          onChange={(v) => set({ ...seq, tempoSec: Math.max(0.5, Math.min(30, v)) })}
        />
        <p className="type-small ms-auto text-muted">
          {t("console.studio.sets.onePass")}{" "}
          <span className="font-semibold text-foreground tabular-nums">
            {formatSendOff(sequenceSeconds(seq))}
          </span>{" "}
          ·{" "}
          {seq.steps
            .map((s) => techniqueName(s.technique))
            .slice(0, 3)
            .join(" → ")}
          {seq.steps.length > 3 ? " …" : ""}
        </p>
      </div>
      <DndContext collisionDetection={closestCenter} sensors={sensors} onDragEnd={onDragEnd}>
        <SortableContext items={seq.steps.map((s) => s.id)} strategy={verticalListSortingStrategy}>
          <ol aria-label={t("console.studio.timeline.steps")} className="space-y-1.5">
            {seq.steps.map((s, i) => (
              <SortableStep
                key={s.id}
                index={i}
                readOnly={readOnly}
                step={s}
                onChange={(next) =>
                  set(
                    { ...seq, steps: seq.steps.map((x) => (x.id === s.id ? next : x)) },
                    `step:${s.id}`,
                  )
                }
                onRemove={() => set({ ...seq, steps: seq.steps.filter((x) => x.id !== s.id) })}
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      {!seq.steps.length ? (
        <p className="type-small text-muted">{t("console.studio.sets.noSteps")}</p>
      ) : null}
      {!readOnly ? (
        <Button
          size="sm"
          variant="secondary"
          onPress={() =>
            set({
              ...seq,
              steps: [
                ...seq.steps,
                {
                  id: uid("st", seq.steps),
                  technique: TECHNIQUES[0]!.key,
                  stance: null,
                  side: null,
                  reps: 5,
                  durationSec: null,
                  cue: null,
                },
              ],
            })
          }
        >
          <Plus aria-hidden className="size-4" /> {t("console.studio.sets.addStep")}
        </Button>
      ) : null}
    </div>
  );
}
