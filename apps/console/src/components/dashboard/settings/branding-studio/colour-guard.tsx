import { Button, ColorSwatch } from "@heroui/react";
import { CircleCheck, TriangleExclamation } from "@gravity-ui/icons";

import { useI18n } from "@/components/i18n/i18n";

import { failing, guardColour, nearestPassing } from "./guard-model";

/*
 * The live guard rails beside a brand colour (R1-28): every failing check says which use, which
 * ground, the measured ratio and the ratio it needs; the nearest passing shade is offered as a
 * button the person presses. The colour is never changed here. Icon and words, never colour alone.
 */
export function ColourGuard({
  label,
  value,
  isDisabled,
  onUse,
}: {
  /** The colour's visible name ("Primary colour"), for the button's accessible name. */
  label: string;
  value: string | null;
  isDisabled: boolean;
  onUse: (hex: string) => void;
}) {
  const { t } = useI18n();
  const checks = guardColour(value);
  if (!checks.length) return null;
  const bad = failing(checks);
  const shade = nearestPassing(value);
  if (!bad.length)
    return (
      <p className="type-small flex items-start gap-1.5 text-muted" data-testid="colour-guard">
        <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
        <span>
          <span className="sr-only">{t("console.brand.r128.guard.status.ok")} </span>
          {t("console.brand.r128.guard.pass")}
        </span>
      </p>
    );
  return (
    <div className="space-y-2" data-testid="colour-guard">
      <ul className="space-y-1">
        {bad.map((c) => (
          <li key={`${c.use}-${c.mode}`} className="type-small flex items-start gap-1.5 text-muted">
            <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
            <span>
              <span className="sr-only">{t("console.brand.r128.guard.status.fail")} </span>
              {t("console.brand.r128.guard.fail", {
                use: t(`console.brand.r128.guard.use.${c.use}`),
                mode: t(`theming.mode.${c.mode}`),
                ratio: c.ratio,
                min: c.min,
              })}
              {c.suggestion ? null : ` ${t("console.brand.r128.guard.noShade")}`}
            </span>
          </li>
        ))}
      </ul>
      {shade ? (
        <div className="flex flex-wrap items-center gap-2">
          <ColorSwatch aria-label={shade} className="shrink-0" color={shade} size="sm" />
          <span className="type-small text-muted">
            {t("console.brand.r128.guard.suggest")}{" "}
            <span dir="ltr" className="font-mono">
              {shade}
            </span>
          </span>
          <Button
            aria-label={t("console.brand.r128.guard.useLabel", { colour: label, hex: shade })}
            isDisabled={isDisabled}
            size="sm"
            variant="secondary"
            onPress={() => onUse(shade)}
          >
            {t("console.brand.r128.guard.use")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
