import type { OperatorStackingOffer, OperatorTenantDetail } from "@academorix/api";
import { useOperatorTenantAction, useSupportSession } from "@academorix/api/react";
import {
  ACADEMY_PLANS,
  ADD_ON_IDS,
  ADD_ONS,
  isAcademyPlanId,
  STACKING_EXCEPTION_MAX_DAYS,
} from "@academorix/domain";
import { Button, Description, FieldError, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";

import { OpsDialogFrame, OpsReasonField } from "@/components/ops-dialog/ops-dialog";
import { useReasonRule } from "@/components/reason-rule/reason-rule";
import { ToneChip } from "@/components/tone-chip/tone-chip";
import { canDo } from "@/functions/capabilities.function";
import { useI18n } from "@/components/i18n/i18n";
import { listJoin } from "@/functions/list-join.function";
import {
  daysLeft,
  exceptionFormProblem,
  exceptionNoticeKey,
  exceptionRequestDays,
  exceptionResultOf,
  hiddenKey,
  stackingState,
  verdictKey,
  type ExceptionMode,
  type ExceptionNoticeKey,
} from "@/functions/stacking";
import { ActionError, Facts, Section, StatusNote, SummaryTable } from "@/components/ui";

/*
 * Stacking governance for one academy (ACA-2492; the rule is ACA-769's): what the academy's paid
 * add-ons cost a month on its plan against how much more each higher plan that includes them costs,
 * in the academy's own quote and currency, exactly as the server answers it (Enterprise at its
 * "from" price). The first line is the comparison the academy itself sees on Settings › Plan and
 * at checkout (the server's `shown`: self-serve plans only), or why it sees none. Ops can excuse the academy from that comparison for 1 to 365 days with a reason
 * (roster `billing`, second factor, audited), or end the exception; while it runs the academy sees
 * no comparison and Ops still sees all of it. Display only: nothing is charged or refused.
 */
export function StackingSection({ detail }: { detail: OperatorTenantDetail }) {
  const { t, format, locale } = useI18n();
  const caps = useSupportSession().data?.capabilities;
  const [mode, setMode] = useState<ExceptionMode | null>(null);
  const [notice, setNotice] = useState<ExceptionNoticeKey | null>(null);
  const [now] = useState(() => new Date());
  const s = detail.stacking;
  const state = stackingState(s);
  const exception = s?.exception ?? null;
  const canEdit = canDo(caps, "stackingException") && s !== null;

  const planName = (p: string | null) => (p && isAcademyPlanId(p) ? ACADEMY_PLANS[p].name : "—");
  const addOnNames = (ids: readonly string[]) =>
    listJoin(
      ids.map((id) => {
        const known = ADD_ON_IDS.find((x) => x === id);
        return known ? ADD_ONS[known].name : id;
      }),
      locale,
    );
  const money = (amountMinor: number, currency: string) => (
    <span className="tabular-nums">{format.money({ amountMinor, currency })}</span>
  );
  const open = (m: ExceptionMode) => {
    setNotice(null);
    setMode(m);
  };

  return (
    <Section
      actions={
        canEdit ? (
          <div className="flex flex-wrap items-center gap-2">
            {exception ? (
              <Button size="sm" variant="secondary" onPress={() => open("clear")}>
                {t("ops.detail.stacking.action.clear")}
              </Button>
            ) : null}
            <Button size="sm" variant="secondary" onPress={() => open("set")}>
              {exception
                ? t("ops.detail.stacking.action.change")
                : t("ops.detail.stacking.action.set")}
            </Button>
          </div>
        ) : null
      }
      title={t("ops.detail.stacking.title")}
    >
      {notice ? (
        <StatusNote status="success" title={t(notice, { name: detail.tenant.name })} />
      ) : null}
      {exception ? (
        <StatusNote
          body={
            <span className="flex flex-col gap-1">
              <span dir="auto">{exception.reason}</span>
              <span className="text-xs text-muted">
                {exception.setByName
                  ? t("ops.detail.stacking.exception.setBy", {
                      name: exception.setByName,
                      at: format.date(exception.setAt),
                    })
                  : t("ops.detail.stacking.exception.setOn", { at: format.date(exception.setAt) })}
              </span>
            </span>
          }
          status="warning"
          title={t("ops.detail.stacking.exception.title", {
            date: format.date(exception.endsAt),
            count: daysLeft(exception.endsAt, now),
          })}
        />
      ) : null}
      {state.kind === "unavailable" ? (
        <p className="text-sm text-muted">{t("ops.detail.stacking.unavailable")}</p>
      ) : state.kind === "none" ? (
        <p className="text-sm text-muted">{t("ops.detail.stacking.none")}</p>
      ) : (
        <div className="space-y-3">
          <Facts
            items={[
              { label: t("ops.detail.stacking.plan"), value: planName(s?.plan ?? null) },
              {
                label: t("ops.detail.stacking.shown"),
                value:
                  state.kind === "compare" ? (
                    <span className="inline-flex flex-wrap items-center justify-end gap-2">
                      {planName(state.shown.plan)}
                      <ToneChip
                        label={t(verdictKey(state.shown))}
                        tone={state.shown.passesGap ? "success" : "default"}
                      />
                    </span>
                  ) : (
                    <span className="text-muted">{t(hiddenKey(state.why))}</span>
                  ),
              },
            ]}
          />
          {state.kind === "compare" ? (
            <p className="text-sm" dir="auto">
              {t("ops.detail.stacking.line", {
                count: state.shown.addOns.length,
                stacked: format.money({
                  amountMinor: state.shown.stackedMonthlyMinor,
                  currency: state.shown.currency,
                }),
                plan: planName(state.shown.plan),
                gap: format.money({
                  amountMinor: state.shown.gapMonthlyMinor,
                  currency: state.shown.currency,
                }),
              })}
            </p>
          ) : null}
          <SummaryTable<OperatorStackingOffer>
            caption={t("ops.detail.stacking.table")}
            columns={[
              {
                id: "plan",
                header: t("ops.detail.stacking.col.plan"),
                cell: (o) => planName(o.plan),
              },
              {
                id: "addOns",
                header: t("ops.detail.stacking.col.addOns"),
                cell: (o) => addOnNames(o.addOns),
              },
              {
                id: "stacked",
                header: t("ops.detail.stacking.col.stacked"),
                align: "end",
                cell: (o) => money(o.stackedMonthlyMinor, o.currency),
              },
              {
                id: "gap",
                header: t("ops.detail.stacking.col.gap"),
                align: "end",
                cell: (o) => money(o.gapMonthlyMinor, o.currency),
              },
              {
                id: "price",
                header: t("ops.detail.stacking.col.price"),
                align: "end",
                cell: (o) => money(o.planMonthlyMinor, o.currency),
              },
              {
                id: "verdict",
                header: t("ops.detail.stacking.col.verdict"),
                cell: (o) => (
                  <ToneChip label={t(verdictKey(o))} tone={o.passesGap ? "success" : "default"} />
                ),
              },
            ]}
            getRowId={(o) => o.plan}
            minWidth={760}
            rows={state.offers}
          />
          <p className="text-xs text-muted">
            {t("ops.detail.stacking.note", { currency: state.offers[0]?.currency ?? "" })}
          </p>
        </div>
      )}
      <ExceptionDialog
        detail={detail}
        mode={mode}
        onClose={() => setMode(null)}
        onDone={(k) => {
          setNotice(k);
          setMode(null);
        }}
      />
    </Section>
  );
}

function ExceptionDialog({
  detail,
  mode,
  onClose,
  onDone,
}: {
  detail: OperatorTenantDetail;
  mode: ExceptionMode | null;
  onClose: () => void;
  onDone: (notice: ExceptionNoticeKey) => void;
}) {
  const { t } = useI18n();
  const act = useOperatorTenantAction();
  const rule = useReasonRule();
  const [days, setDays] = useState("30");
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const form = { mode: mode ?? "set", days, reason };
  const problem = exceptionFormProblem(form, STACKING_EXCEPTION_MAX_DAYS, rule);

  const reset = () => {
    setDays("30");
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
    if (!mode || problem) return;
    act.mutate(
      {
        kind: "stackingException",
        id: detail.tenant.id,
        reason: reason.trim(),
        days: exceptionRequestDays(form, STACKING_EXCEPTION_MAX_DAYS),
      },
      {
        onSuccess: (r) => {
          const result = exceptionResultOf(r);
          reset();
          if (result) onDone(exceptionNoticeKey(result));
          else onClose();
        },
      },
    );
  };

  const name = detail.tenant.name;
  return (
    <OpsDialogFrame
      canConfirm={mode !== null}
      cancelLabel={t("ops.tenants.cancel")}
      confirmLabel={
        mode === "clear"
          ? t("ops.detail.stacking.dialog.clear.confirm")
          : t("ops.detail.stacking.dialog.set.confirm")
      }
      isOpen={mode !== null}
      isPending={act.isPending}
      maxWidth="sm:max-w-[500px]"
      title={
        mode === "clear"
          ? t("ops.detail.stacking.dialog.clear.title", { name })
          : t("ops.detail.stacking.dialog.set.title", { name })
      }
      onClose={close}
      onConfirm={confirm}
    >
      <p className="text-sm text-muted">
        {mode === "clear"
          ? t("ops.detail.stacking.dialog.clear.body")
          : t("ops.detail.stacking.dialog.set.body")}
      </p>
      {mode === "set" ? (
        <TextField
          isInvalid={tried && problem === "days"}
          isRequired
          name="days"
          type="number"
          value={days}
          onChange={setDays}
        >
          <Label>{t("ops.detail.stacking.dialog.days")}</Label>
          <Input inputMode="numeric" max={STACKING_EXCEPTION_MAX_DAYS} min={1} />
          <Description>
            {t("ops.detail.stacking.dialog.daysHint", { max: STACKING_EXCEPTION_MAX_DAYS })}
          </Description>
          <FieldError>
            {t("ops.detail.stacking.dialog.daysInvalid", { max: STACKING_EXCEPTION_MAX_DAYS })}
          </FieldError>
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
