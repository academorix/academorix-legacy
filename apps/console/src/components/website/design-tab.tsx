import type { SiteDesign, SitePreset } from "@academorix/domain";

import { ChoiceCards, ModePreview } from "@/components/platform";
import { useT } from "@/lib/i18n";

/*
 * The Design tab (plan §3, §7.3): the site-only look, for every page. A style preset and light
 * or dark; type comes only from the vetted fonts and colours from the academy's brand (the Brand
 * tab), so neither is chosen here.
 */

const PRESETS = ["bold", "clean", "night"] as const satisfies readonly SitePreset[];
const MODES = ["system", "light", "dark"] as const satisfies readonly SiteDesign["mode"][];

export function DesignTab({
  design,
  onChange,
  readOnly,
}: {
  design: SiteDesign;
  onChange: (d: SiteDesign) => void;
  readOnly?: boolean;
}) {
  const t = useT();
  return (
    <div className="grid gap-5">
      <section aria-labelledby="design-preset" className="grid gap-2">
        <h3 className="type-small font-semibold" id="design-preset">
          {t("console.website.design.preset")}
        </h3>
        <ChoiceCards<SitePreset>
          ariaLabel={t("console.website.design.preset")}
          isDisabled={readOnly}
          options={PRESETS.map((id) => ({
            id,
            label: t.dynamic(`console.website.design.presetName.${id}`, id),
            description: t.dynamic(`console.website.design.presetHelp.${id}`, ""),
            preview: <PresetPreview preset={id} />,
          }))}
          value={design.preset}
          onChange={(preset) => onChange({ ...design, preset })}
        />
      </section>
      <section aria-labelledby="design-mode" className="grid gap-2">
        <h3 className="type-small font-semibold" id="design-mode">
          {t("console.website.design.mode")}
        </h3>
        <ChoiceCards<SiteDesign["mode"]>
          ariaLabel={t("console.website.design.mode")}
          isDisabled={readOnly}
          options={MODES.map((id) => ({
            id,
            label: t.dynamic(`console.website.design.modeName.${id}`, id),
            preview: <ModePreview mode={id} />,
          }))}
          value={design.mode}
          onChange={(mode) => onChange({ ...design, mode })}
        />
      </section>
      <p className="type-small text-muted">{t("console.website.design.fontsNote")}</p>
    </div>
  );
}

/**
 * A token-drawn thumbnail of a preset (decorative): Bold leads with a brand band and slanted
 * bars, Clean is a light page with a thin accent rule, Night is the dark page.
 */
function PresetPreview({ preset }: { preset: SitePreset }) {
  const night = preset === "night";
  const ground = night ? "fill-foreground" : "fill-surface";
  const ink = night ? "fill-surface opacity-60" : "fill-muted opacity-50";
  return (
    <svg
      aria-hidden
      className="block h-auto w-full rtl:-scale-x-100"
      focusable="false"
      viewBox="0 0 120 72"
    >
      <rect className={ground} height={72} width={120} />
      {preset === "bold" ? (
        <>
          <rect className="fill-accent" height={30} width={120} />
          {[0, 1, 2].map((i) => (
            <rect
              key={i}
              className="fill-accent-foreground opacity-40"
              height={3}
              transform="skewX(-10)"
              width={18 - i * 4}
              x={14}
              y={9 + i * 6}
            />
          ))}
          <rect className="fill-accent-foreground" height={5} rx={1} width={44} x={44} y={10} />
        </>
      ) : (
        <>
          <rect className="fill-accent" height={2} width={120} y={12} />
          <rect className={ink} height={6} rx={1} width={56} x={10} y={22} />
          <rect className="fill-accent" height={5} rx={1} width={22} x={10} y={32} />
        </>
      )}
      <rect className={ink} height={4} rx={1} width={44} x={10} y={46} />
      <rect className={ink} height={4} rx={1} width={36} x={62} y={46} />
      <rect className={ink} height={4} rx={1} width={30} x={10} y={56} />
    </svg>
  );
}
