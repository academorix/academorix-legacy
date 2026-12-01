import { Text, View } from "react-native";
import { useCSSVariable, useUniwind } from "uniwind";

import { PROGRAMMES, programmeOf, type Programme } from "@/src/functions/programme.function";

import { Pictogram } from "./pictogram";
import { useI18n } from "@/src/components/i18n/i18n";

/** Label colours on a solid programme fill (tokens.css: ink or white per programme). */
const INK = "#080906";
const WHITE = "#FFFFFF";
const ON_SOLID: Record<Programme, string> = {
  team: INK,
  aquatic: INK,
  individual: INK,
  academic: WHITE,
  combat: WHITE,
  youth: INK,
  elite: WHITE,
  community: INK,
};

/**
 * A programme tag: the 16px programme pictogram + the programme name, so colour is never the
 * only cue. Soft fill with the same-hue label on light surfaces; solid fill on dark.
 */
export function ProgrammeTag({
  programme,
  sportKey,
  className = "",
}: {
  programme?: Programme;
  sportKey?: string;
  className?: string;
}) {
  const { t } = useI18n();
  const p: Programme = programme ?? programmeOf(sportKey ?? "");
  const meta = PROGRAMMES[p];
  const { theme } = useUniwind();
  const dark = theme === "dark";
  const softText = useCSSVariable(`--color-programme-${p}-soft-foreground`);
  const color = dark ? ON_SOLID[p] : typeof softText === "string" ? softText : INK;
  return (
    <View
      accessible
      accessibilityLabel={t("mobile.brand.programme", { name: t(meta.labelKey) })}
      className={`flex-row items-center gap-1 self-start rounded-sm px-1.5 py-0.5 ${dark ? meta.solid : meta.soft} ${className}`}
    >
      <Pictogram name={meta.icon} size={16} rawColor={color} />
      <Text className="font-body-semibold text-xs" style={{ color }}>
        {t(meta.labelKey)}
      </Text>
    </View>
  );
}
