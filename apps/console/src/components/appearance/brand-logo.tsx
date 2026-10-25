import { useLogoUrl } from "@academorix/api/react";
import { LOGO_TILE, logoForMode, ownLogos } from "@academorix/theming";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

import { useTheme } from "@/lib/theme";

/**
 * The academy logo for the current mode (spec 043): the dark-mode logo under dark, the light
 * one otherwise. One logo serves both modes: in the other mode it sits on a tile of the
 * background it was made for (a white logo on a dark tile, #16), never a forced white one. A change crossfades over 240 ms
 * (5.4), instantly under reduced motion (5.5). Without a displayable logo, `fallback` shows.
 */
export function BrandLogo({
  size,
  fallback,
  logo,
  mode,
  alt = "",
}: {
  size: number;
  /** The logo's text alternative; empty (decorative) when the name is written beside it. */
  alt?: string;
  fallback: ReactNode;
  /** Override (the Branding preview); defaults to the applied theme. */
  logo?: {
    light: string | null;
    dark: string | null;
    darkDerived?: boolean;
    lightDerived?: boolean;
  };
  mode?: "light" | "dark";
}) {
  const theme = useTheme();
  const reduce = useReducedMotion();
  const pair = logo ?? theme.output.logo;
  // The theme output fills both modes; the slots the academy actually uploaded decide the tile.
  const pick = logoForMode(
    ownLogos(pair),
    (mode ?? theme.resolvedTheme) === "dark" ? "dark" : "light",
  );
  // An https address as is; an uploaded `fil_…` logo through a signed URL (files service).
  const src = useLogoUrl(pick.logo);
  const tile = pick.tile ? { backgroundColor: LOGO_TILE[pick.tile], padding: 2 } : null;
  return (
    <span className="relative inline-grid shrink-0" style={{ width: size, height: size }}>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={src ?? "fallback"}
          animate={{ opacity: 1 }}
          className="col-start-1 row-start-1 grid place-items-center"
          exit={{ opacity: 0 }}
          initial={{ opacity: 0 }}
          transition={{ duration: reduce ? 0 : 0.24, ease: "easeOut" }}
        >
          {src ? (
            <img
              alt={alt}
              className="rounded-md object-contain"
              height={size}
              src={src}
              style={{ width: size, height: size, ...tile }}
              width={size}
            />
          ) : (
            fallback
          )}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
