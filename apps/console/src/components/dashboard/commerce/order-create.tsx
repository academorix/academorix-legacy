import {
  newIdempotencyKey,
  type OrderDraft,
  type OrderQuote,
  type PayerOption,
} from "@academorix/api";
import {
  useAdminPayers,
  useAdminProducts,
  useCreateOrder,
  useInvoicingSettings,
  useOrderQuote,
} from "@academorix/api/react";
import { formatMoney, type Id, type Product, type ProductId } from "@academorix/domain";
import { Plus, TrashBin, TriangleExclamation } from "@gravity-ui/icons";
import { Button, toast } from "@heroui/react";
import { useMemo } from "react";

import type { FieldValue } from "../crud/types";
import { CreateFlow, defineCreateFlow, type FlowStep } from "../flows";
import { useDebounced } from "../filters";
import { Bound, money, MoneyText, ORDER_KIND_LABEL } from "./kit";

/*
 * /orders/new — the stepped order create (RouteFocusSheet via CreateFlow `focus`):
 *   Payer → Items → Discounts → Review
 * Review prices the draft live with `quoteOrder` (promo, sibling discount, VAT per line,
 * the issuing entity and its regime) and lists any problems the server would refuse.
 * "Issue invoice now" submits (pending payment); off saves a draft order.
 */

export interface LineDraft {
  key: string;
  productId: string | null;
  athleteId: string | null;
  variant: string | null;
  quantity: number | null;
  prorateFrom: string | null;
}

export interface OrderFlowValues {
  [k: string]: unknown;
  payerUserId: string | null;
  scopeId: string | null;
  lines: LineDraft[];
  promoCode: string;
  applySiblingDiscount: boolean;
  note: string;
  issue: boolean;
  idempotencyKey: string;
}

interface OrderFlowData {
  payers: readonly PayerOption[];
  products: readonly Product[];
  scopes: readonly { id: string; label: string }[];
}

let seq = 0;
const lineKey = () => `l${Date.now().toString(36)}${(seq++).toString(36)}`;
const blankLine = (): LineDraft => ({
  key: lineKey(),
  productId: null,
  athleteId: null,
  variant: null,
  quantity: 1,
  prorateFrom: null,
});

/** The values as the API's draft (null while nothing is priceable yet). */
function toDraft(v: OrderFlowValues): OrderDraft | null {
  if (!v.payerUserId) return null;
  const lines = v.lines
    .filter((l) => l.productId)
    .map((l) => ({
      productId: l.productId as ProductId,
      athleteId: (l.athleteId || null) as Id<"athlete"> | null,
      variant: l.variant || null,
      quantity: l.quantity ?? 1,
      prorateFrom: l.prorateFrom || null,
    }));
  return {
    payerUserId: v.payerUserId as Id<"user">,
    ...(v.scopeId ? { scopeId: v.scopeId as Id<"scope"> } : {}),
    lines,
    promoCode: v.promoCode.trim() || null,
    applySiblingDiscount: v.applySiblingDiscount,
    note: v.note.trim() || null,
  };
}

// --- steps -----------------------------------------------------------------------------------

function LineEditor({
  line,
  index,
  data,
  payer,
  errors,
  onChange,
  onRemove,
  canRemove,
}: {
  line: LineDraft;
  index: number;
  data: OrderFlowData;
  payer: PayerOption | undefined;
  errors: Readonly<Record<string, string>>;
  onChange: (patch: Partial<LineDraft>) => void;
  onRemove: () => void;
  canRemove: boolean;
}) {
  const product = data.products.find((p) => p.id === line.productId);
  const err = (f: string) => errors[`lines.${index}.${f}`];
  const str = (v: FieldValue) => (typeof v === "string" && v ? v : null);
  return (
    <fieldset className="space-y-3 rounded-lg border border-separator p-3">
      <legend className="type-label px-1 text-muted">Item {index + 1}</legend>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Bound
            error={err("productId")}
            field={{
              name: `lines.${index}.productId`,
              label: "Product",
              kind: "select",
              required: true,
              options: data.products
                .filter((p) => p.active)
                .map((p) => ({
                  id: p.id,
                  label: `${p.name} · ${ORDER_KIND_LABEL[p.kind]} · ${formatMoney(p.price)}`,
                })),
            }}
            value={line.productId}
            onChange={(v) => onChange({ productId: str(v), variant: null, prorateFrom: null })}
          />
        </div>
        <Bound
          error={err("athleteId")}
          field={{
            name: `lines.${index}.athleteId`,
            label: "For athlete",
            kind: "select",
            options: [
              { id: "", label: "Not for a specific athlete" },
              ...(payer?.children ?? []).map((c) => ({ id: c.id, label: c.name })),
            ],
          }}
          value={line.athleteId ?? ""}
          onChange={(v) => onChange({ athleteId: str(v) })}
        />
        <Bound
          error={err("quantity")}
          field={{
            name: `lines.${index}.quantity`,
            label: "Quantity",
            kind: "number",
            min: 1,
            max: 99,
            required: true,
          }}
          value={line.quantity}
          onChange={(v) => onChange({ quantity: typeof v === "number" ? v : null })}
        />
        {product && product.variants.length ? (
          <Bound
            error={err("variant")}
            field={{
              name: `lines.${index}.variant`,
              label: "Size",
              kind: "select",
              required: true,
              options: product.variants.map((s) => ({ id: s, label: s })),
            }}
            value={line.variant}
            onChange={(v) => onChange({ variant: str(v) })}
          />
        ) : null}
        {product?.kind === "membership" ? (
          <Bound
            error={err("prorateFrom")}
            field={{
              name: `lines.${index}.prorateFrom`,
              label: "Pro-rate from",
              kind: "date",
              description:
                "Charge only from this date to the end of the period (if pro-rating is on).",
            }}
            value={line.prorateFrom}
            onChange={(v) => onChange({ prorateFrom: str(v) })}
          />
        ) : null}
      </div>
      {errors[`lines.${index}`] ? (
        <p className="type-small text-danger" role="alert">
          {errors[`lines.${index}`]}
        </p>
      ) : null}
      {canRemove ? (
        <Button size="sm" variant="ghost" onPress={onRemove}>
          <TrashBin aria-hidden className="size-4" />
          Remove item
        </Button>
      ) : null}
    </fieldset>
  );
}

/** Live price of the current draft; `compact` shows totals only. */
function QuotePanel({ values, compact }: { values: OrderFlowValues; compact?: boolean }) {
  const draft = useDebounced(JSON.stringify(toDraft(values)), 300);
  const parsed = useMemo(() => JSON.parse(draft) as OrderDraft | null, [draft]);
  const q = useOrderQuote(parsed);
  if (!parsed || parsed.lines.length === 0)
    return <p className="type-small text-muted">Add an item to see the price.</p>;
  if (q.isError)
    return (
      <p className="type-small text-danger" role="alert">
        Couldn&apos;t price this order right now.
      </p>
    );
  if (!q.data) return <p className="type-small text-muted">Pricing…</p>;
  return compact ? <QuoteTotals quote={q.data} /> : <QuoteView quote={q.data} />;
}

function QuoteTotals({ quote }: { quote: OrderQuote }) {
  return (
    <dl
      aria-live="polite"
      className="type-data grid grid-cols-2 gap-x-6 gap-y-1 rounded-md bg-surface-secondary px-3 py-2 text-sm sm:grid-cols-4"
    >
      <div>
        <dt className="type-label text-muted">Subtotal</dt>
        <dd>{money(quote.subtotal)}</dd>
      </div>
      <div>
        <dt className="type-label text-muted">Discount</dt>
        <dd>{quote.discount.amountMinor ? `−${money(quote.discount)}` : "—"}</dd>
      </div>
      <div>
        <dt className="type-label text-muted">VAT</dt>
        <dd>{money(quote.tax)}</dd>
      </div>
      <div>
        <dt className="type-label text-muted">Total</dt>
        <dd className="font-semibold">{money(quote.total)}</dd>
      </div>
    </dl>
  );
}

function QuoteView({ quote }: { quote: OrderQuote }) {
  return (
    <div className="space-y-4" aria-live="polite">
      {quote.problems.length ? (
        <div
          className="type-small space-y-1 rounded-md bg-danger-soft px-3 py-2 text-danger-soft-foreground"
          role="alert"
        >
          <p className="flex items-center gap-1.5 font-semibold">
            <TriangleExclamation aria-hidden className="size-3.5" />
            Fix before creating
          </p>
          <ul className="list-disc ps-5">
            {quote.problems.map((p, i) => (
              <li key={`${p.field}-${i}`}>{p.message}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="overflow-x-auto rounded-lg border border-separator">
        <table className="w-full min-w-[560px] text-sm">
          <caption className="sr-only">Priced items</caption>
          <thead>
            <tr className="type-label text-muted">
              <th className="px-3 py-2 text-start font-semibold" scope="col">
                Item
              </th>
              <th className="px-3 py-2 text-end font-semibold" scope="col">
                Qty
              </th>
              <th className="px-3 py-2 text-end font-semibold" scope="col">
                Unit
              </th>
              <th className="px-3 py-2 text-end font-semibold" scope="col">
                Discount
              </th>
              <th className="px-3 py-2 text-end font-semibold" scope="col">
                VAT
              </th>
              <th className="px-3 py-2 text-end font-semibold" scope="col">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {quote.lines.map((l, i) => (
              <tr key={`${l.id}-${i}`} className="border-t border-separator align-top">
                <th className="px-3 py-2 text-start font-normal" scope="row">
                  <span className="block">{l.description}</span>
                  <span className="type-small block text-muted">
                    {[l.athleteName, l.variant ? `Size ${l.variant}` : null, l.discountLabel]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </th>
                <td className="type-data px-3 py-2 text-end">{l.quantity}</td>
                <td className="px-3 py-2 text-end">
                  <MoneyText value={l.unit} />
                </td>
                <td className="px-3 py-2 text-end">
                  {l.discount.amountMinor ? (
                    <span className="type-data">−{money(l.discount)}</span>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </td>
                <td className="px-3 py-2 text-end">
                  <MoneyText value={l.tax} />
                </td>
                <td className="px-3 py-2 text-end font-medium">
                  <MoneyText value={l.total} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <QuoteTotals quote={quote} />
      {quote.promo ? (
        <p className={quote.promo.applied ? "type-small text-success" : "type-small text-danger"}>
          Promo <span className="type-data">{quote.promo.code}</span>:{" "}
          {quote.promo.applied ? "applied" : (quote.promo.message ?? "not applied")}
        </p>
      ) : null}
      <section aria-label="Issuer" className="rounded-lg border border-separator px-3 py-2">
        <h4 className="type-label text-muted">Invoice issued by</h4>
        {quote.issuer ? (
          <>
            <p className="text-sm font-medium">{quote.issuer.legalName}</p>
            <p className="type-small text-muted">
              {quote.issuer.regime.name} · {quote.issuer.regime.rateBps / 100}% ·{" "}
              {quote.issuer.regime.taxNumberLabel}{" "}
              <span className="type-data">{quote.issuer.vatNumberMasked || "—"}</span>
              {quote.issuer.inheritedFrom ? ` · inherited from ${quote.issuer.inheritedFrom}` : ""}
            </p>
            {quote.issuer.missing.length ? (
              <p className="type-small mt-1 text-warning" role="note">
                The entity is missing: {quote.issuer.missing.join(", ")}.
              </p>
            ) : null}
          </>
        ) : (
          <p className="type-small text-muted">
            No invoicing entity for this branch — no VAT is charged.
          </p>
        )}
      </section>
    </div>
  );
}

const steps: FlowStep<OrderFlowValues, OrderFlowData>[] = [
  {
    id: "payer",
    title: "Payer",
    description:
      "Who pays, and which branch the sale belongs to (it decides the invoicing entity and VAT).",
    fields: (d) => [
      {
        name: "payerUserId",
        label: "Payer",
        kind: "select",
        required: true,
        wide: true,
        options: d.payers.map((p) => ({
          id: p.userId,
          label: `${p.name} · ${p.email}${p.walletBalance.amountMinor ? ` · wallet ${formatMoney(p.walletBalance)}` : ""}`,
        })),
      },
      {
        name: "scopeId",
        label: "Branch",
        kind: "scope",
        wide: true,
        description: "Leave empty to use the payer's home branch.",
        allow: (n) =>
          n.type !== "team" && n.type !== "academy" && d.scopes.some((s) => s.id === n.id),
      },
    ],
    summarize: (v, d) => {
      const p = d.payers.find((x) => x.userId === v.payerUserId);
      return p
        ? [{ label: "Children", value: p.children.map((c) => c.name).join(", ") || "—" }]
        : [];
    },
  },
  {
    id: "items",
    title: "Items",
    description: "Products, who each is for, sizes and quantities.",
    render: ({ values, data, set, errors, showErrors }) => {
      const payer = data.payers.find((p) => p.userId === values.payerUserId);
      const patch = (i: number, p: Partial<LineDraft>) =>
        set(
          "lines",
          values.lines.map((l, j) => (j === i ? { ...l, ...p } : l)),
        );
      return (
        <div className="space-y-3">
          {values.lines.map((l, i) => (
            <LineEditor
              key={l.key}
              canRemove={values.lines.length > 1}
              data={data}
              errors={showErrors ? errors : {}}
              index={i}
              line={l}
              payer={payer}
              onChange={(p) => patch(i, p)}
              onRemove={() =>
                set(
                  "lines",
                  values.lines.filter((_, j) => j !== i),
                )
              }
            />
          ))}
          <Button
            size="sm"
            variant="secondary"
            onPress={() => set("lines", [...values.lines, blankLine()])}
          >
            <Plus aria-hidden className="size-4" />
            Add item
          </Button>
          {showErrors && errors.lines ? (
            <p className="type-small text-danger" role="alert">
              {errors.lines}
            </p>
          ) : null}
          <QuotePanel compact values={values} />
        </div>
      );
    },
    validate: (v, d) => {
      const e: Record<string, string> = {};
      if (v.lines.length === 0) e.lines = "Add at least one item.";
      v.lines.forEach((l, i) => {
        const p = d.products.find((x) => x.id === l.productId);
        if (!l.productId) e[`lines.${i}.productId`] = "Choose a product.";
        if (!l.quantity || l.quantity < 1) e[`lines.${i}.quantity`] = "At least 1.";
        if (p?.variants.length && !l.variant) e[`lines.${i}.variant`] = "Choose a size.";
      });
      return e;
    },
    summarize: (v, d) =>
      v.lines.map((l, i) => {
        const p = d.products.find((x) => x.id === l.productId);
        const payer = d.payers.find((x) => x.userId === v.payerUserId);
        const who = payer?.children.find((c) => c.id === l.athleteId)?.name;
        return {
          label: `Item ${i + 1}`,
          value: [
            p?.name ?? "—",
            l.variant ? `size ${l.variant}` : null,
            `× ${l.quantity ?? 1}`,
            who,
            l.prorateFrom ? `from ${l.prorateFrom}` : null,
          ]
            .filter(Boolean)
            .join(" · "),
        };
      }),
  },
  {
    id: "discounts",
    title: "Discounts",
    description: "A promo code, and the household sibling discount for memberships and packs.",
    fields: () => [
      { name: "promoCode", label: "Promo code", kind: "text", placeholder: "e.g. SUMMER10" },
      {
        name: "applySiblingDiscount",
        label: "Apply the sibling discount",
        kind: "switch",
        description: "2nd and 3rd+ children get the rule from Settings → Memberships & discounts.",
      },
      { name: "note", label: "Internal note", kind: "textarea" },
    ],
    render: ({ values }) => <QuotePanel compact values={values} />,
  },
  {
    id: "review",
    title: "Review",
    description: "Live price from the server. Nothing is saved until you create the order.",
    fields: () => [
      {
        name: "issue",
        label: "Issue the invoice now",
        kind: "switch",
        wide: true,
        description:
          "On: the order moves to awaiting payment and the family is invoiced. Off: saved as a draft.",
      },
    ],
    render: ({ values }) => <QuotePanel values={values} />,
  },
];

export const orderFlow = defineCreateFlow<OrderFlowValues, OrderFlowData>({
  id: "commerce.order",
  resource: "orders",
  tier: "focus",
  module: "M6",
  title: "New order",
  description: "Sell a membership, pack, camp place, event entry or kit to a family.",
  submitLabel: "Create order",
  // The last step is a custom live-priced review (the generic one can't quote).
  review: false,
  initialValues: () => ({
    payerUserId: null,
    scopeId: null,
    lines: [blankLine()],
    promoCode: "",
    applySiblingDiscount: true,
    note: "",
    issue: true,
    idempotencyKey: newIdempotencyKey(),
  }),
  steps,
});

export function OrderCreateRoute() {
  const payers = useAdminPayers();
  const products = useAdminProducts();
  const invoicing = useInvoicingSettings();
  const create = useCreateOrder();

  const data = useMemo<OrderFlowData | undefined>(() => {
    if (!payers.data || !products.data) return undefined;
    return {
      payers: payers.data,
      products: products.data,
      scopes: [
        { id: "", label: "Payer's home branch" },
        ...(invoicing.data?.scopes ?? []).map((s) => ({
          id: s.scopeId,
          label: `${"— ".repeat(Math.max(0, s.depth))}${s.name}${s.regime ? ` · ${s.regime.name}` : ""}`,
        })),
      ],
    };
  }, [payers.data, products.data, invoicing.data]);

  return (
    <CreateFlow
      data={data}
      flow={orderFlow}
      onSubmit={async (v) => {
        const draft = toDraft(v);
        if (!draft) throw new Error("Choose a payer");
        const o = await create.mutateAsync({
          ...draft,
          submit: v.issue,
          idempotencyKey: v.idempotencyKey,
        });
        toast.success(`Order ${o.number} ${v.issue ? "created" : "saved as draft"}`, {
          description: o.invoice
            ? `Invoice ${o.invoice.number} · ${money(o.invoice.amountDue)} due`
            : undefined,
        });
        return { to: `/orders/${o.id}` };
      }}
    />
  );
}
