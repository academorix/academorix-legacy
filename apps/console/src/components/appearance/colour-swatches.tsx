import { Radio, RadioGroup } from "@heroui/react";

import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { THEME_DEFS } from "@/lib/theme-defs";

import { PRESET_SWATCHES } from "./swatches";

/*
 * The member's colour preset, inline on Your settings › Appearance (spec 043 requirement 8; ACA-2469).
 * Colours only: the academy's logo, typeface, corners and the status colours stay. A HeroUI radio
 * group drawn like the page's choice cards: each card is one radio with its swatch, the radio dot and
 * the name, so the selection never rests on colour alone; arrows move, the group is one tab stop.
 * "Academy" shows the academy's own accent and follows its brand.
 */
export function ColourSwatches({
  ariaLabel,
  value,
  onChange,
}: {
  ariaLabel: string;
  value: string;
  onChange: (preset: string) => void;
}) {
  const { t } = useI18n();
  const { output } = useTheme();
  const options = [
    {
      id: "academy",
      label: t("theming.preset.academy"),
      hint: t("theming.preset.academyHint"),
      // The academy's own accent, which a person's colour preset never moves (ACA-2372, colour roles).
      fill: output.light["chart-accent"],
      image: undefined,
    },
    ...THEME_DEFS.presets.ids.map((id) => ({
      id,
      label: t.dynamic(`theming.preset.${id}`, id),
      hint: undefined,
      fill: undefined,
      image: PRESET_SWATCHES[id],
    })),
  ];
  return (
    <RadioGroup
      aria-label={ariaLabel}
      className="grid w-full grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6"
      orientation="horizontal"
      value={value}
      variant="secondary"
      onChange={(v) => {
        if (options.some((o) => o.id === v)) onChange(v);
      }}
    >
      {options.map((o) => (
        <Radio
          key={o.id}
          aria-label={o.hint ? `${o.label}, ${o.hint}` : o.label}
          className="mt-0! min-w-0"
          value={o.id}
        >
          <Radio.Content className="flex w-full cursor-pointer flex-col items-center gap-2 rounded-surface border border-separator p-2 transition-colors data-[hovered=true]:bg-surface-secondary data-[selected=true]:border-(--lit-edge) data-[selected=true]:bg-accent-soft">
            <span
              aria-hidden
              className="block size-10 overflow-hidden rounded-full border border-separator"
            >
              {o.image ? (
                <img
                  alt=""
                  className="size-full object-cover"
                  height={40}
                  src={o.image}
                  width={40}
                />
              ) : (
                <span className="block size-full" style={{ background: o.fill }} />
              )}
            </span>
            <span className="flex w-full min-w-0 items-center justify-center gap-1.5">
              <Radio.Control>
                <Radio.Indicator />
              </Radio.Control>
              <span className="truncate type-caption font-medium">{o.label}</span>
            </span>
          </Radio.Content>
        </Radio>
      ))}
    </RadioGroup>
  );
}
