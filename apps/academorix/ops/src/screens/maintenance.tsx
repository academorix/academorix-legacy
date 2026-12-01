import { Button, Description, FieldError, Input, Label, TextArea, TextField } from "@heroui/react";
import { useState } from "react";

import { OpsDialogFrame } from "@/components/ops-dialog/ops-dialog";
import { useI18n } from "@/components/i18n/i18n";
import { useMaintenance, useSetMaintenance } from "@/functions/maintenance-api";
import {
  defaultUntil,
  localInput,
  MAX_MANUAL_MS,
  maintenanceLine,
  nextSwitch,
  untilIso,
  type MaintenanceView,
} from "@/functions/maintenance-switch";
import { ActionError, LoadError, Loading, PageHeader, Section, StatusNote } from "@/components/ui";

const REASON_MIN = 10;
const REASON_MAX = 500;

/*
 * Ops > Maintenance (ACA-2928): the edge's maintenance switch. While it is on, the console, sign-in,
 * academy addresses, Ops (except this page and sign-in) and Oversight show the approved outage page;
 * the landing, help, status and the academy websites stay up. Manual: an end time at most 8 hours
 * away, a reason, a fresh second factor (asked by the transport). Automatic: the edge turns it on
 * after 3 failed API health checks in a row and off at the first healthy one; turning manual off
 * never stops it. Existing Ops parts only (Section, StatusNote, the reason field, OpsDialogFrame).
 */
export function MaintenanceScreen() {
  const q = useMaintenance();
  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  // Keyed by the switch: the form starts again after every change.
  return <MaintenanceForm key={`${q.data.mode}:${q.data.manual?.until ?? ""}`} view={q.data} />;
}

function MaintenanceForm({ view }: { view: MaintenanceView }) {
  const { t, format } = useI18n();
  const save = useSetMaintenance();
  // The time the form opened: its first end time and the picker's limits (render stays pure).
  const [openedAt] = useState(() => Date.now());
  const [until, setUntil] = useState(() => defaultUntil(openedAt));
  const [untilBad, setUntilBad] = useState(false);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [saved, setSaved] = useState(false);
  const line = maintenanceLine(view);
  const turningOff = view.mode === "manual";
  const reasonOk = reason.trim().length >= REASON_MIN && reason.trim().length <= REASON_MAX;

  const submit = () => {
    setConfirming(false);
    const next = nextSwitch(view, { until, reason }, Date.now());
    if (!next || !reasonOk) return;
    setSaved(false);
    save.mutate(next, { onSuccess: () => setSaved(true) });
  };

  return (
    <div className="space-y-6">
      <PageHeader description={t("ops.desc.maintenance")} title={t("ops.maint.title")} />
      <Section title={t("ops.maint.now")}>
        <p className="text-sm" role="status">
          {line === "notConfigured"
            ? t("ops.maint.notConfigured")
            : line === "onManual" && view.manual
              ? t("ops.maint.onManual", {
                  by: view.manual.by,
                  at: format.dateTime(view.manual.until),
                })
              : line === "onAuto" && view.auto
                ? t("ops.maint.onAuto", {
                    at: format.dateTime(view.auto.since ?? view.auto.checkedAt),
                    count: view.auto.streak,
                  })
                : t("ops.maint.off")}
        </p>
        {view.manual ? (
          <p className="text-sm text-muted" dir="auto">
            {view.manual.reason}
          </p>
        ) : null}
        {view.manual && !view.manual.audited ? (
          <StatusNote status="warning" title={t("ops.maint.notAudited")} />
        ) : null}
        {view.waiting > 0 ? (
          <p className="text-xs text-muted">{t("ops.maint.waiting", { count: view.waiting })}</p>
        ) : null}
        <p className="text-xs text-muted">{t("ops.maint.autoNote")}</p>
      </Section>
      {view.configured ? (
        <Section title={t("ops.maint.change")}>
          {turningOff ? null : (
            <TextField
              isInvalid={tried && untilBad}
              isRequired
              name="until"
              type="datetime-local"
              value={until}
              onChange={setUntil}
            >
              <Label>{t("ops.maint.until")}</Label>
              <Input
                dir="ltr"
                max={localInput(openedAt + MAX_MANUAL_MS)}
                min={localInput(openedAt)}
              />
              <Description>{t("ops.maint.untilHint")}</Description>
              <FieldError>{t("ops.maint.untilInvalid")}</FieldError>
            </TextField>
          )}
          <TextField
            isInvalid={tried && !reasonOk}
            isRequired
            name="reason"
            value={reason}
            onChange={setReason}
          >
            <Label>{t("ops.tenants.reason")}</Label>
            <TextArea maxLength={REASON_MAX} rows={2} />
            <Description>{t("ops.maint.reasonHint")}</Description>
            <FieldError>{t("ops.detail.reasonShort", { min: REASON_MIN })}</FieldError>
          </TextField>
          <ActionError error={save.error} />
          {saved ? (
            <p className="text-sm text-success" role="status">
              {t("ops.maint.saved")}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              isPending={save.isPending}
              variant={turningOff ? "primary" : "danger-soft"}
              onPress={() => {
                setTried(true);
                const bad = !turningOff && untilIso(until, Date.now()) === null;
                setUntilBad(bad);
                if (!reasonOk || bad) return;
                // Turning it on takes the console away from every academy: it asks first.
                if (turningOff) submit();
                else setConfirming(true);
              }}
            >
              {turningOff ? t("ops.maint.turnOff") : t("ops.maint.turnOn")}
            </Button>
          </div>
        </Section>
      ) : null}
      <OpsDialogFrame
        cancelLabel={t("ops.tenants.cancel")}
        canConfirm
        confirmLabel={t("ops.maint.turnOn")}
        danger
        isOpen={confirming}
        isPending={save.isPending}
        maxWidth="sm:max-w-[460px]"
        title={t("ops.maint.confirmTitle")}
        onClose={() => setConfirming(false)}
        onConfirm={submit}
      >
        <p className="text-sm text-muted">{t("ops.maint.confirmBody")}</p>
      </OpsDialogFrame>
    </div>
  );
}
