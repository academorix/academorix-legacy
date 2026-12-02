/*
 * Phone width (below 900 px): where the kit's menus, filters and column lists come up as a sheet
 * from the bottom instead of floating. Moved from the `usePhone` of
 * apps/oversight/oversight/src/components/overlay/overlay.tsx (ACA-1292), which now re-exports it.
 */
import { useMediaQuery } from "./use-media-query";

/** The media query of phone width. */
export const PHONE_QUERY = "(max-width: 899px)";

/**
 * Is the window phone width (below 900 px)? `false` during SSR.
 *
 * @returns true below 900 px
 */
export function usePhone(): boolean {
  return useMediaQuery(PHONE_QUERY);
}
