import {
  ChevronRight,
  CircleCheck,
  CircleDashed,
  CircleMinus,
  CirclePause,
  Clock,
  FileText,
  Flag,
  MapPin,
  OctagonAlert,
  TrendingUp,
  X,
  type LucideIcon,
} from "lucide-react-native";
import { I18nManager } from "react-native";

import type { MarkIcon } from "@/src/functions/map-view.function";

/*
 * The app's icons: Lucide, the set the phone app uses. A mark's icon is named in `src/functions/map-view.function.ts`
 * (pure) and drawn from here, so a band or a state reads the same on the map, in a list and in a
 * chip.
 */

export const MARK_ICON: Readonly<Record<MarkIcon, LucideIcon>> = {
  check: CircleCheck,
  rising: TrendingUp,
  cross: X,
  dashed: CircleDashed,
  alert: OctagonAlert,
  clock: Clock,
  minus: CircleMinus,
  pause: CirclePause,
  file: FileText,
  pin: MapPin,
  flag: Flag,
};

/** Mirrors a pointing glyph in a right-to-left layout (a chevron points the way the line reads). */
const MIRROR = I18nManager.isRTL ? [{ scaleX: -1 }] : [];

/** "Open" / "next": points to the inline end, so it flips in Arabic. */
export function ForwardChevron({ color, size = 18 }: { color: string; size?: number }) {
  // rtl-mirrored: MIRROR flips it when the layout is right to left
  return <ChevronRight color={color} size={size} style={{ transform: MIRROR }} />;
}
