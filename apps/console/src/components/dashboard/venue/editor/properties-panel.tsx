import type { VenueScheduleSpace } from "@academorix/api";
import {
  addLevel,
  KINDS,
  linkSpace,
  removeBuilding,
  removeGate,
  removeLevel,
  removePath,
  removeSpace,
  renameBuilding,
  renameSpace,
  resizeSpace,
  rotateSpace,
  setBuildingRect,
  setPlot,
  setRoomLevel,
  setSpaceKind,
  updateGate,
  updateLevel,
  updatePath,
  type Building,
  type Gate,
  type PathShape,
  type Space,
  type VenueModel,
} from "@academorix/venue";
import { Plus, TrashBin, Xmark } from "@gravity-ui/icons";
import { Button, Tooltip } from "@heroui/react";
import { useMemo } from "react";

import { EnumCombobox } from "@/components/dashboard/pickers";
import { useT } from "@/lib/i18n";

import { MetreField, NameField } from "./fields";
import { useKindLabel } from "./kind-label";
import type { Selection } from "./types";

/*
 * Properties of the selection (W7: details open in the aside). Typed in metres; every change is one step of
 * the editor's history. Only the venue's own schedule spaces can be linked. The plot (north, pin, size) when
 * nothing is chosen.
 */

interface Props {
  model: VenueModel;
  selection: Selection;
  schedule: VenueScheduleSpace[];
  commit(next: VenueModel, coalesce?: string): void;
  onSelect(s: Selection): void;
}

export function PropertiesPanel(p: Props) {
  const sel = p.selection;
  if (sel?.type === "space") {
    const s = p.model.spaces.find((x) => x.id === sel.id);
    if (s) return <SpaceProps key={s.id} {...p} space={s} />;
  }
  if (sel?.type === "building") {
    const b = p.model.buildings.find((x) => x.id === sel.id);
    if (b) return <BuildingProps key={b.id} {...p} building={b} />;
  }
  if (sel?.type === "gate") {
    const g = p.model.gates.find((x) => x.id === sel.id);
    if (g) return <GateProps key={g.id} {...p} gate={g} />;
  }
  if (sel?.type === "path") {
    const path = p.model.paths.find((x) => x.id === sel.id);
    if (path) return <PathProps key={path.id} {...p} path={path} />;
  }
  return <PlotProps {...p} />;
}

function Head({ title, onClear }: { title: string; onClear(): void }) {
  const t = useT();
  return (
    <div className="flex items-start justify-between gap-2">
      <h3 className="min-w-0 truncate type-heading-sm">{title}</h3>
      <Tooltip delay={300}>
        <Button
          isIconOnly
          aria-label={t("console.venueEditor.clearSelection")}
          size="sm"
          variant="ghost"
          onPress={onClear}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
        <Tooltip.Content>{t("console.venueEditor.clearSelection")}</Tooltip.Content>
      </Tooltip>
    </div>
  );
}

function SpaceProps(p: Props & { space: Space }) {
  const t = useT();
  const kindLabel = useKindLabel();
  const { model, space: s, commit } = p;
  const building = s.buildingId ? model.buildings.find((b) => b.id === s.buildingId) : null;
  const kinds = useMemo(
    () =>
      [...Object.keys(KINDS), "slab"]
        .filter((k) => k !== "part" || s.kind === "part")
        .map((k) => ({ id: k, label: kindLabel(k) })),
    [kindLabel, s.kind],
  );
  const drawnBy = (resourceId: string) =>
    model.spaces.find((x) => x.resourceId === resourceId && x.id !== s.id)?.name;
  const links = [
    { id: "", label: t("console.venueEditor.props.notLinked") },
    ...p.schedule.map((r) => {
      const other = drawnBy(r.id);
      return {
        id: r.id as string,
        label: r.name,
        description: other ? t("console.venueEditor.props.drawnBy", { name: other }) : undefined,
      };
    }),
  ];
  return (
    <div className="flex flex-col gap-4 pt-3" data-testid="space-props">
      <Head title={s.name} onClear={() => p.onSelect(null)} />
      <NameField
        label={t("console.venueEditor.props.name")}
        testId="prop-name"
        value={s.name}
        onCommit={(v) => commit(renameSpace(model, s.id, v), `name:${s.id}`)}
      />
      <EnumCombobox
        label={t("console.venueEditor.props.kind")}
        options={kinds}
        value={s.kind}
        onChange={(k) => k && commit(setSpaceKind(model, s.id, k))}
      />
      <div className="grid grid-cols-2 gap-3">
        <MetreField
          label={t("console.venueEditor.props.width")}
          max={2000}
          min={0.5}
          testId="prop-width"
          unit="meter"
          value={s.rect[2]}
          onChange={(v) => commit(resizeSpace(model, s.id, [v, s.rect[3]]), `w:${s.id}`)}
        />
        <MetreField
          label={t("console.venueEditor.props.depth")}
          max={2000}
          min={0.5}
          testId="prop-depth"
          unit="meter"
          value={s.rect[3]}
          onChange={(v) => commit(resizeSpace(model, s.id, [s.rect[2], v]), `d:${s.id}`)}
        />
      </div>
      <div className="flex flex-col gap-1">
        <MetreField
          isDisabled={Boolean(s.buildingId)}
          label={t("console.venueEditor.props.rotation")}
          max={180}
          min={-180}
          step={5}
          testId="prop-rotation"
          unit="degree"
          value={s.rotation}
          onChange={(v) => commit(rotateSpace(model, s.id, v), `r:${s.id}`)}
        />
        {s.buildingId ? (
          <span className="type-caption text-muted">
            {t("console.venueEditor.props.rotationInside")}
          </span>
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <EnumCombobox
          label={t("console.venueEditor.props.building")}
          options={[
            { id: "", label: t("console.venueEditor.props.outdoors") },
            ...model.buildings.map((b) => ({ id: b.id, label: b.name })),
          ]}
          value={s.buildingId ?? ""}
          onChange={(id) => commit(setRoomLevel(model, s.id, id ? id : null, id ? 0 : null))}
        />
        <EnumCombobox
          isDisabled={!building}
          label={t("console.venueEditor.props.level")}
          options={(building?.levels ?? []).map((l, i) => ({ id: String(i), label: l.name }))}
          placeholder={t("console.venueEditor.props.outdoors")}
          value={s.level === null ? null : String(s.level)}
          onChange={(k) =>
            building && k !== null && commit(setRoomLevel(model, s.id, building.id, Number(k)))
          }
        />
      </div>
      <EnumCombobox
        description={t("console.venueEditor.props.linkHint")}
        label={t("console.venueEditor.props.link")}
        options={links}
        value={s.resourceId ?? ""}
        onChange={(id) => commit(linkSpace(model, s.id, id ? id : null))}
      />
      <Button
        className="self-start"
        data-testid="prop-delete"
        size="sm"
        variant="danger-soft"
        onPress={() => {
          commit(removeSpace(model, s.id));
          p.onSelect(null);
        }}
      >
        <TrashBin aria-hidden className="size-4" />
        {t("console.venueEditor.props.delete")}
      </Button>
      <p className="type-caption text-muted">{t("console.venueEditor.props.deleteNote")}</p>
    </div>
  );
}

function BuildingProps(p: Props & { building: Building }) {
  const t = useT();
  const { model, building: b, commit } = p;
  const rooms = model.spaces.filter((s) => s.buildingId === b.id).length;
  const levelCount = b.levels.length;
  return (
    <div className="flex flex-col gap-4 pt-3" data-testid="building-props">
      <Head title={b.name} onClear={() => p.onSelect(null)} />
      <NameField
        label={t("console.venueEditor.props.name")}
        value={b.name}
        onCommit={(v) => commit(renameBuilding(model, b.id, v), `bname:${b.id}`)}
      />
      <div className="grid grid-cols-2 gap-3">
        {(
          [
            ["x", 0, "console.venueEditor.props.x"],
            ["y", 1, "console.venueEditor.props.y"],
            ["w", 2, "console.venueEditor.props.width"],
            ["d", 3, "console.venueEditor.props.depth"],
          ] as const
        ).map(([k, i, label]) => (
          <MetreField
            key={k}
            label={t(label)}
            min={i > 1 ? 0.5 : undefined}
            unit="meter"
            value={b.rect[i]}
            onChange={(v) => {
              const rect = [...b.rect] as typeof b.rect;
              rect[i] = v;
              commit(setBuildingRect(model, b.id, rect), `brect:${b.id}:${k}`);
            }}
          />
        ))}
      </div>

      <section className="flex flex-col gap-2" data-testid="levels">
        <h4 className="type-label">{t("console.venueEditor.props.levels", { n: levelCount })}</h4>
        <ul className="flex flex-col gap-3">
          {/* top floor first, as in a lift */}
          {b.levels
            .map((l, i) => ({ l, i }))
            .reverse()
            .map(({ l, i }) => (
              <li
                key={`${l.id}-${i}`}
                className="flex flex-col gap-2 rounded-surface border border-separator p-3"
              >
                <div className="grid grid-cols-[4.5rem_1fr] gap-2">
                  <NameField
                    hideLabel
                    label={t("console.venueEditor.props.levelShort")}
                    maxLength={4}
                    value={l.short}
                    onCommit={(v) => commit(updateLevel(model, b.id, i, { short: v }))}
                  />
                  <NameField
                    hideLabel
                    label={t("console.venueEditor.props.levelName")}
                    value={l.name}
                    onCommit={(v) => commit(updateLevel(model, b.id, i, { name: v }))}
                  />
                </div>
                <div className="flex items-end gap-2">
                  <MetreField
                    label={t("console.venueEditor.props.levelHeight")}
                    max={30}
                    min={2}
                    unit="meter"
                    value={l.height}
                    onChange={(v) =>
                      commit(updateLevel(model, b.id, i, { height: v }), `lh:${b.id}:${i}`)
                    }
                  />
                  <Tooltip delay={300}>
                    <Button
                      isIconOnly
                      aria-label={t("console.venueEditor.props.removeLevel", { name: l.name })}
                      isDisabled={levelCount <= 1}
                      size="sm"
                      variant="ghost"
                      onPress={() => commit(removeLevel(model, b.id, i))}
                    >
                      <TrashBin aria-hidden className="size-4" />
                    </Button>
                    <Tooltip.Content>
                      {t("console.venueEditor.props.removeLevel", { name: l.name })}
                    </Tooltip.Content>
                  </Tooltip>
                </div>
              </li>
            ))}
        </ul>
        <Button
          className="self-start"
          data-testid="add-level"
          isDisabled={levelCount >= 12}
          size="sm"
          variant="secondary"
          onPress={() =>
            commit(
              addLevel(
                model,
                b.id,
                t("console.venueEditor.props.newLevelName", { n: levelCount }),
                String(levelCount),
                4,
              ),
            )
          }
        >
          <Plus aria-hidden className="size-4" />
          {t("console.venueEditor.props.addLevel")}
        </Button>
        <p className="type-caption text-muted">
          {t("console.venueEditor.props.rooms", { n: rooms })}
        </p>
      </section>

      <Button
        className="self-start"
        size="sm"
        variant="danger-soft"
        onPress={() => {
          commit(removeBuilding(model, b.id));
          p.onSelect(null);
        }}
      >
        <TrashBin aria-hidden className="size-4" />
        {t("console.venueEditor.props.deleteBuilding")}
      </Button>
      <p className="type-caption text-muted">{t("console.venueEditor.props.deleteBuildingNote")}</p>
    </div>
  );
}

function GateProps(p: Props & { gate: Gate }) {
  const t = useT();
  const { model, gate: g, commit } = p;
  return (
    <div className="flex flex-col gap-4 pt-3" data-testid="gate-props">
      <Head title={g.name} onClear={() => p.onSelect(null)} />
      <NameField
        label={t("console.venueEditor.props.name")}
        value={g.name}
        onCommit={(v) => commit(updateGate(model, g.id, { name: v }), `gname:${g.id}`)}
      />
      <EnumCombobox
        label={t("console.venueEditor.props.edge")}
        options={model.plot.outline.map((_, i) => ({
          id: String(i),
          label: t("console.venueEditor.props.edgeN", { n: i + 1 }),
        }))}
        value={String(g.edge)}
        onChange={(k) => k !== null && commit(updateGate(model, g.id, { edge: Number(k) }))}
      />
      <div className="grid grid-cols-2 gap-3">
        <MetreField
          label={t("console.venueEditor.props.along")}
          min={0}
          unit="meter"
          value={g.at}
          onChange={(v) => commit(updateGate(model, g.id, { at: v }), `gat:${g.id}`)}
        />
        <MetreField
          label={t("console.venueEditor.props.width")}
          max={40}
          min={0.8}
          unit="meter"
          value={g.width}
          onChange={(v) => commit(updateGate(model, g.id, { width: v }), `gw:${g.id}`)}
        />
      </div>
      <Button
        className="self-start"
        size="sm"
        variant="danger-soft"
        onPress={() => {
          commit(removeGate(model, g.id));
          p.onSelect(null);
        }}
      >
        <TrashBin aria-hidden className="size-4" />
        {t("console.venueEditor.props.deleteGate")}
      </Button>
    </div>
  );
}

function PathProps(p: Props & { path: PathShape }) {
  const t = useT();
  const { model, path, commit } = p;
  return (
    <div className="flex flex-col gap-4 pt-3" data-testid="path-props">
      <Head title={t("console.venueEditor.props.pathTitle")} onClear={() => p.onSelect(null)} />
      <MetreField
        label={t("console.venueEditor.props.width")}
        max={30}
        min={0.5}
        unit="meter"
        value={path.width}
        onChange={(v) => commit(updatePath(model, path.id, { width: v }), `pw:${path.id}`)}
      />
      <p className="type-caption text-muted">
        {t("console.venueEditor.props.pathPoints", { n: path.points.length })}
      </p>
      <Button
        className="self-start"
        size="sm"
        variant="danger-soft"
        onPress={() => {
          commit(removePath(model, path.id));
          p.onSelect(null);
        }}
      >
        <TrashBin aria-hidden className="size-4" />
        {t("console.venueEditor.props.deletePath")}
      </Button>
    </div>
  );
}

/** Nothing chosen: the plot itself (its size when it is a plain rectangle, where north is, the map pin). */
function PlotProps(p: Props) {
  const t = useT();
  const { model, commit } = p;
  const o = model.plot.outline;
  const xs = o.map((q) => q[0]);
  const ys = o.map((q) => q[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const plain =
    o.length === 4 &&
    o.every((q, i) => {
      const n = o[(i + 1) % 4]!;
      return q[0] === n[0] || q[1] === n[1];
    });
  const width = Math.max(...xs) - x0;
  const depth = Math.max(...ys) - y0;
  const rectOutline = (w: number, d: number): [number, number][] => [
    [x0, y0],
    [x0 + w, y0],
    [x0 + w, y0 + d],
    [x0, y0 + d],
  ];
  const pin = model.plot.pin;
  return (
    <div className="flex flex-col gap-4 pt-3" data-testid="plot-props">
      <h3 className="type-heading-sm">{t("console.venueEditor.plot.title")}</h3>
      <p className="type-small text-muted">{t("console.venueEditor.chooseHint")}</p>
      {plain ? (
        <div className="grid grid-cols-2 gap-3">
          <MetreField
            label={t("console.venueEditor.plot.width")}
            max={2000}
            min={10}
            unit="meter"
            value={width}
            onChange={(v) => commit(setPlot(model, { outline: rectOutline(v, depth) }), "plot:w")}
          />
          <MetreField
            label={t("console.venueEditor.plot.depth")}
            max={2000}
            min={10}
            unit="meter"
            value={depth}
            onChange={(v) => commit(setPlot(model, { outline: rectOutline(width, v) }), "plot:d")}
          />
        </div>
      ) : null}
      <MetreField
        label={t("console.venueEditor.plot.north")}
        max={360}
        min={-360}
        step={1}
        unit="degree"
        value={model.plot.bearingDeg}
        onChange={(v) => commit(setPlot(model, { bearingDeg: v }), "plot:north")}
      />
      <div className="grid grid-cols-2 gap-3">
        <MetreField
          label={t("console.venueEditor.plot.lat")}
          max={90}
          min={-90}
          step={0.0001}
          value={pin?.lat ?? Number.NaN}
          onChange={(v) =>
            commit(setPlot(model, { pin: { lat: v, lng: pin?.lng ?? 0 } }), "plot:lat")
          }
        />
        <MetreField
          label={t("console.venueEditor.plot.lng")}
          max={180}
          min={-180}
          step={0.0001}
          value={pin?.lng ?? Number.NaN}
          onChange={(v) =>
            commit(setPlot(model, { pin: { lat: pin?.lat ?? 0, lng: v } }), "plot:lng")
          }
        />
      </div>
      <p className="type-caption text-muted">{t("console.venueEditor.plot.pinHint")}</p>
    </div>
  );
}
