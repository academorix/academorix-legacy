import type { Density } from "./preferences-model";

/*
 * Density as one token set (spec 051 D14, UX backlog C1). Every platform primitive, card, form,
 * list, settings page and table reads these through CSS custom properties on `<html>`; the values
 * in `styles.css` mirror this map (`scripts/__tests__/density-tokens.test.mjs` fails when they drift).
 * Lengths are rem.
 *
 *   stack      gap between stacked controls / sections (spacing)
 *   controlH   height of a text field, select or button
 *   rowH       minimum height of a list / menu row
 *   cardP      card padding
 *   text       type step of dense content (cards, controls, rows, cells)
 *   rowPy / cellPx  table cell padding;  navPy  sidebar row padding
 */
export interface DensityTokens {
  stack: number;
  controlH: number;
  rowH: number;
  cardP: number;
  text: number;
  rowPy: number;
  cellPx: number;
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

/** Token to the CSS custom property that carries it. */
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

/** The densities, loosest first: each step must be tighter than the one before. */
export const DENSITY_ORDER: readonly Density[] = ["comfortable", "compact", "dense"];
