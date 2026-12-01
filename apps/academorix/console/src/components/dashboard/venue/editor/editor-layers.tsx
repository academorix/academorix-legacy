import { kindOf, type VenueModel } from "@academorix/venue-geometry";
import { useMemo, type ReactNode } from "react";

import { ViewSegment } from "@/components/dashboard/layout/view-segment";
import { ToolbarToggle } from "@/components/platform/toolbar-toggle";
import { useT } from "@/components/i18n/i18n";

import { levelOf, multiLevelBuildings, type BuildingLevels } from "./level-view";
import type { PlanLayers } from "./layers";
import { plainName, useKindLabel } from "./kind-label";
import type { Underlay } from "./types";

/*
 * What the aside holds when nothing is chosen (W5): the layers of the plan, the level of each building and the
 * full legend of how the plan draws things. Places only: nothing here names or draws a person. Every swatch is
 * a small box in the plan's own tokens, with its words beside it, so colour is never the only signal.
 */

export function AsideLayers(p: {
  model: VenueModel;
  layers: PlanLayers;
  onLayers(next: PlanLayers): void;
  levels: BuildingLevels;
  onLevel(buildingId: string, level: number): void;
  underlay: Underlay | null;
  onUnderlay(u: Underlay | null): void;
}) {
  const t = useT();
  const multi = multiLevelBuildings(p.model);
  return (
    <div className="flex flex-col gap-5 pt-3" data-testid="aside-layers">
      <section aria-labelledby="layers-title" className="flex flex-col gap-2">
        <h3 className="type-label" id="layers-title">
          {t("console.venueEditor.layers.title")}
        </h3>
        <ToolbarToggle
          isSelected={p.layers.names}
          onChange={(names) => p.onLayers({ ...p.layers, names })}
        >
          {t("console.venueEditor.layers.names")}
        </ToolbarToggle>
        <ToolbarToggle
          isDisabled={multi.length === 0}
          isSelected={p.layers.otherLevels}
          onChange={(otherLevels) => p.onLayers({ ...p.layers, otherLevels })}
        >
          {t("console.venueEditor.layers.otherLevels")}
        </ToolbarToggle>
        {p.underlay ? (
          <ToolbarToggle
            isSelected={p.underlay.visible}
            onChange={(visible) => p.onUnderlay({ ...p.underlay!, visible })}
          >
            {t("console.venueEditor.layers.underlay")}
          </ToolbarToggle>
        ) : null}
      </section>

      {multi.length ? (
        <section aria-labelledby="levels-title" className="flex flex-col gap-2">
          <h3 className="type-label" id="levels-title">
            {t("console.venueEditor.levels.title")}
          </h3>
          {multi.map((b) => (
            <div key={b.id} className="flex flex-col gap-1">
              <span className="type-small text-muted">{b.name}</span>
              <ViewSegment
                ariaLabel={t("console.venueEditor.levels.of", { building: b.name })}
                options={b.levels.map((l, k) => ({
                  id: String(k),
                  label: l.short,
                  textValue: t("console.venueBench.levelNamed", { name: l.name }),
                }))}
                size="sm"
                value={String(levelOf(p.levels, b))}
                onChange={(v) => p.onLevel(b.id, Number(v))}
              />
            </div>
          ))}
        </section>
      ) : null}

      <Legend model={p.model} multi={multi.length > 0} />
    </div>
  );
}

function Swatch({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden
      className="flex h-6 w-9 shrink-0 items-center justify-center rounded-control bg-surface-secondary"
    >
      {children}
    </span>
  );
}

function Row({ swatch, children }: { swatch: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-center gap-3">
      <Swatch>{swatch}</Swatch>
      <span className="min-w-0 type-small">{children}</span>
    </li>
  );
}

function Legend({ model, multi }: { model: VenueModel; multi: boolean }) {
  const t = useT();
  const kindLabel = useKindLabel();
  const kinds = useMemo(
    () => [...new Set(model.spaces.filter((s) => !s.parentId).map((s) => s.kind))],
    [model.spaces],
  );
  const hasParts = model.spaces.some((s) => s.parentId);
  return (
    <section aria-labelledby="legend-title" className="flex flex-col gap-2 pb-2">
      <h3 className="type-label" id="legend-title">
        {t("console.venueEditor.legend.title")}
      </h3>
      <ul className="flex flex-col gap-2" data-testid="plan-legend">
        {kinds.map((k) => (
          <Row
            key={k}
            swatch={
              <span
                className="size-4 rounded-control border border-foreground/30"
                style={{ background: kindOf(k).tint }}
              />
            }
          >
            {plainName(kindLabel(k))}
          </Row>
        ))}
        <Row swatch={<span className="h-4 w-6 border border-foreground/40 bg-surface-tertiary" />}>
          {t("console.venueEditor.legend.building")}
        </Row>
        <Row swatch={<span className="h-1 w-6 rounded-control bg-accent" />}>
          {t("console.venueEditor.legend.gate")}
        </Row>
        <Row swatch={<span className="h-2 w-6 rounded-control bg-muted/50" />}>
          {t("console.venueEditor.legend.path")}
        </Row>
        {hasParts ? (
          <Row swatch={<span className="h-4 w-6 border border-dashed border-foreground/60" />}>
            {t("console.venueEditor.legend.part")}
          </Row>
        ) : null}
        {multi ? (
          <Row swatch={<span className="size-4 rounded-control bg-foreground/20" />}>
            {t("console.venueEditor.legend.faint")}
          </Row>
        ) : null}
        <Row swatch={<span className="size-4 rounded-control ring-2 ring-mark" />}>
          {t("console.venueEditor.legend.chosen")}
        </Row>
      </ul>
    </section>
  );
}
