import type { SettingFormMeta } from "@academorix/api";
import { useI18n } from "@/components/i18n/i18n";

import { InlineHelp } from "#components/platform/inline-help";

import { changeKey, LEVEL_KEY, type SettingExplain } from "./explain";

/*
 * Launch feedback #40: every setting gets an ⓘ that says what it does, its default and its
 * limits, and number settings always name their unit ("720 hours = 30 days"). The words come
 * from the setting's own Form Metadata, so a new setting gets them without page code.
 *
 * "Explain this setting" (R1-26): the same ⓘ also says where the value in force comes from, at
 * which levels it can be set, and whether you can change it (from the server's `editable`, the
 * lock, the plan gate and operator-only), so nobody has to guess why a control is greyed out.
 */

type Format = (key: string, values?: Record<string, string | number>) => string;

/** "1–720 hours", "At least 1 hours", "Up to 720 hours"; null without limits. */
export function rangeText(meta: Pick<SettingFormMeta, "min" | "max" | "unit">, f: Format) {
  const unit = meta.unit ? ` ${f(meta.unit)}` : "";
  if (meta.min !== null && meta.max !== null)
    return f("settings.fw.info.between", { min: meta.min, max: meta.max }) + unit;
  if (meta.min !== null) return f("settings.fw.info.atLeast", { min: meta.min }) + unit;
  if (meta.max !== null) return f("settings.fw.info.upTo", { max: meta.max }) + unit;
  return null;
}

/** A long hour / minute count in the next unit up (720 hours → 30 days); null when not useful. */
export function biggerUnit(
  unit: string | null,
  value: unknown,
): { key: "settings.fw.info.inDays" | "settings.fw.info.inHours"; count: number } | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (unit === "setting.unit.hours" && value >= 48 && value % 24 === 0)
    return { key: "settings.fw.info.inDays", count: value / 24 };
  if (unit === "setting.unit.minutes" && value >= 120 && value % 60 === 0)
    return { key: "settings.fw.info.inHours", count: value / 60 };
  return null;
}

export function FieldInfo({
  meta,
  defaultText,
  explain,
}: {
  meta: SettingFormMeta;
  /** The default, worded like the value (`display`); absent for a secret. */
  defaultText?: string;
  /** Where the value comes from and who may change it (R1-26); absent where not known. */
  explain?: SettingExplain;
}) {
  const { t } = useI18n();
  const f: Format = (key, values) => t.dynamic(key, key, values);
  const label = f(meta.label);
  const range = rangeText(meta, f);
  return (
    <InlineHelp
      label={label}
      whatItIs={meta.description ? f(meta.description) : undefined}
      extra={
        defaultText || range || explain ? (
          <dl className="type-small space-y-1 text-muted">
            {defaultText ? (
              <div className="flex flex-wrap gap-1">
                <dt>{t("settings.fw.info.default")}</dt>
                <dd className="text-foreground">{defaultText}</dd>
              </div>
            ) : null}
            {range ? (
              <div className="flex flex-wrap gap-1">
                <dt>{t("settings.fw.info.allowed")}</dt>
                <dd className="text-foreground">{range}</dd>
              </div>
            ) : null}
            {explain ? (
              <>
                <div className="flex flex-wrap gap-1">
                  <dt>{t("settings.fw.info.inForce")}</dt>
                  <dd className="text-foreground">{explain.source}</dd>
                </div>
                <div className="flex flex-wrap gap-1">
                  <dt>{t("settings.fw.info.levels")}</dt>
                  <dd className="text-foreground">
                    {meta.scopes.map((l) => t(LEVEL_KEY[l])).join(", ")}
                  </dd>
                </div>
                <div className="flex flex-wrap gap-1">
                  <dt>{t("settings.fw.info.change")}</dt>
                  <dd className="text-foreground">
                    {t(changeKey(meta, explain), { source: explain.lockedBy ?? "" })}
                  </dd>
                </div>
              </>
            ) : null}
          </dl>
        ) : undefined
      }
    />
  );
}
