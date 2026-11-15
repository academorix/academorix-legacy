/**
 * A provider's tile: its mark (Simple Icons, CC0; see ./marks.ts) in a neutral tile, or its
 * name's first letter where no approved mark exists (Encore, Unifonic, Footbar, UAE PASS,
 * our own webhooks and API). Decorative beside the provider's written name, so it is hidden from
 * assistive technology; the name always sits next to it.
 *
 * The mark takes the provider's brand colour on a light tile and the foreground colour on a dark
 * one (styles/land/integrations.css, `.ig-logo`).
 */
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type { IntegrationEntry } from "./catalogue";

export type TileSize = "xs" | "sm" | "md" | "lg" | "xl";

export function ProviderTile({
  entry,
  size = "md",
  className,
}: {
  entry: Pick<IntegrationEntry, "name" | "mark">;
  size?: TileSize;
  className?: string;
}) {
  const mark = entry.mark;
  return (
    <span
      aria-hidden="true"
      className={cn("ig-logo", `ig-logo-${size}`, mark ? "has-mark" : "is-name", className)}
      style={mark?.colour ? ({ "--ig-mark": mark.colour } as CSSProperties) : undefined}
    >
      {mark ? (
        <svg focusable="false" viewBox="0 0 24 24">
          <path d={mark.path} />
        </svg>
      ) : (
        entry.name.slice(0, 1)
      )}
    </span>
  );
}
