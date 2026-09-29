import type { AcademorixClient } from "@academorix/api";
import {
  createFixtureClient,
  isFixtureAcademySpec,
  type FixtureAcademySpec,
} from "@academorix/api/fixtures";

/**
 * The one client the console talks to. Default: the in-memory fixture adapter (Elite Sports
 * Academy). With `VITE_API_MODE=http` + `VITE_API_URL`, the Encore adapter (`./live`), which
 * serves each method from its endpoint where one exists and from the fixture otherwise.
 * The comparison below is replaced at build time, so a fixture build drops `./live` entirely.
 */
const live = import.meta.env.VITE_API_MODE === "http" ? (await import("./live")).backend : null;

/** The live backend (API origin, http client, Better Auth identity) — null on fixtures. */
export const liveBackend = live;

/*
 * Fixture self-serve sign-up. `createAcademy` hands the new academy's spec to
 * `onAcademyCreated`; it is kept in localStorage so the next load rebuilds the adapter on a
 * BLANK world (the new academy, its branch, the owner) instead of the demo academy. Signing
 * out clears it, so the demo academy comes back on the next load. The spec holds no secret.
 */
export const FIXTURE_ACADEMY_KEY = "academorix.console.fixture-academy";

function readFixtureAcademy(): FixtureAcademySpec | undefined {
  try {
    const raw = window.localStorage.getItem(FIXTURE_ACADEMY_KEY);
    const spec: unknown = raw ? JSON.parse(raw) : null;
    return isFixtureAcademySpec(spec) ? spec : undefined;
  } catch {
    return undefined; // blocked storage or a corrupt value: the demo academy
  }
}

function storeFixtureAcademy(spec: FixtureAcademySpec) {
  try {
    window.localStorage.setItem(FIXTURE_ACADEMY_KEY, JSON.stringify(spec));
  } catch {
    /* blocked storage — the new academy lasts until the next load */
  }
}

/** Forget the self-served fixture academy (sign-out). No-op against a live backend. */
export function clearFixtureAcademy() {
  if (live) return;
  try {
    window.localStorage.removeItem(FIXTURE_ACADEMY_KEY);
  } catch {
    /* blocked storage */
  }
}

export const api: AcademorixClient =
  live?.api ??
  createFixtureClient({
    latencyMs: 250,
    academy: readFixtureAcademy(),
    onAcademyCreated: storeFixtureAcademy,
  });
