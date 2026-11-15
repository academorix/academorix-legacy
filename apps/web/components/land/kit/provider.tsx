/**
 * A provider's tile ("Works with"): its mark in a neutral tile, the official file where the
 * provider has no one-colour mark (Encore, Unifonic, Footbar), or its name's first letter where no
 * approved mark exists (UAE PASS, our own webhooks and API). Decorative beside the provider's
 * written name, so it is hidden from assistive technology; the name always sits next to it.
 *
 * A one-colour mark takes the provider's brand colour on a light tile and the foreground colour on
 * a dark one (`.ig-logo`, styles/land/integrations.css; the file marks in styles/land.css).
 * Marks: ./provider-marks.ts (shared by every area; the integrations area re-exports both).
 */
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type { ProviderMark } from "./provider-marks";

export { PROVIDER_MARKS, type ProviderMark } from "./provider-marks";

export type TileSize = "xs" | "sm" | "md" | "lg" | "xl";

export function ProviderTile({
  entry,
  size = "md",
  className,
}: {
  entry: { name: string; mark?: ProviderMark | null };
  size?: TileSize;
  className?: string;
}) {
  const mark = entry.mark;
  if (mark?.src) {
    return (
      <span
        aria-hidden="true"
        className={cn("ig-logo", `ig-logo-${size}`, "has-mark has-file", className)}
      >
        {/* An official file (a wordmark): shown unaltered, scaled to the tile. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt="" height={mark.height} src={mark.src} width={mark.width} />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn("ig-logo", `ig-logo-${size}`, mark?.path ? "has-mark" : "is-name", className)}
      style={mark?.colour ? ({ "--ig-mark": mark.colour } as CSSProperties) : undefined}
    >
      {mark?.path ? (
        <svg focusable="false" viewBox="0 0 24 24">
          <path d={mark.path} />
        </svg>
      ) : (
        entry.name.slice(0, 1)
      )}
    </span>
  );
}
