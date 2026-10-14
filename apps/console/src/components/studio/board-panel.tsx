/**
 * Board panel — board-level settings (pitch type/orientation, background, grid, names).
 * Brief: studio-context-panel-tabs step 2.
 */
import type { BoardCommand, BoardContent, SurfaceId } from "@academorix/domain";
import { sport, surface as surfaceOf } from "@academorix/domain";
import { useT } from "@/lib/i18n";
import { SelectInput } from "./studio-kit";
import { Label, Switch } from "@heroui/react";

/**
 * Board settings panel: surface, grid, and board-level options bound to commands.
 */
export function BoardPanel({
  content,
  sportKey,
  readOnly,
  grid,
  showNames,
  onSurfaceChange,
  onGridChange,
  onShowNamesChange,
}: {
  content: BoardContent;
  sportKey: string;
  readOnly: boolean;
  /** Grid size (0 = off, 0.5 = half-metre grid) */
  grid: number;
  /** Show player names toggle */
  showNames: boolean;
  /** Change the surface/pitch type */
  onSurfaceChange: (id: SurfaceId) => void;
  /** Toggle grid */
  onGridChange: (size: number) => void;
  /** Toggle showing names */
  onShowNamesChange: (show: boolean) => void;
}) {
  const t = useT();
  const config = sport(sportKey).studio;
  const surfaces = config.surfaces.map((id) => ({ id, label: surfaceOf(id).label }));

  return (
    <div className="space-y-3">
      {content.mode === "field" ? (
        <>
          <SelectInput<SurfaceId | "">
            disabled={readOnly}
            label={t("console.studio.boardPanel.surface")}
            options={surfaces}
            value={content.surfaceId ?? ""}
            onChange={(id) => {
              if (id) onSurfaceChange(id as SurfaceId);
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-sm">
              <input
                checked={grid > 0}
                className="accent-(--accent)"
                disabled={readOnly}
                type="checkbox"
                onChange={(e) => onGridChange(e.target.checked ? 0.5 : 0)}
              />
              {t("console.studio.boardPanel.grid")} <kbd className="text-[10px] text-muted">G</kbd>
            </label>
          </div>
          <Label className="flex items-center gap-2">
            <input
              checked={showNames}
              className="accent-(--accent)"
              disabled={readOnly}
              type="checkbox"
              onChange={(e) => onShowNamesChange(e.target.checked)}
            />
            {t("console.studio.boardPanel.showNames")}
          </Label>
        </>
      ) : null}
    </div>
  );
}
