import { useCallback, useSyncExternalStore } from "react";

/*
 * Density (apps/academorix/docs/src/internal/standards/ui.md 4 and 5g.2, MUST): comfortable, compact and dense are the person's
 * preference, never a page's, and every screen works in all three. It is one token set that
 * `styles.css` mirrors as `--density-*` on `<html data-density>` (`density.test.ts` fails when the
 * two drift): spacing between stacked parts, control height, list and menu row height, card padding
 * and the type step, and table cell padding. Tables (`ResourceTable`, `SummaryTable`), cards, lists,
 * menus and drawer bodies read the tokens, so a screen never hard-codes padding that density owns.
 * The choice is kept on this browser only, like light / dark and the language (`public/boot.js`
 * applies it before first paint); it is set in the account menu.
 *
 * The same token names and values as the console's `DENSITY_TOKENS` (a local copy, as the page
 * kit is: never an import from apps/academorix/console).
 */

export type Density = "comfortable" | "compact" | "dense";

export const DENSITY_ORDER: readonly Density[] = ["comfortable", "compact", "dense"];
export const DENSITY_KEY = "academorix.oversight.density";

/** Lengths in rem. */
export interface DensityTokens {
  /** Gap between stacked controls and sections. */
  stack: number;
  /** Height of a text field, select or button. */
  controlH: number;
  /** Minimum height of a list or menu row. */
  rowH: number;
  /** Card padding. */
  cardP: number;
  /** Type step of dense content (cards, controls, rows, cells). */
  text: number;
  /** Table cell padding, block and inline. */
  rowPy: number;
  cellPx: number;
  /** Rail row padding. */
  navPy: number;
}

export const DENSITY_TOKENS: Record<Density, DensityTokens> = {
  comfortable: {
    stack: 1,
    controlH: 2.5,
    rowH: 3,
    cardP: 1,
    text: 0.875,
    rowPy: 0.75,
    cellPx: 1,
    navPy: 0.375,
  },
  compact: {
    stack: 0.75,
    controlH: 2.25,
    rowH: 2.5,
    cardP: 0.75,
    text: 0.8125,
    rowPy: 0.5,
    cellPx: 0.75,
    navPy: 0.25,
  },
  dense: {
    stack: 0.5,
    controlH: 2,
    rowH: 2,
    cardP: 0.5,
    text: 0.75,
    rowPy: 0.25,
    cellPx: 0.5,
    navPy: 0.125,
  },
};

/** A token to the CSS custom property that carries it. */
export const DENSITY_CSS_VARS: Record<keyof DensityTokens, string> = {
  stack: "--density-stack",
  controlH: "--density-control-h",
  rowH: "--density-row-h",
  cardP: "--density-card-p",
  text: "--density-text",
  rowPy: "--density-row-py",
  cellPx: "--density-cell-px",
  navPy: "--density-nav-py",
};

export const isDensity = (value: unknown): value is Density =>
  DENSITY_ORDER.includes(value as Density);

/** The density the person chose on this browser; comfortable until they choose. */
export function savedDensity(): Density {
  try {
    const v = window.localStorage.getItem(DENSITY_KEY);
    return isDensity(v) ? v : "comfortable";
  } catch {
    return "comfortable";
  }
}

const listeners = new Set<() => void>();

/** The density applied to the page right now. */
export function currentDensity(): Density {
  if (typeof document === "undefined") return "comfortable";
  const v = document.documentElement.dataset.density;
  return isDensity(v) ? v : "comfortable";
}

/** Applies a density to the page and keeps it on this browser. */
export function setDensity(next: Density): void {
  document.documentElement.dataset.density = next;
  try {
    window.localStorage.setItem(DENSITY_KEY, next);
  } catch {
    /* blocked storage: the choice lasts for this tab */
  }
  for (const l of listeners) l();
}

/** The page's density and the way to change it (the account menu). */
export function useDensity(): { density: Density; setDensity: (next: Density) => void } {
  const subscribe = useCallback((l: () => void) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  const density = useSyncExternalStore(subscribe, currentDensity, () => "comfortable" as Density);
  return { density, setDensity };
}
