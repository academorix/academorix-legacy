import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import type { ArrowType } from "@academorix/domain";
import { MagnifierMinus, MagnifierPlus } from "@gravity-ui/icons";
import { Button, Tooltip } from "@heroui/react";
import { clsx } from "clsx";

import { Mark } from "@/components/platform/mark";
import { useT } from "@/lib/i18n";

import { ARROW_PAINT, TOKEN_PAINT } from "../palette";
import { FIXTURE_PAINT } from "../pitch/realistic-paint";

/*
 * Coach Studio v2 board overlay (plan §13): zoom out / in / Fit at the board's bottom end, and a
 * legend at its bottom start — what each token colour and arrow style means, in words beside
 * each swatch (colour is never the only signal). The swatches use the board's own content paint.
 * Both float over the canvas, so they are glass (ui.md 5e "Glass, on the floating tier only",
 * item 4); during a replay the canvas redraws every frame and a blur over it would too, so they
 * turn solid.
 */
const ARROWS: readonly [ArrowType, AcademorixMessageKey][] = [
  ["pass", "console.studio.board.tool.passArrow"],
  ["run", "console.studio.board.tool.runArrow"],
  ["dribble", "console.studio.board.tool.dribbleArrow"],
  ["shot", "console.studio.board.tool.shotArrow"],
];
const TOKENS = [
  ["player", "console.studio.inspector.ourPlayer"],
  ["opponent", "console.studio.inspector.opponent"],
  ["coach", "console.studio.v2.tool.coach"],
] as const;

export function BoardOverlay({
  zoomPercent,
  replaying,
  onZoom,
  onFit,
}: {
  zoomPercent: number;
  /** The board is playing its steps: the canvas redraws, so the overlay is solid. */
  replaying: boolean;
  onZoom(factor: number): void;
  onFit(): void;
}) {
  const t = useT();
  const material = replaying
    ? "border border-separator bg-surface shadow-overlay"
    : "glass is-floating border";
  return (
    <>
      <div
        aria-label={t("console.studio.v2.legend")}
        className={clsx(
          "pointer-events-auto absolute bottom-4 start-4 z-10 hidden flex-wrap items-center gap-x-3 gap-y-1 rounded-surface px-2.5 py-1.5 type-caption md:flex",
          material,
        )}
        data-slot="studio-legend"
        role="group"
      >
        {TOKENS.map(([kind, label]) => (
          <span key={kind} className="inline-flex items-center gap-1">
            <Mark
              className="size-3 ring-1 ring-black/40"
              style={{ backgroundColor: TOKEN_PAINT[kind].fill }}
            />
            {t(label)}
          </span>
        ))}
        {ARROWS.map(([type, label]) => (
          <span key={type} className="inline-flex items-center gap-1">
            <svg aria-hidden className="h-2 w-5" viewBox="0 0 20 8">
              <rect fill={FIXTURE_PAINT.legendChip} height="8" rx="2" width="20" />
              <line
                stroke={ARROW_PAINT[type].color}
                strokeDasharray={ARROW_PAINT[type].dash ? "3 2" : undefined}
                strokeWidth="1.6"
                x1="2"
                x2="18"
                y1="4"
                y2="4"
              />
            </svg>
            {t(label)}
          </span>
        ))}
      </div>
      <div
        aria-label={t("console.studio.v2.zoom")}
        className={clsx(
          "pointer-events-auto absolute bottom-4 end-4 z-10 flex items-center gap-0.5 rounded-full p-0.5",
          material,
        )}
        data-slot="studio-zoom"
        role="group"
      >
        <Tooltip delay={300}>
          <Button
            isIconOnly
            aria-label={t("console.studio.board.zoomOut")}
            size="sm"
            variant="ghost"
            onPress={() => onZoom(1 / 1.2)}
          >
            <MagnifierMinus aria-hidden className="size-4" />
          </Button>
          <Tooltip.Content>{t("console.studio.board.zoomOut")}</Tooltip.Content>
        </Tooltip>
        <span className="type-data min-w-10 text-center" aria-live="polite">
          {Math.round(zoomPercent)}%
        </span>
        <Tooltip delay={300}>
          <Button
            isIconOnly
            aria-label={t("console.studio.board.zoomIn")}
            size="sm"
            variant="ghost"
            onPress={() => onZoom(1.2)}
          >
            <MagnifierPlus aria-hidden className="size-4" />
          </Button>
          <Tooltip.Content>{t("console.studio.board.zoomIn")}</Tooltip.Content>
        </Tooltip>
        <Button size="sm" variant="ghost" onPress={onFit}>
          {t("console.studio.board.fit")}
        </Button>
      </div>
    </>
  );
}
