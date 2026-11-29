import { ResourceKpis } from "@/components/platform";
import { ApiError, isApiError, newIdempotencyKey } from "@academorix/api";
import {
  useAdminDiscounts,
  useCommerceSettings,
  useSetDiscountsActive,
  useUpsertDiscount,
} from "@academorix/api/react";
import {
  formatMoney,
  ANY_ELIGIBILITY,
  DISCOUNT_TARGETS,
  type Discount,
  type DiscountId,
  type DiscountTarget,
} from "@academorix/domain";
import { CircleCheck, CircleXmark } from "@gravity-ui/icons";
import { notify } from "@/components/platform/notify";
import { useMemo, useRef } from "react";
import { useNavigate, useParams } from "react-router";

import { useT } from "@/components/i18n/i18n";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";

import {
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type BulkAction,
  type ResourceColumn,
} from "../crud";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate, formatBps } from "../format";
import { NoAccess, Pill, useCommerceCan, useCommerceLabels, useCommerceToasts } from "./kit";
import { fieldHelp } from "../help/registry";
import { discountSentences, hasOtherEligibility } from "../memberships/finance-r163-model";
import { academyToday } from "../datetime";

type Translate = ReturnType<typeof useT>;
type Labels = ReturnType<typeof useCommerceLabels>;

/*
 * /discounts — discounts and promo codes: value, what they apply to, validity,
 * redemptions against the limit, active. Bulk activate / deactivate.
 * /discounts/new and /discounts/:id — the same CreateFlow (drawer), edit mode for an
 * existing discount. Server field errors (ApiError.details) land on their fields.
 */

const pct = formatBps;
const valueLabel = (d: Discount, fallbackCurrency: string) =>
  d.kind === "percent"
    ? pct(d.value)
    : formatMoney({ amountMinor: d.value, currency: d.currency ?? fallbackCurrency });

function validity(t: Translate, d: Discount) {
  if (!d.validFrom && !d.validUntil) return t("console.commerce.discounts.validity.always");
  if (d.validFrom && d.validUntil)
    return `${formatDate(d.validFrom)} – ${formatDate(d.validUntil)}`;
  return d.validFrom
    ? t("console.commerce.discounts.validity.from", { date: formatDate(d.validFrom) })
    : t("console.commerce.discounts.validity.until", { date: formatDate(d.validUntil!) });
}

const columnsFor = (
  t: Translate,
  L: Labels,
  currency: string,
): readonly ResourceColumn<Discount>[] => [
  {
    id: "name",
    header: t("console.commerce.discounts.col.discount"),
    isPrimary: true,
    sortable: true,
    value: (r) => r.name,
    cell: (r) => <span className="font-semibold">{r.name}</span>,
  },
  {
    id: "code",
    header: t("console.commerce.discounts.col.code"),
    sortable: true,
    card: "subtitle",
    value: (r) => r.code ?? "",
    cell: (r) =>
      r.code ? (
        <span className="type-data">{r.code}</span>
      ) : (
        <span className="text-muted">{t("console.commerce.discounts.staffApplied")}</span>
      ),
  },
  {
    id: "value",
    header: t("console.commerce.discounts.col.value"),
    align: "end",
    sortable: true,
    card: "field",
    value: (r) => valueLabel(r, currency),
  },
  {
    id: "appliesTo",
    header: t("console.commerce.discounts.col.appliesTo"),
    value: (r) => r.appliesTo.map((k) => L.orderKind(k)).join(", "),
  },
  {
    id: "validity",
    header: t("console.commerce.discounts.col.valid"),
    sortable: true,
    value: (r) => r.validUntil ?? "",
    cell: (r) => validity(t, r),
  },
  {
    id: "redemptions",
    header: t("console.commerce.discounts.col.redemptions"),
    align: "end",
    sortable: true,
    card: "field",
    value: (r) => r.redemptions,
    cell: (r) => (
      <span className="type-data">
        {r.redemptions}
        {r.maxRedemptions !== null ? ` / ${r.maxRedemptions}` : " / ∞"}
      </span>
    ),
  },
  {
    id: "active",
    header: t("console.commerce.discounts.col.status"),
    sortable: true,
    card: "status",
    value: (r) =>
      r.active ? t("console.commerce.discounts.active") : t("console.commerce.discounts.inactive"),
    cell: (r) =>
      r.active ? (
        <Pill icon={CircleCheck} label={t("console.commerce.discounts.active")} tone="success" />
      ) : (
        <Pill icon={CircleXmark} label={t("console.commerce.discounts.inactive")} tone="default" />
      ),
  },
];

export function DiscountsView() {
  const t = useT();
  const L = useCommerceLabels();
  const { runBulk } = useCommerceToasts();
  const { currency } = useAcademyDefaults();
  const columns = useMemo(() => columnsFor(t, L, currency), [t, L, currency]);
  const navigate = useNavigate();
  const manage = useCommerceCan("discounts.manage");
  const list = useAdminDiscounts();
  const discounts = useResource<Discount>({
    noun: "discount",
    plural: "discounts",
    module: "M7",
    list,
  });
  const setActive = useSetDiscountsActive();

  const toggle = (rows: readonly Discount[], active: boolean) =>
    runBulk(
      () => setActive.mutateAsync({ ids: rows.map((r) => r.id as DiscountId), active }),
      active ? "activated" : "deactivated",
    );

  const bulkActions: BulkAction<Discount>[] = manage.can
    ? [
        {
          id: "activate",
          label: t("console.commerce.discounts.activate"),
          icon: <CircleCheck aria-hidden className="size-4" />,
          onAction: (rows) => toggle(rows, true),
        },
        {
          id: "deactivate",
          label: t("console.commerce.discounts.deactivate"),
          tone: "danger",
          icon: <CircleXmark aria-hidden className="size-4" />,
          onAction: (rows) => toggle(rows, false),
          confirm: (rows) => ({
            title: t("console.commerce.discounts.deactivateConfirm.title", { count: rows.length }),
            body: t("console.commerce.discounts.deactivateConfirm.body"),
            confirmLabel: t("console.commerce.discounts.deactivate"),
          }),
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={discounts.rows?.length}
        description={t("console.commerce.discounts.description")}
        module="M7"
        primary={
          manage.can
            ? {
                label: t("console.commerce.discounts.new"),
                module: "M7",
                onPress: () => void navigate("new"),
              }
            : undefined
        }
        status="live"
        title={t("console.commerce.discounts.title")}
      />
      {!manage.can ? <NoAccess what={t("console.commerce.discounts.noAccessWhat")} /> : null}
      <ResourceKpis
        items={[
          { id: "total", label: t("console.commerce.discounts.kpi.total"), value: (r) => r.length },
          {
            id: "active",
            label: t("console.commerce.discounts.kpi.active"),
            value: (r) => r.filter((x) => x.active).length,
          },
          {
            id: "expired",
            label: t("console.commerce.discounts.kpi.expired"),
            warn: "warning",
            value: (r) =>
              r.filter((x) => x.validUntil !== null && x.validUntil < academyToday()).length,
          },
          {
            id: "redemptions",
            label: t("console.commerce.discounts.kpi.redemptions"),
            value: (r) => r.reduce((n, x) => n + x.redemptions, 0),
          },
        ]}
        label={t("console.commerce.discounts.kpi.label")}
        rows={discounts.rows}
      />
      <ResourceTable
        ariaLabel={t("console.commerce.discounts.ariaLabel")}
        bulkActions={bulkActions}
        columns={columns}
        csvFilename="discounts"
        empty={{
          title: t("console.commerce.discounts.empty.title"),
          description: t("console.commerce.discounts.empty.description"),
          pictogram: "invoice",
        }}
        filters={[
          {
            id: "active",
            label: t("console.commerce.discounts.col.status"),
            allLabel: t("console.commerce.discounts.filter.activeAndInactive"),
            options: [
              { id: "active", label: t("console.commerce.discounts.active") },
              { id: "inactive", label: t("console.commerce.discounts.inactive") },
            ],
            match: (r, v) => r.active === (v === "active"),
          },
          {
            id: "kind",
            label: t("console.commerce.discounts.col.appliesTo"),
            allLabel: t("console.commerce.discounts.filter.anyItem"),
            options: DISCOUNT_TARGETS.map((k) => ({ id: k, label: L.orderKind(k) })),
            match: (r, v) => (r.appliesTo as readonly string[]).includes(v),
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "name", direction: "ascending" }}
        resource={discounts}
        rowActions={
          manage.can
            ? [
                {
                  id: "edit",
                  label: t("console.commerce.discounts.edit"),
                  onAction: (r) => void navigate(r.id),
                },
                {
                  id: "toggle",
                  label: t("console.commerce.discounts.toggle"),
                  onAction: (r) => toggle([r], !r.active),
                },
              ]
            : []
        }
        searchPlaceholder={t("console.commerce.discounts.search")}
        selectable={manage.can}
        onView={manage.can ? (r) => void navigate(r.id) : undefined}
      />
    </div>
  );
}

// --- create / edit ----------------------------------------------------------------------------

interface DiscountValues {
  [k: string]: unknown;
  name: string;
  code: string;
  kind: string;
  /** Percent entered as a number (10 = 10%) → basis points on save. */
  percent: number | null;
  /** Fixed amount, minor units. */
  fixedMinor: number | null;
  currency: string | null;
  appliesTo: string[];
  validFrom: string | null;
  validUntil: string | null;
  maxRedemptions: number | null;
  perPayerLimit: number | null;
  minSubtotalMinor: number | null;
  active: boolean;
  /** Spec 058 E.35: stacks on the sibling discount, else the larger one applies. */
  stacksWithSibling: boolean;
  /** Spec 058 E.35: weekdays a pay-as-you-go session must fall on ("0"…"6"; none = any). */
  paygWeekdays: string[];
  idempotencyKey: string;
}

interface DiscountData {
  existing: Discount | null;
  currency: string;
}

type ServerErrors = { current: { sig: string; errors: Record<string, string> } };

const sigOf = (v: DiscountValues) => JSON.stringify({ ...v, idempotencyKey: "" });

/** Map API field names to this form's fields. */
const FIELD_MAP: Record<string, string> = {
  value: "percent",
  validUntil: "validUntil",
  code: "code",
  name: "name",
  appliesTo: "appliesTo",
  currency: "currency",
  maxRedemptions: "maxRedemptions",
};

function buildFlow(t: Translate, L: Labels, server: ServerErrors, edit: boolean) {
  return defineCreateFlow<DiscountValues, DiscountData>({
    id: edit ? "commerce.discount.edit" : "commerce.discount",
    resource: "discounts",
    tier: "drawer",
    module: "M7",
    action: edit ? "edit" : "create",
    title: edit
      ? t("console.commerce.discounts.flow.editTitle")
      : t("console.commerce.discounts.new"),
    description: t("console.commerce.discounts.flow.description"),
    submitLabel: edit
      ? t("console.commerce.discounts.flow.save")
      : t("console.commerce.discounts.flow.create"),
    review: false,
    draft: !edit,
    initialValues: ({ existing: d, currency }) => ({
      name: d?.name ?? "",
      code: d?.code ?? "",
      kind: d?.kind ?? "percent",
      percent: d && d.kind === "percent" ? d.value / 100 : null,
      fixedMinor: d && d.kind === "fixed" ? d.value : null,
      currency: d?.currency ?? currency,
      appliesTo: [...(d?.appliesTo ?? ["membership", "session_pack"])],
      validFrom: d?.validFrom ?? null,
      validUntil: d?.validUntil ?? null,
      maxRedemptions: d?.maxRedemptions ?? null,
      perPayerLimit: d?.perPayerLimit ?? null,
      minSubtotalMinor: d?.minSubtotalMinor ?? 0,
      active: d?.active ?? true,
      stacksWithSibling: d?.stacksWithSibling ?? true,
      paygWeekdays: (d?.sessionEligibility?.weekdays ?? []).map(String),
      idempotencyKey: newIdempotencyKey(),
    }),
    steps: [
      {
        id: "discount",
        title: t("console.commerce.discounts.col.discount"),
        fields: (d, v) => [
          {
            name: "name",
            label: t("console.commerce.discounts.field.name"),
            kind: "text",
            required: true,
            wide: true,
            placeholder: t("console.commerce.discounts.field.namePlaceholder"),
          },
          {
            name: "code",
            help: fieldHelp("discount", "code"),
            label: t("console.commerce.discounts.field.code"),
            kind: "text",
            placeholder: t("console.commerce.discounts.field.codePlaceholder"),
            description: t("console.commerce.discounts.field.codeHint"),
          },
          {
            name: "kind",
            label: t("console.commerce.discounts.field.type"),
            kind: "select",
            required: true,
            options: [
              { id: "percent", label: t("console.commerce.discounts.field.percentage") },
              { id: "fixed", label: t("console.commerce.discounts.field.fixed") },
            ],
          },
          {
            name: "percent",
            label: t("console.commerce.discounts.field.percentOff"),
            kind: "number",
            min: 0.01,
            max: 100,
            required: v.kind === "percent",
            hidden: (x) => x.kind !== "percent",
          },
          {
            name: "currency",
            label: t("console.commerce.discounts.field.currency"),
            kind: "select",
            required: v.kind === "fixed",
            hidden: (x) => x.kind !== "fixed",
            options: [...new Set([d.currency, "AED", "SAR", "BHD", "OMR"])].map((c) => ({
              id: c,
              label: c,
            })),
          },
          {
            name: "fixedMinor",
            label: t("console.commerce.discounts.field.amountOff"),
            kind: "money",
            currency: v.currency ?? d.currency,
            required: v.kind === "fixed",
            hidden: (x) => x.kind !== "fixed",
          },
          {
            name: "appliesTo",
            help: fieldHelp("discount", "appliesTo"),
            label: t("console.commerce.discounts.col.appliesTo"),
            kind: "multiselect",
            required: true,
            options: DISCOUNT_TARGETS.map((k) => ({ id: k, label: L.orderKind(k) })),
          },
          {
            name: "validFrom",
            label: t("console.commerce.discounts.field.validFrom"),
            kind: "date",
          },
          {
            name: "validUntil",
            help: fieldHelp("discount", "validUntil"),
            label: t("console.commerce.discounts.field.validUntil"),
            kind: "date",
          },
          {
            name: "maxRedemptions",
            help: fieldHelp("discount", "maxRedemptions"),
            label: t("console.commerce.discounts.field.maxRedemptions"),
            kind: "number",
            min: 1,
            description: t("console.commerce.discounts.field.unlimitedHint"),
          },
          {
            name: "perPayerLimit",
            help: fieldHelp("discount", "perPayerLimit"),
            label: t("console.commerce.discounts.field.perFamily"),
            kind: "number",
            min: 1,
            description: t("console.commerce.discounts.field.unlimitedHint"),
          },
          {
            name: "minSubtotalMinor",
            help: fieldHelp("discount", "minSubtotal"),
            label: t("console.commerce.discounts.field.minSpend"),
            kind: "money",
            currency: v.currency ?? d.currency,
          },
          {
            name: "stacksWithSibling",
            label: t("console.commerce.discounts.field.stacksWithSibling"),
            description: t("console.commerce.discounts.field.stacksWithSiblingHint"),
            kind: "switch",
          },
          {
            name: "paygWeekdays",
            label: t("console.commerce.discounts.field.paygWeekdays"),
            description: t("console.commerce.discounts.field.paygWeekdaysHint"),
            kind: "multiselect",
            hidden: (x) => !((x.appliesTo as readonly string[] | null) ?? []).includes("payg"),
            options: [0, 1, 2, 3, 4, 5, 6].map((n) => ({
              id: String(n),
              label: t.dynamic(`console.commerce.discounts.weekday.${n}`, String(n)),
            })),
          },
          { name: "active", label: t("console.commerce.discounts.active"), kind: "switch" },
        ],
        validate: (v) => {
          const e: Record<string, string> = {};
          if (v.code.trim() && !/^[A-Za-z0-9-]{3,20}$/.test(v.code.trim().replace(/\s+/g, "")))
            e.code = t("console.commerce.discounts.error.code");
          if (v.validFrom && v.validUntil && v.validUntil < v.validFrom)
            e.validUntil = t("console.commerce.discounts.error.endsBeforeStart");
          if (v.kind === "fixed" && v.fixedMinor !== null && v.fixedMinor <= 0)
            e.fixedMinor = t("console.commerce.discounts.error.positiveAmount");
          return server.current.sig === sigOf(v) ? { ...e, ...server.current.errors } : e;
        },
      },
      {
        id: "words",
        title: t("console.finance.r163.promo.stepWords"),
        description: t("console.finance.r163.promo.stepWordsHint"),
        render: ({ values: v, data: d }) => {
          const cur = v.kind === "fixed" ? (v.currency ?? d.currency) : d.currency;
          const rows = discountSentences(
            {
              kind: v.kind as Discount["kind"],
              value:
                v.kind === "percent" ? Math.round((v.percent ?? 0) * 100) : (v.fixedMinor ?? 0),
              currency: cur,
              appliesTo: v.appliesTo,
              code: v.code.trim() ? v.code.trim().toUpperCase().replace(/\s+/g, "") : null,
              validFrom: v.validFrom || null,
              validUntil: v.validUntil || null,
              maxRedemptions: v.maxRedemptions ?? null,
              redemptions: d.existing?.redemptions ?? 0,
              perPayerLimit: v.perPayerLimit ?? null,
              minSubtotalMinor: v.minSubtotalMinor ?? 0,
              stacksWithSibling: v.stacksWithSibling,
              active: v.active,
              weekdays: v.appliesTo.includes("payg") ? v.paygWeekdays.map(Number) : [],
              moreRules: hasOtherEligibility(d.existing?.sessionEligibility ?? ANY_ELIGIBILITY),
            },
            {
              value:
                v.kind === "percent"
                  ? pct(Math.round((v.percent ?? 0) * 100))
                  : formatMoney({ amountMinor: v.fixedMinor ?? 0, currency: cur }),
              targets: v.appliesTo.map((k) => L.orderKind(k as DiscountTarget)).join(", "),
              money: (minor) => formatMoney({ amountMinor: minor, currency: cur }),
              date: formatDate,
              weekday: (n) => t.dynamic(`console.commerce.discounts.weekday.${n}`, String(n)),
            },
          );
          return (
            <ul className="divide-y divide-separator">
              {rows.map((s) => (
                <li key={s.key} className="type-small py-2">
                  {t.dynamic(s.key, s.key, s.params)}
                </li>
              ))}
            </ul>
          );
        },
      },
    ],
  });
}

function DiscountFlowRoute({ existing }: { existing: Discount | null | undefined }) {
  const t = useT();
  const L = useCommerceLabels();
  const settings = useCommerceSettings();
  const upsert = useUpsertDiscount();
  const server = useRef({ sig: "", errors: {} as Record<string, string> });
  const edit = existing !== null;
  // oxlint-disable-next-line react/refs -- the flow reads the server-error ref when it validates a step, never while rendering
  const flow = useMemo(() => buildFlow(t, L, server, edit), [t, L, edit]);
  const data =
    settings.data && existing !== undefined
      ? { existing, currency: settings.data.currency }
      : undefined;
  return (
    <CreateFlow
      data={data}
      flow={flow}
      subtitle={existing ? existing.name : undefined}
      onSubmit={async (v) => {
        const draft = {
          name: v.name.trim(),
          code: v.code.trim() ? v.code.trim().toUpperCase().replace(/\s+/g, "") : null,
          kind: v.kind as Discount["kind"],
          value: v.kind === "percent" ? Math.round((v.percent ?? 0) * 100) : (v.fixedMinor ?? 0),
          currency: v.kind === "fixed" ? v.currency : null,
          appliesTo: v.appliesTo as DiscountTarget[],
          validFrom: v.validFrom || null,
          validUntil: v.validUntil || null,
          maxRedemptions: v.maxRedemptions ?? null,
          perPayerLimit: v.perPayerLimit ?? null,
          minSubtotalMinor: v.minSubtotalMinor ?? 0,
          active: v.active,
          stacksWithSibling: v.stacksWithSibling,
          sessionEligibility: {
            ...(existing?.sessionEligibility ?? ANY_ELIGIBILITY),
            weekdays: v.appliesTo.includes("payg") ? v.paygWeekdays.map(Number) : [],
          },
        };
        try {
          const d = await upsert.mutateAsync({
            ...draft,
            ...(existing ? { id: existing.id } : {}),
            idempotencyKey: v.idempotencyKey,
          });
          notify.success(
            existing
              ? t("console.commerce.discounts.toast.saved", { name: d.name })
              : t("console.commerce.discounts.toast.created", { name: d.name }),
          );
        } catch (e) {
          if (isApiError(e, "invalid_argument") && e.details.length) {
            const errors: Record<string, string> = {};
            for (const f of e.details) errors[FIELD_MAP[f.field] ?? f.field] ??= f.message;
            if (draft.kind === "fixed" && errors.percent) {
              errors.fixedMinor = errors.percent;
              delete errors.percent;
            }
            server.current = { sig: sigOf(v), errors };
            throw new ApiError(
              "invalid_argument",
              t("console.commerce.discounts.error.check", {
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

export function DiscountCreateRoute() {
  return <DiscountFlowRoute existing={null} />;
}

export function DiscountEditRoute() {
  const { id } = useParams();
  const list = useAdminDiscounts();
  const existing = list.data ? (list.data.find((d) => d.id === id) ?? null) : undefined;
  if (list.data && !existing) return <DiscountFlowRoute existing={null} />;
  return <DiscountFlowRoute existing={existing} />;
}
