/**
 * Inspector panel — read-only view of the selected element's properties.
 * Brief: studio-context-panel-tabs step 3.
 */
import type { BoardContent, BoardElement, Point, ElementPatch } from "@academorix/domain";
import { findElement } from "@academorix/domain";
import { Copy, Check } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";
import { useT } from "@/lib/i18n";

/**
 * Collapsible key/value row.
 */
function KVRow({
  label,
  children,
  collapsed: initialCollapsed = false,
}: {
  label: string;
  children?: React.ReactNode;
  collapsed?: boolean;
}) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);

  return (
    <div className="text-sm">
      <button
        aria-expanded={!collapsed}
        className="w-full text-start font-semibold text-muted hover:text-foreground"
        onClick={() => setCollapsed((c) => !c)}
        type="button"
      >
        {collapsed ? "▶ " : "▼ "}
        {label}
      </button>
      {!collapsed && <div className="ms-4 mt-0.5 font-mono text-xs">{children}</div>}
    </div>
  );
}

/**
 * Format a point as "(x, y)".
 */
function formatPoint(p: Point): string {
  return `(${p.x.toFixed(2)}, ${p.y.toFixed(2)})`;
}

/**
 * Read-only inspector panel: type, id, position, frame patches.
 */
export function InspectorPanel({
  content,
  selection,
  activeStep,
  stepPatches,
}: {
  content: BoardContent;
  selection: readonly string[];
  /** Current step (0 = board as drawn) */
  activeStep?: number;
  /** Patches at current step */
  stepPatches?: ReadonlyMap<string, ElementPatch>;
}) {
  const t = useT();
  const [copied, setCopied] = useState(false);

  if (selection.length === 0) {
    return <p className="type-small text-muted">{t("console.studio.inspectorPanel.selectHint")}</p>;
  }

  if (selection.length > 1) {
    return (
      <p className="text-sm">
        {t("console.studio.inspectorPanel.multipleSelected", { count: selection.length })}
      </p>
    );
  }

  const el = findElement(content, selection[0]!);
  if (!el) return null;

  const copyId = async () => {
    await navigator.clipboard.writeText(el.id);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  // Position at current step (from keyframe or base position)
  const basePos: Point =
    el.el === "arrow" ? { x: el.points[0] ?? 0, y: el.points[1] ?? 0 } : { x: el.x, y: el.y };

  // Frame patches for this element at current step
  const patches = activeStep && activeStep > 0 && stepPatches ? stepPatches.get(el.id) : undefined;

  return (
    <div className="space-y-2">
      {/* Type and ID */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold">
            {t(`console.studio.inspectorPanel.type.${el.el}`)}
          </span>
          <Button
            isIconOnly
            aria-label={t("console.studio.inspectorPanel.copyId")}
            size="sm"
            variant="ghost"
            onPress={copyId}
          >
            {copied ? (
              <Check aria-hidden className="size-4 text-success" />
            ) : (
              <Copy aria-hidden className="size-4" />
            )}
          </Button>
        </div>
        <div className="font-mono text-xs text-muted">{el.id}</div>
      </div>

      {/* Base properties */}
      <KVRow label={t("console.studio.inspectorPanel.baseProperties")} collapsed>
        <div className="space-y-0.5">
          {Object.entries(el)
            .filter(([key]) => key !== "id" && key !== "el" && key !== "layerId")
            .map(([key, value]) => (
              <div key={key} className="font-mono text-xs">
                {key}: {JSON.stringify(value)}
              </div>
            ))}
        </div>
      </KVRow>

      {/* Position at current step */}
      {activeStep !== undefined && (
        <KVRow label={t("console.studio.inspectorPanel.positionAtStep", { n: activeStep })}>
          <div className="font-mono text-xs">
            {formatPoint({ x: patches?.x ?? basePos.x, y: patches?.y ?? basePos.y })}
          </div>
        </KVRow>
      )}

      {/* Frame patches */}
      {patches && Object.keys(patches).length > 0 && (
        <KVRow label={t("console.studio.inspectorPanel.patches")} collapsed>
          <div className="space-y-0.5">
            {Object.entries(patches).map(([key, value]) => (
              <div key={key} className="font-mono text-xs">
                {key}: {JSON.stringify(value)}
              </div>
            ))}
          </div>
        </KVRow>
      )}
    </div>
  );
}
