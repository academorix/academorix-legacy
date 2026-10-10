import { ApiError, isApiError, newIdempotencyKey } from "@academorix/api";
import {
  useAdminDiscounts,
  useCommerceSettings,
  useSetDiscountsActive,
  useUpsertDiscount,
} from "@academorix/api/react";
import {
  formatMoney,
  ORDER_KINDS,
  type Discount,
  type DiscountId,
  type OrderKind,
} from "@academorix/domain";
import { CircleCheck, CircleXmark } from "@gravity-ui/icons";
import { notify } from "@/components/platform/notify";
import { useMemo, useRef } from "react";
import { useNavigate, useParams } from "react-router";

import {
  ResourcePageHeader,
  ResourceTable,
  useResource,
  type BulkAction,
  type ResourceColumn,
} from "../crud";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate } from "../format";
import { plural } from "../labels";
import { NoAccess, ORDER_KIND_LABEL, Pill, runBulk, useCommerceCan } from "./kit";

/*
 * /discounts — discounts and promo codes: value, what they apply to, validity,
 * redemptions against the limit, active. Bulk activate / deactivate.
 * /discounts/new and /discounts/:id — the same CreateFlow (drawer), edit mode for an
 * existing discount. Server field errors (ApiError.details) land on their fields.
 */

const pct = (bps: number) => `${(bps / 100).toLocaleString("en", { maximumFractionDigits: 2 })}%`;
const valueLabel = (d: Discount) =>
  d.kind === "percent"
    ? pct(d.value)
    : formatMoney({ amountMinor: d.value, currency: d.currency ?? "AED" });

function validity(d: Discount) {
  if (!d.validFrom && !d.validUntil) return "Always";
  if (d.validFrom && d.validUntil)
    return `${formatDate(d.validFrom)} – ${formatDate(d.validUntil)}`;
  return d.validFrom ? `From ${formatDate(d.validFrom)}` : `Until ${formatDate(d.validUntil!)}`;
}

const COLUMNS: readonly ResourceColumn<Discount>[] = [
  {
    id: "name",
    header: "Discount",
    isPrimary: true,
    sortable: true,
    value: (r) => r.name,
    cell: (r) => <span className="font-semibold">{r.name}</span>,
  },
  {
    id: "code",
    header: "Code",
    sortable: true,
    card: "subtitle",
    value: (r) => r.code ?? "",
    cell: (r) =>
      r.code ? (
        <span className="type-data">{r.code}</span>
      ) : (
        <span className="text-muted">Staff-applied</span>
      ),
  },
  {
    id: "value",
    header: "Value",
    align: "end",
    sortable: true,
    card: "field",
    value: (r) => valueLabel(r),
  },
  {
    id: "appliesTo",
    header: "Applies to",
    value: (r) => r.appliesTo.map((k) => ORDER_KIND_LABEL[k]).join(", "),
  },
  {
    id: "validity",
    header: "Valid",
    sortable: true,
    value: (r) => r.validUntil ?? "",
    cell: (r) => validity(r),
  },
  {
    id: "redemptions",
    header: "Redemptions",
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
    header: "Status",
    sortable: true,
    card: "status",
    value: (r) => (r.active ? "Active" : "Inactive"),
    cell: (r) =>
      r.active ? (
        <Pill icon={CircleCheck} label="Active" tone="success" />
      ) : (
        <Pill icon={CircleXmark} label="Inactive" tone="default" />
      ),
  },
];

export function DiscountsView() {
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
          label: "Activate",
          icon: <CircleCheck aria-hidden className="size-4" />,
          onAction: (rows) => toggle(rows, true),
        },
        {
          id: "deactivate",
          label: "Deactivate",
          tone: "danger",
          icon: <CircleXmark aria-hidden className="size-4" />,
          onAction: (rows) => toggle(rows, false),
          confirm: (rows) => ({
            title: `Deactivate ${plural(rows.length, "discount")}?`,
            body: "Codes stop working at checkout straight away. Orders already priced keep their discount.",
            confirmLabel: "Deactivate",
          }),
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={discounts.rows?.length}
        description="Promo codes families type at checkout, and staff-applied discounts. The sibling discount lives in Settings → Memberships & discounts."
        module="M7"
        primary={
          manage.can
            ? { label: "New discount", module: "M7", onPress: () => void navigate("new") }
            : undefined
        }
        status="live"
        title="Discounts & promo codes"
      />
      {!manage.can ? (
        <NoAccess what="discount settings to change them — this list is read-only for you" />
      ) : null}
      <ResourceTable
        ariaLabel="Discounts"
        bulkActions={bulkActions}
        columns={COLUMNS}
        csvFilename="discounts"
        empty={{
          title: "No discounts yet",
          description: "Create a promo code or a staff discount.",
          pictogram: "invoice",
        }}
        filters={[
          {
            id: "active",
            label: "Status",
            allLabel: "Active and inactive",
            options: [
              { id: "active", label: "Active" },
              { id: "inactive", label: "Inactive" },
            ],
            match: (r, v) => r.active === (v === "active"),
          },
          {
            id: "kind",
            label: "Applies to",
            allLabel: "Any item",
            options: ORDER_KINDS.map((k) => ({ id: k, label: ORDER_KIND_LABEL[k] })),
            match: (r, v) => (r.appliesTo as readonly string[]).includes(v),
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "name", direction: "ascending" }}
        resource={discounts}
        rowActions={
          manage.can
            ? [
                { id: "edit", label: "Edit", onAction: (r) => void navigate(r.id) },
                {
                  id: "toggle",
                  label: "Activate / deactivate",
                  onAction: (r) => toggle([r], !r.active),
                },
              ]
            : []
        }
        searchPlaceholder="Name or code"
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

function buildFlow(server: ServerErrors, edit: boolean) {
  return defineCreateFlow<DiscountValues, DiscountData>({
    id: edit ? "commerce.discount.edit" : "commerce.discount",
    resource: "discounts",
    tier: "drawer",
    module: "M7",
    action: edit ? "edit" : "create",
    title: edit ? "Edit discount" : "New discount",
    description: "A promo code families type at checkout, or a discount staff apply to an order.",
    submitLabel: edit ? "Save discount" : "Create discount",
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
      idempotencyKey: newIdempotencyKey(),
    }),
    steps: [
      {
        id: "discount",
        title: "Discount",
        fields: (d, v) => [
          {
            name: "name",
            label: "Name",
            kind: "text",
            required: true,
            wide: true,
            placeholder: "Summer camp early bird",
          },
          {
            name: "code",
            label: "Promo code",
            kind: "text",
            placeholder: "SUMMER10",
            description:
              "Leave empty for a staff-applied discount. 3–20 letters, digits or dashes.",
          },
          {
            name: "kind",
            label: "Type",
            kind: "select",
            required: true,
            options: [
              { id: "percent", label: "Percentage" },
              { id: "fixed", label: "Fixed amount" },
            ],
          },
          {
            name: "percent",
            label: "Percent off",
            kind: "number",
            min: 0.01,
            max: 100,
            required: v.kind === "percent",
            hidden: (x) => x.kind !== "percent",
          },
          {
            name: "currency",
            label: "Currency",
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
            label: "Amount off",
            kind: "money",
            currency: v.currency ?? d.currency,
            required: v.kind === "fixed",
            hidden: (x) => x.kind !== "fixed",
          },
          {
            name: "appliesTo",
            label: "Applies to",
            kind: "multiselect",
            required: true,
            options: ORDER_KINDS.map((k) => ({ id: k, label: ORDER_KIND_LABEL[k] })),
          },
          { name: "validFrom", label: "Valid from", kind: "date" },
          { name: "validUntil", label: "Valid until", kind: "date" },
          {
            name: "maxRedemptions",
            label: "Total redemptions",
            kind: "number",
            min: 1,
            description: "Empty = unlimited.",
          },
          {
            name: "perPayerLimit",
            label: "Per family",
            kind: "number",
            min: 1,
            description: "Empty = unlimited.",
          },
          {
            name: "minSubtotalMinor",
            label: "Minimum spend",
            kind: "money",
            currency: v.currency ?? d.currency,
          },
          { name: "active", label: "Active", kind: "switch" },
        ],
        validate: (v) => {
          const e: Record<string, string> = {};
          if (v.code.trim() && !/^[A-Za-z0-9-]{3,20}$/.test(v.code.trim().replace(/\s+/g, "")))
            e.code = "3–20 letters, digits or dashes.";
          if (v.validFrom && v.validUntil && v.validUntil < v.validFrom)
            e.validUntil = "Ends before it starts.";
          if (v.kind === "fixed" && v.fixedMinor !== null && v.fixedMinor <= 0)
            e.fixedMinor = "Enter a positive amount.";
          return server.current.sig === sigOf(v) ? { ...e, ...server.current.errors } : e;
        },
      },
    ],
  });
}

function DiscountFlowRoute({ existing }: { existing: Discount | null | undefined }) {
  const settings = useCommerceSettings();
  const upsert = useUpsertDiscount();
  const server = useRef({ sig: "", errors: {} as Record<string, string> });
  const edit = existing !== null;
  const flow = useMemo(() => buildFlow(server, edit), [edit]);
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
          appliesTo: v.appliesTo as OrderKind[],
          validFrom: v.validFrom || null,
          validUntil: v.validUntil || null,
          maxRedemptions: v.maxRedemptions ?? null,
          perPayerLimit: v.perPayerLimit ?? null,
          minSubtotalMinor: v.minSubtotalMinor ?? 0,
          active: v.active,
        };
        try {
          const d = await upsert.mutateAsync({
            ...draft,
            ...(existing ? { id: existing.id } : {}),
            idempotencyKey: v.idempotencyKey,
          });
          notify.success(existing ? `${d.name} saved` : `${d.name} created`);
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
              `Check ${e.details.map((d) => d.message).join("; ")}.`,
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
