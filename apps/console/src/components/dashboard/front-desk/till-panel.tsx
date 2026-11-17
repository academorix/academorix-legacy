import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import { AttentionChip, LifecycleChip } from "@/components/platform";
import { Notice } from "@/components/platform/notice";
import { newIdempotencyKey, type TillSession, type TillState } from "@academorix/api";
import {
  useCloseTill,
  useOpenTill,
  useRecordTillMovement,
  useReviewTill,
  useTillDay,
  useTillState,
} from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { ArrowDownToLine, ArrowUpFromLine, LockOpen, Lock, Receipt } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import { Bound, errorText, fieldErrors } from "../commerce/kit";
import { ConfirmDialog } from "../crud/confirm-dialog";
import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { ErrorNote, Panel } from "../ui";
import { timeOf, useDeskCan } from "./kit";
import { needsReview, tillPhase } from "./till-model";
import { ReceiptSheet, ZReportPanel } from "./till-print";
import { useT } from "@/lib/i18n";

/*
 * Reception's till (X.71, plan §50 "cashier open/close, cash handling, receipts"): open with
 * a float, cash in / out, close with the counted drawer (any variance needs a reason; over
 * the threshold it waits for a second person's review), and the day's movements with their
 * receipt numbers. Payments land here from "Take payment" on an order while the till is open.
 */

type Action = "open" | "cash_in" | "cash_out" | "close";

export function TillPanel() {
  const t = useT();
  // The server lets desk payers run a till and finance review one; nobody else reads it.
  const reads = [useDeskCan("payments.record_desk").can, useDeskCan("finance.manage").can];
  const state = useTillState(reads.some(Boolean));
  const [action, setAction] = useState<Action | null>(null);
  const [zReport, setZReport] = useState(false);

  if (!reads.some(Boolean)) return null;
  if (state.isError)
    return (
      <Panel title={t("console.rest.till.title")}>
        <ErrorNote error={state.error} onRetry={() => void state.refetch()} />
      </Panel>
    );
  if (!state.data) return <KpiStripSkeleton count={4} label={t("console.rest.till.title")} />;

  const st = state.data;
  const phase = tillPhase(st);
  if (phase === "hidden") return null;
  const s = st.session;
  const mine = s?.mine ?? false;

  return (
    <>
      <Panel
        action={
          <div className="flex flex-wrap items-center gap-2">
            {phase === "open" ? (
              <LifecycleChip label={t("console.rest.till.status.open")} status="active" />
            ) : phase === "pending_review" ? (
              <AttentionChip label={t("console.rest.till.status.pendingReview")} status="review" />
            ) : (
              <LifecycleChip label={t("console.rest.till.status.closed")} status="inactive" />
            )}
            <Button
              className="min-h-11 sm:min-h-0"
              size="sm"
              variant="ghost"
              onPress={() => setZReport((v) => !v)}
            >
              {t("console.rest.till.zReport")}
            </Button>
            {phase === "closed" && st.can.run ? (
              <Button
                className="min-h-11 sm:min-h-0"
                size="sm"
                variant="primary"
                onPress={() => setAction("open")}
              >
                <LockOpen aria-hidden className="size-4" />
                {t("console.rest.till.open")}
              </Button>
            ) : null}
            {phase === "open" && mine ? (
              <>
                <Button
                  className="min-h-11 sm:min-h-0"
                  size="sm"
                  variant="secondary"
                  onPress={() => setAction("cash_in")}
                >
                  <ArrowDownToLine aria-hidden className="size-4" />
                  {t("console.rest.till.cashIn")}
                </Button>
                <Button
                  className="min-h-11 sm:min-h-0"
                  size="sm"
                  variant="secondary"
                  onPress={() => setAction("cash_out")}
                >
                  <ArrowUpFromLine aria-hidden className="size-4" />
                  {t("console.rest.till.cashOut")}
                </Button>
                <Button
                  className="min-h-11 sm:min-h-0"
                  size="sm"
                  variant="primary"
                  onPress={() => setAction("close")}
                >
                  <Lock aria-hidden className="size-4" />
                  {t("console.rest.till.close")}
                </Button>
              </>
            ) : null}
          </div>
        }
        description={
          s && phase !== "closed"
            ? t("console.rest.till.openedBy", { name: s.cashierName, time: timeOf(s.openedAt) })
            : t("console.rest.till.description")
        }
        title={t("console.rest.till.title")}
      >
        {s && phase !== "closed" ? (
          <TillBody s={s} />
        ) : (
          <EmptyState
            title={t("console.rest.till.closedTitle")}
            why={st.can.run ? t("console.rest.till.closedHint") : undefined}
          />
        )}
      </Panel>
      {zReport ? <ZReportPanel onClose={() => setZReport(false)} /> : null}
      {st.can.review && st.awaitingReview > 0 ? <ReviewQueue /> : null}
      <TillSheet action={action} state={st} onClose={() => setAction(null)} />
    </>
  );
}

function TillBody({ s }: { s: TillSession }) {
  const t = useT();
  const c = s.currency;
  const [receipt, setReceipt] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      {s.status === "pending_review" && s.variance ? (
        <Notice kind="warning" title={t("console.money.r169.pendingTitle")}>
          {t("console.money.r169.pendingBody", { variance: formatMoney(s.variance) })}
        </Notice>
      ) : null}
      <p className="type-small text-muted">
        {t("console.money.r169.openSince", { name: s.cashierName, time: timeOf(s.openedAt) })}
      </p>
      <KpiStrip label={t("console.money.r169.takings")}>
        <MetricKpi
          currency={c}
          kind="money"
          label={t("console.rest.till.float")}
          value={s.totals.float.amountMinor}
        />
        <MetricKpi
          currency={c}
          detail={t("console.rest.till.payments", { count: s.totals.payments })}
          kind="money"
          label={t("console.rest.till.cashTaken")}
          value={s.totals.cashTaken.amountMinor}
        />
        <MetricKpi
          currency={c}
          kind="money"
          label={t("console.rest.till.cardTaken")}
          value={s.totals.cardTaken.amountMinor}
        />
        <MetricKpi
          currency={c}
          kind="money"
          label={t("console.rest.till.expectedCash")}
          value={s.totals.expectedCash.amountMinor}
        />
      </KpiStrip>
      <p className="type-small text-muted">{t("console.money.r169.cardNotCounted")}</p>
      {s.variance ? (
        <p className="type-small text-muted">
          {t("console.rest.till.varianceLine", {
            counted: s.counted ? formatMoney(s.counted) : "—",
            variance: formatMoney(s.variance),
            reason: s.varianceReason ?? "—",
          })}
        </p>
      ) : null}
      {s.movements.length ? (
        <ul aria-label={t("console.rest.till.movements")} className="divide-y divide-separator">
          {s.movements.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="min-w-0 flex-1">
                <span className="font-medium">
                  {m.kind === "payment"
                    ? (m.payerName ?? m.orderNumber ?? t("console.rest.till.kind.payment"))
                    : t(`console.rest.till.kind.${m.kind}`)}
                </span>
                <span className="type-small block text-muted">
                  {[
                    timeOf(m.at),
                    m.method ? t(`console.rest.till.method.${m.method}`) : null,
                    m.receiptNumber,
                    m.orderNumber,
                    m.note,
                    m.byName,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <span className="tabular-nums">
                {m.kind === "cash_out" ? "−" : ""}
                {formatMoney(m.amount)}
              </span>
              {m.receiptNumber ? (
                <Button
                  isIconOnly
                  aria-label={t("console.rest.till.receiptTitle", { number: m.receiptNumber })}
                  size="sm"
                  variant="ghost"
                  onPress={() => setReceipt(m.id)}
                >
                  <Receipt aria-hidden className="size-4" />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="type-small text-muted">{t("console.rest.till.noMovements")}</p>
      )}
      <ReceiptSheet movementId={receipt} onClose={() => setReceipt(null)} />
    </div>
  );
}

// --- review queue (finance: four-eyes sign-off of a variance over the threshold) -----------------

function ReviewQueue() {
  const t = useT();
  const day = useTillDay();
  const [target, setTarget] = useState<TillSession | null>(null);
  const waiting = (day.data?.sessions ?? []).filter(
    (s) => s.status === "pending_review" && s.can.review,
  );
  if (!waiting.length) return null;
  return (
    <Panel
      description={t("console.rest.till.reviewDescription")}
      title={t("console.rest.till.reviewTitle", { count: waiting.length })}
    >
      <ul className="divide-y divide-separator">
        {waiting.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-2 py-2">
            <span className="min-w-0 flex-1">
              <span className="font-medium">{s.cashierName}</span>
              <span className="type-small block text-muted">
                {t("console.rest.till.varianceLine", {
                  counted: s.counted ? formatMoney(s.counted) : "—",
                  variance: s.variance ? formatMoney(s.variance) : "—",
                  reason: s.varianceReason ?? "—",
                })}
              </span>
            </span>
            <Button size="sm" variant="secondary" onPress={() => setTarget(s)}>
              {t("console.rest.till.review")}
            </Button>
          </li>
        ))}
      </ul>
      <OverlaySheet
        ariaLabel={t("console.rest.till.review")}
        isOpen={target !== null}
        size="sm"
        onOpenChange={(o) => !o && setTarget(null)}
      >
        {target ? <ReviewBody s={target} /> : null}
      </OverlaySheet>
    </Panel>
  );
}

function ReviewBody({ s }: { s: TillSession }) {
  const t = useT();
  const layer = useOverlayLayer();
  const review = useReviewTill();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();
  const [key] = useState(newIdempotencyKey);
  const submit = async () => {
    if (note.trim().length < 3) return setError(t("console.rest.till.error.note"));
    try {
      await review.mutateAsync({ idempotencyKey: key, sessionId: s.id, note: note.trim() });
      notify.success(t("console.rest.till.reviewedToast", { name: s.cashierName }));
      layer.forceClose();
    } catch (e) {
      setError(fieldErrors(e).note);
      notify.danger(t("console.rest.till.error.failed"), { description: errorText(e) });
    }
  };
  return (
    <ResourceDrawer
      primary={{
        label: t("console.rest.till.signOff"),
        isPending: review.isPending,
        onPress: () => void submit(),
      }}
      subtitle={s.cashierName}
      title={t("console.rest.till.review")}
    >
      <OverlayForm
        className="space-y-4"
        id="till-review"
        isDirty={note !== ""}
        onSubmit={() => undefined}
      >
        <Notice
          kind="warning"
          title={t("console.money.r169.diffTitle", {
            variance: s.variance ? formatMoney(s.variance) : "—",
          })}
        >
          {t("console.money.r169.signOffBody", { name: s.cashierName })}
        </Notice>
        <Bound
          error={error}
          field={{
            name: "note",
            label: t("console.rest.till.reviewNote"),
            kind: "textarea",
            required: true,
          }}
          value={note}
          onChange={(v) => setNote(String(v ?? ""))}
        />
      </OverlayForm>
    </ResourceDrawer>
  );
}

// --- open / cash in / cash out / close ---------------------------------------------------------

function TillSheet({
  action,
  state,
  onClose,
}: {
  action: Action | null;
  state: TillState;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={action ? t(`console.rest.till.sheet.${action}`) : t("console.rest.till.title")}
      isOpen={action !== null}
      size="sm"
      onOpenChange={(o) => !o && onClose()}
    >
      {action ? <TillForm action={action} state={state} /> : null}
    </OverlaySheet>
  );
}

function TillForm({ action, state }: { action: Action; state: TillState }) {
  const t = useT();
  const layer = useOverlayLayer();
  const open = useOpenTill();
  const move = useRecordTillMovement();
  const close = useCloseTill();
  const [amount, setAmount] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [key] = useState(newIdempotencyKey);
  const [confirming, setConfirming] = useState(false);
  const currency = state.session?.currency ?? state.reviewThreshold.currency;
  const expected = state.session?.totals.expectedCash.amountMinor ?? 0;
  const variance = action === "close" && amount !== null ? amount - expected : 0;
  const pending = open.isPending || move.isPending || close.isPending;

  const submit = async (confirmed = false) => {
    const e: Record<string, string> = {};
    if (amount === null || amount < 0 || (action !== "open" && action !== "close" && amount === 0))
      e.amount = t("console.rest.till.error.amount");
    if ((action === "cash_in" || action === "cash_out") && note.trim().length < 3)
      e.note = t("console.rest.till.error.note");
    if (action === "close" && variance !== 0 && note.trim().length < 3)
      e.note = t("console.rest.till.error.reason");
    setErrors(e);
    if (Object.keys(e).length || amount === null) return;
    // Closing a till moves money on the books: name the count and the difference first.
    if (action === "close" && !confirmed) return setConfirming(true);
    try {
      if (action === "open") await open.mutateAsync({ idempotencyKey: key, floatMinor: amount });
      else if (action === "close")
        await close.mutateAsync({
          idempotencyKey: key,
          countedMinor: amount,
          reason: note.trim() || null,
        });
      else
        await move.mutateAsync({
          idempotencyKey: key,
          kind: action,
          amountMinor: amount,
          note: note.trim(),
        });
      notify.success(t(`console.rest.till.toast.${action}`));
      layer.forceClose();
    } catch (err) {
      setErrors(fieldErrors(err));
      notify.danger(t("console.rest.till.error.failed"), { description: errorText(err) });
    }
  };

  const noteLabel =
    action === "close" ? t("console.rest.till.varianceReason") : t("console.rest.till.note");
  return (
    <ResourceDrawer
      primary={{
        label: t(`console.rest.till.sheet.${action}`),
        isPending: pending,
        onPress: () => void submit(),
      }}
      title={t(`console.rest.till.sheet.${action}`)}
    >
      <ConfirmDialog
        isOpen={confirming}
        spec={{
          title: t("console.money.r169.confirmTitle", {
            counted: formatMoney({ amountMinor: amount ?? 0, currency }),
          }),
          tone: "default",
          confirmLabel: t("console.money.r169.confirmAction"),
          body: (
            <span className="block space-y-2">
              <span className="block tabular-nums">
                {t("console.money.r169.confirmLine", {
                  counted: formatMoney({ amountMinor: amount ?? 0, currency }),
                  expected: formatMoney({ amountMinor: expected, currency }),
                })}
              </span>
              <span className="block">
                {variance === 0
                  ? t("console.money.r169.confirmMatch")
                  : t(
                      needsReview(variance, state.reviewThreshold.amountMinor)
                        ? "console.money.r169.confirmReview"
                        : "console.money.r169.confirmDiff",
                      {
                        variance: formatMoney({ amountMinor: variance, currency }),
                        reason: note.trim(),
                      },
                    )}
              </span>
            </span>
          ),
        }}
        onConfirm={() => submit(true)}
        onOpenChange={setConfirming}
      />
      <OverlayForm
        className="space-y-4"
        id="till-form"
        isDirty={amount !== null || note !== ""}
        onSubmit={() => undefined}
      >
        {action === "close" ? (
          <p className="type-small text-muted">
            {t("console.rest.till.expectedLine", {
              amount: formatMoney({ amountMinor: expected, currency }),
            })}
          </p>
        ) : null}
        <Bound
          error={errors.amount}
          field={{
            name: "amount",
            label:
              action === "open"
                ? t("console.rest.till.float")
                : action === "close"
                  ? t("console.rest.till.counted")
                  : t("console.rest.till.amount"),
            kind: "money",
            currency,
            required: true,
          }}
          value={amount}
          onChange={(v) => setAmount(typeof v === "number" ? v : null)}
        />
        {action === "close" && variance !== 0 ? (
          <Notice
            kind="warning"
            title={t("console.money.r169.diffTitle", {
              variance: formatMoney({ amountMinor: variance, currency }),
            })}
          >
            {t(
              needsReview(variance, state.reviewThreshold.amountMinor)
                ? "console.rest.till.varianceReview"
                : "console.rest.till.varianceSmall",
              { variance: formatMoney({ amountMinor: variance, currency }) },
            )}
          </Notice>
        ) : null}
        {action !== "open" ? (
          <Bound
            error={errors.note}
            field={{
              name: "note",
              label: noteLabel,
              kind: "textarea",
              required: action !== "close" || variance !== 0,
            }}
            value={note}
            onChange={(v) => setNote(String(v ?? ""))}
          />
        ) : null}
      </OverlayForm>
    </ResourceDrawer>
  );
}
