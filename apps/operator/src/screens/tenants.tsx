import type { OperatorTenant } from "@academorix/api";
import { ListScreen } from "@/components/list-screen";
import { OpsDialogFrame } from "@/components/ops-dialog";
import { OpsGrid } from "@/components/ops-grid";
import { reasonOkFor } from "@/lib/reason-rule";
import { useReasonRule } from "@/components/reason-rule";
import {
  useOperatorSubscriptions,
  useOperatorTenants,
  useSetAcademySuspended,
  useSupportSession,
} from "@academorix/api/react";
import { ACADEMY_PLANS, dataRegion, dataRegionName, isAcademyPlanId } from "@academorix/domain";
import { type DataGridColumn } from "@heroui-pro/react/data-grid";
import { ArrowDownToLine, Plus } from "@gravity-ui/icons";
import {
  Button,
  buttonVariants,
  Description,
  FieldError,
  Label,
  Link as HeroLink,
  Pagination,
  TextArea,
  TextField,
} from "@heroui/react";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { BillingLabel, LifecycleChip } from "@/components/academy-state";
import { DataRegionName } from "@/components/data-region";
import { DetailDrawer } from "@/components/detail-drawer";
import { KpiTile, KpiTiles } from "@/components/kpi-tiles";
import { Picker } from "@/components/picker";
import {
  ACADEMIES_PAGE_SIZE,
  academiesCsv,
  academyFigures,
  clampPage,
  pageCount,
  pageRange,
  pageSlice,
  pageWindow,
  QUICK_VIEWS,
  selectedQuickView,
  toggleQuickView,
  type QuickView,
} from "@/lib/academies-view";
import {
  distinctSorted,
  matchesAcademy,
  matchesPlan,
  matchesRegion,
  type PlanFilter,
  type RegionFilter,
} from "@/lib/filter";
import { useI18n } from "@/lib/i18n";
import {
  BILLINGS,
  billingOf,
  LIFECYCLES,
  lifecycleOf,
  matchesStates,
  subscriptionsByTenant,
  type Billing,
  type Lifecycle,
} from "@/lib/lifecycle";
import { Choice, Facts } from "@/ui";

/*
 * Academies (ADR-0015 module 1, feedback #62): every academy with its lifecycle (Setting up →
 * Live → Suspended / Closing) and, separately, its billing state (Trial / Active / Past due /
 * Read-only / Cancelling), plan, usage against the plan's limits, country and age — counts only,
 * never a person. A row opens the academy's page; suspend / reinstate stay one click away here.
 * Board OpsAcademies adds the figures under the title, the tiles that filter (Live, On trial, Past
 * due), Export (the academies shown, every page) and "Invite an academy" (roster `support`, the
 * same as the Invites page), and pages of 25 rows.
 */

const QUICK_LABEL = {
  live: "ops.lifecycle.live",
  trial: "ops.billing.trial",
  pastDue: "ops.billing.pastDue",
} as const satisfies Record<QuickView, string>;

/** The academies shown as a CSV file in this browser (names, addresses, states and counts; no person). */
function exportAcademies(csv: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "academies.csv";
  a.click();
  URL.revokeObjectURL(url);
}
export function TenantsScreen() {
  const { t, format, locale } = useI18n();
  const q = useOperatorTenants();
  const subs = useOperatorSubscriptions();
  const canInvite = useSupportSession().data?.capabilities.includes("support") ?? false;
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
  const figures = useMemo(() => academyFigures(q.data ?? [], byTenant), [q.data, byTenant]);
  const quick = selectedQuickView({ lifecycle, billing });
  const pressQuick = (view: QuickView) => {
    const next = toggleQuickView({ lifecycle, billing }, view);
    setLifecycle(next.lifecycle);
    setBilling(next.billing);
  };
  // Pages: a changed filter starts again at page 1 (React's "adjust state when a prop changes").
  const [page, setPage] = useState(1);
  const filterKey = [search, lifecycle, billing, plan, region].join("\u0000");
  const [pagedFor, setPagedFor] = useState(filterKey);
  if (pagedFor !== filterKey) {
    setPagedFor(filterKey);
    setPage(1);
  }
  const current = clampPage(page, rows.length, ACADEMIES_PAGE_SIZE);
  const pages = pageCount(rows.length, ACADEMIES_PAGE_SIZE);
  const shown = pageSlice(rows, current, ACADEMIES_PAGE_SIZE);
  const range = pageRange(current, rows.length, ACADEMIES_PAGE_SIZE);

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
      actions={
        <>
          <Button
            aria-label={t("ops.tenants.exportLabel")}
            isDisabled={rows.length === 0}
            size="sm"
            variant="secondary"
            onPress={() => exportAcademies(academiesCsv(rows, byTenant))}
          >
            <ArrowDownToLine aria-hidden className="size-4" />
            {t("ops.tenants.export")}
          </Button>
          {/* Opens the Invites page, where the invitation is written (the same roster capability). */}
          {canInvite ? (
            <HeroLink
              className={buttonVariants({ variant: "secondary", size: "sm" })}
              href="/invites"
            >
              <Plus aria-hidden className="size-4" />
              {t("ops.tenants.invite")}
            </HeroLink>
          ) : null}
        </>
      }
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
      description={
        q.data
          ? figures.athletes === null
            ? t("ops.tenants.summaryNoAthletes", {
                total: format.number(figures.total),
                regions: format.number(figures.liveRegions),
              })
            : t("ops.tenants.summary", {
                total: format.number(figures.total),
                regions: format.number(figures.liveRegions),
                athletes: format.number(figures.athletes),
              })
          : t("ops.desc.tenants")
      }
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
      kpis={
        q.data ? (
          <KpiTiles label={t("ops.tenants.tiles")}>
            {QUICK_VIEWS.map((view) => (
              <KpiTile
                key={view}
                hint={quick === view ? t("ops.tenants.tileHintOn") : t("ops.tenants.tileHint")}
                isSelected={quick === view}
                label={t(QUICK_LABEL[view])}
                state={view === "live" || !subs.isPending ? "ready" : "loading"}
                value={format.number(figures[view])}
                onPress={() => pressQuick(view)}
              />
            ))}
          </KpiTiles>
        ) : null
      }
      notice={
        subs.isError ? (
          <p className="text-xs text-muted">{t("ops.dash.attention.billingMissing")}</p>
        ) : null
      }
      query={q}
      search={{ label: t("ops.tenants.search"), value: search, onChange: setSearch }}
      title={t("ops.tenants.title")}
    >
      <div className="space-y-3">
        <OpsGrid<OperatorTenant>
          aria-label={t("ops.tenants.title")}
          columns={columns}
          contentClassName="min-w-[1340px]"
          data={shown}
          getRowId={(a) => a.id}
        />
        <Pagination
          aria-label={t("ops.list.pages")}
          className="w-full flex-wrap justify-between gap-x-4 gap-y-2"
          size="sm"
        >
          <Pagination.Summary className="text-xs text-muted tabular-nums">
            {t("ops.list.showing", {
              from: format.number(range.from),
              to: format.number(range.to),
              total: format.number(range.total),
            })}
          </Pagination.Summary>
          {pages > 1 ? (
            <Pagination.Content>
              <Pagination.Item>
                <Pagination.Previous
                  aria-label={t("ops.list.previous")}
                  isDisabled={current === 1}
                  onPress={() => setPage(current - 1)}
                >
                  <Pagination.PreviousIcon />
                </Pagination.Previous>
              </Pagination.Item>
              {pageWindow(current, pages).map((n, i) =>
                n === "gap" ? (
                  <Pagination.Item key={`gap-${i}`}>
                    <Pagination.Ellipsis />
                  </Pagination.Item>
                ) : (
                  <Pagination.Item key={n}>
                    <Pagination.Link
                      aria-label={t("ops.list.page", { page: format.number(n) })}
                      isActive={n === current}
                      onPress={() => setPage(n)}
                    >
                      {format.number(n)}
                    </Pagination.Link>
                  </Pagination.Item>
                ),
              )}
              <Pagination.Item>
                <Pagination.Next
                  aria-label={t("ops.list.next")}
                  isDisabled={current === pages}
                  onPress={() => setPage(current + 1)}
                >
                  <Pagination.NextIcon />
                </Pagination.Next>
              </Pagination.Item>
            </Pagination.Content>
          ) : null}
        </Pagination>
      </div>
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
