import {
  pitchSize,
  surface as surfaceOf,
  type Formation,
  type SurfaceId,
} from "@academorix/domain";
import { Button, Chip, ListBox } from "@heroui/react";
import { InlineSelect } from "@heroui-pro/react/inline-select";
import type { ReactNode } from "react";

import { ViewSegment } from "@/components/dashboard/layout/view-segment";
import { useT } from "@/components/i18n/i18n";

/*
 * Coach Studio v2 context bar (plan §13), over the board: the pitch type from the sport's Studio
 * surfaces (`sport(key).studio.surfaces`, never a sport branch) as a Pro InlineSelect, each option
 * with its size in metres, and the current size beside it, the shapes
 * (formations) as a Pro Segment with "More shapes" (the full picker in the Inspector), the step
 * being edited ("Step 2 of 3") and the AI status (CoachStudioBoard "Context bar").
 */
// A segment holds two to four options (ui.md "Tabs or segments"); the rest are under More shapes.
const CHIPS = 4;

export function ContextBar({
  surfaces,
  surfaceId,
  onSurface,
  formations,
  formationId,
  onShape,
  onMoreShapes,
  aiStatus,
  readOnly,
  step,
}: {
  surfaces: readonly SurfaceId[];
  surfaceId: SurfaceId;
  onSurface: (id: SurfaceId) => void;
  formations: readonly Formation[];
  formationId: string | null;
  onShape: (f: Formation) => void;
  onMoreShapes: () => void;
  aiStatus?: ReactNode;
  readOnly: boolean;
  /** The step being edited ("Step 2 of 3"), when the board has more than one. */
  step?: { n: number; total: number } | null;
}) {
  const tr = useT();
  const size = pitchSize(surfaceId);
  const shown = formations.slice(0, CHIPS);
  return (
    <div
      aria-label={tr("console.studio.v2.context.label")}
      className="flex flex-wrap items-center gap-2 border-b border-separator bg-surface px-3 py-1.5"
      data-slot="studio-context-bar"
      role="group"
    >
      {surfaces.length > 1 ? (
        <InlineSelect
          aria-label={tr("console.studio.home.surface")}
          isDisabled={readOnly}
          value={surfaceId}
          onChange={(v) => {
            const id = surfaces.find((x) => x === v);
            if (id && id !== surfaceId) onSurface(id);
          }}
        >
          <InlineSelect.Trigger className="type-small font-medium">
            <InlineSelect.Value />
            <InlineSelect.Indicator />
          </InlineSelect.Trigger>
          <InlineSelect.Popover className="min-w-56" placement="bottom start">
            <ListBox>
              {surfaces.map((id) => {
                const m = pitchSize(id);
                return (
                  <ListBox.Item key={id} id={id} textValue={surfaceOf(id).label}>
                    <span className="flex w-full items-baseline justify-between gap-3">
                      <span>{surfaceOf(id).label}</span>
                      <span className="type-data text-muted">
                        {tr("console.studio.v2.context.size", { length: m.length, width: m.width })}
                      </span>
                    </span>
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                );
              })}
            </ListBox>
          </InlineSelect.Popover>
        </InlineSelect>
      ) : (
        <span className="type-small font-medium">{surfaceOf(surfaceId).label}</span>
      )}
      <span className="type-data text-muted" data-slot="pitch-size">
        {tr("console.studio.v2.context.size", { length: size.length, width: size.width })}
      </span>
      {formations.length ? (
        <>
          <span aria-hidden className="mx-1 h-5 w-px bg-separator" />
          <div
            aria-label={tr("console.studio.v2.context.shapes")}
            className="flex flex-wrap items-center gap-1"
            role="group"
          >
            {shown.length >= 2 ? (
              <ViewSegment<string>
                ariaLabel={tr("console.studio.v2.context.shapes")}
                options={shown.map((f) => ({ id: f.id, label: f.name, isDisabled: readOnly }))}
                value={shown.some((f) => f.id === formationId) ? (formationId ?? "") : ""}
                onChange={(id) => {
                  const f = shown.find((x) => x.id === id);
                  if (f && !readOnly) onShape(f);
                }}
              />
            ) : null}
            <Button size="sm" variant="ghost" onPress={onMoreShapes}>
              {tr("console.studio.v2.context.moreShapes")}
            </Button>
          </div>
        </>
      ) : null}
      <div className="ms-auto flex items-center gap-2">
        {step && step.total > 1 ? (
          <Chip size="sm" variant="soft">
            <Chip.Label className="tabular-nums">
              {tr("console.studio.v2.context.step", { n: step.n, total: step.total })}
            </Chip.Label>
          </Chip>
        ) : null}
        {readOnly ? (
          <Chip size="sm" variant="soft">
            <Chip.Label>{tr("console.studio.common.readOnly")}</Chip.Label>
          </Chip>
        ) : null}
        {aiStatus}
      </div>
    </div>
  );
}
