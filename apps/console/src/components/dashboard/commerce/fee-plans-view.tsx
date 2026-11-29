import { ResourceKpis } from "@/components/platform";
import { ApiError, isApiError, type FeePlan } from "@academorix/api";
import { useAdminPlans, useCommerceSettings, useUpsertPlan } from "@academorix/api/react";
import { formatMoney, type Cadence } from "@academorix/domain";
import { CircleCheck, CircleXmark } from "@gravity-ui/icons";
import { notify } from "@/components/platform/notify";
import { useMemo, useRef } from "react";
import { useNavigate, useParams } from "react-router";

import { useT } from "@/components/i18n/i18n";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";

import { ResourcePageHeader, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { CreateFlow, defineCreateFlow } from "../flows";
import { bulkToggleConfirm } from "./fee-plans-model";
import { NoAccess, Pill, useCommerceCan, useCommerceToasts } from "./kit";

type Translate = ReturnType<typeof useT>;

/*
 * /finance/memberships/fee-plans — the academy's membership (fee) plans: name, cadence, price,
 * active. /new and /:id open the same CreateFlow drawer (edit mode for an existing plan). The price
 * is whole minor units in the plan's currency (integer, never a float); an inactive plan is kept
 * (existing memberships stay on it) but is no longer offered. Server field errors land on their
 * fields. `discounts.manage` gates the writes; the server answers the same permission.
 */

const CADENCES: readonly Cadence[] = ["monthly", "termly", "annual"];
const CURRENCIES = ["AED", "SAR", "BHD", "OMR", "KWD", "QAR"] as const;

const columnsFor = (t: Translate): readonly ResourceColumn<FeePlan>[] => [
  {
    id: "name",
    header: t("console.commerce.feePlans.col.plan"),
    isPrimary: true,
    sortable: true,
    value: (r) => r.name,
    cell: (r) => <span className="font-semibold">{r.name}</span>,
  },
  {
    id: "cadence",
    header: t("console.commerce.feePlans.col.cadence"),
    sortable: true,
    card: "subtitle",
    value: (r) => t.dynamic(`console.commerce.feePlans.cadence.${r.cadence}`, r.cadence),
  },
  {
    id: "price",
    header: t("console.commerce.feePlans.col.price"),
    align: "end",
    sortable: true,
    card: "field",
    value: (r) => r.price.amountMinor,
    cell: (r) => <span className="type-data">{formatMoney(r.price)}</span>,
  },
  {
    id: "active",
    header: t("console.commerce.feePlans.col.status"),
    sortable: true,
    card: "status",
    value: (r) =>
      r.active ? t("console.commerce.feePlans.active") : t("console.commerce.feePlans.inactive"),
    cell: (r) =>
      r.active ? (
        <Pill icon={CircleCheck} label={t("console.commerce.feePlans.active")} tone="success" />
      ) : (
        <Pill icon={CircleXmark} label={t("console.commerce.feePlans.inactive")} tone="default" />
      ),
  },
];

export function FeePlansView() {
  const t = useT();
  const columns = useMemo(() => columnsFor(t), [t]);
  const navigate = useNavigate();
  const manage = useCommerceCan("discounts.manage");
  const list = useAdminPlans();
  const plans = useResource<FeePlan>({ noun: "plan", plural: "plans", module: "M7", list });
  const upsert = useUpsertPlan();
  const { toastError } = useCommerceToasts();

  // The bare write: the bulk bar runs it per plan and shows one summary toast.
  const flip = (p: FeePlan) =>
    upsert.mutateAsync({
      id: p.id,
      name: p.name,
      cadence: p.cadence,
      price: p.price,
      teamId: p.teamId,
      description: p.description,
      active: !p.active,
    });

  const toggle = async (p: FeePlan) => {
    try {
      await flip(p);
      notify.success(t("console.commerce.feePlans.toast.saved", { name: p.name }));
    } catch (e) {
      toastError(e, t("console.commerce.feePlans.toast.couldntSave"));
    }
  };

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={plans.rows?.length}
        description={t("console.commerce.feePlans.description")}
        module="M7"
        primary={
          manage.can
            ? {
                label: t("console.commerce.feePlans.new"),
                module: "M7",
                onPress: () => void navigate("new"),
              }
            : undefined
        }
        status="live"
        title={t("console.commerce.feePlans.title")}
      />
      {!manage.can ? <NoAccess what={t("console.commerce.feePlans.noAccessWhat")} /> : null}
      <ResourceKpis
        items={[
          { id: "total", label: t("console.commerce.feePlans.kpi.total"), value: (r) => r.length },
          {
            id: "active",
            label: t("console.commerce.feePlans.kpi.active"),
            value: (r) => r.filter((x) => x.active).length,
          },
        ]}
        label={t("console.commerce.feePlans.kpi.label")}
        rows={plans.rows}
      />
      <ResourceTable
        ariaLabel={t("console.commerce.feePlans.ariaLabel")}
        columns={columns}
        csvFilename="fee-plans"
        empty={{
          title: t("console.commerce.feePlans.empty.title"),
          description: t("console.commerce.feePlans.empty.description"),
          pictogram: "invoice",
        }}
        filters={[
          {
            id: "active",
            label: t("console.commerce.feePlans.col.status"),
            allLabel: t("console.commerce.feePlans.filter.activeAndInactive"),
            options: [
              { id: "active", label: t("console.commerce.feePlans.active") },
              { id: "inactive", label: t("console.commerce.feePlans.inactive") },
            ],
            match: (r, v) => r.active === (v === "active"),
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "name", direction: "ascending" }}
        resource={plans}
        rowActions={
          manage.can
            ? [
                {
                  id: "edit",
                  label: t("console.commerce.feePlans.edit"),
                  onAction: (r) => void navigate(r.id),
                },
                {
                  id: "toggle",
                  label: t("console.commerce.feePlans.toggle"),
                  onAction: (r) => void toggle(r),
                  // The only commerce action safe in bulk (ACA-1221): switching plans off asks with the count.
                  bulk: {
                    write: flip,
                    confirm: (rows) =>
                      bulkToggleConfirm(rows, (off) => ({
                        title: t("console.commerce.feePlans.bulk.offTitle", { count: off }),
                        body: t("console.commerce.feePlans.bulk.offBody"),
                        confirmLabel: t("console.commerce.feePlans.toggle"),
                      })),
                  },
                },
              ]
            : []
        }
        searchPlaceholder={t("console.commerce.feePlans.search")}
        onView={manage.can ? (r) => void navigate(r.id) : undefined}
      />
    </div>
  );
}

// --- create / edit ----------------------------------------------------------------------------

interface PlanValues {
  [k: string]: unknown;
  name: string;
  cadence: string;
  currency: string;
  /** The price in minor units of `currency`. */
  priceMinor: number | null;
  description: string;
  active: boolean;
}

interface PlanData {
  existing: FeePlan | null;
  currency: string;
}

type ServerErrors = { current: { sig: string; errors: Record<string, string> } };

const sigOf = (v: PlanValues) => JSON.stringify(v);

/** API field names that differ from this form's fields; every other name is the same. */
const FIELD_MAP: Record<string, string> = { price: "priceMinor" };

function buildFlow(t: Translate, server: ServerErrors, edit: boolean) {
  return defineCreateFlow<PlanValues, PlanData>({
    id: edit ? "commerce.feePlan.edit" : "commerce.feePlan",
    resource: "plans",
    tier: "drawer",
    module: "M7",
    action: edit ? "edit" : "create",
    title: edit
      ? t("console.commerce.feePlans.flow.editTitle")
      : t("console.commerce.feePlans.new"),
    description: t("console.commerce.feePlans.flow.description"),
    submitLabel: edit
      ? t("console.commerce.feePlans.flow.save")
      : t("console.commerce.feePlans.flow.create"),
    review: false,
    draft: !edit,
    initialValues: ({ existing: p, currency }) => ({
      name: p?.name ?? "",
      cadence: p?.cadence ?? "monthly",
      currency: p?.price.currency ?? currency,
      priceMinor: p?.price.amountMinor ?? null,
      description: p?.description ?? "",
      active: p?.active ?? true,
    }),
    steps: [
      {
        id: "plan",
        title: t("console.commerce.feePlans.col.plan"),
        fields: (d, v) => [
          {
            name: "name",
            label: t("console.commerce.feePlans.field.name"),
            kind: "text",
            required: true,
            wide: true,
            placeholder: t("console.commerce.feePlans.field.namePlaceholder"),
          },
          {
            name: "cadence",
            label: t("console.commerce.feePlans.field.cadence"),
            kind: "select",
            required: true,
            options: CADENCES.map((c) => ({
              id: c,
              label: t.dynamic(`console.commerce.feePlans.cadence.${c}`, c),
            })),
          },
          {
            name: "currency",
            label: t("console.commerce.feePlans.field.currency"),
            kind: "select",
            required: true,
            options: [
              ...new Set([d.existing?.price.currency ?? d.currency, d.currency, ...CURRENCIES]),
            ].map((c) => ({ id: c, label: c })),
          },
          {
            name: "priceMinor",
            label: t("console.commerce.feePlans.field.price"),
            kind: "money",
            currency: v.currency || d.currency,
            required: true,
          },
          {
            name: "description",
            label: t("console.commerce.feePlans.field.description"),
            kind: "textarea",
            wide: true,
          },
          { name: "active", label: t("console.commerce.feePlans.active"), kind: "switch" },
        ],
        validate: (v) => {
          const e: Record<string, string> = {};
          if (!v.name.trim()) e.name = t("console.commerce.feePlans.error.name");
          if (v.priceMinor === null || !Number.isSafeInteger(v.priceMinor) || v.priceMinor < 0)
            e.priceMinor = t("console.commerce.feePlans.error.price");
          return server.current.sig === sigOf(v) ? { ...e, ...server.current.errors } : e;
        },
      },
    ],
  });
}

function FeePlanFlowRoute({ existing }: { existing: FeePlan | null | undefined }) {
  const t = useT();
  const settings = useCommerceSettings();
  const { currency } = useAcademyDefaults();
  const upsert = useUpsertPlan();
  const server = useRef({ sig: "", errors: {} as Record<string, string> });
  const edit = existing !== null;
  // oxlint-disable-next-line react/refs -- the flow reads the server-error ref when it validates a step, never while rendering
  const flow = useMemo(() => buildFlow(t, server, edit), [t, edit]);
  const data =
    settings.data && existing !== undefined
      ? { existing, currency: settings.data.currency || currency }
      : undefined;
  return (
    <CreateFlow
      data={data}
      flow={flow}
      subtitle={existing ? existing.name : undefined}
      onSubmit={async (v, { idempotencyKey }) => {
        try {
          const p = await upsert.mutateAsync({
            ...(existing ? { id: existing.id } : {}),
            name: v.name.trim(),
            cadence: v.cadence as Cadence,
            price: { amountMinor: v.priceMinor ?? 0, currency: v.currency },
            teamId: existing?.teamId ?? null,
            description: v.description.trim(),
            active: v.active,
            // One key per intent (the flow keeps it across retries): a lost response can not make a second plan.
            idempotencyKey,
          });
          notify.success(
            existing
              ? t("console.commerce.feePlans.toast.saved", { name: p.name })
              : t("console.commerce.feePlans.toast.created", { name: p.name }),
          );
        } catch (e) {
          if (isApiError(e, "invalid_argument") && e.details.length) {
            const errors: Record<string, string> = {};
            for (const f of e.details) errors[FIELD_MAP[f.field] ?? f.field] ??= f.message;
            server.current = { sig: sigOf(v), errors };
            throw new ApiError(
              "invalid_argument",
              t("console.commerce.feePlans.error.check", {
                details: e.details.map((d) => d.message).join("; "),
              }),
              e.details,
            );
          }
          throw e;
        }
      }}
    />
  );
}

export function FeePlanCreateRoute() {
  return <FeePlanFlowRoute existing={null} />;
}

export function FeePlanEditRoute() {
  const { id } = useParams();
  const list = useAdminPlans();
  const existing = list.data ? (list.data.find((p) => p.id === id) ?? null) : undefined;
  if (list.data && !existing) return <FeePlanFlowRoute existing={null} />;
  return <FeePlanFlowRoute existing={existing} />;
}
