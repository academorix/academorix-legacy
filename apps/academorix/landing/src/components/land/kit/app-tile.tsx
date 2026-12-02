/**
 * The app icon tile (apps/academorix/docs/src/internal/standards/ui.md "App icon tile"; board AppsStoreIcons): one of our own
 * apps' tile from the brand's family (`@academorix/brand/app-icons`), drawn inline so it takes the
 * illustration tokens. The tile wears the dark illustration set on light and dark pages alike (the
 * `dark` class scopes the tokens to the tile), its corner is `--radius-app-tile` (22.5 %) and the art
 * mirrors right to left. From 40 px the bars show; at 32 px and below they drop and the object fills
 * the tile. Server component: no state.
 *
 * Beside the app's written name the tile is decorative (the default, `aria-hidden`); pass `label`
 * only where the tile stands alone, and it becomes an image named "<app> app icon".
 *
 * A partner's app never gets a tile: it shows its own mark (`ProviderTile`) or its name. The store's own
 * "apps-and-plans" tile (the "Apps and plans" unit pictogram, ACA-2607) is drawn the same way and names
 * no app.
 */
import {
  APPS_AND_PLANS_TILE,
  APP_ICONS,
  APP_ICON_BACKDROP,
  APP_ICON_FRAME,
  appIconVar,
  type AppIconName,
  type AppIconShape,
} from "@academorix/brand/app-icons";
import { cn } from "@heroui/styles";
import { createElement, type CSSProperties } from "react";

function paint(shape: AppIconShape): CSSProperties | undefined {
  if (shape.stroke) return { stroke: appIconVar(shape.stroke) };
  if (shape.fill) return { fill: appIconVar(shape.fill) };
  return undefined;
}

export function AppTile({
  name,
  size,
  label,
  className,
}: {
  /** An app of the family, or the store's own "apps-and-plans" tile (the empty search's request). */
  name: AppIconName | "apps-and-plans";
  /** The tile's side in px (200, 128, 96, 72, 56, 48, 40, 32, 28, 24). */
  size: number;
  /** The tile's name where it stands alone ("Own domain app icon"); leave out beside the name. */
  label?: string;
  className?: string;
}) {
  const art = name === "apps-and-plans" ? APPS_AND_PLANS_TILE : APP_ICONS[name];
  const bars = size >= APP_ICON_FRAME.barsFrom;
  return (
    <span
      aria-hidden={label ? undefined : true}
      aria-label={label}
      className={cn("as-tile dark", className)}
      role={label ? "img" : undefined}
      style={{ width: size, height: size }}
    >
      <svg
        aria-hidden="true"
        className="rtl:-scale-x-100"
        focusable="false"
        viewBox={bars ? APP_ICON_FRAME.viewBox : APP_ICON_FRAME.smallViewBox}
      >
        <rect height="500" style={{ fill: appIconVar("panel") }} width="500" x="-100" y="-100" />
        <g transform={APP_ICON_FRAME.lift}>
          <g transform={APP_ICON_FRAME.lean}>
            {bars && !art.ownBars
              ? APP_ICON_BACKDROP.map((b, i) => (
                  <rect
                    height={b.height}
                    key={`b${i}`}
                    style={{ fill: appIconVar(b.tone) }}
                    width={b.width}
                    x={b.x}
                    y={b.y}
                  />
                ))
              : null}
            {art.lean.map((shape, i) =>
              createElement(shape.tag, { key: `l${i}`, ...shape.attrs, style: paint(shape) }),
            )}
          </g>
          {art.glyph ? (
            <g style={{ fill: appIconVar("primary") }} transform={art.glyph.transform}>
              {art.glyph.shapes.map((shape, i) =>
                createElement(shape.tag, { key: `g${i}`, ...shape.attrs }),
              )}
            </g>
          ) : null}
        </g>
      </svg>
    </span>
  );
}
