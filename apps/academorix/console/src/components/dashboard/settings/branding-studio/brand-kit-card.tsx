import { CircleCheck, CircleInfo } from "@gravity-ui/icons";
import type { ModePreference, RadiusStep, TenantThemeInput } from "@academorix/theming";

import { useI18n } from "@/components/i18n/i18n";

import { SettingsCard } from "../kit";
import { KIT_USES, coverageOf, kitProgress, kitRows, type KitRow } from "./brand-model";

/*
 * The brand kit (R1-48), read only: the logo variants, the colours, the typeface and the corner
 * and mode the academy's theme holds, one row each, with "Added" or "Not set" in words (never
 * colour alone). Below it, where the kit is used: the surfaces that read it and how many of the
 * parts each one needs the academy has set. Changing a part happens in the editor above.
 */

function Value({ row }: { row: KitRow }) {
  const { t } = useI18n();
  if (row.value === null || row.value === "")
    return (
      <span className="inline-flex items-center gap-1.5 type-small text-muted">
        <CircleInfo aria-hidden className="size-4" />
        {t("console.brand.r148.kit.notSet")}
      </span>
    );
  if (row.isImage)
    return (
      <span className="inline-flex items-center gap-1.5 type-small">
        <CircleCheck aria-hidden className="size-4 text-success" />
        {t("console.brand.r148.kit.added")}
      </span>
    );
  if (row.id === "primary" || row.id === "accent")
    return (
      <span className="inline-flex items-center gap-2 type-small" dir="ltr">
        <span
          aria-hidden
          className="size-4 shrink-0 rounded-control border border-border"
          style={{ background: row.value }}
        />
        {row.value}
      </span>
    );
  if (row.id === "radius")
    return (
      <span className="type-small">
        {t(`console.brand.r148.kit.radius.${row.value as RadiusStep}`)}
      </span>
    );
  if (row.id === "mode")
    return (
      <span className="type-small">
        {t(`console.brand.r148.kit.mode.${row.value as ModePreference}`)}
      </span>
    );
  return <span className="type-small">{row.value}</span>;
}

export function BrandKit({ theme }: { theme: TenantThemeInput }) {
  const { t } = useI18n();
  const rows = kitRows(theme);
  const { set, of } = kitProgress(rows);
  return (
    <SettingsCard
      helper={t("console.brand.r148.kit.helper", { set, of })}
      title={t("console.brand.r148.kit.title")}
    >
      <ul className="space-y-1 px-4 pb-4 sm:px-5" data-testid="brand-kit">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
            <span className="type-small font-medium">
              {t(`console.brand.r148.kit.part.${row.id}`)}
            </span>
            <Value row={row} />
          </li>
        ))}
      </ul>
    </SettingsCard>
  );
}

export function BrandKitInUse({ theme }: { theme: TenantThemeInput }) {
  const { t } = useI18n();
  const rows = kitRows(theme);
  return (
    <SettingsCard
      helper={t("console.brand.r148.use.helper")}
      title={t("console.brand.r148.use.title")}
    >
      <ul className="space-y-1 px-4 pb-4 sm:px-5" data-testid="brand-kit-in-use">
        {KIT_USES.map((use) => {
          const { set, of } = coverageOf(use.id, rows);
          return (
            <li key={use.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <span className="min-w-0">
                <span className="type-small block font-medium">
                  {t(`console.brand.r148.use.${use.id}`)}
                </span>
                <span className="type-caption block text-muted">
                  {use.reads.map((p) => t(`console.brand.r148.kit.part.${p}`)).join(", ")}
                </span>
              </span>
              <span className="type-small text-muted">
                {t("console.brand.r148.use.coverage", { set, of })}
              </span>
            </li>
          );
        })}
      </ul>
    </SettingsCard>
  );
}
