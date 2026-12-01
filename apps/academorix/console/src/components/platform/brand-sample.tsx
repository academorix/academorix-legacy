import { previewTheme, type ColorMode, type TenantThemeInput } from "@academorix/theming";
import { cssVariables } from "@academorix/theming/web";
import { Button, Card, Chip, Input, Label, TextField } from "@heroui/react";
import { useMemo, useState, type CSSProperties } from "react";

import { ViewSegment } from "@/components/dashboard/layout/view-segment";
import { useT } from "@/components/i18n/i18n";
import { useTheme } from "@/components/theme/theme";
import { THEME_DEFS } from "@/functions/theme-defs.function";

/*
 * A compact, real sample of an academy theme: header bar with the logo and name, a heading and a
 * line of body text in the chosen typeface, a primary and a secondary button, a chip, a text
 * field and a small card. Every colour, corner and font comes from the DRAFT theme through the
 * same `previewTheme` the console uses, scoped to this block with CSS variables, so it follows
 * what is typed live and its light / dark switch changes the sample only, never the page.
 */
export function BrandSample({
  input,
  academyName,
  logoUrl,
}: {
  input: TenantThemeInput;
  academyName: string;
  logoUrl?: string | null;
}) {
  const t = useT();
  const { resolvedTheme } = useTheme();
  const [mode, setMode] = useState<ColorMode>(resolvedTheme === "dark" ? "dark" : "light");
  const output = useMemo(
    () => previewTheme(input, { mode, preset: "academy", textSize: "md" }, THEME_DEFS),
    [input, mode],
  );
  const vars = useMemo(() => {
    const own = cssVariables(output, mode);
    // Utilities read `--color-*` in some HeroUI builds: set both so a scoped block always wins.
    const colours = Object.fromEntries(
      Object.entries(own)
        .filter(([k]) => !/radius|font/.test(k))
        .map(([k, v]) => [`--color-${k.slice(2)}`, v]),
    );
    return { ...own, ...colours } as CSSProperties;
  }, [output, mode]);

  return (
    <div className="space-y-2">
      <ViewSegment<ColorMode>
        ariaLabel={t("console.onb.branding.sample.mode")}
        options={[
          { id: "light", label: t("theming.mode.light") },
          { id: "dark", label: t("theming.mode.dark") },
        ]}
        size="sm"
        value={mode}
        onChange={setMode}
      />
      <div
        className={`${mode} overflow-hidden rounded-surface border border-separator bg-background text-foreground`}
        data-testid="brand-sample"
        style={{ ...vars, colorScheme: mode, fontFamily: output.fonts.sans }}
      >
        <div className="flex items-center gap-2 bg-accent px-3 py-2 text-accent-foreground">
          {logoUrl ? (
            <img
              alt=""
              className="size-5 rounded-control bg-surface object-contain"
              src={logoUrl}
            />
          ) : (
            <span aria-hidden className="size-5 rounded-control bg-accent-foreground/80" />
          )}
          <span className="type-label truncate">
            {academyName || t("console.onb.branding.yourAcademy")}
          </span>
        </div>
        <div className="space-y-3 p-3">
          <div className="space-y-1">
            <p className="type-h3" style={{ fontFamily: output.fonts.display }}>
              {t("console.onb.branding.sample.heading")}
            </p>
            <p className="type-small text-muted">{t("console.onb.branding.sample.body")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm">{t("console.onb.branding.button")}</Button>
            <Button size="sm" variant="secondary">
              {t("console.onb.branding.sample.secondary")}
            </Button>
            <Chip size="sm" variant="soft">
              {t("console.onb.branding.chip")}
            </Chip>
          </div>
          <TextField className="w-full" defaultValue="">
            <Label>{t("console.onb.branding.sample.field")}</Label>
            <Input placeholder={t("console.onb.branding.sample.fieldPlaceholder")} />
          </TextField>
          <Card className="p-3">
            <p className="type-label">{t("console.onb.branding.sample.cardTitle")}</p>
            <p className="type-caption text-muted">{t("console.onb.branding.sample.cardBody")}</p>
          </Card>
        </div>
      </div>
    </div>
  );
}
