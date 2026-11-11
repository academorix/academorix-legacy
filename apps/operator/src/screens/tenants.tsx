import type { OperatorTenant } from "@academorix/api";
import {
  useOperatorSubscriptions,
  useOperatorTenants,
  useSetAcademySuspended,
} from "@academorix/api/react";
import { ACADEMY_PLANS, isAcademyPlanId } from "@academorix/domain";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import {
  AlertDialog,
  Button,
  Description,
  FieldError,
  Label,
  SearchField,
  TextArea,
  TextField,
} from "@heroui/react";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { BillingLabel, LifecycleChip } from "@/components/academy-state";
import { matchesAcademy } from "@/lib/filter";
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
import { Choice, Empty, LoadError, Loading, PageHeader } from "@/ui";

/*
 * Academies (ADR-0015 module 1, feedback #62): every academy with its lifecycle (Setting up →
 * Live → Suspended / Closing) and, separately, its billing state (Trial / Active / Past due /
 * Read-only / Cancelling), plan, usage against the plan's limits, country and age — counts only,
 * never a person. A row opens the academy's page; suspend / reinstate stay one click away here.
 */
export function TenantsScreen() {
  const { t, format } = useI18n();
  const q = useOperatorTenants();
  const subs = useOperatorSubscriptions();
  const [search, setSearch] = useState("");
  const [lifecycle, setLifecycle] = useState<Lifecycle | "all">("all");
  const [billing, setBilling] = useState<Billing | "all">("all");
  const [target, setTarget] = useState<OperatorTenant | null>(null);
  const byTenant = useMemo(
    () => subscriptionsByTenant(subs.data?.subscriptions ?? []),
    [subs.data],
  );
  const rows = useMemo(
    () =>
      (q.data ?? []).filter(
        (a) =>
          matchesAcademy(search, a) &&
          matchesStates(a, byTenant.get(a.id) ?? null, { lifecycle, billing }),
      ),
    [q.data, search, lifecycle, billing, byTenant],
  );
  const ratio = (used: number | null, limit: number | null) =>
    `${used === null ? "—" : format.number(used)}${limit === null ? "" : ` / ${format.number(limit)}`}`;

  const columns: DataGridColumn<OperatorTenant>[] = [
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
    { id: "created", header: t("ops.tenants.col.created"), cell: (a) => format.date(a.createdAt) },
    {
      id: "actions",
      header: t("ops.tenants.col.actions"),
      align: "end",
      // Only active ⇄ suspended (tenancy refuses the rest): no button for closing / setup.
      cell: (a) =>
        a.status === "active" || a.status === "suspended" ? (
          <Button
            aria-label={t(
              a.status === "active" ? "ops.tenants.suspendOf" : "ops.tenants.reinstateOf",
              {
                name: a.name,
              },
            )}
            size="sm"
            variant={a.status === "active" ? "danger-soft" : "secondary"}
            onPress={() => setTarget(a)}
          >
            {t(a.status === "active" ? "ops.tenants.suspend" : "ops.tenants.reinstate")}
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t("ops.tenants.title")}>
        <SearchField className="w-full sm:w-72" name="search" value={search} onChange={setSearch}>
          <Label className="sr-only">{t("ops.tenants.search")}</Label>
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input placeholder={t("ops.tenants.search")} />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
      </PageHeader>
      <div className="flex flex-wrap gap-x-6 gap-y-3">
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
      </div>
      {subs.isError ? (
        <p className="text-xs text-muted">{t("ops.dash.attention.billingMissing")}</p>
      ) : null}
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError onRetry={() => void q.refetch()} />
      ) : rows.length === 0 ? (
        <Empty>{t("ops.tenants.empty")}</Empty>
      ) : (
        <DataGrid<OperatorTenant>
          aria-label={t("ops.tenants.title")}
          columns={columns}
          contentClassName="min-w-[1180px]"
          data={rows}
          getRowId={(a) => a.id}
          scrollContainerClassName="overflow-auto"
          variant="secondary"
        />
      )}
      <SuspendDialog academy={target} onClose={() => setTarget(null)} />
    </div>
  );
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
  const missing = !reason.trim();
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
    <AlertDialog.Backdrop isOpen={!!academy} onOpenChange={(open) => (open ? null : close())}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[460px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status={suspend ? "danger" : "accent"} />
            <AlertDialog.Heading>
              {t(suspend ? "ops.tenants.suspendTitle" : "ops.tenants.reinstateTitle", {
                name: academy?.name ?? "",
              })}
            </AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">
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
              <TextArea className="w-full" maxLength={500} rows={3} />
              <Description>{t("ops.tenants.reasonHint")}</Description>
              <FieldError>{t("ops.tenants.reasonRequired")}</FieldError>
            </TextField>
            {change.isError ? (
              <p className="text-sm text-danger" role="alert">
                {t("ops.state.error")}
              </p>
            ) : null}
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button slot="close" variant="tertiary">
              {t("ops.tenants.cancel")}
            </Button>
            <Button
              isPending={change.isPending}
              variant={suspend ? "danger" : "primary"}
              onPress={confirm}
            >
              {t(suspend ? "ops.tenants.suspend" : "ops.tenants.reinstate")}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
