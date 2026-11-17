import { TEXT_SIZES, toHex, toOklch } from "@academorix/theming";
import * as Haptics from "@/lib/haptics";
import { Segment } from "heroui-native-pro";
import { Check } from "lucide-react-native";
import { Image, Text, View, type ImageSourcePropType } from "react-native";

import { PressableScale } from "@/components/ui/press";
import { Eyebrow } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";
import { useAppTheme } from "@/lib/theme-runtime";
import { THEME_DEFS } from "@/lib/theme-store";

/*
 * Settings → Appearance (spec 043, requirement 8): mode, colour preset and text size. Colours
 * only — the academy's logo, typeface, corners and status colours stay. Applied at once (with
 * the root crossfade) and saved to the account and the device.
 * The personal onboarding journey renders this as its appearance step.
 */

/** One swatch image per Colour Preset, under its Product Name (9.3). */
const SWATCHES: Readonly<Record<string, ImageSourcePropType>> = {
  sky: require("@academorix/theming/swatches/sky.png"),
  mint: require("@academorix/theming/swatches/mint.png"),
  lavender: require("@academorix/theming/swatches/lavender.png"),
  coral: require("@academorix/theming/swatches/coral.png"),
  cobalt: require("@academorix/theming/swatches/cobalt.png"),
  indigo: require("@academorix/theming/swatches/indigo.png"),
  crimson: require("@academorix/theming/swatches/crimson.png"),
  tangerine: require("@academorix/theming/swatches/tangerine.png"),
  emerald: require("@academorix/theming/swatches/emerald.png"),
  ink: require("@academorix/theming/swatches/ink.png"),
};

function Choice<T extends string>({
  value,
  options,
  onChange,
  disabled,
}: {
  value: T;
  options: readonly { id: T; label: string }[];
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <Segment
      isDisabled={disabled}
      value={value}
      onValueChange={(v: string) => {
        void Haptics.selectionAsync();
        onChange(v as T);
      }}
    >
      <Segment.Group>
        <Segment.ScrollView>
          <Segment.Indicator />
          {options.map((o) => (
            <Segment.Item key={o.id} value={o.id}>
              <Segment.Label className="font-body-semibold">{o.label}</Segment.Label>
            </Segment.Item>
          ))}
        </Segment.ScrollView>
      </Segment.Group>
    </Segment>
  );
}

export function AppearanceEditor() {
  const { t } = useI18n();
  const { appearance, setAppearance, modeLocked, output } = useAppTheme();
  const academyFill = toHex(toOklch(output.light["academy-accent"]));
  const presets = [
    { id: "academy", label: t("theming.preset.academy"), hint: t("theming.preset.academyHint") },
    ...THEME_DEFS.presets.ids.map((id) => ({
      id,
      label: t.dynamic(`theming.preset.${id}`, id),
      hint: undefined,
    })),
  ];

  return (
    <View className="gap-6">
      <View className="gap-3">
        <Eyebrow className="px-1">{t("theming.mode.label")}</Eyebrow>
        <Choice
          disabled={modeLocked}
          options={(["system", "light", "dark"] as const).map((m) => ({
            id: m,
            label: t(`theming.mode.${m}`),
          }))}
          value={output.mode}
          onChange={(mode) => setAppearance({ mode })}
        />
        {modeLocked ? (
          <Text className="px-1 font-body text-sm text-muted">{t("theming.mode.locked")}</Text>
        ) : null}
      </View>

      <View className="gap-3">
        <Eyebrow className="px-1">{t("theming.preset.label")}</Eyebrow>
        <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-2">
          {presets.map((p) => {
            const selected = appearance.preset === p.id;
            return (
              <PressableScale
                key={p.id}
                testID={`settings.appearance.preset.${p.id}`}
                accessibilityLabel={p.hint ? `${p.label}, ${p.hint}` : p.label}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                className={`w-[30%] items-center gap-1.5 rounded-lg border p-2 ${
                  selected ? "border-accent bg-accent-soft" : "border-border"
                }`}
                onPress={() => {
                  void Haptics.selectionAsync();
                  setAppearance({ preset: p.id });
                }}
              >
                <View className="size-12 overflow-hidden rounded-full border border-separator">
                  {SWATCHES[p.id] ? (
                    <Image
                      accessibilityIgnoresInvertColors
                      className="size-12"
                      source={SWATCHES[p.id]!}
                    />
                  ) : (
                    <View className="size-12" style={{ backgroundColor: academyFill }} />
                  )}
                  {selected ? (
                    // Selection is the check + border, never colour alone.
                    <View className="absolute inset-0 items-center justify-center bg-black/30">
                      <Check color="#ffffff" size={20} />
                    </View>
                  ) : null}
                </View>
                <Text className="font-body-medium text-xs text-foreground">{p.label}</Text>
              </PressableScale>
            );
          })}
        </View>
      </View>

      <View className="gap-3">
        <Eyebrow className="px-1">{t("theming.textSize.label")}</Eyebrow>
        <Choice
          options={TEXT_SIZES.map((s) => ({ id: s, label: t(`theming.textSize.${s}`) }))}
          value={appearance.textSize}
          onChange={(textSize) => setAppearance({ textSize })}
        />
      </View>
    </View>
  );
}
