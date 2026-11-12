import type { OperatorFlag } from "@academorix/api";
import { useOperatorFlags, useSetGlobalFlag } from "@academorix/api/react";
import {
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  AI_CAPABILITY_SWITCHES,
  capabilitySwitchedOff,
  formatCapabilitySwitches,
  parseCapabilitySwitches,
} from "@academorix/domain";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import {
  AlertDialog,
  Button,
  Description,
  FieldError,
  Input,
  Label,
  Chip,
  TextArea,
  TextField,
} from "@heroui/react";
import { useState } from "react";

import { useI18n } from "@/lib/i18n";
import { hasOverride } from "@/lib/platform";
import { AiMark } from "@/components/ai-mark";
import {
  ActionError,
  Choice,
  LoadError,
  Loading,
  PageHeader,
  ReasonDialog,
  RefreshAction,
  Section,
} from "@/ui";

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
      {q.data ? <CapabilitySwitches flags={q.data.flags} /> : null}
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
            <Choice
              label={t("ops.flags.col.override")}
              options={[
                ...(boolean
                  ? [
                      { id: "on" as const, label: t("ops.flags.on") },
                      { id: "off" as const, label: t("ops.flags.off") },
                    ]
                  : [{ id: "value" as const, label: t("ops.flags.value") }]),
                // Back to the default only undoes an override; with none it would change nothing.
                ...(hasOverride(flag)
                  ? [{ id: "default" as const, label: t("ops.flags.useDefault") }]
                  : []),
              ]}
              value={pick}
              onChange={setPick}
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

const SWITCH_KEY = "ai.capabilities.off";

/**
 * The operator's per-capability AI switches (`ai.capabilities.off`, plan ai-full-scope §11): one
 * row per capability with its state in words, and Switch off / Switch on behind a reason (config
 * keeps the history). A switched-off capability answers the AI-off message everywhere; nothing is
 * spent. An academy's own additions to the list are on its page.
 */
function CapabilitySwitches({ flags }: { flags: readonly OperatorFlag[] }) {
  const { t } = useI18n();
  const set = useSetGlobalFlag();
  const [target, setTarget] = useState<string | null>(null);
  const flag = flags.find((f) => f.key === SWITCH_KEY);
  if (!flag) return null;
  const current = parseCapabilitySwitches(
    String(typeof flag.override === "string" ? flag.override : flag.default),
  );
  const isOff = (c: string) => capabilitySwitchedOff(current, c);
  const extra = current.filter((c) => !AI_CAPABILITY_SWITCHES.some((k) => k === c));
  const turningOff = target !== null && !isOff(target);
  const next = (c: string) => (isOff(c) ? current.filter((x) => x !== c) : [...current, c]);
  const confirm = (reason: string) => {
    if (!target) return;
    const list = formatCapabilitySwitches(next(target));
    set.mutate(
      { key: SWITCH_KEY, value: list === "" ? null : list, reason },
      { onSuccess: () => setTarget(null) },
    );
  };
  return (
    <Section title={t("ops.ai.switches.title")} actions={<AiMark height={18} width={18} />}>
      <p className="text-sm text-muted">{t("ops.ai.switches.note")}</p>
      <ul className="divide-y divide-separator">
        {AI_CAPABILITY_SWITCHES.map((c) => (
          <li key={c} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="flex items-center gap-2">
              <code dir="ltr">{c}</code>
              <Chip color={isOff(c) ? "danger" : "success"} size="sm" variant="soft">
                <Chip.Label>
                  {isOff(c) ? t("ops.ai.switches.off") : t("ops.ai.switches.on")}
                </Chip.Label>
              </Chip>
            </div>
            <Button
              aria-label={
                isOff(c)
                  ? t("ops.ai.switches.turnOnOf", { name: c })
                  : t("ops.ai.switches.turnOffOf", { name: c })
              }
              size="sm"
              variant={isOff(c) ? "secondary" : "danger-soft"}
              onPress={() => setTarget(c)}
            >
              {isOff(c) ? t("ops.ai.switches.turnOn") : t("ops.ai.switches.turnOff")}
            </Button>
          </li>
        ))}
      </ul>
      {extra.length > 0 ? (
        <p className="text-xs text-muted">
          {t("ops.ai.switches.extra")} <code dir="ltr">{extra.join(", ")}</code>
        </p>
      ) : null}
      <ReasonDialog
        body={turningOff ? t("ops.ai.switches.offBody") : t("ops.ai.switches.onBody")}
        confirmLabel={turningOff ? t("ops.ai.switches.turnOff") : t("ops.ai.switches.turnOn")}
        danger={turningOff}
        error={set.error}
        isOpen={target !== null}
        isPending={set.isPending}
        title={t(turningOff ? "ops.ai.switches.offTitle" : "ops.ai.switches.onTitle", {
          name: target ?? "",
        })}
        onClose={() => {
          set.reset();
          setTarget(null);
        }}
        onConfirm={confirm}
      />
    </Section>
  );
}
