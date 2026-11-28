import {
  pitchSize,
  surface as surfaceOf,
  type Formation,
  type SurfaceId,
} from "@academorix/domain";
import { Button, Chip } from "@heroui/react";
import type { ReactNode } from "react";

import { ViewSegment } from "@/components/dashboard/layout/view-segment";
import { useT } from "@/lib/i18n";

import { SelectInput } from "../studio-kit";

/*
 * Coach Studio v2 context bar (plan §13), over the board: the pitch type from the sport's Studio
 * surfaces (`sport(key).studio.surfaces`, never a sport branch) and its size in metres, the shapes
 * (formations) as a Pro Segment with "More shapes" (the full picker in the Inspector), the step
 * being edited ("Step 2 of 3") and the AI status (CoachStudioBoard "Context bar").
 */
const CHIPS = 5;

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
        <SelectInput<SurfaceId>
          hideLabel
          className="w-48"
          disabled={readOnly}
          label={tr("console.studio.home.surface")}
          options={surfaces.map((id) => ({ id, label: surfaceOf(id).label }))}
          value={surfaceId}
          onChange={onSurface}
        />
      ) : (
        <span className="type-small font-medium">{surfaceOf(surfaceId).label}</span>
      )}
      <span className="type-data text-muted" data-slot="pitch-size">
        {tr("console.studio.v2.context.size", { length: size.length, width: size.width })}
      </span>
      {shown.length ? (
        <>
          <span aria-hidden className="mx-1 h-5 w-px bg-separator" />
          <div
            aria-label={tr("console.studio.v2.context.shapes")}
            className="flex flex-wrap items-center gap-1"
            role="group"
          >
            <ViewSegment<string>
              ariaLabel={tr("console.studio.v2.context.shapes")}
              options={shown.map((f) => ({ id: f.id, label: f.name, isDisabled: readOnly }))}
              value={shown.some((f) => f.id === formationId) ? (formationId ?? "") : ""}
              onChange={(id) => {
                const f = shown.find((x) => x.id === id);
                if (f && !readOnly) onShape(f);
              }}
            />
            {formations.length > CHIPS || formations.length ? (
              <Button size="sm" variant="ghost" onPress={onMoreShapes}>
                {tr("console.studio.v2.context.moreShapes")}
              </Button>
            ) : null}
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
