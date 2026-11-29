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
  type ElementPatch,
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
import { Button, Label, Switch } from "@heroui/react";

import { SettingSwitch } from "@/components/platform/setting-switch";
import { useT } from "@/components/i18n/i18n";

import { NumberInput, PlayerStatus, SelectInput, TextArea, TextInput } from "./studio-kit";

/** Zone colours; the label is a catalog key. */
const TONES = [
  { id: "accent", labelKey: "console.studio.inspector.tone.accent" },
  { id: "info", labelKey: "console.studio.inspector.tone.info" },
  { id: "warning", labelKey: "console.studio.inspector.tone.warning" },
  { id: "danger", labelKey: "console.studio.inspector.tone.danger" },
  { id: "neutral", labelKey: "console.studio.inspector.tone.neutral" },
] as const;

/** Properties of the selected element(s). Edits go through commands (undoable). */
export function ElementInspector({
  content,
  selection,
  squad,
  readOnly,
  exec,
  activeStep,
  stepPatches,
  onStepPatch,
  onDelete,
  onReplaceAthlete,
  onRemoveFromBoard,
  markerKind,
  onMarkerKind,
}: {
  content: BoardContent;
  selection: readonly string[];
  squad: ReadonlyMap<string, StudioPlayer>;
  readOnly: boolean;
  exec: (cmd: BoardCommand, coalesceKey?: string) => void;
  /** Current active step (0 = board as drawn). */
  activeStep?: number;
  /** Patches at the current step. */
  stepPatches?: ReadonlyMap<string, ElementPatch>;
  /** Handler for setting a patch at the current step. */
  onStepPatch?: (id: string, patch: ElementPatch | null) => void;
  onDelete: () => void;
  onReplaceAthlete: (player: StudioPlayer) => void;
  onRemoveFromBoard: () => void;
  /** Marker kind for next marker placement */
  markerKind?: "number" | "letter";
  /** Handler for changing marker kind */
  onMarkerKind?: (kind: "number" | "letter") => void;
}) {
  const t = useT();
  if (!selection.length)
    return <p className="type-small text-muted">{t("console.studio.inspector.selectHint")}</p>;
  if (selection.length > 1)
    return (
      <div className="space-y-3">
        <p className="type-small font-semibold">
          {t("console.studio.inspector.selected", { count: selection.length })}
        </p>
        <p className="type-small text-muted">{t("console.studio.inspector.groupHint")}</p>
        {!readOnly ? (
          <Button size="sm" variant="danger-soft" onPress={onDelete}>
            <TrashBin aria-hidden className="size-4" />{" "}
            {t("console.studio.inspector.deleteCount", { count: selection.length })}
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
      label={t("console.studio.inspector.layer")}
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
            label={t("console.studio.inspector.token")}
            options={[
              { id: "player", label: t("console.studio.inspector.ourPlayer") },
              { id: "opponent", label: t("console.studio.inspector.opponent") },
              { id: "coach", label: t("console.studio.inspector.coach") },
              { id: "ball", label: t("console.studio.inspector.ball") },
            ]}
            value={el.kind}
            onChange={(v) => upd({ kind: v })}
          />
          {el.athleteId ? (
            <div className="rounded-surface bg-surface-secondary p-2">
              <p className="type-small font-semibold">
                {squad.get(el.athleteId)?.name ?? el.label}
              </p>
              {squad.get(el.athleteId) ? <PlayerStatus p={squad.get(el.athleteId)!} /> : null}
              {!readOnly ? (
                <>
                  <SelectInput<string>
                    className="mt-2"
                    disabled={readOnly}
                    hideLabel
                    label={t("console.studio.inspector.replaceAthlete")}
                    options={[
                      { id: "", label: t("console.studio.inspector.replacePlaceholder") },
                      ...Array.from(squad.values())
                        .filter((p) => p.athleteId !== el.athleteId)
                        .sort((a, b) => a.name.localeCompare(b.name))
                        .map((p) => ({
                          id: p.athleteId as string,
                          label: p.number !== null ? `#${p.number} ${p.name}` : p.name,
                        })),
                    ]}
                    value=""
                    onChange={(v) => {
                      if (!v) return;
                      const player = Array.from(squad.values()).find((p) => p.athleteId === v);
                      if (player) onReplaceAthlete(player);
                    }}
                  />
                  <Button
                    className="mt-2"
                    size="sm"
                    variant="danger-soft"
                    onPress={onRemoveFromBoard}
                  >
                    {t("console.studio.inspector.removeFromBoard")}
                  </Button>
                  <Button
                    className="mt-2"
                    size="sm"
                    variant="ghost"
                    onPress={() => upd({ athleteId: null, label: el.role ?? "", number: null })}
                  >
                    {t("console.studio.inspector.makeGeneric")}
                  </Button>
                </>
              ) : null}
            </div>
          ) : null}
          <div className="grid grid-cols-[1fr_5rem] gap-2">
            <TextInput
              disabled={readOnly}
              label={t("console.studio.inspector.label")}
              maxLength={24}
              value={el.label}
              onChange={(v) => upd({ label: v }, `label:${el.id}`)}
            />
            <NumberInput
              disabled={readOnly}
              label={t("console.studio.inspector.number")}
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
            label={t("console.studio.inspector.role")}
            maxLength={12}
            value={el.role ?? ""}
            onChange={(v) => upd({ role: v || null }, `role:${el.id}`)}
          />
          <TextArea
            disabled={readOnly}
            label={t("console.studio.inspector.instructions")}
            maxLength={500}
            placeholder={t("console.studio.inspector.instructionsPlaceholder")}
            value={el.note ?? ""}
            onChange={(v) => upd({ note: v || null }, `note:${el.id}`)}
          />
        </>
      ) : null}
      {el.el === "arrow" ? (
        <>
          <SelectInput
            disabled={readOnly}
            label={t("console.studio.inspector.arrow")}
            options={ARROW_TYPES.map((a) => ({ id: a, label: ARROW_LABEL[a] }))}
            value={el.type}
            onChange={(v) => upd({ type: v })}
          />
          <SelectInput
            disabled={readOnly}
            label={t("console.studio.inspector.arrowStyle")}
            options={[
              { id: "arrow", label: t("console.studio.inspector.arrowStyleArrow") },
              { id: "line", label: t("console.studio.inspector.arrowStyleLine") },
              { id: "freehand", label: t("console.studio.inspector.arrowStyleFreehand") },
            ].filter((opt) => {
              // Line style only available for 2-point arrows
              if (opt.id === "line") {
                return el.points.length === 4;
              }
              return true;
            })}
            value={el.style ?? "arrow"}
            onChange={(v) => upd({ style: v === "arrow" ? undefined : v })}
          />
          <TextInput
            disabled={readOnly}
            label={t("console.studio.inspector.label")}
            maxLength={40}
            value={el.label ?? ""}
            onChange={(v) => upd({ label: v || null }, `alabel:${el.id}`)}
          />
          <NumberInput
            disabled={readOnly}
            label={t("console.studio.inspector.appearsAt")}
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
            label={t("console.studio.inspector.shape")}
            options={[
              { id: "rect", label: t("console.studio.inspector.rectangle") },
              { id: "ellipse", label: t("console.studio.inspector.ellipse") },
            ]}
            value={el.shape}
            onChange={(v) => upd({ shape: v })}
          />
          <SelectInput
            disabled={readOnly}
            label={t("console.studio.inspector.colour")}
            options={TONES.map((o) => ({ id: o.id, label: t(o.labelKey) }))}
            value={el.tone}
            onChange={(v) => upd({ tone: v })}
          />
          <TextInput
            disabled={readOnly}
            label={t("console.studio.inspector.label")}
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
            label={t("console.studio.inspector.equipment")}
            options={EQUIPMENT_KINDS.map((k) => ({ id: k, label: EQUIPMENT_LABEL[k] }))}
            value={el.kind}
            onChange={(v) => upd({ kind: v })}
          />
          <NumberInput
            disabled={readOnly}
            label={t("console.studio.inspector.rotation")}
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
        el.style === "marker" ? (
          <>
            <TextInput
              disabled={readOnly}
              label={t("console.studio.inspector.markerLabel")}
              maxLength={3}
              value={el.text}
              onChange={(v) => v && upd({ text: v }, `text:${el.id}`)}
            />
            {onMarkerKind ? (
              <div className="flex gap-2">
                <Button
                  isDisabled={readOnly}
                  size="sm"
                  variant={markerKind === "number" ? "primary" : "ghost"}
                  onPress={() => onMarkerKind("number")}
                >
                  {t("console.studio.inspector.markerNumber")}
                </Button>
                <Button
                  isDisabled={readOnly}
                  size="sm"
                  variant={markerKind === "letter" ? "primary" : "ghost"}
                  onPress={() => onMarkerKind("letter")}
                >
                  {t("console.studio.inspector.markerLetter")}
                </Button>
              </div>
            ) : null}
          </>
        ) : (
          <TextArea
            disabled={readOnly}
            label={t("console.studio.inspector.text")}
            maxLength={280}
            value={el.text}
            onChange={(v) => v && upd({ text: v }, `text:${el.id}`)}
          />
        )
      ) : null}
      {el.el === "note" ? (
        <SettingSwitch
          description={t("console.studio.inspector.staffOnlyHint")}
          isDisabled={readOnly}
          isSelected={el.staffOnly === true}
          label={t("console.studio.inspector.staffOnly")}
          onChange={(v) => upd({ staffOnly: v }, `staff:${el.id}`)}
        />
      ) : null}
      {layerSelect}
      {/* Per-step patches: visible, zone size, note text */}
      {activeStep && activeStep > 0 && selection.length === 1 && onStepPatch ? (
        <div className="space-y-2 rounded-surface border border-border p-3">
          <h3 className="type-small font-semibold">
            {t("console.studio.inspector.atStep", { n: activeStep })}
          </h3>
          <p className="type-small text-muted">{t("console.studio.inspector.atStepHint")}</p>
          <Switch
            isDisabled={readOnly}
            isSelected={(() => {
              const patch = stepPatches?.get(el.id);
              return patch?.visible !== false;
            })()}
            onChange={(checked) => {
              const current = stepPatches?.get(el.id) ?? {};
              if (checked) {
                // Setting visible true with no other fields = clear the patch
                if (
                  Object.keys(current).length === 0 ||
                  (current.visible === false && Object.keys(current).length === 1)
                ) {
                  onStepPatch(el.id, null);
                } else {
                  onStepPatch(el.id, { ...current, visible: true });
                }
              } else {
                onStepPatch(el.id, { ...current, visible: false });
              }
            }}
          >
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Label>{t("console.studio.inspector.visibleAtStep")}</Label>
            </Switch.Content>
          </Switch>
          {el.el === "zone" ? (
            <>
              <NumberInput
                disabled={readOnly}
                label={t("console.studio.inspector.widthAtStep")}
                max={500}
                min={0.5}
                value={stepPatches?.get(el.id)?.w ?? (el as { w: number }).w}
                onChange={(v) => {
                  const current = stepPatches?.get(el.id) ?? {};
                  onStepPatch(el.id, { ...current, w: Math.max(0.5, Math.min(500, v)) });
                }}
              />
              <NumberInput
                disabled={readOnly}
                label={t("console.studio.inspector.heightAtStep")}
                max={500}
                min={0.5}
                value={stepPatches?.get(el.id)?.h ?? (el as { h: number }).h}
                onChange={(v) => {
                  const current = stepPatches?.get(el.id) ?? {};
                  onStepPatch(el.id, { ...current, h: Math.max(0.5, Math.min(500, v)) });
                }}
              />
            </>
          ) : null}
          {el.el === "note" ? (
            <TextInput
              disabled={readOnly}
              label={t("console.studio.inspector.textAtStep")}
              maxLength={280}
              value={stepPatches?.get(el.id)?.text ?? (el as { text: string }).text}
              onChange={(v) => {
                if (!v) {
                  const current = stepPatches?.get(el.id) ?? {};
                  const { text: _, ...rest } = current;
                  if (Object.keys(rest).length === 0) {
                    onStepPatch(el.id, null);
                  } else {
                    onStepPatch(el.id, rest as ElementPatch);
                  }
                } else {
                  const current = stepPatches?.get(el.id) ?? {};
                  onStepPatch(el.id, { ...current, text: v });
                }
              }}
            />
          ) : null}
        </div>
      ) : null}
      {!readOnly ? (
        <Button size="sm" variant="danger-soft" onPress={onDelete}>
          <TrashBin aria-hidden className="size-4" /> {t("console.studio.inspector.delete")}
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
  const t = useT();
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
      <ul aria-label={t("console.studio.inspector.layers")} className="space-y-0.5">
        {shown.map(({ l, i }) => (
          <li
            key={l.id}
            className="flex items-center gap-1 rounded-surface px-1 py-0.5 hover:bg-surface-secondary"
          >
            <span className="min-w-0 flex-1 truncate type-small">{l.name}</span>
            <Button
              isIconOnly
              aria-label={
                l.visible
                  ? t("console.studio.inspector.hideLayer", { name: l.name })
                  : t("console.studio.inspector.showLayer", { name: l.name })
              }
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
              aria-label={
                l.locked
                  ? t("console.studio.inspector.unlockLayer", { name: l.name })
                  : t("console.studio.inspector.lockLayer", { name: l.name })
              }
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
              aria-label={t("console.studio.inspector.moveUp", { name: l.name })}
              size="sm"
              variant="ghost"
              onPress={() => move(i, 1)}
            >
              <ChevronLeft aria-hidden className="size-4 rotate-90" />
            </Button>
            <Button
              isDisabled={readOnly || i === 0}
              isIconOnly
              aria-label={t("console.studio.inspector.moveDown", { name: l.name })}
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
              {
                id: `layer${n}`,
                name: t("console.studio.inspector.layerName", { n }),
                visible: true,
                locked: false,
              },
            ]);
          }}
        >
          <Plus aria-hidden className="size-4" /> {t("console.studio.inspector.addLayer")}
        </Button>
      ) : null}
    </div>
  );
}
