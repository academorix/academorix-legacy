import type { TierFrameColors } from "@academorix/brand/card-frames";
import type { SpecialCardKind } from "@academorix/domain";
import { GraduationCap, Star, TrendingUp, Trophy, type LucideIcon } from "lucide-react-native";

/**
 * The four special-card designs. Colours are the fixed brand palette the tier frames use
 * (Night, Graphite, Chalk, Amber) — never volt. Each kind differs in ground, frame, ribbon
 * and emblem so a Player of the Match card is recognisable at a glance next to a Tournament
 * one; the kind is always written out too, so colour is never the only signal.
 */
export interface SpecialDesign {
  colors: TierFrameColors;
  icon: LucideIcon;
  edgeWidth: number;
  /** An inner hairline inside the frame (the graduate's certificate border). */
  innerRule: boolean;
  edgeStyle: "solid" | "dashed";
}

export const SPECIAL_DESIGNS: Readonly<Record<SpecialCardKind, SpecialDesign>> = {
  player_of_match: {
    colors: { ground: "#090b08", edge: "#f8bd40", ink: "#f5f5f4", pattern: "#262724" },
    icon: Star,
    edgeWidth: 4,
    innerRule: false,
    edgeStyle: "solid",
  },
  most_improved: {
    colors: { ground: "#eff1eb", edge: "#151711", ink: "#151711", pattern: "#d3d5cf" },
    icon: TrendingUp,
    edgeWidth: 2,
    innerRule: false,
    edgeStyle: "dashed",
  },
  tournament: {
    colors: { ground: "#262724", edge: "#ffd97d", ink: "#f5f5f4", pattern: "#373835" },
    icon: Trophy,
    edgeWidth: 3,
    innerRule: true,
    edgeStyle: "solid",
  },
  graduate: {
    colors: { ground: "#f5f5f4", edge: "#090b08", ink: "#090b08", pattern: "#e5e7e1" },
    icon: GraduationCap,
    edgeWidth: 3,
    innerRule: true,
    edgeStyle: "solid",
  },
};
