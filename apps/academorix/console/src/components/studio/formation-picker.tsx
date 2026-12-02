import {
  formationsFor,
  placeFormation,
  surface as surfaceOf,
  type Formation,
  type SurfaceId,
} from "@academorix/domain";
import { clsx } from "clsx";

import { useT } from "@/components/i18n/i18n";

/** Catalog key per formation phase. */
const PHASE_LABEL = {
  shape: "console.studio.formation.phase.shape",
  attack: "console.studio.formation.phase.attack",
  defence: "console.studio.formation.phase.defence",
  rotation: "console.studio.formation.phase.rotation",
} as const satisfies Record<Formation["phase"], string>;

/** A formation as dots on a mini surface outline. */
export function FormationThumb({
  formation,
  surfaceId,
}: {
  formation: Formation;
  surfaceId: SurfaceId;
}) {
  const s = surfaceOf(surfaceId);
  const vb = s.viewBox;
  const r = Math.max(0.8, s.field.w / 45);
  return (
    <svg
      aria-hidden
      className="h-12 w-full"
      preserveAspectRatio="xMidYMid meet"
      viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
    >
      <rect
        fill="currentColor"
        fillOpacity={0.08}
        height={s.field.h}
        rx={0.5}
        width={s.field.w}
        x={s.field.x}
        y={s.field.y}
      />
      <line
        stroke="currentColor"
        strokeOpacity={0.25}
        strokeWidth={0.3}
        x1={s.field.x + s.field.w / 2}
        x2={s.field.x + s.field.w / 2}
        y1={s.field.y}
        y2={s.field.y + s.field.h}
      />
      {placeFormation(formation, surfaceId).map((p) => (
        <circle key={p.id} cx={p.x} cy={p.y} fill="currentColor" r={r} />
      ))}
    </svg>
  );
}

/** Formations for a surface's format, grouped by phase. */
export function FormationPicker({
  surfaceId,
  value,
  onPick,
  disabled,
  custom = [],
}: {
  surfaceId: SurfaceId;
  value: string | null;
  onPick: (f: Formation) => void;
  disabled?: boolean;
  /** The academy's own formations (row 2.67), listed after the built-ins. */
  custom?: readonly Formation[];
}) {
  const t = useT();
  const list = formationsFor(surfaceOf(surfaceId).format, custom);
  if (!list.length)
    return <p className="type-small text-muted">{t("console.studio.formation.none")}</p>;
  const phases = [...new Set(list.map((f) => f.phase))];
  return (
    <div className="space-y-3">
      {phases.map((ph) => (
        <div key={ph}>
          {phases.length > 1 ? (
            <p className="type-label mb-1 text-muted">{t(PHASE_LABEL[ph])}</p>
          ) : null}
          <div className="grid grid-cols-2 gap-1.5">
            {list
              .filter((f) => f.phase === ph)
              .map((f) => (
                <button
                  key={f.id}
                  aria-pressed={value === f.id}
                  className={clsx(
                    "flex flex-col items-stretch gap-1 rounded-control border p-1.5 text-start type-caption transition-colors disabled:opacity-50",
                    value === f.id
                      ? "border-(--lit-edge) bg-accent-soft font-semibold! text-foreground"
                      : "border-border hover:bg-surface-secondary",
                  )}
                  disabled={disabled}
                  type="button"
                  onClick={() => onPick(f)}
                >
                  <FormationThumb formation={f} surfaceId={surfaceId} />
                  {f.name}
                </button>
              ))}
          </div>
        </div>
      ))}
    </div>
  );
}
