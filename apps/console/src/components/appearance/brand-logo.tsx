import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

import { useTheme } from "@/lib/theme";

/** Only an https image can be shown directly; a file reference needs the files service. */
export const displayableLogo = (ref: string | null | undefined): string | null =>
  ref && ref.startsWith("https://") ? ref : null;
// INTEGRATION(files): resolve `fil_…` refs to signed URLs once the files service serves them.

/**
 * The academy logo for the current mode (spec 043): the dark-mode logo under dark, the light
 * one otherwise (one logo serves both when only one exists). A change crossfades over 240 ms
 * (5.4), instantly under reduced motion (5.5). Without a displayable logo, `fallback` shows.
 */
export function BrandLogo({
  size,
  fallback,
  logo,
  mode,
}: {
  size: number;
  fallback: ReactNode;
  /** Override (the Branding preview); defaults to the applied theme. */
  logo?: { light: string | null; dark: string | null };
  mode?: "light" | "dark";
}) {
  const theme = useTheme();
  const reduce = useReducedMotion();
  const pair = logo ?? theme.output.logo;
  const src = displayableLogo((mode ?? theme.resolvedTheme) === "dark" ? pair.dark : pair.light);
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
              alt=""
              className="rounded-md object-contain"
              height={size}
              src={src}
              style={{ width: size, height: size }}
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
