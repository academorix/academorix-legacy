import type { Band, InspectionStatus, LicenceStatus } from "@academorix/oversight-api";
import { Chip, useThemeColor } from "heroui-native";
import { Text, View } from "react-native";

import { MARK_ICON } from "@/src/components/icons/icons";
import { useI18n } from "@/src/components/i18n/i18n";
import {
  BAND_MARK,
  LICENCE_MARK,
  VISIT_MARK,
  type MarkIcon,
  type MarkShape,
  type Tone,
} from "@/src/functions/map-view.function";

/*
 * Status as a word, an icon and a colour together, never the colour alone (AGENTS.md rule 6). The
 * tones are the web app's (`apps/oversight/oversight/src/components/kit/kit.tsx`): the status colours stay the
 * Academorix ones in every authority's brand (apps/academorix/docs/src/internal/standards/ui.md 5h).
 */

const CHIP_COLOR: Record<Tone, "success" | "warning" | "danger" | "default" | "accent"> = {
  success: "success",
  warning: "warning",
  danger: "danger",
  default: "default",
  accent: "accent",
};

/** The theme colour of a tone's text and icon on a soft chip. */
export function useToneColor(tone: Tone): string {
  const [success, warning, danger, muted, accent] = useThemeColor([
    "success",
    "warning",
    "danger",
    "muted",
    "accent-soft-foreground",
  ]);
  return { success, warning, danger, default: muted, accent }[tone];
}

function ToneChip({ tone, icon, label }: { tone: Tone; icon: MarkIcon; label: string }) {
  const color = useToneColor(tone);
  const Icon = MARK_ICON[icon];
  return (
    <Chip color={CHIP_COLOR[tone]} size="sm" variant="soft">
      <Icon color={color} size={14} />
      <Chip.Label>{label}</Chip.Label>
    </Chip>
  );
}

/** A band in the authority's words, with the score when there is one. */
export function BandChip({ band, score }: { band: Band; score?: number | null }) {
  const { band: word, format } = useI18n();
  const mark = BAND_MARK[band];
  const label = score == null ? word(band) : `${word(band)} · ${format.number(score)}`;
  return <ToneChip icon={mark.icon} label={label} tone={mark.tone} />;
}

export function LicenceChip({ status }: { status: LicenceStatus }) {
  const { td } = useI18n();
  const mark = LICENCE_MARK[status];
  return (
    <ToneChip
      icon={mark.icon}
      label={td(`oversight.licence.status.${status}`, status)}
      tone={mark.tone}
    />
  );
}

export function VisitStatusChip({ status }: { status: InspectionStatus }) {
  const { td } = useI18n();
  const mark = VISIT_MARK[status];
  return (
    <ToneChip
      icon={mark.icon}
      label={td(`oversight.visit.status.${status}`, status)}
      tone={mark.tone}
    />
  );
}

const SHAPE_CLASS: Record<MarkShape, string> = {
  circle: "rounded-full",
  square: "rounded-md",
  diamond: "rounded-sm rotate-45",
  ring: "rounded-full border-2 border-dashed border-foreground bg-surface",
};

const FILL_CLASS: Record<Tone, string> = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  default: "bg-default",
  accent: "bg-accent",
};

/**
 * A mark's outline with its icon inside: the map pin and the legend swatch. The outline tells the
 * band apart without its colour (circle, square, diamond, dashed ring). Decorative: the row or pin
 * around it carries the words.
 */
export function MarkGlyph({
  tone,
  icon,
  shape,
  size = 28,
  label,
}: {
  tone: Tone;
  icon: MarkIcon;
  shape: MarkShape;
  size?: number;
  /** A number drawn instead of the icon (a stop of the day's route). */
  label?: string;
}) {
  const [onFill, foreground] = useThemeColor([
    `${tone}-foreground` as "success-foreground",
    "foreground",
  ]);
  const Icon = MARK_ICON[icon];
  const ring = shape === "ring";
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className={`items-center justify-center border border-background ${SHAPE_CLASS[shape]} ${ring ? "" : FILL_CLASS[tone]}`}
      style={{ width: size, height: size }}
    >
      <View className={shape === "diamond" ? "-rotate-45" : undefined}>
        {label ? (
          <Text className="font-body-bold text-xs" style={{ color: ring ? foreground : onFill }}>
            {label}
          </Text>
        ) : (
          <Icon color={ring ? foreground : onFill} size={Math.round(size * 0.55)} />
        )}
      </View>
    </View>
  );
}
