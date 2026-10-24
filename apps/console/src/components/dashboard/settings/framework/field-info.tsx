import type { SettingFormMeta } from "@academorix/api";
import { CircleInfo } from "@gravity-ui/icons";
import { Button, Popover } from "@heroui/react";

import { useI18n } from "@/lib/i18n";

/*
 * Launch feedback #40: every setting gets an ⓘ that says what it does, its default and its
 * limits, and number settings always name their unit ("720 hours = 30 days"). The words come
 * from the setting's own Form Metadata, so a new setting gets them without page code.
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
}: {
  meta: SettingFormMeta;
  /** The default, worded like the value (`display`); absent for a secret. */
  defaultText?: string;
}) {
  const { t } = useI18n();
  const f: Format = (key, values) => t.dynamic(key, key, values);
  const label = f(meta.label);
  const range = rangeText(meta, f);
  return (
    <Popover>
      <Button
        isIconOnly
        aria-label={t("settings.fw.info.about", { setting: label })}
        className="size-6 min-w-6 text-muted"
        size="sm"
        variant="ghost"
      >
        <CircleInfo aria-hidden className="size-3.5" />
      </Button>
      <Popover.Content className="max-w-xs" placement="top">
        <Popover.Dialog aria-label={label} className="space-y-2">
          <p className="font-medium">{label}</p>
          {meta.description ? <p className="type-small">{f(meta.description)}</p> : null}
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
          </dl>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
