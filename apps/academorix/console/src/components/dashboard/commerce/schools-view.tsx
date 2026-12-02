import { CopyValue, Notice, notify, ResourceKpis, SummaryTable } from "@/components/platform";
import { EmptyState } from "@/components/platform/empty-state";
import {
  invoicePdfBytes,
  invoicePdfLang,
  type PayLink,
  type SchoolAccountAthlete,
  type SchoolBillingAccount,
  type SchoolInvoice,
  type SchoolPurchaseOrder,
  type SchoolSplitInput,
} from "@academorix/api";
import {
  useAdminAthletes,
  useAttachBillingAccountAthlete,
  useBillingAccountAthletes,
  useBillingAccounts,
  useCreateInvoicePaymentLink,
  useDetachBillingAccountAthlete,
  useInvoicePdf,
  useIssueSchoolInvoice,
  useIssueSchoolSplitCharge,
  useSaveBillingAccount,
  useSavePurchaseOrder,
  useSchoolInvoices,
  useSchoolPurchaseOrders,
  useSchoolSplitQuote,
} from "@academorix/api/react";
import { formatMoney, type Id } from "@academorix/domain";
import { useCan } from "@academorix/tenancy";
import {
  CircleCheck,
  CircleExclamation,
  CircleInfo,
  CircleXmark,
  Clock,
  Plus,
  TrashBin,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useMemo, useState } from "react";
import { Outlet, useNavigate, useParams } from "react-router";

import { useI18n, useT } from "@/components/i18n/i18n";
import { saveFile } from "@/functions/save-file.function";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";

import {
  ConfirmDialog,
  Field,
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type FormField,
  type FormValues,
  type ResourceColumn,
} from "../crud";
import { academyToday } from "../datetime";
import { DrawerFacts, DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate } from "../format";
import { DetailSkeleton, ErrorNote } from "../ui";
import { money, NoAccess, Pill, useCommerceToasts } from "./kit";
import {
  addressFields,
  addressText,
  lineProblems,
  linesForApi,
  readAddress,
  SCHOOL_CURRENCIES,
  shareCurrent,
  usablePurchaseOrders,
  type LineDraft,
} from "./schools-model";

type Translate = ReturnType<typeof useT>;

/*
 * Finance › Schools (ACA-783, P33 / R1-67 "Schools that pay"; boards SchoolBilling,
 * SchoolBillingRecord, SchoolInvoiceNew, SchoolBillingSplit). A school that pays for several
 * children: its billing account (contact, terms, tax number, address), the athletes it pays for
 * with a percent or fixed share, its purchase orders (a hard cap: what each drew and what is left
 * come from the server), its invoices with what is due, a pay link and the PDF, and split charges
 * (one charge divided between the schools and each family, previewed by the server's quote).
 *
 *   /finance/schools                       list · /new create · /split split a charge
 *   /finance/schools/:accountId            the record drawer
 *     edit · athletes/add · purchase-orders/new · purchase-orders/:poId · invoices/new
 *
 * `finance.manage` at the academy root: the server answers every read and write; the screens hide
 * what the role cannot do and show the server's refusal when it says no. Money is integer minor
 * units through `formatMoney`; a split or a drawdown is never worked out here.
 */

const TODAY = () => academyToday();

function useSchoolsCan(): boolean {
  return useCan("finance.manage", null);
}

function StatusPill({ status }: { status: "active" | "archived" }) {
  const t = useT();
  return status === "active" ? (
    <Pill icon={CircleCheck} label={t("console.commerce.schools.status.active")} tone="success" />
  ) : (
    <Pill icon={CircleXmark} label={t("console.commerce.schools.status.archived")} tone="default" />
  );
}

function InvoiceStatusPill({ status }: { status: string }) {
  const t = useT();
  const label = t.dynamic(`console.commerce.schools.invoiceStatus.${status}`, status);
  if (status === "paid") return <Pill icon={CircleCheck} label={label} tone="success" />;
  if (status === "overdue") return <Pill icon={CircleExclamation} label={label} tone="danger" />;
  if (status === "partially_paid") return <Pill icon={Clock} label={label} tone="warning" />;
  if (status === "void") return <Pill icon={CircleXmark} label={label} tone="default" />;
  return <Pill icon={CircleInfo} label={label} tone="accent" />;
}

function shareText(t: Translate, kind: "percent" | "fixed_minor", value: number, currency: string) {
  return kind === "percent"
    ? t("console.commerce.schools.share.percent", { value })
    : t("console.commerce.schools.share.fixed", {
        amount: formatMoney({ amountMinor: value, currency }),
      });
}

// --- the list -------------------------------------------------------------------------------------

const columnsFor = (t: Translate): readonly ResourceColumn<SchoolBillingAccount>[] => [
  {
    id: "name",
    header: t("console.commerce.schools.col.school"),
    isPrimary: true,
    sortable: true,
    value: (r) => r.legalName,
    cell: (r) => <span className="font-semibold">{r.legalName}</span>,
  },
  {
    id: "contact",
    header: t("console.commerce.schools.col.contact"),
    card: "subtitle",
    value: (r) => r.contactName ?? "",
  },
  {
    id: "athletes",
    header: t("console.commerce.schools.col.athletes"),
    align: "end",
    sortable: true,
    card: "field",
    value: (r) => r.athleteCount,
    cell: (r) => <span className="type-data">{r.athleteCount}</span>,
  },
  {
    id: "orders",
    header: t("console.commerce.schools.col.purchaseOrders"),
    align: "end",
    sortable: true,
    value: (r) => r.purchaseOrderCount,
    cell: (r) => <span className="type-data">{r.purchaseOrderCount}</span>,
  },
  {
    id: "terms",
    header: t("console.commerce.schools.col.terms"),
    align: "end",
    sortable: true,
    value: (r) => r.termsDays,
    cell: (r) => t("console.commerce.schools.termsDays", { days: r.termsDays }),
  },
  {
    id: "status",
    header: t("console.commerce.schools.col.status"),
    sortable: true,
    card: "status",
    value: (r) =>
      r.status === "active"
        ? t("console.commerce.schools.status.active")
        : t("console.commerce.schools.status.archived"),
    cell: (r) => <StatusPill status={r.status} />,
  },
];

export function SchoolsView() {
  const t = useT();
  const navigate = useNavigate();
  const can = useSchoolsCan();
  const columns = useMemo(() => columnsFor(t), [t]);
  const list = useBillingAccounts();
  const schools = useResource<SchoolBillingAccount>({
    noun: "school",
    plural: "schools",
    module: "M7",
    list,
  });
  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={schools.rows?.length}
        description={t("console.commerce.schools.description")}
        module="M7"
        primary={
          can
            ? { label: t("console.commerce.schools.new"), onPress: () => void navigate("new") }
            : undefined
        }
        secondary={
          can ? (
            <Button variant="secondary" onPress={() => void navigate("split")}>
              {t("console.commerce.schools.split.open")}
            </Button>
          ) : undefined
        }
        status="live"
        title={t("console.commerce.schools.title")}
      />
      {!can ? <NoAccess what={t("console.commerce.schools.noAccessWhat")} /> : null}
      <ResourceKpis
        items={[
          {
            id: "active",
            label: t("console.commerce.schools.kpi.active"),
            value: (r) => r.filter((x) => x.status === "active").length,
          },
          {
            id: "athletes",
            label: t("console.commerce.schools.kpi.athletes"),
            value: (r) => r.reduce((sum, x) => sum + x.athleteCount, 0),
          },
          {
            id: "orders",
            label: t("console.commerce.schools.kpi.purchaseOrders"),
            value: (r) => r.reduce((sum, x) => sum + x.purchaseOrderCount, 0),
          },
        ]}
        label={t("console.commerce.schools.kpi.label")}
        rows={schools.rows}
      />
      <ResourceTable
        ariaLabel={t("console.commerce.schools.ariaLabel")}
        columns={columns}
        csvFilename="schools"
        empty={{
          title: t("console.commerce.schools.empty.title"),
          description: t("console.commerce.schools.empty.description"),
          pictogram: "invoice",
        }}
        filters={[
          {
            id: "status",
            label: t("console.commerce.schools.col.status"),
            allLabel: t("console.commerce.schools.filter.all"),
            options: [
              { id: "active", label: t("console.commerce.schools.status.active") },
              { id: "archived", label: t("console.commerce.schools.status.archived") },
            ],
            match: (r, v) => r.status === v,
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "name", direction: "ascending" }}
        resource={schools}
        rowActions={[
          {
            id: "open",
            label: t("console.commerce.schools.open"),
            onAction: (r) => void navigate(r.id),
          },
          ...(can
            ? [
                {
                  id: "edit",
                  label: t("console.commerce.schools.edit"),
                  onAction: (r: SchoolBillingAccount) => void navigate(`${r.id}/edit`),
                },
              ]
            : []),
        ]}
        searchPlaceholder={t("console.commerce.schools.search")}
        onView={(r) => void navigate(r.id)}
      />
    </div>
  );
}

// --- create / edit an account ---------------------------------------------------------------------

interface AccountValues {
  [k: string]: unknown;
  legalName: string;
  taxNumber: string;
  currency: string;
  termsDays: number | null;
  status: string;
  contactName: string;
  contactEmail: string;
  street: string;
  buildingNumber: string;
  district: string;
  city: string;
  postalCode: string;
  country: string;
  additionalNumber: string;
}

interface AccountData {
  existing: SchoolBillingAccount | null;
  currency: string;
}

function accountFlow(t: Translate, edit: boolean) {
  const addressSection = t("console.commerce.schools.field.addressSection");
  const contactSection = t("console.commerce.schools.field.contactSection");
  return defineCreateFlow<AccountValues, AccountData>({
    id: edit ? "commerce.school.edit" : "commerce.school",
    resource: "schools",
    tier: "drawer",
    size: "lg",
    module: "M7",
    action: edit ? "edit" : "create",
    title: edit ? t("console.commerce.schools.flow.editTitle") : t("console.commerce.schools.new"),
    description: t("console.commerce.schools.flow.description"),
    submitLabel: edit
      ? t("console.commerce.schools.flow.save")
      : t("console.commerce.schools.flow.create"),
    review: false,
    draft: !edit,
    initialValues: ({ existing: a, currency }) => ({
      legalName: a?.legalName ?? "",
      taxNumber: a?.taxNumber ?? "",
      currency: a?.currency ?? currency,
      termsDays: a?.termsDays ?? 30,
      status: a?.status ?? "active",
      contactName: a?.contactName ?? "",
      contactEmail: a?.contactEmail ?? "",
      ...addressFields(a?.address ?? null),
    }),
    steps: [
      {
        id: "school",
        title: t("console.commerce.schools.col.school"),
        fields: (d) => [
          {
            name: "legalName",
            label: t("console.commerce.schools.field.legalName"),
            kind: "text",
            required: true,
            wide: true,
          },
          {
            name: "taxNumber",
            label: t("console.commerce.schools.field.taxNumber"),
            description: t("console.commerce.schools.field.taxNumberHint"),
            kind: "text",
          },
          {
            name: "currency",
            label: t("console.commerce.schools.field.currency"),
            kind: "select",
            required: true,
            options: [
              ...new Set([d.existing?.currency ?? d.currency, d.currency, ...SCHOOL_CURRENCIES]),
            ].map((c) => ({ id: c, label: c })),
          },
          {
            name: "termsDays",
            label: t("console.commerce.schools.field.terms"),
            description: t("console.commerce.schools.field.termsHint"),
            kind: "number",
            min: 0,
            max: 120,
            required: true,
          },
          ...(edit
            ? [
                {
                  name: "status",
                  label: t("console.commerce.schools.col.status"),
                  description: t("console.commerce.schools.field.statusHint"),
                  kind: "select" as const,
                  options: [
                    { id: "active", label: t("console.commerce.schools.status.active") },
                    { id: "archived", label: t("console.commerce.schools.status.archived") },
                  ],
                },
              ]
            : []),
          {
            name: "contactName",
            label: t("console.commerce.schools.field.contactName"),
            kind: "text",
            section: contactSection,
          },
          {
            name: "contactEmail",
            label: t("console.commerce.schools.field.contactEmail"),
            kind: "email",
            section: contactSection,
          },
          {
            name: "street",
            label: t("console.commerce.schools.field.street"),
            kind: "text",
            wide: true,
            section: addressSection,
            description: t("console.commerce.schools.field.addressHint"),
          },
          {
            name: "buildingNumber",
            label: t("console.commerce.schools.field.buildingNumber"),
            kind: "text",
            section: addressSection,
          },
          {
            name: "additionalNumber",
            label: t("console.commerce.schools.field.additionalNumber"),
            kind: "text",
            section: addressSection,
          },
          {
            name: "district",
            label: t("console.commerce.schools.field.district"),
            kind: "text",
            section: addressSection,
          },
          {
            name: "city",
            label: t("console.commerce.schools.field.city"),
            kind: "text",
            section: addressSection,
          },
          {
            name: "postalCode",
            label: t("console.commerce.schools.field.postalCode"),
            kind: "text",
            section: addressSection,
          },
          {
            name: "country",
            label: t("console.commerce.schools.field.country"),
            description: t("console.commerce.schools.field.countryHint"),
            kind: "text",
            section: addressSection,
          },
        ],
        validate: (v) => {
          const e: Record<string, string> = {};
          if (!v.legalName.trim()) e.legalName = t("console.commerce.schools.error.legalName");
          if (
            v.termsDays === null ||
            !Number.isInteger(v.termsDays) ||
            v.termsDays < 0 ||
            v.termsDays > 120
          )
            e.termsDays = t("console.commerce.schools.error.terms");
          const address = readAddress(v);
          if (address.kind === "partial") e.street = t("console.commerce.schools.error.address");
          if (address.kind === "badCountry")
            e.country = t("console.commerce.schools.error.country");
          return e;
        },
      },
    ],
  });
}

function AccountFlowRoute({ existing }: { existing: SchoolBillingAccount | null | undefined }) {
  const t = useT();
  const { currency } = useAcademyDefaults();
  const save = useSaveBillingAccount();
  const navigate = useNavigate();
  const edit = existing !== null;
  const flow = useMemo(() => accountFlow(t, edit), [t, edit]);
  const data = existing !== undefined ? { existing, currency } : undefined;
  return (
    <CreateFlow
      data={data}
      flow={flow}
      subtitle={existing ? existing.legalName : undefined}
      onSubmit={async (v, { idempotencyKey }) => {
        const address = readAddress(v);
        const saved = await save.mutateAsync({
          ...(existing ? { id: existing.id, version: existing.version } : {}),
          legalName: v.legalName.trim(),
          taxNumber: v.taxNumber.trim(),
          contactName: v.contactName.trim(),
          contactEmail: v.contactEmail.trim(),
          termsDays: v.termsDays ?? 30,
          currency: v.currency,
          status: v.status === "archived" ? "archived" : "active",
          address: address.kind === "complete" ? address.address : null,
          idempotencyKey,
        });
        notify.success(
          existing
            ? t("console.commerce.schools.toast.saved", { name: saved.legalName })
            : t("console.commerce.schools.toast.created", { name: saved.legalName }),
        );
        if (!existing) void navigate(`/finance/schools/${saved.id}`);
      }}
    />
  );
}

export function SchoolCreateRoute() {
  return <AccountFlowRoute existing={null} />;
}

/** The account the route names, from the list (undefined while loading, null when unknown). */
function useRouteAccount(): SchoolBillingAccount | null | undefined {
  const { accountId } = useParams();
  const list = useBillingAccounts();
  if (!list.data) return undefined;
  return list.data.find((a) => a.id === accountId) ?? null;
}

export function SchoolEditRoute() {
  const existing = useRouteAccount();
  // An unknown id opens nothing to edit: the record drawer behind says it was not found.
  if (existing === null) return null;
  return <AccountFlowRoute existing={existing} />;
}

// --- the record -----------------------------------------------------------------------------------

export function SchoolRecordRoute() {
  const t = useT();
  const { accountId } = useParams();
  const list = useBillingAccounts();
  const account = list.data?.find((a) => a.id === accountId) ?? null;
  const title = t("console.commerce.schools.record.title");
  return (
    <RouteDrawer ariaLabel={title} kind="school" size="xl">
      {list.isError ? (
        <ResourceDrawer cancelLabel={t("console.rest.common.close")} title={title}>
          <ErrorNote error={list.error} onRetry={() => void list.refetch()} />
        </ResourceDrawer>
      ) : list.isPending ? (
        <ResourceDrawer cancelLabel={t("console.rest.common.close")} title={title}>
          <DetailSkeleton rows={6} />
        </ResourceDrawer>
      ) : !account ? (
        <ResourceDrawer cancelLabel={t("console.rest.common.close")} title={title}>
          <EmptyState
            title={t("console.commerce.schools.record.notFoundTitle")}
            why={t("console.commerce.schools.record.notFound")}
          />
        </ResourceDrawer>
      ) : (
        <SchoolBody account={account} />
      )}
      <Outlet />
    </RouteDrawer>
  );
}

function SchoolBody({ account }: { account: SchoolBillingAccount }) {
  const t = useT();
  const navigate = useNavigate();
  const can = useSchoolsCan();
  const invoices = useSchoolInvoices(account.id);
  const active = account.status === "active";
  return (
    <ResourceDrawer
      cancelLabel={t("console.rest.common.close")}
      primary={
        can && active
          ? {
              label: t("console.commerce.schools.invoice.new"),
              onPress: () => void navigate("invoices/new"),
            }
          : undefined
      }
      secondary={
        can
          ? [
              {
                label: t("console.commerce.schools.edit"),
                variant: "secondary",
                onPress: () => void navigate("edit"),
              },
            ]
          : undefined
      }
      subtitle={`${account.currency} · ${t("console.commerce.schools.termsDays", { days: account.termsDays })}`}
      title={account.legalName}
    >
      <div className="space-y-6">
        {!active ? (
          <Notice kind="info" title={t("console.commerce.schools.record.archivedNotice")} />
        ) : null}
        <DrawerFacts
          items={[
            {
              label: t("console.commerce.schools.record.outstanding"),
              value: invoices.data ? (
                <span className="type-data">{money(invoices.data.outstanding)}</span>
              ) : (
                "—"
              ),
            },
            {
              label: t("console.commerce.schools.col.status"),
              value: <StatusPill status={account.status} />,
            },
            {
              label: t("console.commerce.schools.field.taxNumber"),
              value: account.taxNumber ?? t("console.commerce.schools.record.none"),
            },
            {
              label: t("console.commerce.schools.col.contact"),
              value:
                account.contactName || account.contactEmail
                  ? [account.contactName, account.contactEmail].filter(Boolean).join(" · ")
                  : t("console.commerce.schools.record.none"),
            },
            {
              label: t("console.commerce.schools.field.addressSection"),
              value: account.address
                ? addressText(account.address)
                : t("console.commerce.schools.record.noAddress"),
              wide: true,
            },
          ]}
        />
        <AthletesSection account={account} can={can && active} />
        <PurchaseOrdersSection account={account} can={can} />
        <InvoicesSection account={account} />
      </div>
    </ResourceDrawer>
  );
}

function AthletesSection({ account, can }: { account: SchoolBillingAccount; can: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const shares = useBillingAccountAthletes(account.id);
  const athletes = useAdminAthletes();
  const detach = useDetachBillingAccountAthlete();
  const { toastError } = useCommerceToasts();
  const [leaving, setLeaving] = useState<SchoolAccountAthlete | null>(null);
  const nameOf = (id: string) => {
    const a = athletes.data?.find((x) => x.athlete.id === id)?.athlete;
    return a ? `${a.firstName} ${a.lastName}` : t("console.commerce.schools.record.unknownAthlete");
  };
  const today = TODAY();
  return (
    <DrawerSection
      action={
        can ? (
          <Button size="sm" variant="secondary" onPress={() => void navigate("athletes/add")}>
            <Plus aria-hidden className="size-4" />
            {t("console.commerce.schools.athletes.add")}
          </Button>
        ) : undefined
      }
      title={t("console.commerce.schools.athletes.title")}
    >
      {shares.isError ? (
        <ErrorNote error={shares.error} onRetry={() => void shares.refetch()} />
      ) : !shares.data ? (
        <DetailSkeleton rows={3} />
      ) : !shares.data.length ? (
        <EmptyState
          title={t("console.commerce.schools.athletes.emptyTitle")}
          why={t("console.commerce.schools.athletes.empty")}
        />
      ) : (
        <SummaryTable
          caption={t("console.commerce.schools.athletes.title")}
          columns={[
            {
              id: "athlete",
              header: t("console.commerce.schools.col.athlete"),
              cell: (r) => nameOf(r.athleteId),
            },
            {
              id: "share",
              header: t("console.commerce.schools.col.share"),
              cell: (r) => shareText(t, r.splitKind, r.splitValue, account.currency),
            },
            {
              id: "dates",
              header: t("console.commerce.schools.col.dates"),
              cell: (r) =>
                r.validTo
                  ? t("console.commerce.schools.dates.range", {
                      from: formatDate(r.validFrom),
                      to: formatDate(r.validTo),
                    })
                  : t("console.commerce.schools.dates.from", { from: formatDate(r.validFrom) }),
            },
            {
              id: "now",
              header: t("console.commerce.schools.col.now"),
              cell: (r) =>
                shareCurrent(r, today) ? (
                  <Pill
                    icon={CircleCheck}
                    label={t("console.commerce.schools.athletes.current")}
                    tone="success"
                  />
                ) : (
                  <Pill
                    icon={Clock}
                    label={t("console.commerce.schools.athletes.notCurrent")}
                    tone="default"
                  />
                ),
            },
            ...(can
              ? [
                  {
                    id: "remove",
                    header: t("console.commerce.schools.col.actions"),
                    align: "end" as const,
                    cell: (r: SchoolAccountAthlete) => (
                      <Button
                        aria-label={t("console.commerce.schools.athletes.removeOne", {
                          name: nameOf(r.athleteId),
                        })}
                        isIconOnly
                        size="sm"
                        variant="ghost"
                        onPress={() => setLeaving(r)}
                      >
                        <TrashBin aria-hidden className="size-4" />
                      </Button>
                    ),
                  },
                ]
              : []),
          ]}
          getRowId={(r) => `${r.athleteId}:${r.validFrom}`}
          minWidth={520}
          rows={shares.data}
        />
      )}
      <ConfirmDialog
        isOpen={leaving !== null}
        spec={
          leaving
            ? {
                title: t("console.commerce.schools.athletes.removeTitle", {
                  name: nameOf(leaving.athleteId),
                }),
                body: t("console.commerce.schools.athletes.removeBody", {
                  school: account.legalName,
                }),
                confirmLabel: t("console.commerce.schools.athletes.remove"),
                tone: "danger",
              }
            : null
        }
        onConfirm={async () => {
          if (!leaving) return;
          try {
            await detach.mutateAsync({
              accountId: account.id,
              athleteId: leaving.athleteId,
              validFrom: leaving.validFrom,
            });
            notify.success(t("console.commerce.schools.athletes.removed"));
          } catch (e) {
            toastError(e, t("console.commerce.schools.athletes.removeFailed"));
          }
          setLeaving(null);
        }}
        onOpenChange={(open) => {
          if (!open) setLeaving(null);
        }}
      />
    </DrawerSection>
  );
}

function PurchaseOrdersSection({ account, can }: { account: SchoolBillingAccount; can: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const orders = useSchoolPurchaseOrders(account.id);
  const m = (minor: number | null) =>
    minor === null
      ? t("console.commerce.schools.po.noLimit")
      : formatMoney({ amountMinor: minor, currency: account.currency });
  return (
    <DrawerSection
      action={
        can && account.status === "active" ? (
          <Button
            size="sm"
            variant="secondary"
            onPress={() => void navigate("purchase-orders/new")}
          >
            <Plus aria-hidden className="size-4" />
            {t("console.commerce.schools.po.new")}
          </Button>
        ) : undefined
      }
      title={t("console.commerce.schools.po.title")}
    >
      <p className="type-small text-muted">{t("console.commerce.schools.po.capHint")}</p>
      {orders.isError ? (
        <ErrorNote error={orders.error} onRetry={() => void orders.refetch()} />
      ) : !orders.data ? (
        <DetailSkeleton rows={3} />
      ) : !orders.data.length ? (
        <EmptyState
          title={t("console.commerce.schools.po.empty")}
          why={t("console.commerce.schools.po.emptyWhy")}
        />
      ) : (
        <SummaryTable
          caption={t("console.commerce.schools.po.title")}
          columns={[
            {
              id: "number",
              header: t("console.commerce.schools.col.number"),
              cell: (r) => <span className="type-data">{r.number}</span>,
            },
            {
              id: "limit",
              header: t("console.commerce.schools.col.limit"),
              align: "end",
              cell: (r) => m(r.capMinor),
            },
            {
              id: "drawn",
              header: t("console.commerce.schools.col.drawn"),
              align: "end",
              cell: (r) => m(r.drawnMinor),
            },
            {
              id: "left",
              header: t("console.commerce.schools.col.left"),
              align: "end",
              cell: (r) => m(r.remainingMinor),
            },
            {
              id: "dates",
              header: t("console.commerce.schools.col.dates"),
              cell: (r) =>
                r.validTo
                  ? t("console.commerce.schools.dates.range", {
                      from: formatDate(r.validFrom),
                      to: formatDate(r.validTo),
                    })
                  : t("console.commerce.schools.dates.from", { from: formatDate(r.validFrom) }),
            },
            {
              id: "status",
              header: t("console.commerce.schools.col.status"),
              cell: (r) =>
                r.status === "open" ? (
                  <Pill
                    icon={CircleCheck}
                    label={t("console.commerce.schools.po.open")}
                    tone="success"
                  />
                ) : (
                  <Pill
                    icon={CircleXmark}
                    label={t("console.commerce.schools.po.closed")}
                    tone="default"
                  />
                ),
            },
            ...(can
              ? [
                  {
                    id: "edit",
                    header: t("console.commerce.schools.col.actions"),
                    align: "end" as const,
                    cell: (r: SchoolPurchaseOrder) => (
                      <Button
                        aria-label={t("console.commerce.schools.po.editOne", { number: r.number })}
                        size="sm"
                        variant="ghost"
                        onPress={() => void navigate(`purchase-orders/${r.id}`)}
                      >
                        {t("console.commerce.schools.edit")}
                      </Button>
                    ),
                  },
                ]
              : []),
          ]}
          getRowId={(r) => r.id}
          minWidth={640}
          rows={orders.data}
        />
      )}
    </DrawerSection>
  );
}

function InvoicesSection({ account }: { account: SchoolBillingAccount }) {
  const t = useT();
  const { locale } = useI18n();
  const invoices = useSchoolInvoices(account.id);
  const mint = useCreateInvoicePaymentLink();
  const pdf = useInvoicePdf();
  const { toastError } = useCommerceToasts();
  const [link, setLink] = useState<{ number: string; link: PayLink } | null>(null);
  const payLink = async (r: SchoolInvoice) => {
    try {
      setLink({
        number: r.number,
        // the hook adds a fresh idempotency key per press (each press mints a new link)
        link: await mint.mutateAsync({ invoiceId: r.invoiceId }),
      });
    } catch (e) {
      toastError(e, t("console.commerce.schools.invoice.linkFailed"));
    }
  };
  const download = (r: SchoolInvoice) =>
    void pdf
      .mutateAsync({ invoiceId: r.invoiceId, lang: invoicePdfLang(locale) })
      .then((f) => saveFile(f.filename, new Blob([invoicePdfBytes(f)], { type: f.contentType })))
      .catch((e: unknown) => toastError(e, t("console.commerce.schools.invoice.pdfFailed")));
  return (
    <DrawerSection title={t("console.commerce.schools.invoice.title")}>
      {invoices.isError ? (
        <ErrorNote error={invoices.error} onRetry={() => void invoices.refetch()} />
      ) : !invoices.data ? (
        <DetailSkeleton rows={3} />
      ) : !invoices.data.invoices.length ? (
        <EmptyState
          title={t("console.commerce.schools.invoice.empty")}
          why={t("console.commerce.schools.invoice.emptyWhy")}
        />
      ) : (
        <SummaryTable
          caption={t("console.commerce.schools.invoice.title")}
          columns={[
            {
              id: "number",
              header: t("console.commerce.schools.col.number"),
              cell: (r) => (
                <Button
                  aria-label={t("console.commerce.schools.invoice.download", { number: r.number })}
                  className="type-data h-auto min-w-0 p-0 underline"
                  isPending={pdf.isPending}
                  size="sm"
                  variant="ghost"
                  onPress={() => download(r)}
                >
                  {r.number}
                </Button>
              ),
            },
            {
              id: "kind",
              header: t("console.commerce.schools.col.kind"),
              cell: (r) =>
                r.kind === "split"
                  ? t("console.commerce.schools.invoice.kindSplit", { count: r.athleteCount })
                  : t("console.commerce.schools.invoice.kindDirect"),
            },
            {
              id: "due",
              header: t("console.commerce.schools.col.dueOn"),
              cell: (r) => formatDate(r.dueOn),
            },
            {
              id: "po",
              header: t("console.commerce.schools.col.purchaseOrder"),
              cell: (r) => r.purchaseOrderNumber ?? "—",
            },
            {
              id: "total",
              header: t("console.commerce.schools.col.total"),
              align: "end",
              cell: (r) => money(r.total),
            },
            {
              id: "owed",
              header: t("console.commerce.schools.col.amountDue"),
              align: "end",
              cell: (r) => money(r.amountDue),
            },
            {
              id: "status",
              header: t("console.commerce.schools.col.status"),
              cell: (r) => <InvoiceStatusPill status={r.status} />,
            },
            {
              id: "link",
              header: t("console.commerce.schools.col.actions"),
              align: "end",
              cell: (r) =>
                r.amountDue.amountMinor > 0 && r.status !== "void" ? (
                  <Button
                    aria-label={t("console.commerce.schools.invoice.linkOne", { number: r.number })}
                    isPending={mint.isPending}
                    size="sm"
                    variant="ghost"
                    onPress={() => void payLink(r)}
                  >
                    {t("console.commerce.schools.invoice.link")}
                  </Button>
                ) : null,
            },
          ]}
          getRowId={(r) => r.invoiceId}
          minWidth={760}
          rows={invoices.data.invoices}
          totals={[
            {
              id: "outstanding",
              label: t("console.commerce.schools.record.outstanding"),
              value: money(invoices.data.outstanding),
              tone: "strong",
            },
          ]}
        />
      )}
      {link ? (
        <div className="space-y-2 rounded-surface border border-separator p-3">
          <p className="type-small text-muted">
            {t("console.commerce.schools.invoice.linkReady", {
              number: link.number,
              date: formatDate(link.link.expiresAt.slice(0, 10)),
            })}
          </p>
          <CopyValue
            label={t("console.commerce.schools.invoice.linkAddress")}
            value={link.link.url}
          />
        </div>
      ) : null}
    </DrawerSection>
  );
}

// --- attach an athlete ----------------------------------------------------------------------------

interface AttachValues {
  [k: string]: unknown;
  athleteId: string | null;
  splitKind: string;
  percent: number | null;
  fixedMinor: number | null;
  validFrom: string | null;
  validTo: string | null;
}

interface AttachData {
  account: SchoolBillingAccount;
  athletes: readonly { id: Id<"athlete">; name: string }[];
}

function attachFlow(t: Translate) {
  return defineCreateFlow<AttachValues, AttachData>({
    id: "commerce.school.athlete",
    resource: "schools",
    tier: "drawer",
    module: "M7",
    action: "create",
    title: t("console.commerce.schools.athletes.add"),
    description: t("console.commerce.schools.athletes.addDescription"),
    submitLabel: t("console.commerce.schools.athletes.addSubmit"),
    review: false,
    draft: false,
    initialValues: () => ({
      athleteId: null,
      splitKind: "percent",
      percent: 100,
      fixedMinor: null,
      validFrom: TODAY(),
      validTo: null,
    }),
    steps: [
      {
        id: "share",
        title: t("console.commerce.schools.col.share"),
        fields: (d, v) => [
          {
            name: "athleteId",
            label: t("console.commerce.schools.col.athlete"),
            kind: "select",
            required: true,
            wide: true,
            options: d.athletes.map((a) => ({ id: a.id, label: a.name })),
          },
          {
            name: "splitKind",
            label: t("console.commerce.schools.field.splitKind"),
            kind: "select",
            required: true,
            options: [
              { id: "percent", label: t("console.commerce.schools.field.splitPercent") },
              { id: "fixed_minor", label: t("console.commerce.schools.field.splitFixed") },
            ],
          },
          v.splitKind === "fixed_minor"
            ? {
                name: "fixedMinor",
                label: t("console.commerce.schools.field.fixedAmount"),
                description: t("console.commerce.schools.field.fixedHint"),
                kind: "money",
                currency: d.account.currency,
                required: true,
              }
            : {
                name: "percent",
                label: t("console.commerce.schools.field.percent"),
                description: t("console.commerce.schools.field.percentHint"),
                kind: "number",
                min: 1,
                max: 100,
                required: true,
              },
          {
            name: "validFrom",
            label: t("console.commerce.schools.field.validFrom"),
            kind: "date",
            required: true,
          },
          {
            name: "validTo",
            label: t("console.commerce.schools.field.validTo"),
            description: t("console.commerce.schools.field.validToHint"),
            kind: "date",
          },
        ],
        validate: (v) => {
          const e: Record<string, string> = {};
          if (v.splitKind === "percent") {
            if (
              v.percent === null ||
              !Number.isInteger(v.percent) ||
              v.percent < 1 ||
              v.percent > 100
            )
              e.percent = t("console.commerce.schools.error.percent");
          } else if (
            v.fixedMinor === null ||
            !Number.isSafeInteger(v.fixedMinor) ||
            v.fixedMinor <= 0
          )
            e.fixedMinor = t("console.commerce.schools.error.fixed");
          if (v.validFrom && v.validTo && v.validTo < v.validFrom)
            e.validTo = t("console.commerce.schools.error.dates");
          return e;
        },
      },
    ],
  });
}

export function SchoolAthleteAddRoute() {
  const t = useT();
  const account = useRouteAccount();
  const athletes = useAdminAthletes();
  const attach = useAttachBillingAccountAthlete();
  const flow = useMemo(() => attachFlow(t), [t]);
  if (account === null) return null;
  const data =
    account && athletes.data
      ? {
          account,
          athletes: athletes.data.map((a) => ({
            id: a.athlete.id,
            name: `${a.athlete.firstName} ${a.athlete.lastName}`,
          })),
        }
      : undefined;
  return (
    <CreateFlow
      data={data}
      flow={flow}
      subtitle={account?.legalName}
      onSubmit={async (v, { idempotencyKey }) => {
        const athlete = data?.athletes.find((a) => a.id === v.athleteId);
        if (!account || !athlete || !v.validFrom) return;
        const fixed = v.splitKind === "fixed_minor";
        await attach.mutateAsync({
          accountId: account.id,
          athleteId: athlete.id,
          splitKind: fixed ? "fixed_minor" : "percent",
          splitValue: (fixed ? v.fixedMinor : v.percent) ?? 0,
          validFrom: v.validFrom,
          validTo: v.validTo,
          idempotencyKey,
        });
        notify.success(t("console.commerce.schools.athletes.added", { name: athlete.name }));
      }}
    />
  );
}

// --- purchase orders ------------------------------------------------------------------------------

interface PoValues {
  [k: string]: unknown;
  number: string;
  capMinor: number | null;
  validFrom: string | null;
  validTo: string | null;
  status: string;
}

interface PoData {
  account: SchoolBillingAccount;
  existing: SchoolPurchaseOrder | null;
}

function poFlow(t: Translate, edit: boolean) {
  return defineCreateFlow<PoValues, PoData>({
    id: edit ? "commerce.school.po.edit" : "commerce.school.po",
    resource: "schools",
    tier: "drawer",
    module: "M7",
    action: edit ? "edit" : "create",
    title: edit ? t("console.commerce.schools.po.editTitle") : t("console.commerce.schools.po.new"),
    description: t("console.commerce.schools.po.capHint"),
    submitLabel: edit
      ? t("console.commerce.schools.flow.save")
      : t("console.commerce.schools.po.create"),
    review: false,
    draft: false,
    initialValues: ({ existing: p }) => ({
      number: p?.number ?? "",
      capMinor: p?.capMinor ?? null,
      validFrom: p?.validFrom ?? TODAY(),
      validTo: p?.validTo ?? null,
      status: p?.status ?? "open",
    }),
    steps: [
      {
        id: "order",
        title: t("console.commerce.schools.po.title"),
        fields: (d) => [
          {
            name: "number",
            label: t("console.commerce.schools.col.number"),
            description: t("console.commerce.schools.po.numberHint"),
            kind: "text",
            required: true,
          },
          {
            name: "capMinor",
            label: t("console.commerce.schools.col.limit"),
            description: t("console.commerce.schools.po.limitHint"),
            kind: "money",
            currency: d.account.currency,
          },
          {
            name: "validFrom",
            label: t("console.commerce.schools.field.validFrom"),
            kind: "date",
            required: true,
          },
          {
            name: "validTo",
            label: t("console.commerce.schools.field.validTo"),
            description: t("console.commerce.schools.field.validToHint"),
            kind: "date",
          },
          ...(edit
            ? [
                {
                  name: "status",
                  label: t("console.commerce.schools.col.status"),
                  kind: "select" as const,
                  options: [
                    { id: "open", label: t("console.commerce.schools.po.open") },
                    { id: "closed", label: t("console.commerce.schools.po.closed") },
                  ],
                },
              ]
            : []),
        ],
        validate: (v, d) => {
          const e: Record<string, string> = {};
          if (!v.number.trim()) e.number = t("console.commerce.schools.error.poNumber");
          if (v.capMinor !== null && (!Number.isSafeInteger(v.capMinor) || v.capMinor < 0))
            e.capMinor = t("console.commerce.schools.error.limit");
          else if (v.capMinor !== null && d.existing && v.capMinor < d.existing.drawnMinor)
            e.capMinor = t("console.commerce.schools.error.limitBelowDrawn", {
              drawn: formatMoney({
                amountMinor: d.existing.drawnMinor,
                currency: d.account.currency,
              }),
            });
          if (v.validFrom && v.validTo && v.validTo < v.validFrom)
            e.validTo = t("console.commerce.schools.error.dates");
          return e;
        },
      },
    ],
  });
}

function PoFlowRoute({ edit }: { edit: boolean }) {
  const t = useT();
  const { poId } = useParams();
  const account = useRouteAccount();
  const orders = useSchoolPurchaseOrders(account?.id ?? null);
  const save = useSavePurchaseOrder();
  const flow = useMemo(() => poFlow(t, edit), [t, edit]);
  if (account === null) return null;
  const existing = edit ? (orders.data?.find((p) => p.id === poId) ?? null) : null;
  const data = account && (!edit || orders.data) ? { account, existing } : undefined;
  return (
    <CreateFlow
      data={data}
      flow={flow}
      subtitle={existing ? existing.number : account?.legalName}
      onSubmit={async (v, { idempotencyKey }) => {
        if (!account || !v.validFrom) return;
        const saved = await save.mutateAsync({
          accountId: account.id,
          ...(existing ? { purchaseOrderId: existing.id, version: existing.version } : {}),
          number: v.number.trim(),
          capMinor: v.capMinor,
          validFrom: v.validFrom,
          validTo: v.validTo,
          status: v.status === "closed" ? "closed" : "open",
          idempotencyKey,
        });
        notify.success(t("console.commerce.schools.po.saved", { number: saved.number }));
      }}
    />
  );
}

export function SchoolPurchaseOrderNewRoute() {
  return <PoFlowRoute edit={false} />;
}

export function SchoolPurchaseOrderEditRoute() {
  return <PoFlowRoute edit />;
}

// --- a new school invoice -------------------------------------------------------------------------

interface InvoiceValues {
  [k: string]: unknown;
  scopeId: string | null;
  purchaseOrderId: string | null;
  notes: string;
  lines: LineDraft[];
}

interface InvoiceData {
  account: SchoolBillingAccount;
  orders: readonly SchoolPurchaseOrder[];
}

/** A line's React key: only unique within the page, never sent to the API. */
let lineSeq = 0;
const newLine = (): LineDraft => ({
  key: `line-${(lineSeq += 1)}`,
  description: "",
  quantity: 1,
  unitMinor: null,
});

function LinesEditor({
  values,
  data,
  set,
  errors,
  showErrors,
}: {
  values: InvoiceValues;
  data: InvoiceData;
  set: (name: "lines", value: LineDraft[]) => void;
  errors: Readonly<Record<string, string>>;
  showErrors: boolean;
}) {
  const t = useT();
  const update = (key: string, patch: Partial<LineDraft>) =>
    set(
      "lines",
      values.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)),
    );
  const lineFields: readonly FormField<FormValues>[] = [
    {
      name: "description",
      label: t("console.commerce.schools.invoice.lineDescription"),
      kind: "text",
      required: true,
    },
    {
      name: "quantity",
      label: t("console.commerce.schools.invoice.lineQuantity"),
      kind: "number",
      min: 1,
      max: 1000,
      required: true,
    },
    {
      name: "unitMinor",
      label: t("console.commerce.schools.invoice.linePrice"),
      kind: "money",
      currency: data.account.currency,
      required: true,
    },
  ];
  const valueOf = (l: LineDraft, name: string) =>
    name === "description" ? l.description : name === "quantity" ? l.quantity : l.unitMinor;
  const change = (l: LineDraft, name: string, value: unknown) => {
    if (name === "description")
      update(l.key, { description: typeof value === "string" ? value : "" });
    else if (name === "quantity")
      update(l.key, { quantity: typeof value === "number" ? value : null });
    else update(l.key, { unitMinor: typeof value === "number" ? value : null });
  };
  return (
    <div className="space-y-3">
      <p className="type-label text-muted">{t("console.commerce.schools.invoice.linesCaption")}</p>
      {values.lines.map((l, i) => (
        <fieldset
          key={l.key}
          aria-label={t("console.commerce.schools.invoice.lineN", { n: i + 1 })}
          className="grid grid-cols-1 gap-3 rounded-surface border border-separator p-3 sm:grid-cols-[1fr_7rem_10rem_auto]"
        >
          {lineFields.map((f) => (
            <Field
              key={f.name}
              error={showErrors ? errors[`${l.key}.${f.name}`] : undefined}
              field={f}
              value={valueOf(l, f.name)}
              onBlur={() => {}}
              onChange={(value) => change(l, f.name, value)}
            />
          ))}
          <Button
            aria-label={t("console.commerce.schools.invoice.removeLine", { n: i + 1 })}
            className="self-end"
            isDisabled={values.lines.length === 1}
            isIconOnly
            size="sm"
            variant="ghost"
            onPress={() =>
              set(
                "lines",
                values.lines.filter((x) => x.key !== l.key),
              )
            }
          >
            <TrashBin aria-hidden className="size-4" />
          </Button>
        </fieldset>
      ))}
      {showErrors && errors.lines ? <p className="type-small text-danger">{errors.lines}</p> : null}
      <Button
        isDisabled={values.lines.length >= 50}
        size="sm"
        variant="secondary"
        onPress={() => set("lines", [...values.lines, newLine()])}
      >
        <Plus aria-hidden className="size-4" />
        {t("console.commerce.schools.invoice.addLine")}
      </Button>
      <p className="type-small text-muted">{t("console.commerce.schools.invoice.vatHint")}</p>
    </div>
  );
}

function invoiceFlow(t: Translate) {
  return defineCreateFlow<InvoiceValues, InvoiceData>({
    id: "commerce.school.invoice",
    resource: "schools",
    tier: "drawer",
    size: "lg",
    module: "M7",
    action: "create",
    title: t("console.commerce.schools.invoice.new"),
    description: t("console.commerce.schools.invoice.description"),
    submitLabel: t("console.commerce.schools.invoice.issue"),
    review: true,
    draft: false,
    initialValues: () => ({ scopeId: null, purchaseOrderId: null, notes: "", lines: [newLine()] }),
    steps: [
      {
        id: "invoice",
        title: t("console.commerce.schools.invoice.title"),
        fields: (d) => [
          {
            name: "scopeId",
            label: t("console.commerce.schools.field.issuingBranch"),
            description: t("console.commerce.schools.field.issuingBranchHint"),
            kind: "scope",
            required: true,
            wide: true,
          },
          {
            name: "purchaseOrderId",
            label: t("console.commerce.schools.col.purchaseOrder"),
            description: t("console.commerce.schools.invoice.poHint"),
            kind: "select",
            options: [
              { id: "", label: t("console.commerce.schools.invoice.noPo") },
              ...usablePurchaseOrders(d.orders, TODAY()).map((p) => ({
                id: p.id,
                label:
                  p.remainingMinor === null
                    ? p.number
                    : t("console.commerce.schools.invoice.poOption", {
                        number: p.number,
                        left: formatMoney({
                          amountMinor: p.remainingMinor,
                          currency: d.account.currency,
                        }),
                      }),
              })),
            ],
            wide: true,
          },
          {
            name: "notes",
            label: t("console.commerce.schools.invoice.notes"),
            kind: "textarea",
            wide: true,
          },
        ],
        render: ({ values, data, set, errors, showErrors }) => (
          <LinesEditor
            data={data}
            errors={errors}
            set={set}
            showErrors={showErrors}
            values={values}
          />
        ),
        validate: (v) => {
          const e: Record<string, string> = {};
          const problems = lineProblems(v.lines);
          if (problems.empty) e.lines = t("console.commerce.schools.error.noLines");
          for (const [key, problem] of Object.entries(problems.byKey)) {
            const field =
              problem === "description"
                ? "description"
                : problem === "quantity"
                  ? "quantity"
                  : "unitMinor";
            e[`${key}.${field}`] = t.dynamic(
              `console.commerce.schools.error.line.${problem}`,
              problem,
            );
          }
          if ((v.notes ?? "").length > 1000) e.notes = t("console.commerce.schools.error.notes");
          return e;
        },
        summarize: (v, d) => [
          ...v.lines.map((l, i) => ({
            label: t("console.commerce.schools.invoice.lineN", { n: i + 1 }),
            value: `${l.description.trim()} · ${l.quantity ?? 0} × ${formatMoney({
              amountMinor: l.unitMinor ?? 0,
              currency: d.account.currency,
            })}`,
          })),
          {
            label: t("console.commerce.schools.field.terms"),
            value: t("console.commerce.schools.termsDays", { days: d.account.termsDays }),
          },
        ],
      },
    ],
  });
}

export function SchoolInvoiceNewRoute() {
  const t = useT();
  const account = useRouteAccount();
  const orders = useSchoolPurchaseOrders(account?.id ?? null);
  const issue = useIssueSchoolInvoice();
  const flow = useMemo(() => invoiceFlow(t), [t]);
  if (account === null) return null;
  const data = account && orders.data ? { account, orders: orders.data } : undefined;
  return (
    <CreateFlow
      data={data}
      flow={flow}
      subtitle={account?.legalName}
      onSubmit={async (v, { idempotencyKey }) => {
        if (!account || !v.scopeId) return;
        const inv = await issue.mutateAsync({
          accountId: account.id,
          scopeId: v.scopeId,
          lines: linesForApi(v.lines),
          purchaseOrderId: v.purchaseOrderId || null,
          notes: v.notes.trim() || null,
          idempotencyKey,
        });
        notify.success(t("console.commerce.schools.invoice.issued", { number: inv.number }), {
          description: `${account.legalName} · ${money(inv.total)}`,
        });
      }}
    />
  );
}

// --- split a charge -------------------------------------------------------------------------------

interface SplitValues {
  [k: string]: unknown;
  description: string;
  currency: string;
  amountMinor: number | null;
  athleteIds: readonly string[];
  scopeId: string | null;
  onDay: string | null;
  familyDueOn: string | null;
  purchaseOrders: Readonly<Record<string, string>>;
}

interface SplitData {
  currency: string;
  athletes: readonly { id: Id<"athlete">; name: string }[];
}

function splitInput(v: SplitValues, d: SplitData): SchoolSplitInput | null {
  if (!v.description.trim() || v.amountMinor === null || v.amountMinor <= 0) return null;
  const athletes = d.athletes.filter((a) => v.athleteIds.includes(a.id));
  if (!athletes.length) return null;
  return {
    description: v.description.trim(),
    amountMinor: v.amountMinor,
    currency: v.currency,
    athletes: athletes.map((a) => ({ athleteId: a.id })),
    onDay: v.onDay,
  };
}

function AccountPoPicker({
  accountId,
  accountName,
  value,
  onChange,
}: {
  accountId: string;
  accountName: string;
  value: string;
  onChange: (poId: string) => void;
}) {
  const t = useT();
  const orders = useSchoolPurchaseOrders(accountId);
  const usable = usablePurchaseOrders(orders.data ?? [], TODAY());
  if (!usable.length) return null;
  const field: FormField<FormValues> = {
    name: `po-${accountId}`,
    label: t("console.commerce.schools.split.poFor", { school: accountName }),
    kind: "select",
    options: [
      { id: "", label: t("console.commerce.schools.invoice.noPo") },
      ...usable.map((p) => ({ id: p.id, label: p.number })),
    ],
  };
  return (
    <Field
      field={field}
      value={value}
      onBlur={() => {}}
      onChange={(v) => onChange(typeof v === "string" ? v : "")}
    />
  );
}

function SplitPreview({
  values,
  data,
  set,
}: {
  values: SplitValues;
  data: SplitData;
  set: (name: "purchaseOrders", value: Readonly<Record<string, string>>) => void;
}) {
  const t = useT();
  const input = splitInput(values, data);
  const quote = useSchoolSplitQuote(input);
  if (!input)
    return <p className="type-small text-muted">{t("console.commerce.schools.split.fillFirst")}</p>;
  if (quote.isError) return <ErrorNote error={quote.error} onRetry={() => void quote.refetch()} />;
  if (!quote.data) return <DetailSkeleton rows={4} />;
  const q = quote.data;
  const missing = q.athletes.filter((a) => !a.payerKnown);
  return (
    <div className="space-y-4">
      <p className="type-label text-muted">{t("console.commerce.schools.split.previewCaption")}</p>
      <SummaryTable
        caption={t("console.commerce.schools.split.previewCaption")}
        columns={[
          {
            id: "athlete",
            header: t("console.commerce.schools.col.athlete"),
            cell: (r) => r.athleteName,
          },
          {
            id: "schools",
            header: t("console.commerce.schools.split.schoolsPay"),
            cell: (r) =>
              r.shares.length
                ? r.shares
                    .map(
                      (s) =>
                        `${s.accountName}: ${money(s.share)} (${shareText(t, s.splitKind, s.splitValue, s.share.currency)})`,
                    )
                    .join(" · ")
                : t("console.commerce.schools.split.noShare"),
          },
          {
            id: "family",
            header: t("console.commerce.schools.split.familyPays"),
            align: "end",
            cell: (r) => money(r.family),
          },
        ]}
        getRowId={(r) => r.athleteId}
        minWidth={560}
        rows={q.athletes}
        totals={[
          ...q.accounts.map((a) => ({
            id: a.accountId,
            label: t("console.commerce.schools.split.accountTotal", {
              school: a.accountName,
              count: a.athleteCount,
            }),
            value: money(a.total),
          })),
          {
            id: "family",
            label: t("console.commerce.schools.split.familiesTotal"),
            value: money(q.family),
            tone: "strong" as const,
          },
        ]}
      />
      {missing.length ? (
        <Notice
          kind="warning"
          title={t("console.commerce.schools.split.payerMissing", {
            names: missing.map((a) => a.athleteName).join(", "),
          })}
        />
      ) : null}
      {q.accounts.map((a) => (
        <AccountPoPicker
          key={a.accountId}
          accountId={a.accountId}
          accountName={a.accountName}
          value={values.purchaseOrders[a.accountId] ?? ""}
          onChange={(poId) =>
            set("purchaseOrders", { ...values.purchaseOrders, [a.accountId]: poId })
          }
        />
      ))}
      <p className="type-small text-muted">{t("console.commerce.schools.split.vatHint")}</p>
    </div>
  );
}

function splitFlow(t: Translate) {
  return defineCreateFlow<SplitValues, SplitData>({
    id: "commerce.school.split",
    resource: "schools",
    tier: "focus",
    module: "M7",
    action: "create",
    title: t("console.commerce.schools.split.title"),
    description: t("console.commerce.schools.split.description"),
    submitLabel: t("console.commerce.schools.split.issue"),
    review: true,
    draft: false,
    initialValues: ({ currency }) => ({
      description: "",
      currency,
      amountMinor: null,
      athleteIds: [],
      scopeId: null,
      onDay: null,
      familyDueOn: null,
      purchaseOrders: {},
    }),
    steps: [
      {
        id: "charge",
        title: t("console.commerce.schools.split.chargeStep"),
        fields: (d, v) => [
          {
            name: "description",
            label: t("console.commerce.schools.split.chargeDescription"),
            description: t("console.commerce.schools.split.chargeDescriptionHint"),
            kind: "text",
            required: true,
            wide: true,
          },
          {
            name: "currency",
            label: t("console.commerce.schools.field.currency"),
            kind: "select",
            required: true,
            options: [...new Set([d.currency, ...SCHOOL_CURRENCIES])].map((c) => ({
              id: c,
              label: c,
            })),
          },
          {
            name: "amountMinor",
            label: t("console.commerce.schools.split.amount"),
            description: t("console.commerce.schools.split.amountHint"),
            kind: "money",
            currency: v.currency || d.currency,
            required: true,
          },
          {
            name: "athleteIds",
            label: t("console.commerce.schools.col.athletes"),
            kind: "multiselect",
            required: true,
            wide: true,
            options: d.athletes.map((a) => ({ id: a.id, label: a.name })),
          },
          {
            name: "scopeId",
            label: t("console.commerce.schools.field.issuingBranch"),
            description: t("console.commerce.schools.split.branchHint"),
            kind: "scope",
            required: true,
            wide: true,
          },
          {
            name: "onDay",
            label: t("console.commerce.schools.split.onDay"),
            description: t("console.commerce.schools.split.onDayHint"),
            kind: "date",
          },
          {
            name: "familyDueOn",
            label: t("console.commerce.schools.split.familyDueOn"),
            description: t("console.commerce.schools.split.familyDueOnHint"),
            kind: "date",
          },
        ],
        validate: (v) => {
          const e: Record<string, string> = {};
          if (!v.description.trim())
            e.description = t("console.commerce.schools.error.chargeDescription");
          if (v.amountMinor === null || !Number.isSafeInteger(v.amountMinor) || v.amountMinor <= 0)
            e.amountMinor = t("console.commerce.schools.error.amount");
          if (!v.athleteIds.length) e.athleteIds = t("console.commerce.schools.error.athletes");
          if (v.athleteIds.length > 100)
            e.athleteIds = t("console.commerce.schools.error.tooManyAthletes");
          if (v.familyDueOn && v.familyDueOn < TODAY())
            e.familyDueOn = t("console.commerce.schools.error.familyDueOn");
          return e;
        },
      },
      {
        id: "preview",
        title: t("console.commerce.schools.split.previewStep"),
        render: ({ values, data, set }) => <SplitPreview data={data} set={set} values={values} />,
        summarize: (v) => [
          {
            label: t("console.commerce.schools.split.chargeDescription"),
            value: v.description.trim(),
          },
          {
            label: t("console.commerce.schools.split.amount"),
            value: formatMoney({ amountMinor: v.amountMinor ?? 0, currency: v.currency }),
          },
          {
            label: t("console.commerce.schools.col.athletes"),
            value: String(v.athleteIds.length),
          },
        ],
      },
    ],
  });
}

export function SchoolSplitRoute() {
  const t = useT();
  const { currency } = useAcademyDefaults();
  const athletes = useAdminAthletes();
  const issue = useIssueSchoolSplitCharge();
  const flow = useMemo(() => splitFlow(t), [t]);
  const data = athletes.data
    ? {
        currency,
        athletes: athletes.data.map((a) => ({
          id: a.athlete.id,
          name: `${a.athlete.firstName} ${a.athlete.lastName}`,
        })),
      }
    : undefined;
  return (
    <CreateFlow
      data={data}
      flow={flow}
      onSubmit={async (v, { idempotencyKey }) => {
        const input = data ? splitInput(v, data) : null;
        if (!input || !v.scopeId) return;
        const out = await issue.mutateAsync({
          ...input,
          scopeId: v.scopeId,
          familyDueOn: v.familyDueOn,
          purchaseOrders: Object.entries(v.purchaseOrders)
            .filter(([, poId]) => poId !== "")
            .map(([accountId, purchaseOrderId]) => ({ accountId, purchaseOrderId })),
          idempotencyKey,
        });
        notify.success(
          t("console.commerce.schools.split.issued", {
            schools: out.schoolInvoices.length,
            families: out.familyInvoices.length,
          }),
        );
      }}
    />
  );
}
