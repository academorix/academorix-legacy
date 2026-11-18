import { useT } from "@/lib/i18n";
import { useAdminRegions, useUpdateRegion } from "@academorix/api/react";
import { SIGNUP_COUNTRIES } from "@academorix/domain";
import { Button, Input, Label, TextField } from "@heroui/react";
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { notify } from "@/components/platform/notify";
import { errorMessage } from "../crud";
import { DrawerSection, ResourceDrawer, RouteDrawer, RouteOverlayForm } from "../drawer";
import { EnumCombobox } from "../pickers";
import { ErrorNote, RowsSkeleton } from "../ui";
import { formatBps } from "../format";

/*
 * /academy/regions/:regionId/edit — the region edit drawer: name, country, currency,
 * default tax rate (bps) and timezone. Saves through `useUpdateRegion`; shows inline
 * validation errors for `failed_precondition` (currency change refused once invoices exist).
 */

/** ISO-4217 currencies in the GCC (same as SIGNUP_COUNTRY_CURRENCY values). */
const CURRENCIES = ["AED", "SAR", "BHD", "KWD", "OMR", "QAR"] as const;

/** IANA time zones used in the GCC. */
const TIMEZONES = [
  "Asia/Dubai",
  "Asia/Riyadh",
  "Asia/Bahrain",
  "Asia/Kuwait",
  "Asia/Muscat",
  "Asia/Qatar",
] as const;

interface RegionEditValues {
  name: string;
  country: string;
  currency: string;
  /** The tax rate as typed, in percent ("7.5"); kept as text so a decimal point can be typed. */
  taxPercent: string;
  timezone: string;
}

const toBps = (percent: string) => Math.round(Number(percent) * 100);

export function RegionEditRoute() {
  const t = useT();
  const { regionId } = useParams();
  const navigate = useNavigate();
  const board = useAdminRegions();
  const update = useUpdateRegion();

  const row = board.data?.regions.find((r) => r.node.id === regionId);
  const manage = !!board.data?.canManage && row?.node.status !== "archived";

  const initial = useMemo<RegionEditValues>(
    () => ({
      name: row?.node.name ?? "",
      country: row?.country ?? "",
      currency: row?.currency ?? "",
      taxPercent: String((row?.taxBps ?? 0) / 100),
      timezone: row?.timezone ?? "",
    }),
    [row],
  );

  const [values, setValues] = useState<RegionEditValues>(initial);
  // Seed the form once the region loads (a deep link renders before the board query resolves).
  const [seededFor, setSeededFor] = useState(row?.node.id);
  if (row && row.node.id !== seededFor) {
    setSeededFor(row.node.id);
    setValues(initial);
  }
  const taxBps = toBps(values.taxPercent);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const isDirty =
    row &&
    (values.name !== initial.name ||
      values.country !== initial.country ||
      values.currency !== initial.currency ||
      taxBps !== toBps(initial.taxPercent) ||
      values.timezone !== initial.timezone);

  const countryOptions = useMemo(
    () =>
      SIGNUP_COUNTRIES.map((id) => ({
        id,
        label: t.dynamic(`console.signup.country.${id}`, id),
      })),
    [t],
  );

  const currencyOptions = useMemo(
    () =>
      CURRENCIES.map((id) => ({
        id,
        label: id,
      })),
    [],
  );

  const timezoneOptions = useMemo(
    () =>
      TIMEZONES.map((id) => ({
        id,
        label: id.replace("Asia/", "").replace("_", " "),
      })),
    [],
  );

  const save = async () => {
    if (!row || !manage) return;

    setFieldErrors({});
    const errors: Record<string, string> = {};

    if (!values.name.trim()) errors.name = t("console.regions.edit.nameRequired");
    else if (values.name.trim().length > 80) errors.name = t("console.regions.regions.max80");
    if (!values.country) errors.country = t("console.regions.edit.countryRequired");
    if (!values.currency) errors.currency = t("console.regions.edit.currencyRequired");
    if (values.taxPercent.trim() === "" || !Number.isFinite(taxBps) || taxBps < 0 || taxBps > 10000)
      errors.taxBps = t("console.regions.edit.taxInvalid");
    if (!values.timezone) errors.timezone = t("console.regions.edit.timezoneRequired");

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    try {
      await update.mutateAsync({
        regionId: row.node.id,
        name: values.name.trim() !== initial.name ? values.name.trim() : undefined,
        country: values.country !== initial.country ? values.country : undefined,
        currency: values.currency !== initial.currency ? values.currency : undefined,
        taxBps: taxBps !== toBps(initial.taxPercent) ? taxBps : undefined,
        timezone: values.timezone !== initial.timezone ? values.timezone : undefined,
      });
      notify.success(t("console.regions.edit.saved"));
      void navigate(`/academy/regions/${row.node.id}`, { state: { isSubmitSuccessful: true } });
    } catch (e) {
      const msg = errorMessage(e);
      // Show failed_precondition (currency change refused) inline under the field
      if ((e as { code?: string })?.code === "failed_precondition" && msg.includes("currency")) {
        setFieldErrors({ currency: msg });
      } else {
        notify.danger(t("console.regions.edit.couldntSave"), { description: msg });
      }
    }
  };

  const setField = <K extends keyof RegionEditValues>(k: K, v: RegionEditValues[K]) => {
    setValues((prev) => ({ ...prev, [k]: v }));
    const key = k === "taxPercent" ? "taxBps" : k;
    if (fieldErrors[key]) setFieldErrors((prev) => ({ ...prev, [key]: "" }));
  };

  return (
    <RouteDrawer
      kind="region"
      ariaLabel={row?.node.name ?? t("console.regions.regions.regionFallback")}
      size="lg"
    >
      {board.isError ? (
        <ResourceDrawer hideCancel title={t("console.care.safety.settings.region")}>
          <ErrorNote error={board.error} onRetry={() => void board.refetch()} />
        </ResourceDrawer>
      ) : !row ? (
        <ResourceDrawer
          hideCancel
          title={
            board.isPending
              ? t("console.common.loading.ellipsis")
              : t("console.regions.regions.notFound")
          }
        >
          {board.isPending ? (
            <RowsSkeleton label={t("console.common.loading.region")} rows={4} />
          ) : null}
        </ResourceDrawer>
      ) : !manage ? (
        <ResourceDrawer hideCancel title={row.node.name}>
          <p className="text-muted">{t("console.regions.edit.noPermission")}</p>
        </ResourceDrawer>
      ) : (
        <ResourceDrawer
          cancelLabel={t("console.goals.close")}
          meta={row.node.status === "archived" ? t("console.athletes.status.archived") : undefined}
          subtitle={t("console.regions.regions.inParent", { parent: row.parentName })}
          title={t("console.regions.edit.title")}
        >
          <RouteOverlayForm
            className="space-y-6"
            id="region-edit"
            isDirty={!!isDirty}
            onSubmit={() => void save()}
          >
            <DrawerSection title={t("console.onb.staff.name")}>
              <TextField
                isInvalid={!!fieldErrors.name}
                value={values.name}
                onChange={(v) => setField("name", v)}
              >
                <Label>{t("console.regions.regions.regionName")}</Label>
                <Input maxLength={80} />
                {fieldErrors.name ? (
                  <p className="type-caption text-danger">{fieldErrors.name}</p>
                ) : null}
              </TextField>
            </DrawerSection>

            <DrawerSection title={t("console.settings.organization.country")}>
              <EnumCombobox
                errorMessage={fieldErrors.country}
                label={t("console.settings.organization.country")}
                options={countryOptions}
                value={values.country}
                onChange={(id) => setField("country", id ?? "")}
              />
            </DrawerSection>

            <DrawerSection title={t("console.commerce.discounts.field.currency")}>
              <EnumCombobox
                errorMessage={fieldErrors.currency}
                label={t("console.commerce.discounts.field.currency")}
                options={currencyOptions}
                value={values.currency}
                onChange={(id) => setField("currency", id ?? "")}
              />
            </DrawerSection>

            <DrawerSection title={t("console.regions.edit.defaultTax")}>
              <div className="flex flex-wrap items-end gap-2">
                <TextField
                  className="min-w-0 flex-1"
                  isInvalid={!!fieldErrors.taxBps}
                  value={values.taxPercent}
                  onChange={(v) => setField("taxPercent", v)}
                >
                  <Label>{t("console.regions.edit.taxRate")}</Label>
                  <Input type="number" min={0} max={100} step={0.01} />
                  {fieldErrors.taxBps ? (
                    <p className="type-caption text-danger">{fieldErrors.taxBps}</p>
                  ) : null}
                </TextField>
                <div className="pb-1.5 type-small text-muted">
                  {Number.isFinite(taxBps) ? formatBps(taxBps) : null}
                </div>
              </div>
              <p className="type-small text-muted">{t("console.regions.edit.taxHint")}</p>
            </DrawerSection>

            <DrawerSection title={t("setting.locale.timezone")}>
              <EnumCombobox
                errorMessage={fieldErrors.timezone}
                label={t("setting.locale.timezone")}
                options={timezoneOptions}
                value={values.timezone}
                onChange={(id) => setField("timezone", id ?? "")}
              />
            </DrawerSection>

            <div className="flex justify-end gap-2">
              <Button
                variant="secondary"
                onPress={() => void navigate(`/academy/regions/${row.node.id}`)}
              >
                {t("console.goals.close")}
              </Button>
              <Button
                isDisabled={!isDirty}
                isPending={update.isPending}
                onPress={() => void save()}
              >
                {t("console.regions.edit.save")}
              </Button>
            </div>
          </RouteOverlayForm>
        </ResourceDrawer>
      )}
    </RouteDrawer>
  );
}
