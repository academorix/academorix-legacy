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

import { useT } from "@/lib/i18n";

import type { FieldValue } from "../crud/types";
import { CreateFlow, defineCreateFlow, type FlowStep } from "../flows";
import { useDebounced } from "../filters";
import { Bound, money, MoneyText, useCommerceLabels } from "./kit";
import { fieldHelp } from "../help/registry";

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
  const t = useT();
  const L = useCommerceLabels();
  const product = data.products.find((p) => p.id === line.productId);
  const err = (f: string) => errors[`lines.${index}.${f}`];
  const str = (v: FieldValue) => (typeof v === "string" && v ? v : null);
  return (
    <fieldset className="space-y-3 rounded-lg border border-separator p-3">
      <legend className="type-label px-1 text-muted">
        {t("console.commerce.orderCreate.item", { n: index + 1 })}
      </legend>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Bound
            error={err("productId")}
            field={{
              name: `lines.${index}.productId`,
              label: t("console.commerce.orderCreate.field.product"),
              kind: "select",
              required: true,
              options: data.products
                .filter((p) => p.active)
                .map((p) => ({
                  id: p.id,
                  label: `${p.name} · ${L.orderKind(p.kind)} · ${formatMoney(p.price)}`,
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
            label: t("console.commerce.orderCreate.field.athlete"),
            kind: "select",
            options: [
              { id: "", label: t("console.commerce.orderCreate.field.noAthlete") },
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
            label: t("console.commerce.orderCreate.field.quantity"),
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
              label: t("console.commerce.orderCreate.field.size"),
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
              label: t("console.commerce.orderCreate.field.prorateFrom"),
              kind: "date",
              description: t("console.commerce.orderCreate.field.prorateHint"),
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
          {t("console.commerce.orderCreate.removeItem")}
        </Button>
      ) : null}
    </fieldset>
  );
}

/** Live price of the current draft; `compact` shows totals only. */
function QuotePanel({ values, compact }: { values: OrderFlowValues; compact?: boolean }) {
  const t = useT();
  const draft = useDebounced(JSON.stringify(toDraft(values)), 300);
  const parsed = useMemo(() => JSON.parse(draft) as OrderDraft | null, [draft]);
  const q = useOrderQuote(parsed);
  if (!parsed || parsed.lines.length === 0)
    return <p className="type-small text-muted">{t("console.commerce.orderCreate.quote.empty")}</p>;
  if (q.isError)
    return (
      <p className="type-small text-danger" role="alert">
        {t("console.commerce.orderCreate.quote.error")}
      </p>
    );
  if (!q.data)
    return (
      <p className="type-small text-muted">{t("console.commerce.orderCreate.quote.pricing")}</p>
    );
  return compact ? <QuoteTotals quote={q.data} /> : <QuoteView quote={q.data} />;
}

function QuoteTotals({ quote }: { quote: OrderQuote }) {
  const t = useT();
  return (
    <dl
      aria-live="polite"
      className="type-data grid grid-cols-2 gap-x-6 gap-y-1 rounded-md bg-surface-secondary px-3 py-2 text-sm sm:grid-cols-4"
    >
      <div>
        <dt className="type-label text-muted">
          {t("console.commerce.orderCreate.quote.subtotal")}
        </dt>
        <dd>{money(quote.subtotal)}</dd>
      </div>
      <div>
        <dt className="type-label text-muted">
          {t("console.commerce.orderCreate.quote.discount")}
        </dt>
        <dd>{quote.discount.amountMinor ? `−${money(quote.discount)}` : "—"}</dd>
      </div>
      <div>
        <dt className="type-label text-muted">{t("console.commerce.orderCreate.quote.vat")}</dt>
        <dd>{money(quote.tax)}</dd>
      </div>
      <div>
        <dt className="type-label text-muted">{t("console.commerce.orderCreate.quote.total")}</dt>
        <dd className="font-semibold">{money(quote.total)}</dd>
      </div>
    </dl>
  );
}

function QuoteView({ quote }: { quote: OrderQuote }) {
  const t = useT();
  return (
    <div className="space-y-4" aria-live="polite">
      {quote.problems.length ? (
        <div
          className="type-small space-y-1 rounded-md bg-danger-soft px-3 py-2 text-danger-soft-foreground"
          role="alert"
        >
          <p className="flex items-center gap-1.5 font-semibold">
            <TriangleExclamation aria-hidden className="size-3.5" />
            {t("console.commerce.orderCreate.quote.problems")}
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
          <caption className="sr-only">{t("console.commerce.orderCreate.quote.caption")}</caption>
          <thead>
            <tr className="type-label text-muted">
              <th className="px-3 py-2 text-start font-semibold" scope="col">
                {t("console.commerce.orderCreate.quote.itemCol")}
              </th>
              <th className="px-3 py-2 text-end font-semibold" scope="col">
                {t("console.commerce.orderCreate.quote.qty")}
              </th>
              <th className="px-3 py-2 text-end font-semibold" scope="col">
                {t("console.commerce.orderCreate.quote.unit")}
              </th>
              <th className="px-3 py-2 text-end font-semibold" scope="col">
                {t("console.commerce.orderCreate.quote.discount")}
              </th>
              <th className="px-3 py-2 text-end font-semibold" scope="col">
                {t("console.commerce.orderCreate.quote.vat")}
              </th>
              <th className="px-3 py-2 text-end font-semibold" scope="col">
                {t("console.commerce.orderCreate.quote.total")}
              </th>
            </tr>
          </thead>
          <tbody>
            {quote.lines.map((l, i) => (
              <tr key={`${l.id}-${i}`} className="border-t border-separator align-top">
                <th className="px-3 py-2 text-start font-normal" scope="row">
                  <span className="block">{l.description}</span>
                  <span className="type-small block text-muted">
                    {[
                      l.athleteName,
                      l.variant
                        ? t("console.commerce.orderCreate.quote.size", { size: l.variant })
                        : null,
                      l.discountLabel,
                    ]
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
          {t("console.commerce.orderCreate.quote.promo")}{" "}
          <span className="type-data">{quote.promo.code}</span>:{" "}
          {quote.promo.applied
            ? t("console.commerce.orderCreate.quote.promoApplied")
            : (quote.promo.message ?? t("console.commerce.orderCreate.quote.promoNotApplied"))}
        </p>
      ) : null}
      <section
        aria-label={t("console.commerce.orderCreate.quote.issuer")}
        className="rounded-lg border border-separator px-3 py-2"
      >
        <h4 className="type-label text-muted">
          {t("console.commerce.orderCreate.quote.issuedBy")}
        </h4>
        {quote.issuer ? (
          <>
            <p className="text-sm font-medium">{quote.issuer.legalName}</p>
            <p className="type-small text-muted">
              {quote.issuer.regime.name} · {quote.issuer.regime.rateBps / 100}% ·{" "}
              {quote.issuer.regime.taxNumberLabel}{" "}
              <span className="type-data">{quote.issuer.vatNumberMasked || "—"}</span>
              {quote.issuer.inheritedFrom
                ? ` · ${t("console.commerce.orderCreate.quote.inheritedFrom", { from: quote.issuer.inheritedFrom })}`
                : ""}
            </p>
            {quote.issuer.missing.length ? (
              <p className="type-small mt-1 text-warning" role="note">
                {t("console.commerce.orderCreate.quote.missing", {
                  fields: quote.issuer.missing.join(", "),
                })}
              </p>
            ) : null}
          </>
        ) : (
          <p className="type-small text-muted">
            {t("console.commerce.orderCreate.quote.noIssuer")}
          </p>
        )}
      </section>
    </div>
  );
}

function useOrderFlow() {
  const t = useT();
  return useMemo(() => {
    const steps: FlowStep<OrderFlowValues, OrderFlowData>[] = [
      {
        id: "payer",
        title: t("console.commerce.orderCreate.step.payer"),
        description: t("console.commerce.orderCreate.step.payerHint"),
        fields: (d) => [
          {
            name: "payerUserId",
            label: t("console.commerce.orderCreate.step.payer"),
            kind: "select",
            required: true,
            wide: true,
            options: d.payers.map((p) => ({
              id: p.userId,
              label: `${p.name} · ${p.email}${p.walletBalance.amountMinor ? ` · ${t("console.commerce.orderCreate.wallet", { amount: formatMoney(p.walletBalance) })}` : ""}`,
            })),
          },
          {
            name: "scopeId",
            label: t("console.commerce.orderCreate.field.branch"),
            kind: "scope",
            wide: true,
            description: t("console.commerce.orderCreate.field.branchHint"),
            allow: (n) =>
              n.type !== "team" && n.type !== "academy" && d.scopes.some((s) => s.id === n.id),
          },
        ],
        summarize: (v, d) => {
          const p = d.payers.find((x) => x.userId === v.payerUserId);
          return p
            ? [
                {
                  label: t("console.commerce.orderCreate.children"),
                  value: p.children.map((c) => c.name).join(", ") || "—",
                },
              ]
            : [];
        },
      },
      {
        id: "items",
        title: t("console.commerce.orderCreate.step.items"),
        description: t("console.commerce.orderCreate.step.itemsHint"),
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
                {t("console.commerce.orderCreate.addItem")}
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
          if (v.lines.length === 0) e.lines = t("console.commerce.orderCreate.error.noLines");
          v.lines.forEach((l, i) => {
            const p = d.products.find((x) => x.id === l.productId);
            if (!l.productId)
              e[`lines.${i}.productId`] = t("console.commerce.orderCreate.error.product");
            if (!l.quantity || l.quantity < 1)
              e[`lines.${i}.quantity`] = t("console.commerce.orderCreate.error.quantity");
            if (p?.variants.length && !l.variant)
              e[`lines.${i}.variant`] = t("console.commerce.orderCreate.error.size");
          });
          return e;
        },
        summarize: (v, d) =>
          v.lines.map((l, i) => {
            const p = d.products.find((x) => x.id === l.productId);
            const payer = d.payers.find((x) => x.userId === v.payerUserId);
            const who = payer?.children.find((c) => c.id === l.athleteId)?.name;
            return {
              label: t("console.commerce.orderCreate.item", { n: i + 1 }),
              value: [
                p?.name ?? "—",
                l.variant
                  ? t("console.commerce.orderCreate.summary.size", { size: l.variant })
                  : null,
                `× ${l.quantity ?? 1}`,
                who,
                l.prorateFrom
                  ? t("console.commerce.orderCreate.summary.from", { date: l.prorateFrom })
                  : null,
              ]
                .filter(Boolean)
                .join(" · "),
            };
          }),
      },
      {
        id: "discounts",
        title: t("console.commerce.orderCreate.step.discounts"),
        description: t("console.commerce.orderCreate.step.discountsHint"),
        fields: () => [
          {
            name: "promoCode",
            help: fieldHelp("newOrder", "promoCode"),
            label: t("console.commerce.orderCreate.field.promoCode"),
            kind: "text",
            placeholder: t("console.commerce.orderCreate.field.promoPlaceholder"),
          },
          {
            name: "applySiblingDiscount",
            help: fieldHelp("newOrder", "siblingDiscount"),
            label: t("console.commerce.orderCreate.field.sibling"),
            kind: "switch",
            description: t("console.commerce.orderCreate.field.siblingHint"),
          },
          { name: "note", label: t("console.commerce.orderCreate.field.note"), kind: "textarea" },
        ],
        render: ({ values }) => <QuotePanel compact values={values} />,
      },
      {
        id: "review",
        title: t("console.commerce.orderCreate.step.review"),
        description: t("console.commerce.orderCreate.step.reviewHint"),
        fields: () => [
          {
            name: "issue",
            label: t("console.commerce.orderCreate.field.issue"),
            kind: "switch",
            wide: true,
            description: t("console.commerce.orderCreate.field.issueHint"),
          },
        ],
        render: ({ values }) => <QuotePanel values={values} />,
      },
    ];

    return defineCreateFlow<OrderFlowValues, OrderFlowData>({
      id: "commerce.order",
      resource: "orders",
      tier: "focus",
      module: "M6",
      title: t("console.commerce.orderCreate.title"),
      description: t("console.commerce.orderCreate.description"),
      submitLabel: t("console.commerce.orderCreate.submit"),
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
  }, [t]);
}

export function OrderCreateRoute() {
  const t = useT();
  const orderFlow = useOrderFlow();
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
        { id: "", label: t("console.commerce.orderCreate.homeBranch") },
        ...(invoicing.data?.scopes ?? []).map((s) => ({
          id: s.scopeId,
          label: `${"— ".repeat(Math.max(0, s.depth))}${s.name}${s.regime ? ` · ${s.regime.name}` : ""}`,
        })),
      ],
    };
  }, [payers.data, products.data, invoicing.data, t]);

  return (
    <CreateFlow
      data={data}
      flow={orderFlow}
      onSubmit={async (v) => {
        const draft = toDraft(v);
        if (!draft) throw new Error(t("console.commerce.orderCreate.error.payer"));
        const o = await create.mutateAsync({
          ...draft,
          submit: v.issue,
          idempotencyKey: v.idempotencyKey,
        });
        toast.success(
          v.issue
            ? t("console.commerce.orderCreate.toast.created", { number: o.number })
            : t("console.commerce.orderCreate.toast.draft", { number: o.number }),
          {
            description: o.invoice
              ? t("console.commerce.orderCreate.toast.invoice", {
                  number: o.invoice.number,
                  due: money(o.invoice.amountDue),
                })
              : undefined,
          },
        );
        return { to: `/orders/${o.id}` };
      }}
    />
  );
}
