/**
 * A provider's tile ("Works with"): its mark in a neutral tile, the official file where the
 * provider has no one-colour mark (Encore, Unifonic, Footbar), or nothing where no approved mark
 * exists (UAE PASS, Zendesk, Freshdesk, Tawk.to, our own webhooks and API: the name stands alone, no
 * letter and no drawing). Decorative beside the provider's
 * written name, so it is hidden from assistive technology; the name always sits next to it.
 *
 * A one-colour mark takes the provider's brand colour on a light tile and the foreground colour on
 * a dark one (`.ig-logo`, src/styles/land/integrations.css; the file marks in src/styles/land.css).
 * Marks: ./provider-marks.ts (shared by every area; the integrations area re-exports both).
 */
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import { PROVIDER_MARKS, type ProviderMark } from "./provider-marks";

export { PROVIDER_MARKS, type ProviderMark } from "./provider-marks";

/** Names the product uses that differ from a mark's key (the key is the set's, the name is ours). */
const MARK_ALIASES: Readonly<Record<string, string>> = {
  "google-analytics": "google-analytics-4",
  // Encore Cloud is Encore's hosted platform: the same official wordmark.
  "encore-cloud": "encore",
};

/** "Google Calendar" -> "google-calendar": the mark set's key for a provider's name. */
export function providerKey(name: string): string {
  const k = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return MARK_ALIASES[k] ?? k;
}

/**
 * The approved mark of a provider by name (the open-licensed Simple Icons set and the official
 * files of `provider-marks.ts`), or `null`: a provider without one is written as plain text in the
 * body face, never as a typed word on a tile and never as a drawn stand-in.
 */
export function providerMarkFor(name: string): ProviderMark | null {
  const k = providerKey(name);
  return Object.hasOwn(PROVIDER_MARKS, k) ? PROVIDER_MARKS[k] : null;
}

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
  // No approved mark: no tile (the name beside it is the whole of it), never a letter or a drawing.
  if (!mark?.path) return null;
  return (
    <span
      aria-hidden="true"
      className={cn("ig-logo", `ig-logo-${size}`, "has-mark", className)}
      style={mark.colour ? ({ "--ig-mark": mark.colour } as CSSProperties) : undefined}
    >
      <svg focusable="false" viewBox="0 0 24 24">
        <path d={mark.path} />
      </svg>
    </span>
  );
}
