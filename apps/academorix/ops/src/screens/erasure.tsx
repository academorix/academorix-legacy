import type { OperatorErasureStatus } from "@academorix/api";
import {
  useCancelOperatorErasure,
  useOperatorErasure,
  useOperatorErasureConfirmation,
  useOperatorTenant,
  useStartOperatorErasure,
  useSupportSession,
} from "@academorix/api/react";
import {
  Button,
  buttonVariants,
  Description,
  FieldError,
  Input,
  Label,
  Link,
  TextField,
} from "@heroui/react";
import { useState } from "react";
import { useParams } from "react-router";

import { OpsDialogFrame, OpsReasonField } from "@/components/ops-dialog/ops-dialog";
import { useReasonRule } from "@/components/reason-rule/reason-rule";
import { ToneChip, type ChipTone } from "@/components/tone-chip/tone-chip";
import { canDo } from "@/functions/capabilities.function";
import {
  cancelBlock,
  canStartErasure,
  confirmationReady,
  endedAtProblem,
  endedAtValue,
  erasureProgress,
  erasureStage,
  exitDeadline,
  nameMatches,
  type ErasureStage,
} from "@/functions/erasure.function";
import { reasonOk as reasonValid } from "@/functions/go-live.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  ActionError,
  Facts,
  LoadError,
  Loading,
  PageHeader,
  RefreshAction,
  Section,
  StatusNote,
} from "@/components/ui";

/*
 * One academy's erasure (ACA-2110, pilot agreement v1.3 clause 9.3; apps/academorix/help/src/internal/policies/tenant-erasure.md).
 * An operator starts it when the academy's agreement ends and it does not continue (a reason, the
 * academy's name typed exactly, optionally the day the agreement ended, which brings erasure
 * forward so it is complete within 90 days), watches it (state, dates, which services have erased
 * their part; polled while closing or erasing), takes an operator-started closure back before the
 * grace period ends, and once the academy is erased gets the written deletion confirmation an
 * academy may ask for. Both writes need a fresh second factor: the Ops transport shows "Confirm
 * it's you" and sends the same request again. Nothing from the academy's records is shown.
 */

const STAGE_TONE: Record<ErasureStage, ChipTone> = {
  none: "success",
  closing: "warning",
  erasing: "accent",
  erased: "default",
};

type Done = { kind: "started"; eraseAfter: string | null } | { kind: "cancelled" };

export function ErasureScreen() {
  const { t, format } = useI18n();
  const { id = "" } = useParams();
  const tenant = useOperatorTenant(id);
  const q = useOperatorErasure(id);
  // What this operator is offered (presentation; the server checks the roster on every write).
  const may = canDo(useSupportSession().data?.capabilities, "erasure");
  const confirmation = useOperatorErasureConfirmation();
  const [dialog, setDialog] = useState<"start" | "cancel" | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  if (tenant.isPending || q.isPending) return <Loading />;
  if (tenant.isError) return <LoadError onRetry={() => void tenant.refetch()} />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  const name = tenant.data.tenant.name;
  const s = q.data;
  const stage = erasureStage(s);
  const block = cancelBlock(s, q.dataUpdatedAt);
  const progress = erasureProgress(s);
  const when = (iso: string | null) => (iso ? format.dateTime(iso) : "—");

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <>
            <RefreshAction
              isPending={q.isFetching || tenant.isFetching}
              onRefresh={() => {
                void q.refetch();
                void tenant.refetch();
              }}
            />
            <Link
              className={buttonVariants({ variant: "secondary", size: "sm" })}
              href={`/tenants/${id}`}
            >
              {t("ops.erasure.back")}
            </Link>
          </>
        }
        badge={
          <ToneChip label={t(`ops.erasure.stage.${stage}`)} size="md" tone={STAGE_TONE[stage]} />
        }
        description={t("ops.erasure.note")}
        title={t("ops.erasure.title", { name })}
      />

      {done?.kind === "started" ? (
        <StatusNote
          status="success"
          title={t("ops.erasure.started", { name, date: when(done.eraseAfter) })}
        />
      ) : null}
      {done?.kind === "cancelled" ? (
        <StatusNote status="success" title={t("ops.erasure.cancelled", { name })} />
      ) : null}

      <Section title={t("ops.erasure.state")}>
        <Facts
          items={[
            {
              label: t("ops.erasure.state"),
              value: <ToneChip label={t(`ops.erasure.stage.${stage}`)} tone={STAGE_TONE[stage]} />,
            },
            { label: t("ops.erasure.source"), value: sourceWord(s, t) },
            { label: t("ops.erasure.closingAt"), value: when(s.closingAt) },
            { label: t("ops.erasure.eraseAfter"), value: when(s.eraseAfter) },
            { label: t("ops.erasure.erasedAt"), value: when(s.erasedAt) },
          ]}
        />
      </Section>

      {stage === "closing" || stage === "erasing" || stage === "erased" ? (
        <Section title={t("ops.erasure.progress")}>
          {progress.total === 0 ? (
            <p className="text-sm text-muted">{t("ops.erasure.progressEmpty")}</p>
          ) : (
            <>
              <p className="text-sm">
                {t("ops.erasure.progressCount", {
                  reported: progress.reported,
                  total: progress.total,
                })}
              </p>
              <ul className="divide-y divide-separator" aria-label={t("ops.erasure.progress")}>
                {[
                  ...s.reported.map((x) => [x, true] as const),
                  ...s.waiting.map((x) => [x, false] as const),
                ].map(([service, reported]) => (
                  <li
                    key={service}
                    className="flex items-center justify-between gap-3 py-2 text-sm"
                  >
                    <code dir="ltr">{service}</code>
                    <ToneChip
                      label={t(reported ? "ops.erasure.reported" : "ops.erasure.waiting")}
                      tone={reported ? "success" : "default"}
                    />
                  </li>
                ))}
              </ul>
            </>
          )}
        </Section>
      ) : null}

      <Section title={t("ops.erasure.actions")}>
        {!may && stage !== "erased" && stage !== "erasing" ? (
          <p className="text-sm text-muted">{t("ops.erasure.needsSupport")}</p>
        ) : null}
        {stage === "none" && may && canStartErasure(s) ? (
          <div className="space-y-2">
            <p className="text-sm text-muted">{t("ops.erasure.startHint")}</p>
            <Button size="sm" variant="danger" onPress={() => setDialog("start")}>
              {t("ops.erasure.start")}
            </Button>
          </div>
        ) : null}
        {stage === "closing" && may ? (
          block === null ? (
            <div className="space-y-2">
              <p className="text-sm text-muted">
                {t("ops.erasure.cancelHint", { date: when(s.eraseAfter) })}
              </p>
              <Button size="sm" variant="secondary" onPress={() => setDialog("cancel")}>
                {t("ops.erasure.cancel")}
              </Button>
            </div>
          ) : block === "owner_started" ? (
            <p className="text-sm text-muted">{t("ops.erasure.block.ownerStarted")}</p>
          ) : (
            <p className="text-sm text-muted">{t("ops.erasure.block.pastEraseAfter")}</p>
          )
        ) : null}
        {stage === "erasing" ? (
          <p className="text-sm text-muted">{t("ops.erasure.erasingNote")}</p>
        ) : null}
        {confirmationReady(s) ? (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">{t("ops.erasure.confirmation")}</h3>
            <p className="text-sm text-muted">{t("ops.erasure.confirmationHint")}</p>
            {!may ? (
              <p className="text-sm text-muted">{t("ops.erasure.needsSupport")}</p>
            ) : confirmation.data ? (
              <div className="space-y-1">
                <Link
                  className={buttonVariants({ variant: "primary", size: "sm" })}
                  href={confirmation.data.url}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {t("ops.erasure.confirmationOpen")}
                  <span className="sr-only">{t("ops.access.newTab")}</span>
                </Link>
                <p className="text-xs text-muted">
                  {t("ops.erasure.confirmationExpires", {
                    at: format.dateTime(confirmation.data.expiresAt),
                  })}
                </p>
              </div>
            ) : (
              <Button
                isPending={confirmation.isPending}
                size="sm"
                variant="secondary"
                onPress={() => confirmation.mutate(id)}
              >
                {t("ops.erasure.confirmationGet")}
              </Button>
            )}
            <ActionError error={confirmation.error} />
          </div>
        ) : null}
      </Section>

      <StartDialog
        academyId={id}
        isOpen={dialog === "start"}
        name={name}
        onClose={() => setDialog(null)}
        onDone={(eraseAfter) => setDone({ kind: "started", eraseAfter })}
      />
      <CancelDialog
        academyId={id}
        isOpen={dialog === "cancel"}
        name={name}
        onClose={() => setDialog(null)}
        onDone={() => setDone({ kind: "cancelled" })}
      />
    </div>
  );
}

function sourceWord(
  s: Pick<OperatorErasureStatus, "source">,
  t: ReturnType<typeof useI18n>["t"],
): string {
  if (s.source === "owner") return t("ops.erasure.source.owner");
  if (s.source === "operator") return t("ops.erasure.source.operator");
  return "—";
}

function StartDialog({
  academyId,
  name,
  isOpen,
  onClose,
  onDone,
}: {
  academyId: string;
  name: string;
  isOpen: boolean;
  onClose: () => void;
  onDone: (eraseAfter: string | null) => void;
}) {
  const { t, format } = useI18n();
  const start = useStartOperatorErasure();
  const rule = useReasonRule();
  const [reason, setReason] = useState("");
  const [endedAt, setEndedAt] = useState("");
  const [typed, setTyped] = useState("");
  const [tried, setTried] = useState(false);
  // The day the dialog opened: an end date after it is refused (the server checks again).
  const [now] = useState(() => Date.now());

  const close = () => {
    setReason("");
    setEndedAt("");
    setTyped("");
    setTried(false);
    start.reset();
    onClose();
  };
  const reasonOk = reasonValid(reason, rule);
  const endedProblem = endedAtProblem(endedAt, now);
  const deadline = endedProblem ? null : exitDeadline(endedAt);
  const nameOk = nameMatches(typed, name);

  const confirm = () => {
    setTried(true);
    if (!reasonOk || endedProblem || !nameOk) return;
    start.mutate(
      {
        id: academyId,
        reason: reason.trim(),
        academyName: typed.trim(),
        endedAt: endedAtValue(endedAt),
      },
      {
        onSuccess: (r) => {
          onDone(r.eraseAfter);
          close();
        },
      },
    );
  };

  return (
    <OpsDialogFrame
      canConfirm
      cancelLabel={t("ops.tenants.cancel")}
      confirmLabel={t("ops.erasure.dialog.start.confirm")}
      danger
      isOpen={isOpen}
      isPending={start.isPending}
      maxWidth="sm:max-w-[540px]"
      title={t("ops.erasure.dialog.start.title", { name })}
      onClose={close}
      onConfirm={confirm}
    >
      <p className="text-sm text-muted">{t("ops.erasure.dialog.start.body", { name })}</p>
      <OpsReasonField fullWidth invalid={tried && !reasonOk} value={reason} onChange={setReason} />
      <TextField
        className="w-full"
        isInvalid={tried && !!endedProblem}
        name="endedAt"
        type="date"
        value={endedAt}
        onChange={setEndedAt}
      >
        <Label>{t("ops.erasure.endedAt")}</Label>
        <Input dir="ltr" max={new Date(now).toISOString().slice(0, 10)} />
        <Description>
          {deadline
            ? t("ops.erasure.deadline", { date: format.date(deadline) })
            : t("ops.erasure.endedAtHint")}
        </Description>
        <FieldError>{t("ops.erasure.endedAtInvalid")}</FieldError>
      </TextField>
      <TextField
        className="w-full"
        isInvalid={tried && !nameOk}
        isRequired
        name="academyName"
        value={typed}
        onChange={setTyped}
      >
        <Label>{t("ops.erasure.typeName")}</Label>
        <Input autoComplete="off" spellCheck={false} />
        <Description>{t("ops.erasure.typeNameHint", { name })}</Description>
        <FieldError>{t("ops.erasure.typeNameInvalid")}</FieldError>
      </TextField>
      <ActionError error={start.error} />
    </OpsDialogFrame>
  );
}

function CancelDialog({
  academyId,
  name,
  isOpen,
  onClose,
  onDone,
}: {
  academyId: string;
  name: string;
  isOpen: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const cancel = useCancelOperatorErasure();
  const rule = useReasonRule();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);

  const close = () => {
    setReason("");
    setTried(false);
    cancel.reset();
    onClose();
  };
  const reasonOk = reasonValid(reason, rule);
  const confirm = () => {
    setTried(true);
    if (!reasonOk) return;
    cancel.mutate(
      { id: academyId, reason: reason.trim() },
      {
        onSuccess: () => {
          onDone();
          close();
        },
      },
    );
  };

  return (
    <OpsDialogFrame
      canConfirm
      cancelLabel={t("ops.tenants.cancel")}
      confirmLabel={t("ops.erasure.dialog.cancel.confirm")}
      isOpen={isOpen}
      isPending={cancel.isPending}
      title={t("ops.erasure.dialog.cancel.title", { name })}
      onClose={close}
      onConfirm={confirm}
    >
      <p className="text-sm text-muted">{t("ops.erasure.dialog.cancel.body")}</p>
      <OpsReasonField fullWidth invalid={tried && !reasonOk} value={reason} onChange={setReason} />
      <ActionError error={cancel.error} />
    </OpsDialogFrame>
  );
}
