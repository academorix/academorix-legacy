import { isApiError } from "@academorix/api";
import { useFxRates, useSetFxRate } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { formatDate, formatDateTime } from "@/components/dashboard/format";
import { notify, SummaryTable } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { SettingsCard } from "../settings/kit";
import { Bound, useCommerceToasts } from "./kit";

/*
 * Exchange rates (row 2.48, decision D-2): ECB daily reference rates convert most currencies;
 * a currency the ECB doesn't publish (KWD, …) uses the rate finance staff enter here, in effect
 * from a day. Entries are append-only (a correction is a newer entry) and audited server-side.
 * finance.manage only — the card hides itself when the server says no.
 */

const today = () => new Date().toISOString().slice(0, 10);

export function FxRatesCard() {
  const t = useT();
  const q = useFxRates();
  const set = useSetFxRate();
  const { toastError } = useCommerceToasts();
  const [from, setFrom] = useState("");
  const [rate, setRate] = useState("");
  const [rateDate, setRateDate] = useState(today());
  const [errors, setErrors] = useState<Record<string, string>>({});

  if (q.error && isApiError(q.error, "permission_denied")) return null;
  if (!q.data) return null;
  const v = q.data;

  const submit = async () => {
    const code = from.trim().toUpperCase();
    const n = Number(rate);
    const e: Record<string, string> = {};
    if (!/^[A-Z]{3}$/.test(code)) e.from = t("console.commerce.settings.fx.error.code");
    else if (code === v.reportingCurrency) e.from = t("console.commerce.settings.fx.error.same");
    if (!Number.isFinite(n) || n <= 0) e.rate = t("console.commerce.settings.fx.error.rate");
    if (!rateDate || rateDate > today()) e.rateDate = t("console.commerce.settings.fx.error.date");
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      const r = await set.mutateAsync({ from: code, rate: n, rateDate });
      notify.success(t("console.commerce.settings.fx.toast.saved", { count: r.converted }));
      setFrom("");
      setRate("");
    } catch (err) {
      toastError(err);
    }
  };

  return (
    <SettingsCard
      helper={t("console.commerce.settings.fx.helper", { currency: v.reportingCurrency })}
      title={t("console.commerce.settings.fx.title")}
    >
      <div className="space-y-4">
        {v.unconverted.length ? (
          <p
            className="type-small rounded-md bg-warning-soft px-3 py-2 text-warning-soft-foreground"
            role="note"
          >
            {t("console.commerce.settings.fx.unconverted", {
              list: v.unconverted.map((u) => `${u.currency} (${u.count})`).join(", "),
            })}
          </p>
        ) : (
          <p className="type-small text-muted">{t("console.commerce.settings.fx.allConverted")}</p>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-32">
            <Bound
              error={errors.from}
              field={{
                name: "from",
                label: t("console.commerce.settings.fx.from"),
                kind: "text",
              }}
              value={from}
              onChange={(x) => setFrom(String(x ?? "").slice(0, 3))}
            />
          </div>
          <div className="w-48">
            <Bound
              error={errors.rate}
              field={{
                name: "rate",
                label: t("console.commerce.settings.fx.rate", { to: v.reportingCurrency }),
                kind: "text",
              }}
              value={rate}
              onChange={(x) => setRate(String(x ?? "").replace(/[^\d.]/g, ""))}
            />
          </div>
          <div className="w-48">
            <Bound
              error={errors.rateDate}
              field={{
                name: "rateDate",
                label: t("console.commerce.settings.fx.date"),
                kind: "date",
              }}
              value={rateDate}
              onChange={(x) => setRateDate(String(x ?? ""))}
            />
          </div>
          <Button isDisabled={set.isPending} onPress={() => void submit()}>
            {set.isPending
              ? t("console.commerce.settings.fx.saving")
              : t("console.commerce.settings.fx.save")}
          </Button>
        </div>
        {v.rates.length ? (
          <SummaryTable
            caption={t("console.commerce.settings.fx.caption")}
            columns={[
              {
                id: "pair",
                header: t("console.commerce.settings.fx.pair"),
                cell: (r) => `${r.from} → ${r.to}`,
              },
              {
                id: "rate",
                header: t("console.commerce.settings.fx.rateCol"),
                cell: (r) => <span className="type-data">{r.rate}</span>,
              },
              {
                id: "from",
                header: t("console.commerce.settings.fx.date"),
                cell: (r) => formatDate(r.rateDate),
              },
              {
                id: "set",
                header: t("console.commerce.settings.fx.setAt"),
                cell: (r) => formatDateTime(r.setAt),
              },
            ]}
            getRowId={(r) => `${r.from}-${r.rateDate}-${r.setAt}`}
            rows={v.rates}
          />
        ) : null}
      </div>
    </SettingsCard>
  );
}
