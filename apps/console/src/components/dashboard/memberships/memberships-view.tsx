import type { MembershipChange, MembershipRow, MembershipsBoard } from "@academorix/api";
import { useAdminMemberships, useAdminUpdateMembership } from "@academorix/api/react";
import { formatMoney, type Id, type Money } from "@academorix/domain";
import { Label, Switch } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { useT } from "@/lib/i18n";
import { notify } from "@/components/platform/notify";

import {
  errorMessage,
  ResourcePageHeader,
  ResourceTable,
  useResource,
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

/*
 * /finance/memberships — every membership: plan, status, renewal date, payer and balance;
 * search + status / plan / branch filters; pause, resume, cancel (now or at period end) and
 * change plan (from the next period). These are state changes only — nothing is charged or
 * refunded here; invoices and payments stay in Finance. Every change is audited. Plans are
 * edited in Settings › Memberships. Workspace roles only (coaches never open /finance).
 */

type Pending =
  | { kind: "pause"; row: MembershipRow }
  | { kind: "cancel"; row: MembershipRow }
  | { kind: "plan"; row: MembershipRow }
  | null;

const cadenceLabel = (c: string) =>
  c === "monthly" ? "month" : c === "termly" ? "term" : c === "annual" ? "year" : c;

/** Row actions + their dialogs, shared by the list and the drawer. */
function useMembershipActions() {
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
      label: "Pause",
      onAction: (r) =>
        r.can.pause
          ? setPending({ kind: "pause", row: r })
          : why(
              `A ${MEMBERSHIP_LABEL(r.membership.status).toLowerCase()} membership can't be paused.`,
            ),
    },
    {
      id: "resume",
      label: "Resume",
      onAction: (r) =>
        r.can.resume
          ? run(r, { kind: "resume" }, "Membership resumed").catch((e: unknown) =>
              notify.danger("Couldn't resume", { description: errorMessage(e) }),
            )
          : why("Only a paused membership can be resumed."),
    },
    {
      id: "plan",
      label: "Change plan",
      onAction: (r) =>
        r.can.changePlan
          ? setPending({ kind: "plan", row: r })
          : why("A cancelled membership can't change plan."),
    },
    {
      id: "cancel",
      label: "Cancel membership",
      tone: "danger",
      onAction: (r) =>
        r.can.cancel ? setPending({ kind: "cancel", row: r }) : why("It's already cancelled."),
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
  const [atPeriodEnd, setAtPeriodEnd] = useState(true);
  const close = (o: boolean) => !o && setPending(null);
  return (
    <>
      <ReasonDialog
        body="Billing stops until it's resumed; the family keeps their place. Nothing is refunded."
        confirmLabel="Pause membership"
        isOpen={pending?.kind === "pause"}
        title={pending?.kind === "pause" ? `Pause ${pending.row.athlete.name}'s membership?` : ""}
        tone="default"
        onConfirm={(reason) =>
          pending
            ? run(pending.row, { kind: "pause", reason }, "Membership paused")
            : Promise.resolve()
        }
        onOpenChange={close}
      />
      <ReasonDialog
        body={
          atPeriodEnd
            ? "It stays active until the end of the current period, then stops renewing."
            : "It ends today and stops renewing. Open invoices stay in Finance."
        }
        confirmLabel="Cancel membership"
        extra={
          <Switch isSelected={atPeriodEnd} onChange={setAtPeriodEnd}>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Switch.Content>
              <Label>At the end of the period</Label>
            </Switch.Content>
          </Switch>
        }
        isOpen={pending?.kind === "cancel"}
        title={pending?.kind === "cancel" ? `Cancel ${pending.row.athlete.name}'s membership?` : ""}
        onConfirm={(reason) =>
          pending
            ? run(pending.row, { kind: "cancel", atPeriodEnd, reason }, "Membership cancelled")
            : Promise.resolve()
        }
        onOpenChange={(o) => {
          if (o) setAtPeriodEnd(true);
          close(o);
        }}
      />
      <OverlaySheet
        ariaLabel="Change plan"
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

function ChangePlan({
  board,
  row,
  run,
}: {
  board: MembershipsBoard;
  row: MembershipRow;
  run: (row: MembershipRow, change: MembershipChange, done: string) => Promise<MembershipRow>;
}) {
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
      description: `${formatMoney(p.price)} / ${cadenceLabel(p.cadence)}${p.teamId ? " · team plan" : ""}`,
    }));
  return (
    <ResourceDrawer
      primary={{
        label: busy ? "Saving…" : "Change from next period",
        isDisabled: busy || !planId,
        onPress: () => {
          setBusy(true);
          run(row, { kind: "change_plan", planId: planId as Id<"plan"> }, "Plan change scheduled")
            // Scheduled: close without the discard prompt.
            .then(() => layer.forceClose())
            .catch((e: unknown) =>
              notify.danger("Couldn't change the plan", { description: errorMessage(e) }),
            )
            .finally(() => setBusy(false));
        },
      }}
      subtitle={`${row.athlete.name} · now on ${row.plan.name}`}
      title="Change plan"
    >
      {/* Enter doesn't schedule the change: the primary button is the only submit. */}
      <OverlayForm
        className="space-y-4"
        id="change-plan"
        isDirty={isDirty}
        onSubmit={() => undefined}
      >
        <EnumCombobox label="New plan" options={options} value={planId} onChange={setPlanId} />
        <p className="type-small text-muted">
          The new plan starts with the next period
          {row.renewalOn ? ` (${formatDate(row.renewalOn)})` : ""}. Nothing is charged now — the
          next invoice uses the new price.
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

  const columns = useMemo<ResourceColumn<MembershipRow>[]>(
    () => [
      {
        id: "athlete",
        header: "Athlete",
        isPrimary: true,
        sortable: true,
        value: (r) => r.athlete.name,
        cell: (r) => (
          <span className="block min-w-0">
            <span className="block truncate font-semibold">{r.athlete.name}</span>
            <span className="type-small block truncate text-muted">
              {[r.teamName, r.branchName].filter(Boolean).join(" · ") || "No team"}
            </span>
          </span>
        ),
      },
      {
        id: "plan",
        header: "Plan",
        sortable: true,
        card: "subtitle",
        value: (r) => r.plan.name,
        cell: (r) => (
          <span className="block min-w-0">
            <span className="block truncate">{r.plan.name}</span>
            <span className="type-small block truncate text-muted">
              {r.pendingPlan
                ? `→ ${r.pendingPlan.name} next period`
                : `${formatMoney(r.plan.price)} / ${cadenceLabel(r.plan.cadence)}`}
            </span>
          </span>
        ),
      },
      {
        id: "status",
        header: "Status",
        sortable: true,
        card: "status",
        value: (r) => MEMBERSHIP_LABEL(r.membership.status),
        cell: (r) => (
          <span className="flex flex-wrap gap-1">
            <MembershipChip status={r.membership.status} />
            {r.membership.cancelAtPeriodEnd ? (
              <span className="type-small text-muted">ends at period end</span>
            ) : null}
          </span>
        ),
      },
      {
        id: "renewal",
        header: "Renews",
        sortable: true,
        card: "field",
        value: (r) => r.renewalOn ?? "",
        cell: (r) =>
          r.renewalOn ? (
            <span className="whitespace-nowrap tabular-nums">
              {r.membership.cancelAtPeriodEnd ? "Ends " : ""}
              {formatDate(r.renewalOn)}
            </span>
          ) : (
            <span className="text-muted">—</span>
          ),
      },
      {
        id: "payer",
        header: "Payer",
        card: "field",
        sortable: true,
        value: (r) => r.payer.name,
      },
      {
        id: "balance",
        header: "Balance",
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
    [],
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
            Every athlete&apos;s membership — plan, status, renewal, payer and what&apos;s owed.
            Pausing, cancelling and plan changes never charge or refund; invoices stay in{" "}
            <Link className="text-link" to="/finance">
              Finance
            </Link>
            . Edit the plans themselves in{" "}
            <Link className="text-link" to="/settings/memberships">
              Settings › Memberships
            </Link>
            .
          </>
        }
        module="M7"
        status="live"
        title="Memberships"
      />
      {board.isError ? (
        <ErrorNote error={board.error} onRetry={() => void board.refetch()} />
      ) : board.isPending ? (
        <KpiStripSkeleton count={4} label={t("console.analytics.list.memberships")} />
      ) : (
        <KpiStrip label={t("console.analytics.list.memberships")}>
          <MetricKpi
            detail={by("trialing") ? `${by("trialing")} on trial` : undefined}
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
            detail={owed.length ? `${owed.length} with a balance` : "Nothing owed"}
            display={owedCurrencies.length > 1 ? moneyTotals(owed) : undefined}
            kind="money"
            label="Owed"
            tone={owed.length ? "warning" : undefined}
            value={owed.length ? owed.reduce((a, m) => a + m.amountMinor, 0) : null}
            {...filterToggle(balance, setBalance)("owing")}
          />
        </KpiStrip>
      )}
      <ResourceTable<MembershipRow>
        ariaLabel="Memberships"
        columns={columns}
        csvFilename="memberships"
        empty={{
          title: "No memberships yet",
          description: "Memberships start when an athlete is registered onto a plan.",
          illustration: "payment",
        }}
        filters={[
          {
            id: "status",
            label: "Status",
            allLabel: "Any status",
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
            label: "Balance",
            allLabel: "Any balance",
            options: [{ id: "owing", label: "Owing" }],
            match: (r, v) => v !== "owing" || !!r.balance?.amountMinor,
            value: balance,
            onChange: setBalance,
          },
          {
            id: "plan",
            label: "Plan",
            allLabel: "All plans",
            options: plans.map((p) => ({ id: p.id, label: p.name })),
            match: (r, v) => r.plan.id === v,
          },
          ...(branches.length > 1
            ? [
                {
                  id: "branch",
                  label: "Branch",
                  allLabel: "All branches",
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
        searchPlaceholder="Athlete, payer or plan"
        selectable={false}
        onView={(r) => void navigate(r.membership.id)}
      />
      <MembershipDialogs board={board.data} pending={pending} run={run} setPending={setPending} />
    </div>
  );
}

// --- drawer ---------------------------------------------------------------------------------

export function MembershipRoute() {
  const { membershipId } = useParams();
  const board = useAdminMemberships();
  const { pending, setPending, run } = useMembershipActions();
  const row = board.data?.rows.find((r) => r.membership.id === membershipId);
  const resume = async (r: MembershipRow) => {
    try {
      await run(r, { kind: "resume" }, "Membership resumed");
    } catch (e) {
      notify.danger("Couldn't resume", { description: errorMessage(e) });
    }
  };

  return (
    <RouteDrawer ariaLabel={row?.athlete.name ?? "Membership"} size="md">
      {board.isError ? (
        <ResourceDrawer hideCancel title="Membership">
          <ErrorNote error={board.error} onRetry={() => void board.refetch()} />
        </ResourceDrawer>
      ) : !row ? (
        <ResourceDrawer hideCancel title={board.isPending ? "Loading…" : "Membership not found"}>
          {board.isPending ? (
            <RowsSkeleton label="Loading membership" rows={4} />
          ) : (
            <p className="type-small text-muted">This membership isn&apos;t in your workspace.</p>
          )}
        </ResourceDrawer>
      ) : (
        <ResourceDrawer
          cancelLabel="Close"
          meta={<MembershipChip status={row.membership.status} />}
          primary={
            row.can.resume
              ? { label: "Resume", onPress: () => void resume(row) }
              : row.can.pause
                ? { label: "Pause", onPress: () => setPending({ kind: "pause", row }) }
                : undefined
          }
          secondary={[
            ...(row.can.changePlan
              ? [{ label: "Change plan", onPress: () => setPending({ kind: "plan", row }) }]
              : []),
            ...(row.can.cancel
              ? [
                  {
                    label: "Cancel membership",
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
                { label: "Plan", value: row.plan.name },
                {
                  label: "Price",
                  value: `${formatMoney(row.plan.price)} / ${cadenceLabel(row.plan.cadence)}`,
                },
                {
                  label: row.membership.cancelAtPeriodEnd ? "Ends" : "Renews",
                  value: row.renewalOn ? formatDate(row.renewalOn) : "—",
                },
                {
                  label: "Current period",
                  value: `${formatDate(row.membership.currentPeriodStart)} – ${formatDate(row.membership.currentPeriodEnd)}`,
                },
                {
                  label: "Balance",
                  value: row.balance ? (
                    <span className="text-danger">{formatMoney(row.balance)}</span>
                  ) : (
                    "Nothing owed"
                  ),
                },
                {
                  label: "Sibling discount",
                  value: row.membership.siblingDiscountBps
                    ? `${row.membership.siblingDiscountBps / 100}%`
                    : "—",
                },
                ...(row.pendingPlan
                  ? [
                      {
                        label: "Next period",
                        value: `Moves to ${row.pendingPlan.name}`,
                        wide: true,
                      },
                    ]
                  : []),
              ]}
            />
            <DrawerSection title="Payer">
              <p className="text-sm">
                <span className="font-semibold">{row.payer.name}</span>
                <span className="type-small block text-muted [overflow-wrap:anywhere]">
                  {row.payer.email}
                </span>
              </p>
            </DrawerSection>
            <DrawerSection
              action={
                <Link className="text-sm font-medium text-link" to="/finance">
                  All invoices
                </Link>
              }
              title="Billing"
            >
              <p className="type-small text-muted">
                Pausing, cancelling and plan changes don&apos;t charge or refund. Invoices and
                refunds live in Finance.
              </p>
            </DrawerSection>
            <DrawerSection title="Athlete">
              <Link className="text-sm font-medium text-link" to={`/athletes/${row.athlete.id}`}>
                Open {row.athlete.name}&apos;s profile
              </Link>
            </DrawerSection>
          </div>
        </ResourceDrawer>
      )}
      <MembershipDialogs board={board.data} pending={pending} run={run} setPending={setPending} />
    </RouteDrawer>
  );
}
