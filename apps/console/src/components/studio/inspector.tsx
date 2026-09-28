import type { StudioPlayer } from "@academorix/api";
import {
  ARROW_LABEL,
  ARROW_TYPES,
  EQUIPMENT_KINDS,
  EQUIPMENT_LABEL,
  findElement,
  type BoardCommand,
  type BoardContent,
  type BoardLayer,
} from "@academorix/domain";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeSlash,
  Lock,
  LockOpen,
  Plus,
  TrashBin,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";

import { NumberInput, PlayerStatus, SelectInput, TextArea, TextInput } from "./studio-kit";

const TONES = [
  { id: "accent", label: "Volt" },
  { id: "info", label: "Blue" },
  { id: "warning", label: "Amber" },
  { id: "danger", label: "Red" },
  { id: "neutral", label: "White" },
] as const;

/** Properties of the selected element(s). Edits go through commands (undoable). */
export function ElementInspector({
  content,
  selection,
  squad,
  readOnly,
  exec,
  onDelete,
}: {
  content: BoardContent;
  selection: readonly string[];
  squad: ReadonlyMap<string, StudioPlayer>;
  readOnly: boolean;
  exec: (cmd: BoardCommand, coalesceKey?: string) => void;
  onDelete: () => void;
}) {
  if (!selection.length)
    return (
      <p className="type-small text-muted">
        Select something on the board to edit it. Shift-click or drag a box to select several.
      </p>
    );
  if (selection.length > 1)
    return (
      <div className="space-y-3">
        <p className="text-sm font-semibold">{selection.length} selected</p>
        <p className="type-small text-muted">
          Drag any of them to move the group; arrow keys nudge.
        </p>
        {!readOnly ? (
          <Button size="sm" variant="danger-soft" onPress={onDelete}>
            <TrashBin aria-hidden className="size-4" /> Delete {selection.length}
          </Button>
        ) : null}
      </div>
    );
  const el = findElement(content, selection[0]!);
  if (!el) return null;
  const upd = (patch: Record<string, unknown>, key?: string) =>
    exec({ type: "update", id: el.id, patch }, key);
  const layerSelect = (
    <SelectInput
      disabled={readOnly}
      label="Layer"
      options={content.layers.map((l) => ({ id: l.id, label: l.name }))}
      value={el.layerId}
      onChange={(v) => upd({ layerId: v })}
    />
  );

  return (
    <div className="space-y-3">
      {el.el === "token" ? (
        <>
          <SelectInput
            disabled={readOnly}
            label="Token"
            options={[
              { id: "player", label: "Our player" },
              { id: "opponent", label: "Opponent" },
              { id: "coach", label: "Coach" },
              { id: "ball", label: "Ball" },
            ]}
            value={el.kind}
            onChange={(v) => upd({ kind: v })}
          />
          {el.athleteId ? (
            <div className="rounded-lg bg-surface-secondary p-2">
              <p className="text-sm font-semibold">{squad.get(el.athleteId)?.name ?? el.label}</p>
              {squad.get(el.athleteId) ? <PlayerStatus p={squad.get(el.athleteId)!} /> : null}
              {!readOnly ? (
                <Button
                  className="mt-2"
                  size="sm"
                  variant="ghost"
                  onPress={() => upd({ athleteId: null, label: el.role ?? "", number: null })}
                >
                  Make generic
                </Button>
              ) : null}
            </div>
          ) : null}
          <div className="grid grid-cols-[1fr_5rem] gap-2">
            <TextInput
              disabled={readOnly}
              label="Label"
              maxLength={24}
              value={el.label}
              onChange={(v) => upd({ label: v }, `label:${el.id}`)}
            />
            <NumberInput
              disabled={readOnly}
              label="No."
              max={99}
              min={0}
              value={el.number ?? Number.NaN}
              onChange={(v) =>
                upd({ number: Math.max(0, Math.min(99, Math.round(v))) }, `num:${el.id}`)
              }
            />
          </div>
          <TextInput
            disabled={readOnly}
            label="Position / role"
            maxLength={12}
            value={el.role ?? ""}
            onChange={(v) => upd({ role: v || null }, `role:${el.id}`)}
          />
          <TextArea
            disabled={readOnly}
            label="Instructions (the athlete sees these in “My role”)"
            maxLength={500}
            placeholder="e.g. Hold the width, cross early"
            value={el.note ?? ""}
            onChange={(v) => upd({ note: v || null }, `note:${el.id}`)}
          />
        </>
      ) : null}
      {el.el === "arrow" ? (
        <>
          <SelectInput
            disabled={readOnly}
            label="Arrow"
            options={ARROW_TYPES.map((t) => ({ id: t, label: ARROW_LABEL[t] }))}
            value={el.type}
            onChange={(v) => upd({ type: v })}
          />
          <TextInput
            disabled={readOnly}
            label="Label"
            maxLength={40}
            value={el.label ?? ""}
            onChange={(v) => upd({ label: v || null }, `alabel:${el.id}`)}
          />
          <NumberInput
            disabled={readOnly}
            label="Appears at step"
            max={content.frames.length}
            min={0}
            value={el.appearsAt}
            onChange={(v) =>
              upd({ appearsAt: Math.max(0, Math.min(content.frames.length, Math.round(v))) })
            }
          />
        </>
      ) : null}
      {el.el === "zone" ? (
        <>
          <SelectInput
            disabled={readOnly}
            label="Shape"
            options={[
              { id: "rect", label: "Rectangle" },
              { id: "ellipse", label: "Ellipse" },
            ]}
            value={el.shape}
            onChange={(v) => upd({ shape: v })}
          />
          <SelectInput
            disabled={readOnly}
            label="Colour"
            options={TONES}
            value={el.tone}
            onChange={(v) => upd({ tone: v })}
          />
          <TextInput
            disabled={readOnly}
            label="Label"
            maxLength={40}
            value={el.label ?? ""}
            onChange={(v) => upd({ label: v || null }, `zlabel:${el.id}`)}
          />
        </>
      ) : null}
      {el.el === "equipment" ? (
        <>
          <SelectInput
            disabled={readOnly}
            label="Equipment"
            options={EQUIPMENT_KINDS.map((k) => ({ id: k, label: EQUIPMENT_LABEL[k] }))}
            value={el.kind}
            onChange={(v) => upd({ kind: v })}
          />
          <NumberInput
            disabled={readOnly}
            label="Rotation"
            max={360}
            min={-360}
            step={15}
            suffix="°"
            value={el.rotation}
            onChange={(v) => upd({ rotation: v }, `rot:${el.id}`)}
          />
        </>
      ) : null}
      {el.el === "note" ? (
        <TextArea
          disabled={readOnly}
          label="Text"
          maxLength={280}
          value={el.text}
          onChange={(v) => v && upd({ text: v }, `text:${el.id}`)}
        />
      ) : null}
      {layerSelect}
      {!readOnly ? (
        <Button size="sm" variant="danger-soft" onPress={onDelete}>
          <TrashBin aria-hidden className="size-4" /> Delete
        </Button>
      ) : null}
    </div>
  );
}

/** Layer list, top-most first: visibility, lock, order, add. */
export function LayersPanel({
  content,
  readOnly,
  exec,
}: {
  content: BoardContent;
  readOnly: boolean;
  exec: (cmd: BoardCommand) => void;
}) {
  const set = (layers: BoardLayer[]) => exec({ type: "replace", content: { ...content, layers } });
  const patch = (id: string, p: Partial<BoardLayer>) =>
    set(content.layers.map((l) => (l.id === id ? { ...l, ...p } : l)));
  const move = (i: number, dir: 1 | -1) => {
    const j = i + dir;
    if (j < 0 || j >= content.layers.length) return;
    const next = [...content.layers];
    [next[i], next[j]] = [next[j]!, next[i]!];
    set(next);
  };
  const shown = content.layers.map((l, i) => ({ l, i })).reverse();
  return (
    <div className="space-y-1">
      <ul aria-label="Layers" className="space-y-0.5">
        {shown.map(({ l, i }) => (
          <li
            key={l.id}
            className="flex items-center gap-1 rounded-md px-1 py-0.5 hover:bg-surface-secondary"
          >
            <span className="min-w-0 flex-1 truncate text-sm">{l.name}</span>
            <Button
              isIconOnly
              aria-label={l.visible ? `Hide ${l.name}` : `Show ${l.name}`}
              size="sm"
              variant="ghost"
              onPress={() => patch(l.id, { visible: !l.visible })}
            >
              {l.visible ? (
                <Eye aria-hidden className="size-4" />
              ) : (
                <EyeSlash aria-hidden className="size-4 text-muted" />
              )}
            </Button>
            <Button
              isDisabled={readOnly}
              isIconOnly
              aria-label={l.locked ? `Unlock ${l.name}` : `Lock ${l.name}`}
              size="sm"
              variant="ghost"
              onPress={() => patch(l.id, { locked: !l.locked })}
            >
              {l.locked ? (
                <Lock aria-hidden className="size-4" />
              ) : (
                <LockOpen aria-hidden className="size-4 text-muted" />
              )}
            </Button>
            <Button
              isDisabled={readOnly || i === content.layers.length - 1}
              isIconOnly
              aria-label={`Move ${l.name} up`}
              size="sm"
              variant="ghost"
              onPress={() => move(i, 1)}
            >
              <ChevronLeft aria-hidden className="size-4 rotate-90" />
            </Button>
            <Button
              isDisabled={readOnly || i === 0}
              isIconOnly
              aria-label={`Move ${l.name} down`}
              size="sm"
              variant="ghost"
              onPress={() => move(i, -1)}
            >
              <ChevronRight aria-hidden className="size-4 rotate-90" />
            </Button>
          </li>
        ))}
      </ul>
      {!readOnly && content.layers.length < 12 ? (
        <Button
          size="sm"
          variant="ghost"
          onPress={() => {
            let n = content.layers.length + 1;
            while (content.layers.some((l) => l.id === `layer${n}`)) n++;
            set([
              ...content.layers,
              { id: `layer${n}`, name: `Layer ${n}`, visible: true, locked: false },
            ]);
          }}
        >
          <Plus aria-hidden className="size-4" /> Add layer
        </Button>
      ) : null}
    </div>
  );
}
