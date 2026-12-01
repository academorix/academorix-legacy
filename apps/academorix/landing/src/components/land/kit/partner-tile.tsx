/**
 * The integrations hub's solid tile (apps/academorix/docs/src/internal/standards/ui.md "The integrations hub" and "Partner tiles";
 * board AppsStoreHub): one partner on a solid surface tile with the floating shadow, holding the
 * partner's own mark from `provider-marks.ts` (unaltered: a one-colour mark in its owner's colour on
 * light and the foreground on dark, an official file as it is on a paper tile), our own app's tile for an app we sell
 * (`AppTile`), or, with no approved file, the partner's name typed in the body face. Never a drawn,
 * traced or derived mark.
 *
 * Decorative beside the partner's written name (`aria-hidden`); the name always sits next to it or in
 * the text the drawing stands for. Server component: no state.
 */
import type { AppIconName } from "@academorix/brand/app-icons";
import { cn } from "@heroui/styles";
import Image from "next/image";
import type { CSSProperties } from "react";

import { AppTile } from "./app-tile";
import type { ProviderMark } from "./provider-marks";

/** A style with the tile's custom property (`--ig-mark`, the owner's colour). */
type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

/** What the tile holds: the partner's mark, our app's tile, or the partner's name. */
export type PartnerTileArt =
  | { kind: "mark"; mark: ProviderMark }
  | { kind: "app"; name: AppIconName }
  | { kind: "name" };

/** The tile's side: 64 px in the hub's drawing and a "Works with" band, 48 px in a directory card. */
export type PartnerTileSize = "md" | "sm";

/**
 * Our app's tile by the partner tile's size (px): inside the 64 px tile of the drawing and a band
 * (52), and as the 48 px tile of a directory card itself (the board's).
 */
const APP_PX: Record<PartnerTileSize, number> = { md: 52, sm: 48 };

export function PartnerTile({
  name,
  art,
  size = "md",
  wide,
  className,
}: {
  /** The partner's product name: typed on the tile when there is no approved mark. */
  name: string;
  art: PartnerTileArt;
  size?: PartnerTileSize;
  /** A wordmark file or a typed name takes the wide tile (the drawing's 92 px). */
  wide?: boolean;
  className?: string;
}) {
  const cls = cn("ih-t", `ih-t-${size}`, wide && "is-wide", className);
  if (art.kind === "app") {
    return (
      <span aria-hidden="true" className={cn(cls, "is-app")}>
        <AppTile name={art.name} size={APP_PX[size]} />
      </span>
    );
  }
  if (art.kind === "name") {
    return (
      <span aria-hidden="true" className={cn(cls, "is-name")}>
        <span className="ih-tn">{name}</span>
      </span>
    );
  }
  const mark = art.mark;
  if (mark.src) {
    return (
      <span aria-hidden="true" className={cn(cls, "is-file")}>
        {/* An official file (a wordmark): shown unaltered, scaled to the tile. */}
        <Image
          alt=""
          height={mark.height ?? 24}
          src={mark.src}
          unoptimized
          width={mark.width ?? 96}
        />
      </span>
    );
  }
  const style: Vars | undefined = mark.colour ? { "--ig-mark": mark.colour } : undefined;
  return (
    <span aria-hidden="true" className={cls} style={style}>
      <svg focusable="false" viewBox="0 0 24 24">
        <path d={mark.path} />
      </svg>
    </span>
  );
}
