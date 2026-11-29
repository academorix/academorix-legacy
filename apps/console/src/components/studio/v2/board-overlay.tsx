import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import type { ArrowType } from "@academorix/domain";
import { MagnifierMinus, MagnifierPlus } from "@gravity-ui/icons";
import { Button, ButtonGroup, Tooltip } from "@heroui/react";
import { clsx } from "clsx";

import { Mark } from "@/components/platform/mark";
import { useT } from "@/components/i18n/i18n";

import { ARROW_PAINT, TOKEN_PAINT } from "../palette";
import { FIXTURE_PAINT } from "../pitch/realistic-paint";

/*
 * Coach Studio v2 board overlay (plan §13, CoachStudioBoard "Zoom"): one HeroUI ButtonGroup at the
 * board's bottom end — zoom out, the percentage (it goes back to 100 %), zoom in, Fit (key 0) — and a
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
      <div className="pointer-events-auto absolute bottom-4 end-4 z-10" data-slot="studio-zoom">
        <ButtonGroup
          aria-label={t("console.studio.v2.zoom")}
          className={clsx("rounded-full", material)}
          role="group"
          size="sm"
          variant="ghost"
        >
          <Tooltip delay={300}>
            <Button
              isIconOnly
              aria-keyshortcuts="-"
              aria-label={t("console.studio.board.zoomOut")}
              size="sm"
              variant="ghost"
              onPress={() => onZoom(1 / 1.2)}
            >
              <MagnifierMinus aria-hidden className="size-4" />
            </Button>
            <Tooltip.Content>{t("console.studio.board.zoomOut")}</Tooltip.Content>
          </Tooltip>
          <Button
            aria-label={t("console.studio.v2.zoomResetPercent", {
              percent: Math.round(zoomPercent),
            })}
            className="min-w-14 tabular-nums"
            onPress={() => zoomPercent > 0 && onZoom(100 / zoomPercent)}
          >
            <ButtonGroup.Separator />
            <span aria-live="polite">{Math.round(zoomPercent)}%</span>
          </Button>
          <Tooltip delay={300}>
            <Button
              isIconOnly
              aria-keyshortcuts="+"
              aria-label={t("console.studio.board.zoomIn")}
              size="sm"
              variant="ghost"
              onPress={() => onZoom(1.2)}
            >
              <ButtonGroup.Separator />
              <MagnifierPlus aria-hidden className="size-4" />
            </Button>
            <Tooltip.Content>{t("console.studio.board.zoomIn")}</Tooltip.Content>
          </Tooltip>
          <Button aria-keyshortcuts="0" onPress={onFit}>
            <ButtonGroup.Separator />
            {t("console.studio.board.fit")}
          </Button>
        </ButtonGroup>
      </div>
    </>
  );
}
