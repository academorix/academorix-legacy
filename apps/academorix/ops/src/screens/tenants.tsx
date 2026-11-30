import type { OperatorTenant } from "@academorix/api";
import { ListScreen } from "@/components/list-screen/list-screen";
import { OpsDialogFrame } from "@/components/ops-dialog/ops-dialog";
import { OpsGrid } from "@/components/ops-grid/ops-grid";
import { reasonOkFor } from "@/functions/reason-rule.function";
import { useReasonRule } from "@/components/reason-rule/reason-rule";
import {
  useOperatorSubscriptions,
  useOperatorTenants,
  useSetAcademySuspended,
} from "@academorix/api/react";
import { ACADEMY_PLANS, dataRegion, dataRegionName, isAcademyPlanId } from "@academorix/domain";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import {
  Button,
  buttonVariants,
  Description,
  FieldError,
  Label,
  TextArea,
  TextField,
} from "@heroui/react";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { BillingLabel, LifecycleChip } from "@/components/academy-state/academy-state";
import { DataRegionName } from "@/components/data-region/data-region";
import { DetailDrawer } from "@/components/detail-drawer/detail-drawer";
import { Picker } from "@/components/picker/picker";
import {
  distinctSorted,
  matchesAcademy,
  matchesPlan,
  matchesRegion,
  type PlanFilter,
  type RegionFilter,
} from "@/functions/filter.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  BILLINGS,
  billingOf,
  LIFECYCLES,
  lifecycleOf,
  matchesStates,
  subscriptionsByTenant,
  type Billing,
  type Lifecycle,
} from "@/functions/lifecycle.function";
import { Choice, Facts } from "@/components/ui";

/*
 * Academies (ADR-0015 module 1, feedback #62): every academy with its lifecycle (Setting up →
 * Live → Suspended / Closing) and, separately, its billing state (Trial / Active / Past due /
 * Read-only / Cancelling), plan, usage against the plan's limits, country and age — counts only,
 * never a person. A row opens the academy's page; suspend / reinstate stay one click away here.
 */
export function TenantsScreen() {
  const { t, format, locale } = useI18n();
  const q = useOperatorTenants();
  const subs = useOperatorSubscriptions();
  const [search, setSearch] = useState("");
  const [lifecycle, setLifecycle] = useState<Lifecycle | "all">("all");
  const [billing, setBilling] = useState<Billing | "all">("all");
  const [target, setTarget] = useState<OperatorTenant | null>(null);
  const [plan, setPlan] = useState<PlanFilter>("all");
  const [peek, setPeek] = useState<OperatorTenant | null>(null);
  // ADR 0046: filter by the academy's home data region (the regions this list holds).
  const [region, setRegion] = useState<RegionFilter>("all");
  const regions = useMemo(() => distinctSorted((q.data ?? []).map((a) => a.dataRegion)), [q.data]);
  const byTenant = useMemo(
    () => subscriptionsByTenant(subs.data?.subscriptions ?? []),
    [subs.data],
  );
  const rows = useMemo(
    () =>
      (q.data ?? []).filter(
        (a) =>
          matchesAcademy(search, a) &&
          matchesPlan(a.plan, plan) &&
          matchesRegion(a.dataRegion, region) &&
          matchesStates(a, byTenant.get(a.id) ?? null, { lifecycle, billing }),
      ),
    [q.data, search, lifecycle, billing, plan, region, byTenant],
  );
  const ratio = (used: number | null, limit: number | null) =>
    `${used === null ? "—" : format.number(used)}${limit === null ? "" : ` / ${format.number(limit)}`}`;

  const columns = tenantColumns({
    t,
    format,
    ratio,
    byTenant,
    onPeek: setPeek,
    onSuspend: setTarget,
  });

  return (
    <ListScreen
      after={
        <>
          <DetailDrawer
            eyebrow={peek ? t(`ops.lifecycle.${lifecycleOf(peek)}`) : undefined}
            footer={
              peek ? (
                <Link
                  className={buttonVariants({ variant: "primary", size: "sm" })}
                  to={`/tenants/${peek.id}`}
                >
                  {t("ops.tenants.openPage")}
                </Link>
              ) : null
            }
            isOpen={!!peek}
            title={peek?.name ?? ""}
            onClose={() => setPeek(null)}
          >
            {peek ? (
              <Facts
                single
                items={[
                  {
                    label: t("ops.tenants.col.slug"),
                    value: <span dir="ltr">{peek.slug}</span>,
                  },
                  {
                    label: t("ops.tenants.col.plan"),
                    value: isAcademyPlanId(peek.plan) ? ACADEMY_PLANS[peek.plan].name : "—",
                  },
                  {
                    label: t("ops.subs.col.trialEnds"),
                    value:
                      peek.planStatus === "trialing" && peek.trialEndsAt
                        ? format.date(peek.trialEndsAt)
                        : "—",
                  },
                  {
                    label: t("ops.tenants.col.branches"),
                    value: ratio(peek.usage.branches, peek.limits.branches),
                  },
                  {
                    label: t("ops.tenants.col.athletesLimit"),
                    value: ratio(peek.usage.athletes, peek.limits.athletes),
                  },
                  {
                    label: t("ops.tenants.col.staffLogins"),
                    value: ratio(peek.usage.staffLogins, peek.limits.staffLogins),
                  },
                  { label: t("ops.tenants.col.country"), value: peek.country ?? "—" },
                  {
                    label: t("ops.tenants.col.region"),
                    value: <DataRegionName id={peek.dataRegion} />,
                  },
                  { label: t("ops.tenants.col.created"), value: format.date(peek.createdAt) },
                ]}
              />
            ) : null}
          </DetailDrawer>
          <SuspendDialog academy={target} onClose={() => setTarget(null)} />
        </>
      }
      description={t("ops.desc.tenants")}
      emptyText={t("ops.tenants.empty")}
      filters={
        <>
          <Choice
            label={t("ops.lifecycle.label")}
            options={[
              { id: "all" as const, label: t("ops.lifecycle.all") },
              ...LIFECYCLES.map((s) => ({ id: s, label: t(`ops.lifecycle.${s}`) })),
            ]}
            value={lifecycle}
            onChange={setLifecycle}
          />
          <Choice
            label={t("ops.billing.label")}
            options={[
              { id: "all" as const, label: t("ops.billing.all") },
              ...BILLINGS.map((s) => ({ id: s, label: t(`ops.billing.${s}`) })),
            ]}
            value={billing}
            onChange={setBilling}
          />
          <Picker
            className="w-56"
            label={t("ops.tenants.col.plan")}
            options={[
              { id: "all", label: t("ops.billing.all") },
              ...Object.values(ACADEMY_PLANS).map((p) => ({ id: p.id, label: p.name })),
              { id: "none", label: t("ops.dash.noPlan") },
            ]}
            value={plan}
            onChange={(id) => setPlan(id ?? "all")}
          />
          <Picker
            className="w-56"
            label={t("ops.tenants.col.region")}
            options={[
              { id: "all", label: t("ops.tenants.allRegions") },
              ...regions.map((id) => {
                const r = dataRegion(id);
                return { id, label: r ? dataRegionName(r, locale) : id };
              }),
            ]}
            value={region}
            onChange={(id) => setRegion(id ?? "all")}
          />
        </>
      }
      isEmpty={rows.length === 0}
      notice={
        subs.isError ? (
          <p className="text-xs text-muted">{t("ops.dash.attention.billingMissing")}</p>
        ) : null
      }
      query={q}
      search={{ label: t("ops.tenants.search"), value: search, onChange: setSearch }}
      title={t("ops.tenants.title")}
    >
      <OpsGrid<OperatorTenant>
        aria-label={t("ops.tenants.title")}
        columns={columns}
        contentClassName="min-w-[1340px]"
        data={rows}
        getRowId={(a) => a.id}
      />
    </ListScreen>
  );
}

type Translate = ReturnType<typeof useI18n>["t"];
type Format = ReturnType<typeof useI18n>["format"];

/** The academies grid's columns. Module-level: its cells are not components defined during render. */
function tenantColumns({
  t,
  format,
  ratio,
  byTenant,
  onPeek,
  onSuspend,
}: {
  t: Translate;
  format: Format;
  ratio: (used: number | null, limit: number | null) => string;
  byTenant: ReturnType<typeof subscriptionsByTenant>;
  onPeek: (a: OperatorTenant) => void;
  onSuspend: (a: OperatorTenant) => void;
}): DataGridColumn<OperatorTenant>[] {
  return [
    {
      id: "name",
      header: t("ops.tenants.col.name"),
      isRowHeader: true,
      cell: (a) => (
        <Link className="font-medium text-link hover:underline" to={`/tenants/${a.id}`}>
          {a.name}
        </Link>
      ),
    },
    { id: "slug", header: t("ops.tenants.col.slug"), cell: (a) => <span dir="ltr">{a.slug}</span> },
    {
      id: "lifecycle",
      header: t("ops.lifecycle.label"),
      cell: (a) => <LifecycleChip lifecycle={lifecycleOf(a)} />,
    },
    {
      id: "billing",
      header: t("ops.billing.label"),
      cell: (a) => <BillingLabel billing={billingOf(a, byTenant.get(a.id) ?? null)} />,
    },
    {
      id: "plan",
      header: t("ops.tenants.col.plan"),
      cell: (a) => (isAcademyPlanId(a.plan) ? ACADEMY_PLANS[a.plan].name : "—"),
    },
    {
      id: "trialEnds",
      header: t("ops.subs.col.trialEnds"),
      cell: (a) =>
        a.planStatus === "trialing" && a.trialEndsAt ? format.date(a.trialEndsAt) : "—",
    },
    {
      id: "athletes",
      header: t("ops.tenants.col.athletesLimit"),
      align: "end",
      cellClassName: "tabular-nums",
      cell: (a) => ratio(a.usage.athletes, a.limits.athletes),
    },
    {
      id: "staffLogins",
      header: t("ops.tenants.col.staffLogins"),
      align: "end",
      cellClassName: "tabular-nums",
      cell: (a) => ratio(a.usage.staffLogins, a.limits.staffLogins),
    },
    { id: "country", header: t("ops.tenants.col.country"), cell: (a) => a.country ?? "—" },
    {
      id: "region",
      header: t("ops.tenants.col.region"),
      cell: (a) => <DataRegionName id={a.dataRegion} />,
    },
    { id: "created", header: t("ops.tenants.col.created"), cell: (a) => format.date(a.createdAt) },
    {
      id: "actions",
      header: t("ops.tenants.col.actions"),
      align: "end",
      // Only active ⇄ suspended (tenancy refuses the rest): no button for closing / setup.
      cell: (a) => (
        <div className="flex justify-end gap-1">
          <Button
            aria-label={t("ops.tenants.peekOf", { name: a.name })}
            size="sm"
            variant="secondary"
            onPress={() => onPeek(a)}
          >
            {t("ops.drawer.details")}
          </Button>
          {a.status === "active" || a.status === "suspended" ? (
            <Button
              aria-label={t(
                a.status === "active" ? "ops.tenants.suspendOf" : "ops.tenants.reinstateOf",
                {
                  name: a.name,
                },
              )}
              size="sm"
              variant={a.status === "active" ? "danger-soft" : "secondary"}
              onPress={() => onSuspend(a)}
            >
              {t(a.status === "active" ? "ops.tenants.suspend" : "ops.tenants.reinstate")}
            </Button>
          ) : null}
        </div>
      ),
    },
  ];
}

/** Suspend or reinstate one academy, with a reason kept in its audit log (row 2.41). */
function SuspendDialog({
  academy,
  onClose,
}: {
  academy: OperatorTenant | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const change = useSetAcademySuspended();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const suspend = academy?.status === "active";
  const rule = useReasonRule();
  const missing = !reasonOkFor(rule, reason);
  const close = () => {
    setReason("");
    setTried(false);
    change.reset();
    onClose();
  };
  const confirm = () => {
    setTried(true);
    if (missing || !academy) return;
    change.mutate({ id: academy.id, suspend, reason: reason.trim() }, { onSuccess: close });
  };
  return (
    <OpsDialogFrame
      cancelLabel={t("ops.tenants.cancel")}
      canConfirm
      confirmLabel={t(suspend ? "ops.tenants.suspend" : "ops.tenants.reinstate")}
      danger={suspend}
      isOpen={!!academy}
      isPending={change.isPending}
      maxWidth="sm:max-w-[460px]"
      title={t(suspend ? "ops.tenants.suspendTitle" : "ops.tenants.reinstateTitle", {
        name: academy?.name ?? "",
      })}
      onClose={close}
      onConfirm={confirm}
    >
      <p className="text-sm text-muted">
        {t(suspend ? "ops.tenants.suspendBody" : "ops.tenants.reinstateBody")}
      </p>
      <TextField
        className="w-full"
        isInvalid={tried && missing}
        isRequired
        name="reason"
        value={reason}
        onChange={setReason}
      >
        <Label>{t("ops.tenants.reason")}</Label>
        <TextArea className="w-full" maxLength={rule.max} rows={3} />
        <Description>{t("ops.tenants.reasonHint")}</Description>
        <FieldError>{t("ops.detail.reasonShort", { min: rule.min })}</FieldError>
      </TextField>
      {change.isError ? (
        <p className="text-sm text-danger" role="alert">
          {t("ops.state.error")}
        </p>
      ) : null}
    </OpsDialogFrame>
  );
}
