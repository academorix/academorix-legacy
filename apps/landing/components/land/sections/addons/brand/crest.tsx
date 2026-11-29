/**
 * The drawn academy's crest (the demo academy's shield and star, never the Academorix A): a pure
 * CSS shape, so it takes any two colours (`--c1` the shield, `--c2` the mark) and needs no svg.
 * Decorative: the name beside it says whose it is. Size in px through `size`.
 */
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

export function AoCrest({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("aob-crest", className)}
      style={{ "--s": `${size}px` } as CSSProperties}
    />
  );
}
