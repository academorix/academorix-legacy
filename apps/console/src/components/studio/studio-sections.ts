/**
 * Coach Studio's sections as plain data (StudioMap2 "Where it lives"): the hub tabs every Studio
 * page shares, in order, with their addresses. Type-only imports, so `scripts/__tests__/studio-v2.test.mjs`
 * runs it directly.
 */
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

export const STUDIO_SECTIONS = [
  "home",
  "drills",
  "curricula",
  "season",
  "formations",
  "eventMap",
] as const;
export type StudioSection = (typeof STUDIO_SECTIONS)[number];

export const STUDIO_SECTION_LABEL: Readonly<Record<StudioSection, AcademorixMessageKey>> = {
  home: "console.studio.kit.boardsAndPlans",
  drills: "console.studio.kit.drillLibrary",
  curricula: "console.studio.kit.curricula",
  season: "console.studio.kit.seasonPlan",
  formations: "console.studio.kit.formations",
  eventMap: "console.studio.kit.eventMaps",
};

const BASE: Readonly<Record<StudioSection, string>> = {
  home: "/studio",
  drills: "/studio/drills",
  curricula: "/studio/curricula",
  season: "/studio/season",
  formations: "/studio/formations",
  eventMap: "/studio/event-map",
};

/** A section's address; the season plan is per team (`/studio/season/:team`) once one is known. */
export function studioSectionHref(section: StudioSection, teamId?: string | null): string {
  if (section === "season" && teamId) return `${BASE.season}/${encodeURIComponent(teamId)}`;
  return BASE[section];
}

/** Which section an address belongs to (an editor under `/studio/boards/…` belongs to home). */
export function studioSectionOf(pathname: string): StudioSection | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/studio") return "home";
  for (const s of STUDIO_SECTIONS) {
    if (s === "home") continue;
    const base = BASE[s];
    if (path === base || path.startsWith(`${base}/`)) return s;
  }
  if (/^\/studio\/(boards|plans|lineups)\//.test(path)) return "home";
  return null;
}

/**
 * Where an editor's Close goes: the Studio hub page it was opened from (a path under `/studio`
 * that is not itself an editor), else Studio home.
 */
export function studioEditorReturn(origin: string | null | undefined): string {
  if (!origin) return BASE.home;
  const path = origin.split(/[?#]/)[0] ?? "";
  const section = studioSectionOf(path);
  if (!section || /^\/studio\/(boards|plans|lineups)\//.test(path)) return BASE.home;
  return origin;
}

/** The editors that open as a focus modal over Coach Studio (child routes of `/studio`). */
export const STUDIO_EDITOR_KINDS = ["boards", "plans", "lineups"] as const;
export type StudioEditorKind = (typeof STUDIO_EDITOR_KINDS)[number];

/** Close label per editor ("Close the editor. The board is saved"). */
export const STUDIO_EDITOR_CLOSE: Readonly<Record<StudioEditorKind, AcademorixMessageKey>> = {
  boards: "console.studio.editor.closeBoard",
  plans: "console.studio.editor.closePlan",
  lineups: "console.studio.editor.closeLineup",
};

/** The focus modal's accessible name per editor. */
export const STUDIO_EDITOR_LABEL: Readonly<Record<StudioEditorKind, AcademorixMessageKey>> = {
  boards: "console.studio.editor.boardLabel",
  plans: "console.studio.editor.planLabel",
  lineups: "console.studio.editor.lineupLabel",
};

export type StudioAccess = "loading" | "allowed" | "denied" | "failed";

/**
 * Whether the person may open Coach Studio, from the teams read every Studio page makes first: the
 * server refuses it (permission) to anyone without `studio.use`. Never a role name.
 */
export function studioAccessOf(
  read: { isLoading: boolean; error: unknown },
  isPermission: (e: unknown) => boolean,
): StudioAccess {
  if (read.isLoading) return "loading";
  if (read.error) return isPermission(read.error) ? "denied" : "failed";
  return "allowed";
}
