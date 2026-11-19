import type { AwardView } from "@academorix/api";

/**
 * Pure logic for the Recognition views: trophies (live awards grouped per athlete or team) and
 * the awards-night running order. Revoked awards never count or appear.
 */

type AwardKindKey = AwardView["kind"];

/** Presentation order of an awards night: build up to the headline award. */
const KIND_ORDER: readonly AwardKindKey[] = [
  "milestone",
  "belt_grading",
  "swim_level",
  "custom",
  "player_of_month",
];

export const live = (awards: readonly AwardView[]): AwardView[] =>
  awards.filter((a) => !a.revokedAt);

export interface TrophyGroup {
  key: string;
  label: string;
  awards: AwardView[];
}

/** Live awards grouped per athlete or per team (no team = one "no team" group), most awards first. */
export function trophyGroups(
  awards: readonly AwardView[],
  by: "athlete" | "team",
  noTeamLabel: string,
): TrophyGroup[] {
  const map = new Map<string, TrophyGroup>();
  for (const a of live(awards)) {
    const key = by === "athlete" ? a.athleteId : (a.teamId ?? "none");
    const label = by === "athlete" ? a.athleteName : (a.teamName ?? noTeamLabel);
    const g = map.get(key) ?? { key, label, awards: [] };
    g.awards.push(a);
    map.set(key, g);
  }
  const groups = [...map.values()];
  for (const g of groups) g.awards.sort((x, y) => y.issuedAt.localeCompare(x.issuedAt));
  return groups.sort((x, y) => y.awards.length - x.awards.length || x.label.localeCompare(y.label));
}

export interface NightStep {
  /** Position in the whole running order, from 1. */
  position: number;
  award: AwardView;
}

export interface NightGroup {
  key: string;
  kind: AwardKindKey;
  /** The template's name, e.g. "Player of the month". */
  templateName: string;
  steps: NightStep[];
}

/** The periods that have live awards, newest first (by each period's earliest issue date; "" = no period). */
export function nightPeriods(awards: readonly AwardView[]): string[] {
  const first = new Map<string, string>();
  for (const a of live(awards)) {
    const p = a.period ?? "";
    const seen = first.get(p);
    if (seen === undefined || a.issuedAt < seen) first.set(p, a.issuedAt);
  }
  return [...first.keys()].sort(
    (a, b) => first.get(b)!.localeCompare(first.get(a)!) || a.localeCompare(b),
  );
}

/**
 * The running order for one period: grouped by template, groups in presentation order (headline
 * award last), inside a group by level then athlete name.
 */
export function runningOrder(awards: readonly AwardView[], period: string): NightGroup[] {
  const rows = live(awards).filter((a) => (a.period ?? "") === period);
  const byTemplate = new Map<string, AwardView[]>();
  for (const a of rows) byTemplate.set(a.templateId, [...(byTemplate.get(a.templateId) ?? []), a]);
  const groups = [...byTemplate.entries()].map(([id, list]) => ({
    key: id,
    kind: list[0]!.kind,
    templateName: list[0]!.templateName,
    list: list.sort(
      (x, y) =>
        (x.level ?? "").localeCompare(y.level ?? "", undefined, { numeric: true }) ||
        x.athleteName.localeCompare(y.athleteName),
    ),
  }));
  groups.sort(
    (x, y) =>
      KIND_ORDER.indexOf(x.kind) - KIND_ORDER.indexOf(y.kind) ||
      x.templateName.localeCompare(y.templateName),
  );
  let position = 0;
  return groups.map((g) => ({
    key: g.key,
    kind: g.kind,
    templateName: g.templateName,
    steps: g.list.map((award) => ({ position: ++position, award })),
  }));
}

export const flatSteps = (groups: readonly NightGroup[]): NightStep[] =>
  groups.flatMap((g) => g.steps);

/** Clamp a presenter position into the running order. */
export const clampStep = (index: number, total: number): number =>
  total <= 0 ? 0 : Math.min(Math.max(index, 0), total - 1);
