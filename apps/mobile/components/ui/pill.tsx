import { Check, CircleAlert, Clock, Info, type LucideIcon } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "./icon";

export type Tone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

type IconColor =
  | "success-soft-foreground"
  | "warning-soft-foreground"
  | "danger-soft-foreground"
  | "muted"
  | "foreground";

/**
 * Soft status chips (Brand System · Programme colours → status chips): pale fill, same-hue
 * label, icon + word. Success is the teal success role, never green; warning and danger always
 * carry an icon. `accent` is a role label (Captain, Head coach, Default) — volt is never a
 * status, so it renders as a neutral outlined chip.
 */
const TONE: Record<Tone, { box: string; fg: string; icon: LucideIcon | null; color: IconColor }> = {
  neutral: { box: "bg-surface-secondary", fg: "text-foreground", icon: null, color: "muted" },
  accent: { box: "border border-border", fg: "text-foreground", icon: null, color: "foreground" },
  success: {
    box: "bg-success-soft",
    fg: "text-success-soft-foreground",
    icon: Check,
    color: "success-soft-foreground",
  },
  warning: {
    box: "bg-warning-soft",
    fg: "text-warning-soft-foreground",
    icon: Clock,
    color: "warning-soft-foreground",
  },
  danger: {
    box: "bg-danger-soft",
    fg: "text-danger-soft-foreground",
    icon: CircleAlert,
    color: "danger-soft-foreground",
  },
  info: { box: "bg-surface-secondary", fg: "text-foreground", icon: Info, color: "muted" },
};

/** Compact status label (RSVP, invoice, membership). Colour is never the only signal. */
export function Pill({
  label,
  tone = "neutral",
  icon,
  className = "",
}: {
  label: string;
  tone?: Tone;
  /** Override the tone's icon; `null` hides it (ignored for warning/danger, which always show one). */
  icon?: LucideIcon | null;
  className?: string;
}) {
  const t = TONE[tone];
  const alwaysIcon = tone === "warning" || tone === "danger";
  const glyph = alwaysIcon ? (icon ?? t.icon) : icon === undefined ? t.icon : icon;
  return (
    <View
      className={`flex-row items-center gap-1 self-start rounded-full px-2.5 py-1 ${t.box} ${className}`}
    >
      {glyph ? <Icon as={glyph} size={12} color={t.color} strokeWidth={2.25} /> : null}
      <Text className={`font-body-semibold text-xs ${t.fg}`}>{label}</Text>
    </View>
  );
}
