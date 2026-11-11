import type { OperatorFlag } from "@academorix/api";
import { useOperatorFlags, useSetGlobalFlag } from "@academorix/api/react";
import { ACADEMY_PLAN_IDS, ACADEMY_PLANS } from "@academorix/domain";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import {
  AlertDialog,
  Button,
  Description,
  FieldError,
  Input,
  Label,
  TextArea,
  TextField,
} from "@heroui/react";
import { useState } from "react";

import { Picker } from "@/components/picker";
import { useI18n } from "@/lib/i18n";
import { hasOverride } from "@/lib/platform";
import { ActionError, LoadError, Loading, PageHeader, RefreshAction, Section } from "@/ui";

/*
 * Feature flags and plan limits (feedback #62). Flags: the catalogue with this environment's
 * default and the platform-wide override; setting one needs a reason (config keeps the history).
 * An academy's own overrides are on its page. Plan limits are the published plan catalogue.
 */
export function FlagsScreen() {
  const { t, format } = useI18n();
  const q = useOperatorFlags();
  const [target, setTarget] = useState<OperatorFlag | null>(null);
  const show = (v: boolean | number | string | null) =>
    v === null
      ? "—"
      : typeof v === "boolean"
        ? v
          ? t("ops.flags.on")
          : t("ops.flags.off")
        : String(v);
  const limit = (n: number | null) => (n === null ? t("ops.detail.unlimited") : format.number(n));

  const columns: DataGridColumn<OperatorFlag>[] = [
    {
      id: "key",
      header: t("ops.flags.col.flag"),
      isRowHeader: true,
      cell: (f) => (
        <div>
          <p className="font-medium">{f.label}</p>
          <code className="text-xs text-muted" dir="ltr">
            {f.key}
          </code>
        </div>
      ),
    },
    { id: "kind", header: t("ops.flags.col.kind"), cell: (f) => f.kind },
    { id: "default", header: t("ops.flags.col.default"), cell: (f) => show(f.default) },
    { id: "override", header: t("ops.flags.col.override"), cell: (f) => show(f.override) },
    {
      id: "plans",
      header: t("ops.flags.col.plans"),
      cell: (f) => (f.plans ? f.plans.join(", ") : t("ops.flags.allPlans")),
    },
    {
      id: "actions",
      header: t("ops.tenants.col.actions"),
      align: "end",
      cell: (f) => (
        <Button
          aria-label={t("ops.flags.setOf", { name: f.label })}
          size="sm"
          variant="secondary"
          onPress={() => setTarget(f)}
        >
          {t("ops.flags.set")}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        actions={<RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />}
        description={t("ops.desc.flags")}
        title={t("ops.flags.title")}
      />
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError onRetry={() => void q.refetch()} />
      ) : (
        <>
          <p className="text-xs text-muted">
            {t("ops.flags.note", { environment: q.data.environment })}
          </p>
          <DataGrid<OperatorFlag>
            aria-label={t("ops.flags.title")}
            columns={columns}
            contentClassName="min-w-[860px]"
            data={[...q.data.flags]}
            getRowId={(f) => f.key}
            scrollContainerClassName="overflow-auto"
            variant="secondary"
          />
        </>
      )}
      <Section title={t("ops.limits.title")}>
        <div className="overflow-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="text-start text-muted">
                <th className="py-1 text-start font-medium" scope="col">
                  {t("ops.tenants.col.plan")}
                </th>
                {(["athletes", "branches", "staffLogins"] as const).map((k) => (
                  <th key={k} className="py-1 text-end font-medium" scope="col">
                    {t(`ops.tenants.col.${k}`)}
                  </th>
                ))}
                <th className="py-1 text-end font-medium" scope="col">
                  {t("ops.limits.price")}
                </th>
              </tr>
            </thead>
            <tbody>
              {ACADEMY_PLAN_IDS.map((id) => {
                const p = ACADEMY_PLANS[id];
                return (
                  <tr key={id} className="border-t border-separator">
                    <th className="py-1 text-start font-medium" scope="row">
                      {p.name}
                    </th>
                    <td className="py-1 text-end tabular-nums">{limit(p.limits.athletes)}</td>
                    <td className="py-1 text-end tabular-nums">{limit(p.limits.branches)}</td>
                    <td className="py-1 text-end tabular-nums">{limit(p.limits.staffLogins)}</td>
                    <td className="py-1 text-end tabular-nums">
                      {format.money({ amountMinor: p.monthlyPriceMinor, currency: "AED" })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted">{t("ops.limits.note")}</p>
      </Section>
      <FlagDialog flag={target} onClose={() => setTarget(null)} />
    </div>
  );
}

type FlagPick = "on" | "off" | "default" | "value";

function FlagDialog({ flag, onClose }: { flag: OperatorFlag | null; onClose: () => void }) {
  const { t } = useI18n();
  const set = useSetGlobalFlag();
  const [pick, setPick] = useState<FlagPick | null>(null);
  const [text, setText] = useState("");
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const close = () => {
    setPick(null);
    setText("");
    setReason("");
    setTried(false);
    set.reset();
    onClose();
  };
  const boolean = flag?.type === "boolean";
  const value: boolean | number | string | null | undefined =
    pick === "default"
      ? null
      : pick === "on"
        ? true
        : pick === "off"
          ? false
          : pick === "value" && text.trim()
            ? flag?.type === "number"
              ? Number.isFinite(Number(text))
                ? Number(text)
                : undefined
              : text.trim()
            : undefined;
  const reasonOk = reason.trim().length >= 10;
  const confirm = () => {
    setTried(true);
    if (!flag || value === undefined || !reasonOk) return;
    set.mutate({ key: flag.key, value, reason: reason.trim() }, { onSuccess: close });
  };
  return (
    <AlertDialog.Backdrop isOpen={!!flag} onOpenChange={(o) => (o ? null : close())}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[480px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status="accent" />
            <AlertDialog.Heading>
              {t("ops.flags.dialogTitle", { name: flag?.label ?? "" })}
            </AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">
            <p className="text-sm text-muted">{t("ops.flags.dialogBody")}</p>
            <Picker
              isRequired
              label={t("ops.flags.col.override")}
              options={[
                ...(boolean
                  ? [
                      { id: "on", label: t("ops.flags.on") },
                      { id: "off", label: t("ops.flags.off") },
                    ]
                  : [{ id: "value", label: t("ops.flags.value") }]),
                // Back to the default only undoes an override; with none it would change nothing.
                ...(hasOverride(flag) ? [{ id: "default", label: t("ops.flags.useDefault") }] : []),
              ]}
              value={pick}
              onChange={(id) => {
                if (id === "on" || id === "off" || id === "default" || id === "value") setPick(id);
              }}
            />
            {pick === "value" ? (
              <TextField isRequired name="value" value={text} onChange={setText}>
                <Label>{t("ops.flags.value")}</Label>
                <Input dir="ltr" />
              </TextField>
            ) : null}
            <TextField
              isInvalid={tried && !reasonOk}
              isRequired
              name="reason"
              value={reason}
              onChange={setReason}
            >
              <Label>{t("ops.tenants.reason")}</Label>
              <TextArea maxLength={500} rows={3} />
              <Description>{t("ops.tenants.reasonHint")}</Description>
              <FieldError>{t("ops.detail.reasonShort")}</FieldError>
            </TextField>
            <ActionError error={set.error} />
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button slot="close" variant="tertiary">
              {t("ops.tenants.cancel")}
            </Button>
            <Button
              isDisabled={value === undefined}
              isPending={set.isPending}
              variant="primary"
              onPress={confirm}
            >
              {t("ops.flags.save")}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
