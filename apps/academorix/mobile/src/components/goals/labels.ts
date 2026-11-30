import type { GoalView } from "@academorix/api";
import type { GoalPace, GoalStatus, GoalType } from "@academorix/domain";
import {
  CalendarCheck,
  CircleAlert,
  CircleCheck,
  CircleSlash,
  Clock,
  Flag,
  Hourglass,
  Timer,
  TrendingDown,
  Trophy,
  Zap,
  type LucideIcon,
} from "lucide-react-native";

import type { Tone } from "@/src/components/ui/pill";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

/*
 * Goal vocabulary for the mobile surfaces: one icon + one catalog key per type, pace and
 * status. Colour is never the only signal — every chip carries an icon and a word.
 */

export const TYPE_ICON: Record<GoalType, LucideIcon> = {
  skill: Zap,
  performance: Timer,
  commitment: CalendarCheck,
  milestone: Flag,
};

export const TYPE_KEY: Record<GoalType, AcademorixMessageKey> = {
  skill: "mobile.goals.type.skill",
  performance: "mobile.goals.type.performance",
  commitment: "mobile.goals.type.commitment",
  milestone: "mobile.goals.type.milestone",
};

export const TYPE_HINT_KEY: Record<GoalType, AcademorixMessageKey> = {
  skill: "mobile.goals.type.skillHint",
  performance: "mobile.goals.type.performanceHint",
  commitment: "mobile.goals.type.commitmentHint",
  milestone: "mobile.goals.type.milestoneHint",
};

export interface ChipSpec {
  key: AcademorixMessageKey;
  tone: Tone;
  icon: LucideIcon;
}

export const PACE: Record<GoalPace, ChipSpec> = {
  on_track: { key: "mobile.goals.pace.onTrack", tone: "success", icon: CircleCheck },
  behind: { key: "mobile.goals.pace.behind", tone: "warning", icon: TrendingDown },
  due_soon: { key: "mobile.goals.pace.dueSoon", tone: "warning", icon: Clock },
  overdue: { key: "mobile.goals.pace.overdue", tone: "danger", icon: CircleAlert },
};

export const STATUS: Record<Exclude<GoalStatus, "active">, ChipSpec> = {
  proposed: { key: "mobile.goals.status.proposed", tone: "neutral", icon: Hourglass },
  achieved: { key: "mobile.goals.status.achieved", tone: "success", icon: Trophy },
  missed: { key: "mobile.goals.status.missed", tone: "danger", icon: CircleAlert },
  dropped: { key: "mobile.goals.status.dropped", tone: "neutral", icon: CircleSlash },
  declined: { key: "mobile.goals.status.declined", tone: "neutral", icon: CircleSlash },
};

/** The chip a goal shows: its pace while active, otherwise its status. */
export function goalChip(g: Pick<GoalView, "status" | "progress">): ChipSpec {
  return g.status === "active" ? PACE[g.progress.pace] : STATUS[g.status];
}

/** Today as YYYY-MM-DD in the phone's own calendar day (never `toISOString()`, which is UTC). */
export function todayIso(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** A YYYY-MM-DD as a local noon Date — safe to format without shifting a day. */
export function isoDay(d: string): Date {
  const [y, m, day] = d.slice(0, 10).split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, day, 12);
}

/** "Skill · Passing"; just "Milestone" when the target's name is the type's own. */
export function typeLine(type: string, targetLabel: string): string {
  return targetLabel.trim().toLocaleLowerCase() === type.trim().toLocaleLowerCase()
    ? type
    : `${type} · ${targetLabel}`;
}

/** Share of the goal's bar, 0–1 (the only progress figure that survives `numbersHidden`). */
export const pctOf = (g: Pick<GoalView, "progress">) =>
  Math.max(0, Math.min(1, g.progress.pct || 0));
