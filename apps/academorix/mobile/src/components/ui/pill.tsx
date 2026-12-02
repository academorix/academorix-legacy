import { Chip } from "heroui-native";
import { Check, CircleAlert, Clock, Info, type LucideIcon } from "lucide-react-native";

import { FallbackText } from "./fallback-text";
import { Icon } from "./icon";

export type Tone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

type IconColor =
  | "success-soft-foreground"
  | "warning-soft-foreground"
  | "danger-soft-foreground"
  | "muted"
  | "foreground";

type ChipVariant = "soft" | "tertiary";
type ChipColor = "default" | "success" | "warning" | "danger";

/**
 * Soft status chips (Brand System · Programme colours → status chips): pale fill, same-hue
 * label, icon + word. Success is the teal success role, never green; warning and danger always
 * carry an icon. `accent` is a role label (Captain, Head coach, Default) — volt is never a
 * status, so it renders as a neutral outlined chip (HeroUI `tertiary` + a hairline border).
 *
 * Rendered by HeroUI Native's `Chip` (soft variant); `box`/`fg` pin the brand surface and label
 * colours where the library default differs (`default` soft is `--color-default`, ours is
 * `surface-secondary`).
 */
const TONE: Record<
  Tone,
  {
    variant: ChipVariant;
    color: ChipColor;
    box: string;
    fg: string;
    icon: LucideIcon | null;
    iconColor: IconColor;
  }
> = {
  neutral: {
    variant: "soft",
    color: "default",
    box: "bg-surface-secondary",
    fg: "text-foreground",
    icon: null,
    iconColor: "muted",
  },
  accent: {
    variant: "tertiary",
    color: "default",
    box: "border border-border",
    fg: "text-foreground",
    icon: null,
    iconColor: "foreground",
  },
  success: {
    variant: "soft",
    color: "success",
    box: "bg-success-soft",
    fg: "text-success-soft-foreground",
    icon: Check,
    iconColor: "success-soft-foreground",
  },
  warning: {
    variant: "soft",
    color: "warning",
    box: "bg-warning-soft",
    fg: "text-warning-soft-foreground",
    icon: Clock,
    iconColor: "warning-soft-foreground",
  },
  danger: {
    variant: "soft",
    color: "danger",
    box: "bg-danger-soft",
    fg: "text-danger-soft-foreground",
    icon: CircleAlert,
    iconColor: "danger-soft-foreground",
  },
  info: {
    variant: "soft",
    color: "default",
    box: "bg-surface-secondary",
    fg: "text-foreground",
    icon: Info,
    iconColor: "muted",
  },
};

/**
 * Compact status label (RSVP, invoice, membership). Colour is never the only signal.
 * In a row of chips (next to filter or choice chips) pass `rowHeight` so every chip is 28 px tall
 * (ui.md 5f "One size per row"); alone beside text it keeps its compact height.
 */
export function Pill({
  label,
  labelKey,
  tone = "neutral",
  icon,
  rowHeight = false,
  className = "",
}: {
  label: string;
  /** The catalogue key `label` came from: drawn marked when it shows the approved English (ACA-3020). */
  labelKey?: string;
  tone?: Tone;
  /** Override the tone's icon; `null` hides it (ignored for warning/danger, which always show one). */
  icon?: LucideIcon | null;
  /** The pill sits in a row of chips: fix its height at 28 px like the others. */
  rowHeight?: boolean;
  className?: string;
}) {
  const t = TONE[tone];
  const alwaysIcon = tone === "warning" || tone === "danger";
  const glyph = alwaysIcon ? (icon ?? t.icon) : icon === undefined ? t.icon : icon;
  return (
    // A Pill is a label, never a control: `Chip` is a Pressable, so without `pointerEvents`
    // it would claim the touch and a tap on the pill would not reach the row it sits in.
    <Chip
      size="sm"
      variant={t.variant}
      color={t.color}
      background={null}
      pointerEvents="none"
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
      className={`gap-1 rounded-full px-2.5 ${rowHeight ? "h-7 py-0" : "py-1"} ${t.box} ${className}`}
    >
      {glyph ? <Icon as={glyph} size={12} color={t.iconColor} strokeWidth={2.25} /> : null}
      <Chip.Label className={`font-body-semibold text-xs ${t.fg}`}>
        {labelKey ? <FallbackText k={labelKey} text={label} /> : label}
      </Chip.Label>
    </Chip>
  );
}
