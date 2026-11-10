import type { MembershipChange, MembershipRow, MembershipsBoard } from "@academorix/api";
import {
  useAdminMemberships,
  useAdminPauseMembership,
  useAdminUpdateMembership,
  useMembershipPauseSuggestion,
} from "@academorix/api/react";
import { formatMoney, type Id, type Money } from "@academorix/domain";
import { Description, Input, Label, Switch, TextField } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { useT } from "@/lib/i18n";
import { notify } from "@/components/platform/notify";

import {
  bulkConfirm,
  errorMessage,
  ResourcePageHeader,
  ResourceTable,
  runBulk,
  useResource,
  type BulkAction,
  type ResourceColumn,
  type RowAction,
} from "../crud";
import {
  DrawerFacts,
  DrawerSection,
  OverlayForm,
  OverlaySheet,
  ResourceDrawer,
  RouteDrawer,
  useOverlayLayer,
} from "../drawer";
import { formatDate } from "../format";
import { moneyTotals } from "../labels";
import { EnumCombobox } from "../pickers";
import { ReasonDialog } from "../reason-dialog";
import { MEMBERSHIP_LABEL, MembershipChip } from "../status";
import { filterToggle, KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import { ALL } from "../filters";
import { ErrorNote, RowsSkeleton } from "../ui";
import { ViewSegment } from "../layout";
import { PlanSuggestionSection } from "./plan-suggestion";

/*
 * /finance/memberships — every membership: plan, status, renewal date, payer and balance;
 * search + status / plan / branch filters; pause, resume, cancel (now or at period end) and
 * change plan (from the next period). These are state changes only — nothing is charged or
 * refunded here; invoices and payments stay in Finance. Every change is audited. Plans are
 * edited in Settings › Memberships. Workspace roles only (coaches never open /finance).
 */

/** Placeholders the description's links are spliced into. */
const FINANCE_SLOT = "⟪finance⟫";
const SETTINGS_SLOT = "⟪settings⟫";
const SLOT_SPLIT = /(⟪finance⟫|⟪settings⟫)/;

type Pending =
  | { kind: "pause"; row: MembershipRow }
  | { kind: "freeze"; row: MembershipRow }
  | { kind: "cancel"; row: MembershipRow }
  | { kind: "plan"; row: MembershipRow }
  | null;

type Translate = ReturnType<typeof useT>;

const cadenceLabel = (t: Translate, c: string) =>
  t.dynamic(`console.finance.memberships.cadence.${c}`, c);

/** "{price} / {cadence}" — the plan's price per billing period. */
const priceLabel = (t: Translate, price: Money, cadence: string) =>
  t("console.finance.memberships.pricePer", {
    price: formatMoney(price),
    cadence: cadenceLabel(t, cadence),
  });

/** Row actions + their dialogs, shared by the list and the drawer. */
function useMembershipActions() {
  const t = useT();
  const update = useAdminUpdateMembership();
  const [pending, setPending] = useState<Pending>(null);
  const run = async (row: MembershipRow, change: MembershipChange, done: string) => {
    const r = await update.mutateAsync({ membershipId: row.membership.id, change });
    notify.success(done, { description: `${r.athlete.name} · ${r.plan.name}` });
    return r;
  };
  /** Row menus list every action; one the row's state doesn't allow explains why. */
  const why = (text: string) => void notify.info(text);
  const actions: RowAction<MembershipRow>[] = [
    {
      id: "pause",
      label: t("console.finance.memberships.action.pause"),
      onAction: (r) =>
        r.can.pause
          ? setPending({ kind: "pause", row: r })
          : why(
              t("console.finance.memberships.why.cantPause", {
                status: MEMBERSHIP_LABEL(r.membership.status).toLowerCase(),
              }),
            ),
    },
    {
      id: "freeze",
      label: t("console.finance.memberships.action.freeze"),
      onAction: (r) =>
        r.can.freeze
          ? setPending({ kind: "freeze", row: r })
          : why(t("console.finance.memberships.why.cantFreeze")),
    },
    {
      id: "resume",
      label: t("console.finance.memberships.action.resume"),
      onAction: (r) =>
        r.can.resume
          ? run(r, { kind: "resume" }, t("console.finance.memberships.toast.resumed")).catch(
              (e: unknown) =>
                notify.danger(t("console.finance.memberships.toast.resumeFailed"), {
                  description: errorMessage(e),
                }),
            )
          : why(t("console.finance.memberships.why.cantResume")),
    },
    {
      id: "plan",
      label: t("console.finance.memberships.action.changePlan"),
      onAction: (r) =>
        r.can.changePlan
          ? setPending({ kind: "plan", row: r })
          : why(t("console.finance.memberships.why.cantChangePlan")),
    },
    {
      id: "cancel",
      label: t("console.finance.memberships.action.cancel"),
      tone: "danger",
      onAction: (r) =>
        r.can.cancel
          ? setPending({ kind: "cancel", row: r })
          : why(t("console.finance.memberships.why.alreadyCancelled")),
    },
  ];
  return { actions, pending, setPending, run };
}

function MembershipDialogs({
  board,
  pending,
  setPending,
  run,
}: {
  board: MembershipsBoard | undefined;
  pending: Pending;
  setPending: (p: Pending) => void;
  run: (row: MembershipRow, change: MembershipChange, done: string) => Promise<MembershipRow>;
}) {
  const t = useT();
  const [atPeriodEnd, setAtPeriodEnd] = useState(true);
  const close = (o: boolean) => !o && setPending(null);
  return (
    <>
      <ReasonDialog
        body={t("console.finance.memberships.pause.body")}
        confirmLabel={t("console.finance.memberships.pause.confirm")}
        isOpen={pending?.kind === "pause"}
        title={
          pending?.kind === "pause"
            ? t("console.finance.memberships.pause.title", { name: pending.row.athlete.name })
            : ""
        }
        tone="default"
        onConfirm={(reason) =>
          pending
            ? run(
                pending.row,
                { kind: "pause", reason },
                t("console.finance.memberships.toast.paused"),
              )
            : Promise.resolve()
        }
        onOpenChange={close}
      />
      <ReasonDialog
        body={
          atPeriodEnd
            ? t("console.finance.memberships.cancel.bodyPeriodEnd")
            : t("console.finance.memberships.cancel.bodyNow")
        }
        confirmLabel={t("console.finance.memberships.action.cancel")}
        extra={
          <Switch isSelected={atPeriodEnd} onChange={setAtPeriodEnd}>
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Label>{t("console.finance.memberships.cancel.atPeriodEnd")}</Label>
            </Switch.Content>
          </Switch>
        }
        isOpen={pending?.kind === "cancel"}
        title={
          pending?.kind === "cancel"
            ? t("console.finance.memberships.cancel.title", { name: pending.row.athlete.name })
            : ""
        }
        onConfirm={(reason) =>
          pending
            ? run(
                pending.row,
                { kind: "cancel", atPeriodEnd, reason },
                t("console.finance.memberships.toast.cancelled"),
              )
            : Promise.resolve()
        }
        onOpenChange={(o) => {
          if (o) setAtPeriodEnd(true);
          close(o);
        }}
      />
      <FreezeDialog
        // A fresh form per membership.
        key={pending?.kind === "freeze" ? pending.row.membership.id : "none"}
        row={pending?.kind === "freeze" ? pending.row : null}
        onOpenChange={close}
      />
      <OverlaySheet
        ariaLabel={t("console.finance.memberships.action.changePlan")}
        isOpen={pending?.kind === "plan"}
        size="sm"
        onOpenChange={close}
      >
        {pending?.kind === "plan" && board ? (
          <ChangePlan board={board} row={pending.row} run={run} />
        ) : null}
      </OverlaySheet>
    </>
  );
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Spec 058 E.37: freeze dates or pause for an injury. The billing period, the next bill date and
 * the child's session lots move out by the days; bookings inside the dates are released. When
 * the medical status word says "injured", an injury pause is suggested (never a diagnosis).
 */
function FreezeDialog({
  row,
  onOpenChange,
}: {
  row: MembershipRow | null;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const pause = useAdminPauseMembership();
  const suggestion = useMembershipPauseSuggestion(row?.membership.id ?? null);
  const injured = suggestion.data?.suggestInjuryPause === true;
  const [kind, setKind] = useState<"freeze" | "injury" | null>(null);
  const [from, setFrom] = useState(today());
  const [until, setUntil] = useState(today());
  const chosen = kind ?? (injured ? "injury" : "freeze");
  const invalid = !from || !until || until < from;
  return (
    <ReasonDialog
      body={t("console.finance.memberships.freeze.body")}
      confirmLabel={t("console.finance.memberships.freeze.confirm")}
      extra={
        <div className="space-y-3">
          {injured ? (
            <p className="type-small text-muted" role="status">
              {t("console.finance.memberships.freeze.injurySuggested")}
            </p>
          ) : null}
          <ViewSegment<"freeze" | "injury">
            ariaLabel={t("console.finance.memberships.freeze.kind")}
            options={[
              { id: "freeze", label: t("console.finance.memberships.freeze.kindFreeze") },
              { id: "injury", label: t("console.finance.memberships.freeze.kindInjury") },
            ]}
            size="sm"
            value={chosen}
            onChange={setKind}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField value={from} onChange={setFrom}>
              <Label>{t("console.finance.memberships.freeze.from")}</Label>
              <Input type="date" />
            </TextField>
            <TextField isInvalid={invalid} value={until} onChange={setUntil}>
              <Label>{t("console.finance.memberships.freeze.until")}</Label>
              <Input type="date" />
              <Description>{t("console.finance.memberships.freeze.untilHint")}</Description>
            </TextField>
          </div>
        </div>
      }
      isOpen={!!row}
      title={row ? t("console.finance.memberships.freeze.title", { name: row.athlete.name }) : ""}
      tone="default"
      onConfirm={async (reason) => {
        if (!row) return;
        // Thrown errors stay in the dialog (it shows them and keeps the form open).
        if (invalid) throw new Error(t("console.finance.memberships.freeze.invalidDates"));
        const r = await pause.mutateAsync({
          membershipId: row.membership.id,
          from,
          until,
          kind: chosen,
          reason,
        });
        notify.success(t("console.finance.memberships.toast.frozen"), {
          description: t("console.finance.memberships.freeze.done", {
            days: r.days,
            lots: r.lotsExtended,
            bookings: r.bookingsReleased,
          }),
        });
      }}
      onOpenChange={onOpenChange}
    />
  );
}

function ChangePlan({
  board,
  row,
  run,
}: {
  board: MembershipsBoard;
  row: MembershipRow;
  run: (row: MembershipRow, change: MembershipChange, done: string) => Promise<MembershipRow>;
}) {
  const t = useT();
  const layer = useOverlayLayer();
  const initialPlanId = row.pendingPlan?.id ?? null;
  const [planId, setPlanId] = useState<string | null>(initialPlanId);
  // A picked (not yet scheduled) plan: closing asks "Discard unsaved changes?" first.
  const isDirty = planId !== initialPlanId;
  const [busy, setBusy] = useState(false);
  const options = board.plans
    .filter((p) => p.id !== row.plan.id)
    .map((p) => ({
      id: p.id,
      label: p.name,
      description: `${priceLabel(t, p.price, p.cadence)}${
        p.teamId ? ` · ${t("console.finance.memberships.plan.teamPlan")}` : ""
      }`,
    }));
  return (
    <ResourceDrawer
      primary={{
        label: busy
          ? t("console.finance.memberships.plan.saving")
          : t("console.finance.memberships.plan.submit"),
        isDisabled: busy || !planId,
        onPress: () => {
          setBusy(true);
          run(
            row,
            { kind: "change_plan", planId: planId as Id<"plan"> },
            t("console.finance.memberships.toast.planScheduled"),
          )
            // Scheduled: close without the discard prompt.
            .then(() => layer.forceClose())
            .catch((e: unknown) =>
              notify.danger(t("console.finance.memberships.toast.planFailed"), {
                description: errorMessage(e),
              }),
            )
            .finally(() => setBusy(false));
        },
      }}
      subtitle={t("console.finance.memberships.plan.subtitle", {
        name: row.athlete.name,
        plan: row.plan.name,
      })}
      title={t("console.finance.memberships.action.changePlan")}
    >
      {/* Enter doesn't schedule the change: the primary button is the only submit. */}
      <OverlayForm
        className="space-y-4"
        id="change-plan"
        isDirty={isDirty}
        onSubmit={() => undefined}
      >
        <EnumCombobox
          label={t("console.finance.memberships.plan.newPlan")}
          options={options}
          value={planId}
          onChange={setPlanId}
        />
        <p className="type-small text-muted">
          {row.renewalOn
            ? t("console.finance.memberships.plan.noteDated", { date: formatDate(row.renewalOn) })
            : t("console.finance.memberships.plan.note")}
        </p>
      </OverlayForm>
    </ResourceDrawer>
  );
}

export function MembershipsView() {
  const navigate = useNavigate();
  const board = useAdminMemberships();
  const t = useT();
  const [status, setStatus] = useState<string>(ALL);
  const [balance, setBalance] = useState<string>(ALL);
  const toggle = filterToggle(status, setStatus);
  const { actions, pending, setPending, run } = useMembershipActions();
  const rows = useMemo(() => board.data?.rows ?? [], [board.data]);
  const resource = useResource<MembershipRow>({
    noun: "membership",
    plural: "memberships",
    module: "M7",
    list: {
      data: board.data?.rows,
      isPending: board.isPending,
      isError: board.isError,
      error: board.error,
      isFetching: board.isFetching,
      refetch: () => void board.refetch(),
    },
  });

  // Bulk state changes (nothing is charged or refunded): resume, pause with one reason, cancel at
  // the end of the period with one reason. Each row's `can.*` (the server's) decides.
  const update = useAdminUpdateMembership();
  const [bulk, setBulk] = useState<{
    kind: "pause" | "cancel";
    rows: readonly MembershipRow[];
  } | null>(null);
  const change = (r: MembershipRow, c: MembershipChange) =>
    update.mutateAsync({ membershipId: r.membership.id, change: c });
  const ask = (kind: "pause" | "cancel", picked: readonly MembershipRow[]) => {
    const eligible = picked.filter((r) => (kind === "pause" ? r.can.pause : r.can.cancel));
    if (eligible.length === 0) notify.warning(t("console.bulk.result.none"));
    else setBulk({ kind, rows: eligible });
  };
  const bulkActions: readonly BulkAction<MembershipRow>[] = board.data?.can.manage
    ? [
        {
          id: "resume",
          label: t("console.finance.memberships.action.resume"),
          confirm: (picked) =>
            bulkConfirm(
              t,
              t("console.finance.memberships.action.resume"),
              picked.filter((r) => r.can.resume).length,
            ),
          onAction: (picked) =>
            runBulk(t, picked, (r) => change(r, { kind: "resume" }), {
              applies: (r) => r.can.resume,
            }),
        },
        {
          id: "pause",
          label: t("console.finance.memberships.action.pause"),
          onAction: (picked) => ask("pause", picked),
        },
        {
          id: "cancel",
          label: t("console.finance.memberships.action.cancel"),
          tone: "danger",
          onAction: (picked) => ask("cancel", picked),
        },
      ]
    : [];

  const columns = useMemo<ResourceColumn<MembershipRow>[]>(
    () => [
      {
        id: "athlete",
        header: t("console.finance.memberships.col.athlete"),
        isPrimary: true,
        sortable: true,
        value: (r) => r.athlete.name,
        cell: (r) => (
          <span className="block min-w-0">
            <span className="block truncate font-semibold">{r.athlete.name}</span>
            <span className="type-small block truncate text-muted">
              {[r.teamName, r.branchName].filter(Boolean).join(" · ") ||
                t("console.finance.memberships.noTeam")}
            </span>
          </span>
        ),
      },
      {
        id: "plan",
        header: t("console.finance.memberships.col.plan"),
        sortable: true,
        card: "subtitle",
        value: (r) => r.plan.name,
        cell: (r) => (
          <span className="block min-w-0">
            <span className="block truncate">{r.plan.name}</span>
            <span className="type-small block truncate text-muted">
              {r.pendingPlan
                ? t("console.finance.memberships.nextPeriodPlan", { plan: r.pendingPlan.name })
                : priceLabel(t, r.plan.price, r.plan.cadence)}
            </span>
          </span>
        ),
      },
      {
        id: "status",
        header: t("console.finance.memberships.col.status"),
        sortable: true,
        card: "status",
        value: (r) => MEMBERSHIP_LABEL(r.membership.status),
        cell: (r) => (
          <span className="flex flex-wrap gap-1">
            <MembershipChip status={r.membership.status} />
            {r.membership.cancelAtPeriodEnd ? (
              <span className="type-small text-muted">
                {t("console.finance.memberships.endsAtPeriodEnd")}
              </span>
            ) : null}
          </span>
        ),
      },
      {
        id: "renewal",
        header: t("console.finance.memberships.col.renews"),
        sortable: true,
        card: "field",
        value: (r) => r.renewalOn ?? "",
        cell: (r) =>
          r.renewalOn ? (
            <span className="whitespace-nowrap tabular-nums">
              {r.membership.cancelAtPeriodEnd
                ? t("console.finance.memberships.endsOn", { date: formatDate(r.renewalOn) })
                : formatDate(r.renewalOn)}
            </span>
          ) : (
            <span className="text-muted">—</span>
          ),
      },
      {
        id: "payer",
        header: t("console.finance.memberships.col.payer"),
        card: "field",
        sortable: true,
        value: (r) => r.payer.name,
      },
      {
        id: "balance",
        header: t("console.finance.memberships.col.balance"),
        align: "end",
        sortable: true,
        card: "field",
        value: (r) => r.balance?.amountMinor ?? 0,
        cell: (r) =>
          r.balance ? (
            <span className="font-semibold text-danger tabular-nums">{formatMoney(r.balance)}</span>
          ) : (
            <span className="text-muted">—</span>
          ),
      },
    ],
    [t],
  );

  const by = (s: string) => rows.filter((r) => r.membership.status === s).length;
  const owed: Money[] = rows.flatMap((r) => (r.balance ? [r.balance] : []));
  const owedCurrencies = [...new Set(owed.map((m) => m.currency))];
  const plans = board.data?.plans ?? [];
  const branches = [...new Set(rows.map((r) => r.branchName).filter((b): b is string => !!b))];

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={board.data ? rows.length : null}
        description={
          <>
            {t("console.finance.memberships.description", {
              finance: FINANCE_SLOT,
              settings: SETTINGS_SLOT,
            })
              .split(SLOT_SPLIT)
              .map((part, i) =>
                part === FINANCE_SLOT ? (
                  <Link key={i} className="text-link" to="/finance/invoices">
                    {t("console.finance.memberships.descriptionFinance")}
                  </Link>
                ) : part === SETTINGS_SLOT ? (
                  <Link key={i} className="text-link" to="/finance/memberships/plans">
                    {t("console.finance.memberships.descriptionSettings")}
                  </Link>
                ) : (
                  part
                ),
              )}
          </>
        }
        module="M7"
        status="live"
        title={t("console.finance.memberships.title")}
      />
      {board.isError ? (
        <ErrorNote error={board.error} onRetry={() => void board.refetch()} />
      ) : board.isPending ? (
        <KpiStripSkeleton count={4} label={t("console.analytics.list.memberships")} />
      ) : (
        <KpiStrip label={t("console.analytics.list.memberships")}>
          <MetricKpi
            detail={
              by("trialing")
                ? t("console.finance.memberships.kpi.onTrial", { count: by("trialing") })
                : undefined
            }
            label={MEMBERSHIP_LABEL("active")}
            value={by("active")}
            {...toggle("active")}
          />
          <MetricKpi
            label={MEMBERSHIP_LABEL("past_due")}
            tone={by("past_due") ? "danger" : undefined}
            value={by("past_due")}
            {...toggle("past_due")}
          />
          <MetricKpi
            label={MEMBERSHIP_LABEL("paused")}
            value={by("paused")}
            {...toggle("paused")}
          />
          <MetricKpi
            currency={owedCurrencies.length === 1 ? owedCurrencies[0] : undefined}
            detail={
              owed.length
                ? t("console.finance.memberships.kpi.withBalance", { count: owed.length })
                : t("console.finance.memberships.nothingOwed")
            }
            display={owedCurrencies.length > 1 ? moneyTotals(owed) : undefined}
            kind="money"
            label={t("console.finance.memberships.kpi.owed")}
            tone={owed.length ? "warning" : undefined}
            value={owed.length ? owed.reduce((a, m) => a + m.amountMinor, 0) : null}
            {...filterToggle(balance, setBalance)("owing")}
          />
        </KpiStrip>
      )}
      <ResourceTable<MembershipRow>
        ariaLabel={t("console.finance.memberships.title")}
        columns={columns}
        csvFilename="memberships"
        empty={{
          title: t("console.finance.memberships.empty.title"),
          description: t("console.finance.memberships.empty.description"),
          illustration: "payment",
        }}
        filters={[
          {
            id: "status",
            label: t("console.finance.memberships.filter.status"),
            allLabel: t("console.finance.memberships.filter.anyStatus"),
            options: (["active", "trialing", "past_due", "paused", "cancelled"] as const).map(
              (s) => ({
                id: s,
                label: MEMBERSHIP_LABEL(s),
              }),
            ),
            match: (r, v) => r.membership.status === v,
            value: status,
            onChange: setStatus,
          },
          {
            id: "balance",
            label: t("console.finance.memberships.filter.balance"),
            allLabel: t("console.finance.memberships.filter.anyBalance"),
            options: [{ id: "owing", label: t("console.finance.memberships.filter.owing") }],
            match: (r, v) => v !== "owing" || !!r.balance?.amountMinor,
            value: balance,
            onChange: setBalance,
          },
          {
            id: "plan",
            label: t("console.finance.memberships.filter.plan"),
            allLabel: t("console.finance.memberships.filter.allPlans"),
            options: plans.map((p) => ({ id: p.id, label: p.name })),
            match: (r, v) => r.plan.id === v,
          },
          ...(branches.length > 1
            ? [
                {
                  id: "branch",
                  label: t("console.finance.memberships.filter.branch"),
                  allLabel: t("console.finance.memberships.filter.allBranches"),
                  options: branches.map((b) => ({ id: b, label: b })),
                  match: (r: MembershipRow, v: string) => r.branchName === v,
                },
              ]
            : []),
        ]}
        getRowId={(r) => r.membership.id}
        resource={resource}
        rowActions={board.data?.can.manage ? actions : []}
        search={(r) => `${r.athlete.name} ${r.payer.name} ${r.payer.email} ${r.plan.name}`}
        searchPlaceholder={t("console.finance.memberships.search")}
        bulkActions={bulkActions}
        onView={(r) => void navigate(r.membership.id)}
      />
      <MembershipDialogs board={board.data} pending={pending} run={run} setPending={setPending} />
      <ReasonDialog
        body={
          bulk?.kind === "cancel"
            ? t("console.finance.memberships.bulk.cancelBody")
            : t("console.finance.memberships.pause.body")
        }
        confirmLabel={
          bulk?.kind === "cancel"
            ? t("console.finance.memberships.action.cancel")
            : t("console.finance.memberships.action.pause")
        }
        isOpen={bulk !== null}
        title={
          bulk?.kind === "cancel"
            ? t("console.finance.memberships.bulk.cancelTitle", { count: bulk.rows.length })
            : t("console.finance.memberships.bulk.pauseTitle", { count: bulk?.rows.length ?? 0 })
        }
        tone={bulk?.kind === "cancel" ? "danger" : "default"}
        onConfirm={async (reason) => {
          if (!bulk) return;
          await runBulk(t, bulk.rows, (r) =>
            change(
              r,
              bulk.kind === "cancel"
                ? { kind: "cancel", atPeriodEnd: true, reason }
                : { kind: "pause", reason },
            ),
          );
        }}
        onOpenChange={(o) => !o && setBulk(null)}
      />
    </div>
  );
}

// --- drawer ---------------------------------------------------------------------------------

export function MembershipRoute() {
  const t = useT();
  const { membershipId } = useParams();
  const board = useAdminMemberships();
  const { pending, setPending, run } = useMembershipActions();
  const row = board.data?.rows.find((r) => r.membership.id === membershipId);
  const resume = async (r: MembershipRow) => {
    try {
      await run(r, { kind: "resume" }, t("console.finance.memberships.toast.resumed"));
    } catch (e) {
      notify.danger(t("console.finance.memberships.toast.resumeFailed"), {
        description: errorMessage(e),
      });
    }
  };

  return (
    <RouteDrawer
      ariaLabel={row?.athlete.name ?? t("console.finance.memberships.drawer.membership")}
      size="md"
    >
      {board.isError ? (
        <ResourceDrawer hideCancel title={t("console.finance.memberships.drawer.membership")}>
          <ErrorNote error={board.error} onRetry={() => void board.refetch()} />
        </ResourceDrawer>
      ) : !row ? (
        <ResourceDrawer
          hideCancel
          title={
            board.isPending
              ? t("console.finance.memberships.drawer.loadingTitle")
              : t("console.finance.memberships.drawer.notFound")
          }
        >
          {board.isPending ? (
            <RowsSkeleton label={t("console.finance.memberships.drawer.loading")} rows={4} />
          ) : (
            <p className="type-small text-muted">
              {t("console.finance.memberships.drawer.notInWorkspace")}
            </p>
          )}
        </ResourceDrawer>
      ) : (
        <ResourceDrawer
          cancelLabel={t("console.finance.memberships.drawer.close")}
          meta={<MembershipChip status={row.membership.status} />}
          primary={
            row.can.resume
              ? {
                  label: t("console.finance.memberships.action.resume"),
                  onPress: () => void resume(row),
                }
              : row.can.pause
                ? {
                    label: t("console.finance.memberships.action.pause"),
                    onPress: () => setPending({ kind: "pause", row }),
                  }
                : undefined
          }
          secondary={[
            ...(row.can.freeze
              ? [
                  {
                    label: t("console.finance.memberships.action.freeze"),
                    onPress: () => setPending({ kind: "freeze", row }),
                  },
                ]
              : []),
            ...(row.can.changePlan
              ? [
                  {
                    label: t("console.finance.memberships.action.changePlan"),
                    onPress: () => setPending({ kind: "plan", row }),
                  },
                ]
              : []),
            ...(row.can.cancel
              ? [
                  {
                    label: t("console.finance.memberships.action.cancel"),
                    variant: "danger-soft" as const,
                    onPress: () => setPending({ kind: "cancel", row }),
                  },
                ]
              : []),
          ]}
          subtitle={[row.teamName, row.branchName].filter(Boolean).join(" · ")}
          title={row.athlete.name}
        >
          <div className="space-y-6">
            <DrawerFacts
              items={[
                { label: t("console.finance.memberships.drawer.plan"), value: row.plan.name },
                {
                  label: t("console.finance.memberships.drawer.price"),
                  value: priceLabel(t, row.plan.price, row.plan.cadence),
                },
                {
                  label: row.membership.cancelAtPeriodEnd
                    ? t("console.finance.memberships.drawer.ends")
                    : t("console.finance.memberships.drawer.renews"),
                  value: row.renewalOn ? formatDate(row.renewalOn) : "—",
                },
                {
                  label: t("console.finance.memberships.drawer.currentPeriod"),
                  value: `${formatDate(row.membership.currentPeriodStart)} – ${formatDate(row.membership.currentPeriodEnd)}`,
                },
                {
                  label: t("console.finance.memberships.drawer.balance"),
                  value: row.balance ? (
                    <span className="text-danger">{formatMoney(row.balance)}</span>
                  ) : (
                    t("console.finance.memberships.nothingOwed")
                  ),
                },
                {
                  label: t("console.finance.memberships.drawer.siblingDiscount"),
                  value: row.membership.siblingDiscountBps
                    ? `${row.membership.siblingDiscountBps / 100}%`
                    : "—",
                },
                ...(row.pendingPlan
                  ? [
                      {
                        label: t("console.finance.memberships.drawer.nextPeriod"),
                        value: t("console.finance.memberships.drawer.movesTo", {
                          plan: row.pendingPlan.name,
                        }),
                        wide: true,
                      },
                    ]
                  : []),
              ]}
            />
            <PlanSuggestionSection membershipId={row.membership.id} />
            <DrawerSection title={t("console.finance.memberships.drawer.payer")}>
              <p className="type-small">
                <span className="font-semibold">{row.payer.name}</span>
                <span className="type-small block text-muted [overflow-wrap:anywhere]">
                  {row.payer.email}
                </span>
              </p>
            </DrawerSection>
            <DrawerSection
              action={
                <Link className="text-sm font-medium text-link" to="/finance/invoices">
                  {t("console.finance.memberships.drawer.allInvoices")}
                </Link>
              }
              title={t("console.finance.memberships.drawer.billing")}
            >
              <p className="type-small text-muted">
                {t("console.finance.memberships.drawer.billingNote")}
              </p>
            </DrawerSection>
            <DrawerSection title={t("console.finance.memberships.drawer.athlete")}>
              <Link
                className="text-sm font-medium text-link"
                to={`/people/athletes/${row.athlete.id}`}
              >
                {t("console.finance.memberships.drawer.openProfile", { name: row.athlete.name })}
              </Link>
            </DrawerSection>
          </div>
        </ResourceDrawer>
      )}
      <MembershipDialogs board={board.data} pending={pending} run={run} setPending={setPending} />
    </RouteDrawer>
  );
}
