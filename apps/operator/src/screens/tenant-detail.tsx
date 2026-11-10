import type { OperatorOwner, OperatorPayout, OperatorTenantDetail } from "@academorix/api";
import {
  useOperatorTenant,
  useOperatorTenantAction,
  useOperatorTenantPayments,
  useSetAcademySuspended,
  type OperatorTenantAction,
} from "@academorix/api/react";
import {
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  currencyExponent,
  isAcademyPlanId,
} from "@academorix/domain";
import { ArrowLeft } from "@gravity-ui/icons";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import {
  AlertDialog,
  Button,
  Chip,
  Description,
  FieldError,
  Input,
  Label,
  TextArea,
  TextField,
} from "@heroui/react";
import { useState } from "react";
import { Link, useParams } from "react-router";

import { useI18n } from "@/lib/i18n";
import { ActionError, Choice, Empty, Facts, LoadError, Loading, PageHeader, Section } from "@/ui";

import { planStatusLabel } from "./tenants";

/*
 * One academy (feedback #62): overview, owners (name + masked address), plan & subscription,
 * usage against the plan, Academorix Pay (with the live Stripe balance and recent payouts, read
 * on demand and recorded in the trail), open support access, flag overrides and the operator
 * trail — and the account actions, each with a reason the server audits. No member or athlete
 * data: that needs a Support Grant, which this page can only REQUEST from the owners.
 */

type Kind = "trial" | "plan" | "credit" | "ownerEmail" | "accessRequest" | "suspend" | "reinstate";

const REASON_MIN = 10;

export function TenantDetailScreen() {
  const { t, format } = useI18n();
  const { id = "" } = useParams();
  const q = useOperatorTenant(id);
  const [open, setOpen] = useState<{ kind: Kind; owner?: OperatorOwner } | null>(null);

  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  const d = q.data;
  const a = d.tenant;
  const date = (iso: string | null | undefined) => (iso ? format.date(iso) : "—");
  const planName = (p: string | null) => (isAcademyPlanId(p) ? ACADEMY_PLANS[p].name : "—");
  const ratio = (used: number | null, limit: number | null) =>
    `${used === null ? "—" : format.number(used)} / ${
      limit === null ? t("ops.detail.unlimited") : format.number(limit)
    }`;

  return (
    <div className="space-y-6">
      <Link
        className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"
        to="/tenants"
      >
        <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
        {t("ops.detail.back")}
      </Link>
      <PageHeader title={a.name}>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onPress={() => setOpen({ kind: "trial" })}>
            {t("ops.detail.action.trial")}
          </Button>
          <Button size="sm" variant="secondary" onPress={() => setOpen({ kind: "plan" })}>
            {t("ops.detail.action.plan")}
          </Button>
          <Button size="sm" variant="secondary" onPress={() => setOpen({ kind: "credit" })}>
            {t("ops.detail.action.credit")}
          </Button>
          <Button size="sm" variant="secondary" onPress={() => setOpen({ kind: "accessRequest" })}>
            {t("ops.detail.action.accessRequest")}
          </Button>
          {a.status === "active" ? (
            <Button size="sm" variant="danger-soft" onPress={() => setOpen({ kind: "suspend" })}>
              {t("ops.tenants.suspend")}
            </Button>
          ) : a.status === "suspended" ? (
            <Button size="sm" variant="secondary" onPress={() => setOpen({ kind: "reinstate" })}>
              {t("ops.tenants.reinstate")}
            </Button>
          ) : null}
        </div>
      </PageHeader>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={t("ops.detail.overview")}>
          <Facts
            items={[
              { label: t("ops.tenants.col.slug"), value: <span dir="ltr">{a.slug}</span> },
              { label: t("ops.tenants.col.status"), value: statusLabel(t, a.status) },
              { label: t("ops.tenants.col.country"), value: a.country ?? "—" },
              { label: t("ops.tenants.col.created"), value: date(a.createdAt) },
            ]}
          />
        </Section>

        <Section title={t("ops.detail.plan")}>
          <Facts
            items={[
              { label: t("ops.tenants.col.plan"), value: planName(a.plan) },
              { label: t("ops.tenants.col.planStatus"), value: planStatusLabel(t, a.planStatus) },
              { label: t("ops.subs.col.trialEnds"), value: date(a.trialEndsAt) },
              {
                label: t("ops.subs.col.billing"),
                value: <code dir="ltr">{d.subscription?.billingStatus ?? "—"}</code>,
              },
              {
                label: t("ops.subs.col.interval"),
                value:
                  d.subscription?.interval === "month"
                    ? t("ops.subs.interval.month")
                    : d.subscription?.interval === "year"
                      ? t("ops.subs.interval.year")
                      : "—",
              },
              { label: t("ops.subs.col.renews"), value: date(d.subscription?.currentPeriodEnd) },
            ]}
          />
        </Section>

        <Section title={t("ops.detail.usage")}>
          <Facts
            items={(["athletes", "branches", "staffLogins"] as const).map((k) => ({
              label: t(`ops.tenants.col.${k}`),
              value: <span className="tabular-nums">{ratio(a.usage[k], a.limits[k])}</span>,
            }))}
          />
        </Section>

        <Section title={t("ops.detail.pay")}>
          {d.payments?.available ? (
            <Facts
              items={[
                {
                  label: t("ops.pay.col.connect"),
                  value: t(`ops.pay.state.${d.payments.connectState}`),
                },
                {
                  label: t("ops.pay.col.charges"),
                  value: d.payments.chargesEnabled ? t("ops.pay.yes") : t("ops.pay.no"),
                },
                {
                  label: t("ops.pay.col.payouts"),
                  value: d.payments.payoutsEnabled ? t("ops.pay.yes") : t("ops.pay.no"),
                },
                {
                  label: t("ops.pay.col.requirements"),
                  value: format.number(d.payments.currentlyDueCount),
                },
                {
                  label: t("ops.pay.col.disputes"),
                  value: format.number(d.payments.openDisputes),
                },
              ]}
            />
          ) : (
            <p className="text-sm text-muted">{t("ops.pay.unavailable")}</p>
          )}
        </Section>
      </div>

      <LiveMoney detail={d} />

      <Section title={t("ops.detail.owners")}>
        {d.owners.length === 0 ? (
          <Empty>{t("ops.detail.noOwners")}</Empty>
        ) : (
          <ul className="divide-y divide-separator">
            {d.owners.map((o) => (
              <li key={o.userId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <p className="text-sm font-medium">{o.name}</p>
                  <p className="text-xs text-muted" dir="ltr">
                    {o.emailMasked}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Chip color={o.emailVerified ? "success" : "warning"} size="sm" variant="soft">
                    <Chip.Label>
                      {o.emailVerified ? t("ops.detail.verified") : t("ops.detail.unverified")}
                    </Chip.Label>
                  </Chip>
                  {o.emailVerified ? null : (
                    <Button
                      aria-label={t("ops.detail.action.ownerEmailOf", { name: o.name })}
                      size="sm"
                      variant="secondary"
                      onPress={() => setOpen({ kind: "ownerEmail", owner: o })}
                    >
                      {t("ops.detail.action.ownerEmail")}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={t("ops.detail.grants")}>
          {d.grants.length === 0 ? (
            <p className="text-sm text-muted">{t("ops.detail.noGrants")}</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {d.grants.map((g) => (
                <li key={g.id}>
                  <p className="font-medium">
                    {t("ops.detail.grantBy", {
                      name: g.grantorName,
                      until: format.date(g.expiresAt),
                    })}
                  </p>
                  <p className="text-muted">{g.reason}</p>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title={t("ops.detail.flags")}>
          {d.flags.length === 0 ? (
            <p className="text-sm text-muted">{t("ops.detail.noFlags")}</p>
          ) : (
            <Facts
              items={d.flags.map((f) => ({
                label: f.key,
                value: <code dir="ltr">{String(f.value)}</code>,
              }))}
            />
          )}
          <p className="text-xs text-muted">{t("ops.detail.flagsHint")}</p>
        </Section>
      </div>

      <Trail detail={d} />

      <ActionDialog detail={d} open={open} onClose={() => setOpen(null)} />
    </div>
  );
}

export function statusLabel(t: ReturnType<typeof useI18n>["t"], status: string): string {
  if (status === "active") return t("ops.status.active");
  if (status === "setup") return t("ops.status.setup");
  if (status === "suspended") return t("ops.status.suspended");
  if (status === "closing") return t("ops.status.closing");
  return status;
}

const PAYOUT_COLOR = {
  paid: "success",
  pending: "warning",
  in_transit: "warning",
  canceled: "default",
  failed: "danger",
} as const;

type PayoutRow = OperatorPayout & { rowId: string };

/*
 * The academy's live Stripe balance and recent payouts (row 20.19). Read-only: amounts, statuses
 * and dates, never a bank detail. Nothing is fetched until the operator asks, because the server
 * records every read in the operator trail; "Refresh" is another recorded read.
 */
function LiveMoney({ detail }: { detail: OperatorTenantDetail }) {
  const { t, format } = useI18n();
  const [asked, setAsked] = useState(false);
  const notConnected =
    !!detail.payments?.available && detail.payments.connectState === "not_started";
  const q = useOperatorTenantPayments(detail.tenant.id, { enabled: asked && !notConnected });
  const m = q.data;

  const payoutStatus = (s: string) =>
    s === "paid"
      ? t("ops.pay.live.status.paid")
      : s === "pending"
        ? t("ops.pay.live.status.pending")
        : s === "in_transit"
          ? t("ops.pay.live.status.in_transit")
          : s === "canceled"
            ? t("ops.pay.live.status.canceled")
            : s === "failed"
              ? t("ops.pay.live.status.failed")
              : s;
  const money = (amountMinor: number, currency: string) => (
    <span className="tabular-nums">{format.money({ amountMinor, currency })}</span>
  );
  const columns: DataGridColumn<PayoutRow>[] = [
    {
      id: "created",
      header: t("ops.pay.live.col.created"),
      isRowHeader: true,
      cell: (p) => format.date(p.createdAt),
    },
    {
      id: "amount",
      header: t("ops.pay.live.col.amount"),
      cell: (p) => money(p.amountMinor, p.currency),
    },
    {
      id: "status",
      header: t("ops.pay.live.col.status"),
      cell: (p) => (
        <Chip
          color={PAYOUT_COLOR[p.status as keyof typeof PAYOUT_COLOR] ?? "default"}
          size="sm"
          variant="soft"
        >
          <Chip.Label>{payoutStatus(p.status)}</Chip.Label>
        </Chip>
      ),
    },
    {
      id: "arrival",
      header: t("ops.pay.live.col.arrival"),
      cell: (p) => format.date(p.arrivalDate),
    },
    {
      id: "ref",
      header: t("ops.pay.live.col.ref"),
      cell: (p) => <code dir="ltr">{p.ref}</code>,
    },
  ];
  const refresh = (label: string) => (
    <Button isPending={q.isFetching} size="sm" variant="secondary" onPress={() => void q.refetch()}>
      {label}
    </Button>
  );

  return (
    <Section
      actions={
        m ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted">
              {t("ops.pay.live.asOf", { at: format.dateTime(m.fetchedAt) })}
            </span>
            {refresh(t("ops.health.refresh"))}
          </div>
        ) : null
      }
      title={t("ops.pay.live.title")}
    >
      {notConnected ? (
        <p className="text-sm text-muted">{t("ops.pay.live.notConnected")}</p>
      ) : !asked ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted">{t("ops.pay.live.intro")}</p>
          <Button size="sm" variant="secondary" onPress={() => setAsked(true)}>
            {t("ops.pay.live.show")}
          </Button>
        </div>
      ) : !m && q.isError ? (
        <div className="flex flex-col items-start gap-3">
          <ActionError error={q.error} />
          {refresh(t("ops.state.retry"))}
        </div>
      ) : !m ? (
        <p aria-live="polite" className="text-sm text-muted" role="status">
          {t("ops.state.loading")}
        </p>
      ) : !m.live ? (
        <p className="text-sm text-warning" role="alert">
          {m.connectState === "not_started"
            ? t("ops.pay.live.notConnected")
            : t("ops.pay.live.unreachable")}
        </p>
      ) : (
        <div className="space-y-4">
          {q.isError ? <ActionError error={q.error} /> : null}
          {m.payoutsEnabled ? null : (
            <p className="text-sm text-warning">{t("ops.pay.live.payoutsOff")}</p>
          )}
          {m.balances.length === 0 ? (
            <p className="text-sm text-muted">{t("ops.pay.live.noBalance")}</p>
          ) : (
            <Facts
              items={m.balances.flatMap((b) => [
                {
                  label: t("ops.pay.live.available", { currency: b.currency }),
                  value: money(b.availableMinor, b.currency),
                },
                {
                  label: t("ops.pay.live.pending", { currency: b.currency }),
                  value: money(b.pendingMinor, b.currency),
                },
              ])}
            />
          )}
          <h3 className="text-sm font-medium">{t("ops.pay.live.payouts")}</h3>
          {m.payouts.length === 0 ? (
            <p className="text-sm text-muted">{t("ops.pay.live.noPayouts")}</p>
          ) : (
            <DataGrid<PayoutRow>
              aria-label={t("ops.pay.live.payouts")}
              columns={columns}
              contentClassName="min-w-[640px]"
              data={m.payouts.map((p, i) => ({ ...p, rowId: `${i}:${p.ref}` }))}
              getRowId={(p) => p.rowId}
              scrollContainerClassName="overflow-auto"
              variant="secondary"
            />
          )}
        </div>
      )}
    </Section>
  );
}

/** Notes and every operator action on this academy, newest first, with a note box. */
function Trail({ detail }: { detail: OperatorTenantDetail }) {
  const { t, format } = useI18n();
  const act = useOperatorTenantAction();
  const [note, setNote] = useState("");
  const add = () => {
    const body = note.trim();
    if (!body) return;
    act.mutate({ kind: "note", id: detail.tenant.id, body }, { onSuccess: () => setNote("") });
  };
  return (
    <Section title={t("ops.detail.trail")}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <TextField className="flex-1" name="note" value={note} onChange={setNote}>
          <Label>{t("ops.detail.note")}</Label>
          <TextArea maxLength={2000} rows={2} />
        </TextField>
        <Button isPending={act.isPending} variant="secondary" onPress={add}>
          {t("ops.detail.addNote")}
        </Button>
      </div>
      <ActionError error={act.error} />
      {detail.log.length === 0 ? (
        <p className="text-sm text-muted">{t("ops.detail.noTrail")}</p>
      ) : (
        <ol className="divide-y divide-separator">
          {detail.log.map((e) => (
            <li key={e.id} className="space-y-0.5 py-2 text-sm">
              <p className="flex flex-wrap items-center gap-2">
                <Chip size="sm" variant="soft" color={e.kind === "note" ? "default" : "accent"}>
                  <Chip.Label>
                    {e.kind === "note" ? t("ops.detail.kind.note") : (e.action ?? "")}
                  </Chip.Label>
                </Chip>
                <span className="text-muted">
                  {t("ops.detail.by", { name: e.operatorName, at: format.date(e.at) })}
                </span>
              </p>
              <p dir="auto">{e.body}</p>
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}

function ActionDialog({
  detail,
  open,
  onClose,
}: {
  detail: OperatorTenantDetail;
  open: { kind: Kind; owner?: OperatorOwner } | null;
  onClose: () => void;
}) {
  const { t, format } = useI18n();
  const act = useOperatorTenantAction();
  const suspend = useSetAcademySuspended();
  const [reason, setReason] = useState("");
  const [days, setDays] = useState("7");
  const [plan, setPlan] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [tried, setTried] = useState(false);
  const id = detail.tenant.id;
  const currency = detail.subscription?.currency ?? null;
  const kind = open?.kind ?? null;

  const close = () => {
    setReason("");
    setDays("7");
    setPlan(null);
    setAmount("");
    setTried(false);
    act.reset();
    suspend.reset();
    onClose();
  };

  const reasonOk = reason.trim().length >= REASON_MIN;
  const daysN = Number(days);
  const daysOk = Number.isInteger(daysN) && daysN >= 1 && daysN <= 90;
  const amountMinor =
    currency && Number(amount) > 0
      ? Math.round(Number(amount) * 10 ** currencyExponent(currency))
      : null;
  const extraOk =
    kind === "trial" ? daysOk : kind === "plan" ? !!plan : kind === "credit" ? !!amountMinor : true;

  const confirm = () => {
    setTried(true);
    if (!kind || !reasonOk || !extraOk) return;
    const r = reason.trim();
    if (kind === "suspend" || kind === "reinstate") {
      suspend.mutate({ id, suspend: kind === "suspend", reason: r }, { onSuccess: close });
      return;
    }
    const input: OperatorTenantAction | null =
      kind === "trial"
        ? { kind, id, reason: r, days: daysN }
        : kind === "plan"
          ? { kind, id, reason: r, plan: plan! }
          : kind === "credit"
            ? { kind, id, reason: r, amountMinor: amountMinor! }
            : kind === "ownerEmail" && open?.owner
              ? { kind, id, reason: r, userId: open.owner.userId }
              : kind === "accessRequest"
                ? { kind, id, reason: r }
                : null;
    if (input) act.mutate(input, { onSuccess: close });
  };

  const danger = kind === "suspend";
  const title = kind
    ? t(`ops.detail.dialog.${kind}.title`, {
        name: detail.tenant.name,
        owner: open?.owner?.name ?? "",
      })
    : "";
  return (
    <AlertDialog.Backdrop isOpen={!!open} onOpenChange={(o) => (o ? null : close())}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[500px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status={danger ? "danger" : "accent"} />
            <AlertDialog.Heading>{title}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">
            {kind ? (
              <p className="text-sm text-muted">{t(`ops.detail.dialog.${kind}.body`)}</p>
            ) : null}
            {kind === "trial" ? (
              <TextField
                isInvalid={tried && !daysOk}
                isRequired
                name="days"
                type="number"
                value={days}
                onChange={setDays}
              >
                <Label>{t("ops.detail.days")}</Label>
                <Input inputMode="numeric" max={90} min={1} />
                <FieldError>{t("ops.detail.daysInvalid")}</FieldError>
              </TextField>
            ) : null}
            {kind === "plan" ? (
              <Choice
                label={t("ops.tenants.col.plan")}
                options={ACADEMY_PLAN_IDS.map((p) => ({ id: p, label: ACADEMY_PLANS[p].name }))}
                value={plan}
                onChange={setPlan}
              />
            ) : null}
            {kind === "credit" ? (
              currency ? (
                <TextField
                  isInvalid={tried && !amountMinor}
                  isRequired
                  name="amount"
                  value={amount}
                  onChange={setAmount}
                >
                  <Label>{t("ops.detail.amount", { currency })}</Label>
                  <Input dir="ltr" inputMode="decimal" />
                  {amountMinor ? (
                    <Description>{format.money({ amountMinor, currency })}</Description>
                  ) : null}
                  <FieldError>{t("ops.detail.amountInvalid")}</FieldError>
                </TextField>
              ) : (
                <p className="text-sm text-warning">{t("ops.detail.noBillingCustomer")}</p>
              )
            ) : null}
            <TextField
              className="w-full"
              isInvalid={tried && !reasonOk}
              isRequired
              name="reason"
              value={reason}
              onChange={setReason}
            >
              <Label>{t("ops.tenants.reason")}</Label>
              <TextArea className="w-full" maxLength={500} rows={3} />
              <Description>{t("ops.tenants.reasonHint")}</Description>
              <FieldError>{t("ops.detail.reasonShort")}</FieldError>
            </TextField>
            <ActionError error={act.error ?? suspend.error} />
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button slot="close" variant="tertiary">
              {t("ops.tenants.cancel")}
            </Button>
            <Button
              isDisabled={kind === "credit" && !currency}
              isPending={act.isPending || suspend.isPending}
              variant={danger ? "danger" : "primary"}
              onPress={confirm}
            >
              {kind ? t(`ops.detail.dialog.${kind}.confirm`) : ""}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
