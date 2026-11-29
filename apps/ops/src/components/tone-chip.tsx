import {
  CircleCheck,
  CircleExclamation,
  CircleInfo,
  CircleQuestion,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import type { ComponentType, SVGProps } from "react";

/*
 * The one status chip in the ops console (ui.md: status is never colour alone). A tone (soft
 * colour) plus an icon plus the word. Screens pass a tone and, when the default icon for that tone
 * says too little, a more specific icon; they never render a bare HeroUI `Chip` for a status. A
 * later library swap changes this file only.
 */

export type ChipTone = "success" | "warning" | "danger" | "accent" | "default";

export type ChipIcon = ComponentType<SVGProps<SVGSVGElement>>;

const TONE_ICON: Record<ChipTone, ChipIcon> = {
  success: CircleCheck,
  warning: TriangleExclamation,
  danger: CircleExclamation,
  accent: CircleInfo,
  default: CircleQuestion,
};

export function ToneChip({
  tone,
  icon,
  label,
  size = "sm",
  className,
}: {
  tone: ChipTone;
  /** Overrides the tone's default icon. Decorative: the label carries the meaning. */
  icon?: ChipIcon;
  label: string;
  size?: "sm" | "md";
  /** Extra classes on the chip (a status that must stay on one line passes `whitespace-nowrap`). */
  className?: string;
}) {
  const Icon = icon ?? TONE_ICON[tone];
  return (
    <Chip className={className} color={tone} size={size} variant="soft">
      <Icon aria-hidden className="size-3 shrink-0" />
      <Chip.Label>{label}</Chip.Label>
    </Chip>
  );
}
