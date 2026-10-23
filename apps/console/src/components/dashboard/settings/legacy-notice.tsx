import { useDismissals, useSettingsValues } from "@academorix/api/react";
import { CircleInfo, Xmark } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useCan } from "@refinedev/core";

import { useI18n } from "@/lib/i18n";

import { legacyNoticeId, legacySalesValues, type LegacyValue } from "./framework/legacy-values";
import { useSettingsScope } from "./scope";

const PAGES = ["invoicing", "payments", "memberships"] as const;

/*
 * One-time "review your old saved values" notice (ACA-463): the old Invoicing, Payments and
 * Memberships pages (and the academy setup steps) saved values to `scope_settings` that the
 * Sales & billing section no longer reads. It lists them for the scope in the settings sidebar
 * (its own value first, then the academy-wide one) until the person dismisses it; dismissal is
 * remembered per person on every device (`ui.dismissals`).
 */
export function LegacyValuesNotice() {
  const { t } = useI18n();
  const { scope } = useSettingsScope();
  const can = useCan({ resource: "scope-settings", action: "edit" });
  const dismissals = useDismissals();
  const enabled = Boolean(scope) && (can.data?.can ?? false);
  const at = `${scope?.id ?? ""}:`;
  const own = [
    useSettingsValues(`${at}invoicing`, enabled),
    useSettingsValues(`${at}payments`, enabled),
    useSettingsValues(`${at}memberships`, enabled),
  ];
  const academy = [
    useSettingsValues("tenant:invoicing", enabled),
    useSettingsValues("tenant:payments", enabled),
    useSettingsValues("tenant:memberships", enabled),
  ];

  if (!scope || !enabled || !dismissals.ready) return null;
  const values = legacySalesValues([
    ...PAGES.map((page, i) => ({ page, values: own[i]?.data })),
    ...PAGES.map((page, i) => ({ page, values: academy[i]?.data })),
  ]);
  const id = legacyNoticeId(scope.id, values);
  if (!values.length || dismissals.isDismissed(id)) return null;

  return (
    <section
      aria-labelledby="sales-legacy-title"
      className="rounded-2xl border border-warning/40 bg-warning-soft p-4 text-warning-soft-foreground"
      data-testid="sales-legacy-notice"
      role="status"
    >
      <div className="flex items-start gap-3">
        <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
        <div className="min-w-0 flex-1 space-y-2">
          <h2 className="type-small font-semibold" id="sales-legacy-title">
            {t("settings.salesBilling.legacy.title")}
          </h2>
          <p className="type-small">
            {t("settings.salesBilling.legacy.body", { name: scope.name })}
          </p>
          <ul className="type-small list-disc space-y-1 ps-5">
            {values.map((v) => (
              <li key={`${v.page}.${v.key}`}>
                {label(t, v)}: <span className="font-semibold">{shown(t, v)}</span>
              </li>
            ))}
          </ul>
        </div>
        <Button
          isIconOnly
          aria-label={t("settings.salesBilling.legacy.dismiss")}
          className="size-11 shrink-0 sm:size-8"
          size="sm"
          variant="ghost"
          onPress={() => void dismissals.dismiss(id)}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
      </div>
    </section>
  );
}

type T = ReturnType<typeof useI18n>["t"];

const label = (t: T, v: LegacyValue) =>
  t.dynamic(
    v.key === "methods"
      ? "console.settings.specs.payments.methodsTitle"
      : `console.settings.specs.${v.page}.${v.key}`,
    v.key,
  );

const METHOD: Record<string, string> = {
  card: "console.settings.specs.payments.cards",
  bank_transfer: "console.settings.specs.payments.bankTransfer",
  cash: "console.settings.specs.payments.cash",
};
const PRORATION: Record<string, string> = {
  daily: "console.settings.specs.memberships.prorateDaily",
  none: "console.settings.specs.memberships.prorateNone",
  next: "console.settings.specs.memberships.prorateNext",
};

function shown(t: T, v: LegacyValue): string {
  if (typeof v.value === "boolean")
    return t(v.value ? "settings.salesBilling.legacy.on" : "settings.salesBilling.legacy.off");
  if (Array.isArray(v.value))
    return v.value
      .map((m: string) =>
        m === "apple_pay" ? "Apple Pay" : METHOD[m] ? t.dynamic(METHOD[m], m) : m,
      )
      .join(", ");
  if (v.key === "proration" && typeof v.value === "string" && PRORATION[v.value])
    return t.dynamic(PRORATION[v.value], v.value);
  return String(v.value);
}
