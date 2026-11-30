import { useT } from "@/components/i18n/i18n";
import { ApiError, isApiError } from "@academorix/api";
import { useAdminRegions, useUpdateRegion } from "@academorix/api/react";
import { SIGNUP_COUNTRIES } from "@academorix/domain";
import {
  percentToBps,
  regionEditForm,
  type RegionEditValues,
  type RegionFormContext,
} from "@academorix/forms/schemas";
import { useMemo } from "react";
import { useNavigate, useParams } from "react-router";

import { SchemaForm } from "@/components/platform";
import { notify } from "@/components/platform/notify";
import { ResourceDrawer, RouteDrawer } from "../drawer";
import { ErrorNote, RowsSkeleton } from "../ui";

/*
 * /academy/regions/:regionId/edit — the region edit drawer: name, country, currency,
 * default tax rate and timezone, rendered by SchemaForm from `regionEditForm` (ACA-166).
 * Saves through `useUpdateRegion`, sending only what changed; the tax rate is typed in percent
 * and sent as basis points. A currency change refused once invoices exist (`failed_precondition`)
 * shows under the currency field.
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

/** The server's field names that differ from the form's. */
const FIELD_MAP: Record<string, string> = { taxBps: "taxPercent" };

export function RegionEditRoute() {
  const t = useT();
  const { regionId } = useParams();
  const navigate = useNavigate();
  const board = useAdminRegions();
  const update = useUpdateRegion();

  const row = board.data?.regions.find((r) => r.node.id === regionId);
  const manage = !!board.data?.canManage && row?.node.status !== "archived";

  const form = useMemo(
    () =>
      regionEditForm({
        name: t("console.regions.regions.regionName"),
        country: t("console.settings.organization.country"),
        currency: t("console.commerce.discounts.field.currency"),
        taxRate: t("console.regions.edit.taxRate"),
        taxHint: t("console.regions.edit.taxHint"),
        timezone: t("setting.locale.timezone"),
        nameRequired: t("console.regions.edit.nameRequired"),
        nameTooLong: t("console.regions.regions.max80"),
        countryRequired: t("console.regions.edit.countryRequired"),
        currencyRequired: t("console.regions.edit.currencyRequired"),
        taxInvalid: t("console.regions.edit.taxInvalid"),
        timezoneRequired: t("console.regions.edit.timezoneRequired"),
      }),
    [t],
  );

  const ctx = useMemo<RegionFormContext>(
    () => ({
      countries: SIGNUP_COUNTRIES.map((id) => ({
        id,
        label: t.dynamic(`console.signup.country.${id}`, id),
      })),
      currencies: CURRENCIES.map((id) => ({ id, label: id })),
      timezones: TIMEZONES.map((id) => ({
        id,
        label: id.replace("Asia/", "").replace("_", " "),
      })),
    }),
    [t],
  );

  const initial = useMemo<RegionEditValues>(
    () => ({
      name: row?.node.name ?? "",
      country: row?.country ?? "",
      currency: row?.currency ?? "",
      taxPercent: (row?.taxBps ?? 0) / 100,
      timezone: row?.timezone ?? "",
    }),
    [row],
  );

  const save = async (v: RegionEditValues) => {
    if (!row || !manage) return;
    const taxBps = percentToBps(v.taxPercent);
    const name = v.name.trim();
    try {
      await update.mutateAsync({
        regionId: row.node.id,
        name: name !== initial.name ? name : undefined,
        country: v.country !== initial.country ? v.country : undefined,
        currency: v.currency !== initial.currency ? v.currency : undefined,
        taxBps: taxBps !== percentToBps(initial.taxPercent) ? taxBps : undefined,
        timezone: v.timezone !== initial.timezone ? v.timezone : undefined,
      });
    } catch (e) {
      // A currency change refused once invoices exist lands under the currency field.
      if (isApiError(e, "failed_precondition") && e.message.includes("currency"))
        throw new ApiError("invalid_argument", e.message, [
          { field: "currency", message: e.message },
        ]);
      if (isApiError(e, "invalid_argument") && e.details.length)
        throw new ApiError(
          "invalid_argument",
          e.message,
          e.details.map((d) => ({ ...d, field: FIELD_MAP[d.field] ?? d.field })),
        );
      throw e;
    }
  };

  const close = () => void navigate(`/academy/regions/${regionId}`);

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
          hideCancel
          meta={row.node.status === "archived" ? t("console.athletes.status.archived") : undefined}
          subtitle={t("console.regions.regions.inParent", { parent: row.parentName })}
          title={t("console.regions.edit.title")}
        >
          {/* Keyed by region: a deep link renders before the board loads, so the form seeds once it does. */}
          <SchemaForm
            key={row.node.id}
            ctx={ctx}
            defaultValues={initial}
            form={form}
            id="region-edit"
            submitLabel={t("console.regions.edit.save")}
            title={t("console.regions.edit.title")}
            onCancel={close}
            onDone={() => {
              notify.success(t("console.regions.edit.saved"));
              void navigate(`/academy/regions/${row.node.id}`, {
                state: { isSubmitSuccessful: true },
              });
            }}
            onSubmit={save}
          />
        </ResourceDrawer>
      )}
    </RouteDrawer>
  );
}
