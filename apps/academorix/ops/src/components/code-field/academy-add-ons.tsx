import type { OperatorAddOn, OperatorTenantDetail } from "@academorix/api";
import {
  useOperatorAddOnAction,
  useOperatorTenantAddOns,
  useSupportSession,
} from "@academorix/api/react";
import { Button, Description, FieldError, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";

import { OpsDialogFrame, OpsReasonField } from "@/components/ops-dialog/ops-dialog";
import { useReasonRule } from "@/components/reason-rule/reason-rule";
import { ToneChip } from "@/components/tone-chip/tone-chip";
import {
  addOnStatus,
  END_CHOICES,
  endAtOf,
  endDateBounds,
  endFormProblem,
  endNoticeKey,
  GRANT_SOURCES,
  grantFormProblem,
  grantNoticeKey,
  onPlanKey,
  sourceKey,
  statusChip,
  visibleAddOns,
  type AddOnNoticeKey,
  type EndChoice,
  type GrantSource,
} from "@/functions/add-ons";
import { canDo } from "@/functions/capabilities.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  ActionError,
  Choice,
  Empty,
  LoadError,
  Loading,
  Section,
  StatusNote,
} from "@/components/ui";

/*
 * The academy's add-ons on its Ops page (ACA-2501, the Ops half of the own domain's sell path,
 * after ACA-750): what runs, since when, who started it (the academy's purchase, an Ops grant, a
 * contract, a trial) and until when, and how its plan has it. An operator with the roster's
 * `billing` capability grants an add-on the server marks `grantable` (the own domain today) or
 * ends a grant it marks `endable`, each with a reason in a dialog; the server checks the roster,
 * a fresh second factor and the rule again, and its refusal is shown as it comes. No price is
 * computed or sent.
 */
export function AcademyAddOnsSection({ detail }: { detail: OperatorTenantDetail }) {
  const { t, format } = useI18n();
  const tenant = detail.tenant;
  const q = useOperatorTenantAddOns(tenant.id);
  // What this operator is offered (presentation; the server checks the roster on every write).
  const caps = useSupportSession().data?.capabilities;
  const canWrite = canDo(caps, "addOns");
  // When the dialog opened: the end date's bounds (tomorrow .. a year ahead) are read from it.
  const [open, setOpen] = useState<{
    kind: "grant" | "end";
    addOn: OperatorAddOn;
    openedAt: number;
  } | null>(null);
  const [notice, setNotice] = useState<{
    key: AddOnNoticeKey;
    name: string;
    date: string | null;
  } | null>(null);

  const body = () => {
    if (q.isPending) return <Loading rows={2} />;
    if (q.isError) return <LoadError size="sm" onRetry={() => void q.refetch()} />;
    const rows = visibleAddOns(q.data.addOns);
    if (rows.length === 0)
      return (
        <Empty icon="none" size="sm">
          {t("ops.addOns.none")}
        </Empty>
      );
    return (
      <ul className="divide-y divide-separator">
        {rows.map((r) => {
          const status = addOnStatus(r);
          const chip = statusChip(status);
          const source = sourceKey(r.source);
          const plan = onPlanKey(r.onPlan);
          const line =
            status.kind === "running"
              ? [
                  status.since ? t("ops.addOns.since", { date: format.date(status.since) }) : null,
                  source ? t(source) : null,
                  status.endsAt
                    ? t("ops.addOns.endsOn", { date: format.date(status.endsAt) })
                    : null,
                ]
              : status.kind === "ended"
                ? [t("ops.addOns.endedOn", { date: format.date(status.endedAt) })]
                : [];
          return (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 space-y-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium" dir="auto">
                    {r.name}
                  </span>
                  <ToneChip label={t(chip.key)} tone={chip.tone} />
                </p>
                {line.some((x) => x !== null) ? (
                  <p className="text-xs text-muted">{line.filter((x) => x !== null).join(" · ")}</p>
                ) : null}
                {plan ? <p className="text-xs text-muted">{t(plan)}</p> : null}
              </div>
              {canWrite && (r.grantable || r.endable) ? (
                <div className="flex items-center gap-2">
                  {r.grantable ? (
                    <Button
                      aria-label={t("ops.addOns.grantOf", { name: r.name })}
                      size="sm"
                      variant="secondary"
                      onPress={() => {
                        setNotice(null);
                        setOpen({ kind: "grant", addOn: r, openedAt: Date.now() });
                      }}
                    >
                      {t("ops.addOns.grant")}
                    </Button>
                  ) : null}
                  {r.endable ? (
                    <Button
                      aria-label={t("ops.addOns.endOf", { name: r.name })}
                      size="sm"
                      variant="danger-soft"
                      onPress={() => {
                        setNotice(null);
                        setOpen({ kind: "end", addOn: r, openedAt: Date.now() });
                      }}
                    >
                      {t("ops.addOns.end")}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <Section title={t("ops.addOns.title")}>
      <p className="text-sm text-muted">{t("ops.addOns.intro")}</p>
      {notice ? (
        <StatusNote
          status="success"
          title={t(notice.key, {
            name: notice.name,
            academy: tenant.name,
            date: notice.date ? format.date(notice.date) : "",
          })}
        />
      ) : null}
      {body()}
      <GrantDialog
        academy={tenant.name}
        addOn={open?.kind === "grant" ? open.addOn : null}
        tenantId={tenant.id}
        onClose={() => setOpen(null)}
        onDone={(key, name) => {
          setNotice({ key, name, date: null });
          setOpen(null);
        }}
      />
      <EndDialog
        academy={tenant.name}
        addOn={open?.kind === "end" ? open.addOn : null}
        openedAt={open?.openedAt ?? 0}
        tenantId={tenant.id}
        onClose={() => setOpen(null)}
        onDone={(key, name, date) => {
          setNotice({ key, name, date });
          setOpen(null);
        }}
      />
    </Section>
  );
}

function GrantDialog({
  addOn,
  academy,
  tenantId,
  onClose,
  onDone,
}: {
  addOn: OperatorAddOn | null;
  academy: string;
  tenantId: string;
  onClose: () => void;
  onDone: (notice: AddOnNoticeKey, name: string) => void;
}) {
  const { t } = useI18n();
  const act = useOperatorAddOnAction();
  const rule = useReasonRule();
  const [source, setSource] = useState<GrantSource>("operator");
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const problem = grantFormProblem(reason, rule);

  const close = () => {
    setSource("operator");
    setReason("");
    setTried(false);
    act.reset();
    onClose();
  };
  const confirm = () => {
    setTried(true);
    if (!addOn || problem) return;
    act.mutate(
      { kind: "grant", id: tenantId, addOn: addOn.id, reason: reason.trim(), source },
      {
        onSuccess: (r) => {
          if (r.kind !== "grant") return;
          const key = grantNoticeKey(r);
          setSource("operator");
          setReason("");
          setTried(false);
          act.reset();
          onDone(key, addOn.name);
        },
      },
    );
  };

  return (
    <OpsDialogFrame
      canConfirm={!!addOn}
      cancelLabel={t("ops.tenants.cancel")}
      confirmLabel={t("ops.addOns.grantDialog.confirm")}
      isOpen={!!addOn}
      isPending={act.isPending}
      maxWidth="sm:max-w-[520px]"
      title={addOn ? t("ops.addOns.grantDialog.title", { name: addOn.name, academy }) : ""}
      onClose={close}
      onConfirm={confirm}
    >
      <p className="text-sm text-muted">{t("ops.addOns.grantDialog.body")}</p>
      <Choice
        label={t("ops.addOns.grantDialog.source")}
        options={GRANT_SOURCES.map((id) => ({
          id,
          label: t(`ops.addOns.grantDialog.source.${id}`),
        }))}
        value={source}
        onChange={setSource}
      />
      <OpsReasonField
        fullWidth
        invalid={tried && problem === "reason"}
        value={reason}
        onChange={setReason}
      />
      <ActionError error={act.error} />
    </OpsDialogFrame>
  );
}

function EndDialog({
  addOn,
  academy,
  openedAt,
  tenantId,
  onClose,
  onDone,
}: {
  addOn: OperatorAddOn | null;
  academy: string;
  /** When the dialog opened (ms): the date bounds and the form check read it. */
  openedAt: number;
  tenantId: string;
  onClose: () => void;
  onDone: (notice: AddOnNoticeKey, name: string, date: string | null) => void;
}) {
  const { t } = useI18n();
  const act = useOperatorAddOnAction();
  const rule = useReasonRule();
  const [choice, setChoice] = useState<EndChoice>("now");
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const now = new Date(openedAt);
  const bounds = endDateBounds(now);
  const problem = endFormProblem({ choice, date, reason }, now, rule);

  const reset = () => {
    setChoice("now");
    setDate("");
    setReason("");
    setTried(false);
    act.reset();
  };
  const close = () => {
    reset();
    onClose();
  };
  const confirm = () => {
    setTried(true);
    const at = endAtOf(choice, date, new Date());
    if (!addOn || problem || at === undefined) return;
    act.mutate(
      { kind: "end", id: tenantId, addOn: addOn.id, reason: reason.trim(), at },
      {
        onSuccess: (r) => {
          if (r.kind !== "end") return;
          const key = endNoticeKey(r);
          reset();
          onDone(key, addOn.name, r.addOn.endsAt);
        },
      },
    );
  };

  return (
    <OpsDialogFrame
      canConfirm={!!addOn}
      cancelLabel={t("ops.tenants.cancel")}
      confirmLabel={t("ops.addOns.endDialog.confirm")}
      danger
      isOpen={!!addOn}
      isPending={act.isPending}
      maxWidth="sm:max-w-[520px]"
      title={addOn ? t("ops.addOns.endDialog.title", { name: addOn.name, academy }) : ""}
      onClose={close}
      onConfirm={confirm}
    >
      <p className="text-sm text-muted">{t("ops.addOns.endDialog.body")}</p>
      <Choice
        label={t("ops.addOns.endDialog.when")}
        options={END_CHOICES.map((id) => ({
          id,
          label: id === "now" ? t("ops.addOns.endDialog.now") : t("ops.addOns.endDialog.onDate"),
        }))}
        value={choice}
        onChange={setChoice}
      />
      {choice === "date" ? (
        <TextField
          className="w-full"
          isInvalid={tried && problem === "date"}
          isRequired
          name="endDate"
          type="date"
          value={date}
          onChange={setDate}
        >
          <Label>{t("ops.addOns.endDialog.date")}</Label>
          <Input dir="ltr" max={bounds.max} min={bounds.min} />
          <Description>{t("ops.addOns.endDialog.dateHint")}</Description>
          <FieldError>{t("ops.addOns.endDialog.dateInvalid")}</FieldError>
        </TextField>
      ) : null}
      <OpsReasonField
        fullWidth
        invalid={tried && problem === "reason"}
        value={reason}
        onChange={setReason}
      />
      <ActionError error={act.error} />
    </OpsDialogFrame>
  );
}
