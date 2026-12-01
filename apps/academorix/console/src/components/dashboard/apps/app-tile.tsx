/**
 * The console's app tile (ACA-2606; apps/academorix/docs/src/internal/standards/ui.md "Radius roles", the app tile role, and "App
 * icon tile"; boards AppsStoreInstall and AppsStoreIcons): the tile that stands for an app in the
 * install drawer's head. The illustration panel in its dark form in both themes (the `dark` class
 * scopes the illustration tokens to the tile), the glyph in the illustration primary, one inset ring,
 * and the app tile corner (`rounded-app-tile`, the share `--radius-app-tile` of 22.5 %), so the tile
 * keeps the boards' squircle at any size. This file is the only one that writes `rounded-app-tile`
 * (`scripts/app-tile-corner.test.mjs`); a later list or request row that shows an app's tile reuses
 * this component.
 */
import type { ComponentType, SVGProps } from "react";

/** Props of {@link DrawerAppTile}. */
export interface DrawerAppTileProps {
  /** The glyph inside the tile (the app's store category icon), drawn at 24 px. */
  icon: ComponentType<SVGProps<SVGSVGElement>>;
}

/**
 * The app's tile, 44 px. Decorative: the app's written name always stands beside it, so it is
 * hidden from assistive technology.
 *
 * @param props - The glyph to draw.
 * @returns The tile.
 */
export function DrawerAppTile({ icon: Glyph }: DrawerAppTileProps) {
  return (
    <span
      aria-hidden
      className="dark inline-flex size-11 shrink-0 items-center justify-center rounded-app-tile bg-(--illustration-panel) text-(--illustration-primary) ring-1 ring-(--illustration-primary)/35 ring-inset"
      data-app-tile=""
    >
      <Glyph className="size-6" />
    </span>
  );
}
