import type { FixtureState } from "./runtime";

/*
 * The states the demo menu can switch on (design canvas, version 11), read by the domain files
 * that answer differently in them. Each is a fact a real server would hold about the authority.
 */

/**
 * Whether triage times are part of the authority's links. The sample authorities share them;
 * the demo can show an authority whose privacy assessment does not cover them yet.
 */
export const triageTimesShared = (state: FixtureState) => !state.shows.safeguardingWithoutTriage;

/** Whether the public register shows how academies meet their standards. Both authorities do. */
export const standardsResultsShown = (state: FixtureState) => !state.shows.registerBeforeFirstCycle;

/** The wall's last good tick when the demo shows the lost connection (board CcStates). */
export const LOST_CONNECTION_FROM = "2026-11-14T16:35:00";
