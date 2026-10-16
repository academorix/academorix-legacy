import { notify } from "@/components/platform/notify";
import type { PrivateCoachView } from "@academorix/api";
import { useSavePrivateCoach } from "@academorix/api/react";
import { availabilityProblems, currencyExponent, formatMoney, type Id } from "@academorix/domain";
import { Plus, TrashBin } from "@gravity-ui/icons";
import { Button, Input, Label, TextField } from "@heroui/react";
import { useMemo, useState } from "react";

import { useI18n, useT } from "@/lib/i18n";

import { errorMessage } from "../crud";
import { OverlayForm, ResourceDrawer, useOverlayLayer } from "../drawer";
import { EnumCombobox } from "../pickers";

/*
 * A coach's weekly availability (branch-local windows, no overlaps on a day) and hourly rate:
 * the windows private sessions can be booked into. Who books (`facilities.book`) edits it; a
 * coach with no windows takes no private sessions. Saved through `savePrivateCoach`, audited
 * by the backend.
 */

interface Draft {
  key: number;
  weekday: string;
  from: string;
  to: string;
}

const weekdayLabels = (locale: string) => {
  const f = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" });
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2024, 0, 1 + i))));
};

/** "75" / "75.5" → minor units for the currency; null when it isn't a non-negative amount. */
function parseRate(text: string, currency: string): number | null {
  const exp = currencyExponent(currency);
  const m = new RegExp(`^\\d+(\\.\\d{0,${exp}})?$`).exec(text.trim());
  if (!m) return null;
  const [whole = "0", frac = ""] = text.trim().split(".");
  return Number(whole) * 10 ** exp + Number(frac.padEnd(exp, "0") || 0);
}

const rateText = (minor: number, currency: string) => {
  const exp = currencyExponent(currency);
  return exp === 0 ? String(minor) : (minor / 10 ** exp).toFixed(exp);
};

export function AvailabilityEditor({ coach }: { coach: PrivateCoachView }) {
  const t = useT();
  const { formatLocale } = useI18n();
  const layer = useOverlayLayer();
  const save = useSavePrivateCoach();
  const days = useMemo(() => weekdayLabels(formatLocale), [formatLocale]);
  const initial = useMemo<Draft[]>(
    () =>
      coach.availability.map((w, i) => ({
        key: i,
        weekday: String(w.weekday),
        from: w.from,
        to: w.to,
      })),
    [coach],
  );
  const [rows, setRows] = useState<Draft[]>(initial);
  const [next, setNext] = useState(initial.length);
  const currency = coach.hourlyRate.currency;
  const [rate, setRate] = useState(rateText(coach.hourlyRate.amountMinor, currency));

  const windows = rows.map((r) => ({ weekday: Number(r.weekday), from: r.from, to: r.to }));
  const problems = availabilityProblems(windows);
  const minor = parseRate(rate, currency);
  const rateBad = minor === null;
  const isDirty =
    rate !== rateText(coach.hourlyRate.amountMinor, currency) ||
    JSON.stringify(rows.map(({ key: _k, ...r }) => r)) !==
      JSON.stringify(initial.map(({ key: _k, ...r }) => r));

  const update = (key: number, patch: Partial<Draft>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const submit = async () => {
    if (rateBad || problems.length) return;
    try {
      await save.mutateAsync({
        staffId: coach.staffId as Id<"staff">,
        availability: windows,
        hourlyRate: { amountMinor: minor, currency },
      });
      notify.success(t("console.enrollment.privateSessions.availabilitySaved"), {
        description: coach.name,
      });
      layer.forceClose();
    } catch (e) {
      notify.danger(t("console.enrollment.privateSessions.availabilityFailed"), {
        description: errorMessage(e),
      });
    }
  };

  return (
    <ResourceDrawer
      primary={{
        label: t("console.enrollment.privateSessions.saveAvailability"),
        isDisabled: rateBad || problems.length > 0,
        isPending: save.isPending,
        onPress: () => void submit(),
      }}
      subtitle={t("console.enrollment.privateSessions.availabilityHint")}
      title={t("console.enrollment.privateSessions.editAvailability", { name: coach.name })}
    >
      <OverlayForm
        className="space-y-4"
        id="private-availability-form"
        isDirty={isDirty}
        onSubmit={() => void submit()}
      >
        <TextField isInvalid={rateBad} value={rate} onChange={setRate}>
          <Label>{t("console.enrollment.privateSessions.hourlyRate", { currency })}</Label>
          <Input inputMode="decimal" />
        </TextField>
        <p className="type-small text-muted">
          {t("console.enrollment.privateSessions.rateHint", {
            price: formatMoney({ amountMinor: minor ?? 0, currency }),
          })}
        </p>
        <fieldset className="space-y-3">
          <legend className="type-small font-medium">
            {t("console.enrollment.privateSessions.weeklyWindows")}
          </legend>
          {rows.length === 0 ? (
            <p className="type-small text-muted">
              {t("console.enrollment.privateSessions.noWindowsYet")}
            </p>
          ) : null}
          {rows.map((r) => (
            <div key={r.key} className="grid grid-cols-[1fr_auto] items-end gap-2">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <EnumCombobox
                  label={t("console.enrollment.privateSessions.day")}
                  options={days.map((d, i) => ({ id: String(i + 1), label: d }))}
                  value={r.weekday}
                  onChange={(v) => update(r.key, { weekday: v ?? r.weekday })}
                />
                <TextField value={r.from} onChange={(v) => update(r.key, { from: v })}>
                  <Label>{t("console.enrollment.privateSessions.from")}</Label>
                  <Input type="time" />
                </TextField>
                <TextField value={r.to} onChange={(v) => update(r.key, { to: v })}>
                  <Label>{t("console.enrollment.privateSessions.to")}</Label>
                  <Input type="time" />
                </TextField>
              </div>
              <Button
                isIconOnly
                aria-label={t("console.enrollment.privateSessions.removeWindow", {
                  day: days[Number(r.weekday) - 1] ?? "",
                  from: r.from,
                  to: r.to,
                })}
                size="sm"
                variant="ghost"
                onPress={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
              >
                <TrashBin aria-hidden className="size-4" />
              </Button>
            </div>
          ))}
          <Button
            size="sm"
            variant="secondary"
            onPress={() => {
              setRows((rs) => [...rs, { key: next, weekday: "1", from: "16:00", to: "19:00" }]);
              setNext(next + 1);
            }}
          >
            <Plus aria-hidden className="size-4" />
            {t("console.enrollment.privateSessions.addWindow")}
          </Button>
        </fieldset>
        {problems.length ? (
          <p className="type-small text-danger" role="alert">
            {problems[0]}
          </p>
        ) : null}
      </OverlayForm>
    </ResourceDrawer>
  );
}
