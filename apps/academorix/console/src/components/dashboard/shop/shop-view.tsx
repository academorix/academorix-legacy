/**
 * /commerce/orders/shop — the academy shop. Products read the catalogue (`adminProducts`); the kit
 * window shows what a family sees; `?view=stocktakes` counts kit stock per branch on the stock ledger
 * (ACA-776). `/commerce/orders/shop/:id` is the product drawer (read only: the client does not
 * expose `upsertProduct`, collections or kit windows yet).
 */
import { useAdminProducts } from "@academorix/api/react";
import { formatMoney, ORDER_KINDS, type Product } from "@academorix/domain";
import { Tabs } from "@heroui/react";
import { useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";

import { LifecycleChip } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { filterToggle, KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import { NoAccess, useCommerceCan, useCommerceLabels } from "../commerce/kit";
import { ResourcePageHeader, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { DrawerFacts, DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import { ALL } from "../filters";
import { StocktakesTab } from "../inventory/stocktakes-view";
import { DetailSkeleton, ErrorNote } from "../ui";
import { KitWindow } from "./kit-window";
import { needsSizes, returnWindow, shopSummary, sizeList } from "./shop-model";

type View = "products" | "kit" | "stocktakes";
const VIEWS: readonly View[] = ["products", "kit", "stocktakes"];

function useReturnText() {
  const t = useT();
  return (p: Pick<Product, "returnWindowDays">) => {
    const w = returnWindow(p);
    return w.kind === "days"
      ? t("console.shop.returnDays", { count: w.days })
      : t("console.shop.notReturnable");
  };
}

export function ShopStatusChip({ active }: { active: boolean }) {
  const t = useT();
  return active ? (
    <LifecycleChip label={t("console.shop.status.onSale")} status="published" />
  ) : (
    <LifecycleChip label={t("console.shop.status.hidden")} status="inactive" />
  );
}

function useProductColumns() {
  const t = useT();
  const L = useCommerceLabels();
  const returnText = useReturnText();
  return useMemo<readonly ResourceColumn<Product>[]>(
    () => [
      {
        id: "name",
        header: t("console.shop.col.product"),
        isPrimary: true,
        sortable: true,
        value: (r) => r.name,
        cell: (r) => <span className="font-semibold">{r.name}</span>,
      },
      {
        id: "kind",
        header: t("console.shop.col.kind"),
        sortable: true,
        card: "subtitle",
        value: (r) => L.orderKind(r.kind),
      },
      {
        id: "price",
        header: t("console.shop.col.price"),
        align: "end",
        sortable: true,
        card: "field",
        value: (r) => r.price.amountMinor,
        cell: (r) => <span className="type-data whitespace-nowrap">{formatMoney(r.price)}</span>,
      },
      {
        id: "sizes",
        header: t("console.shop.col.sizes"),
        value: (r) => sizeList(r).join(", "),
        cell: (r) =>
          sizeList(r).join(", ") || (
            <span className="text-muted">{needsSizes(r) ? t("console.shop.noSizes") : "—"}</span>
          ),
      },
      {
        id: "returns",
        header: t("console.shop.col.returns"),
        value: (r) => returnText(r),
      },
      {
        id: "status",
        header: t("console.shop.col.status"),
        sortable: true,
        card: "status",
        value: (r) =>
          r.active ? t("console.shop.status.onSale") : t("console.shop.status.hidden"),
        cell: (r) => <ShopStatusChip active={r.active} />,
      },
    ],
    [t, L, returnText],
  );
}

function ProductsTab() {
  const t = useT();
  const L = useCommerceLabels();
  const navigate = useNavigate();
  const columns = useProductColumns();
  const list = useAdminProducts();
  const products = useResource<Product>({
    noun: "product",
    plural: "products",
    module: "M6",
    list,
  });
  const [status, setStatus] = useState<string>(ALL);
  const toggle = filterToggle(status, setStatus);
  const summary = useMemo(() => shopSummary(products.rows ?? []), [products.rows]);

  return (
    <div className="space-y-6">
      {!products.rows ? (
        <KpiStripSkeleton count={3} label={t("console.shop.kpi.label")} />
      ) : (
        <KpiStrip label={t("console.shop.kpi.label")}>
          <MetricKpi
            detail={t("console.shop.kpi.onSaleDetail")}
            label={t("console.shop.kpi.onSale")}
            value={summary.onSale}
            {...toggle("on_sale")}
          />
          <MetricKpi
            detail={t("console.shop.kpi.hiddenDetail")}
            label={t("console.shop.kpi.hidden")}
            value={summary.hidden}
            {...toggle("hidden")}
          />
          <MetricKpi
            detail={t("console.shop.kpi.kitDetail")}
            label={t("console.shop.kpi.kit")}
            value={summary.kit}
          />
        </KpiStrip>
      )}
      <ResourceTable
        ariaLabel={t("console.shop.title")}
        columns={columns}
        csvFilename="shop-products"
        empty={{
          title: t("console.shop.empty.title"),
          description: t("console.shop.empty.description"),
          pictogram: "invoice",
        }}
        filters={[
          {
            id: "status",
            label: t("console.shop.col.status"),
            allLabel: t("console.shop.filter.allStatuses"),
            options: [
              { id: "on_sale", label: t("console.shop.status.onSale") },
              { id: "hidden", label: t("console.shop.status.hidden") },
            ],
            match: (r, v) => (v === "on_sale" ? r.active : !r.active),
            value: status,
            onChange: setStatus,
          },
          {
            id: "kind",
            label: t("console.shop.col.kind"),
            allLabel: t("console.shop.filter.allKinds"),
            options: ORDER_KINDS.map((k) => ({ id: k, label: L.orderKind(k) })),
            match: (r, v) => r.kind === v,
          },
        ]}
        displayId={(r) => r.id}
        getRowId={(r) => r.id}
        initialSort={{ column: "name", direction: "ascending" }}
        resource={products}
        // Single-row only (ACA-1221): a product only opens; there is nothing to do in bulk.
        rowActions={[
          {
            id: "view",
            label: t("console.shop.open"),
            onAction: (r) => void navigate(r.id),
          },
        ]}
        searchPlaceholder={t("console.shop.search")}
        onView={(r) => void navigate(r.id)}
      />
    </div>
  );
}

export function ShopView() {
  const t = useT();
  const read = useCommerceCan("orders.manage");
  const [params, setParams] = useSearchParams();
  const raw = params.get("view");
  const view: View = VIEWS.find((v) => v === raw) ?? "products";

  if (!read.can)
    return (
      <div className="space-y-6">
        <ResourcePageHeader module="M6" status="live" title={t("console.shop.title")} />
        <NoAccess what={t("console.shop.noAccessWhat")} />
      </div>
    );

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        description={t("console.shop.description")}
        help="shop"
        module="M6"
        status="live"
        title={t("console.shop.title")}
      />
      <Tabs
        selectedKey={view}
        onSelectionChange={(k) => {
          const next = new URLSearchParams(params);
          if (k === "products") next.delete("view");
          else next.set("view", String(k));
          next.delete("stocktake");
          setParams(next, { replace: true });
        }}
      >
        <Tabs.ListContainer>
          <Tabs.List aria-label={t("console.shop.title")}>
            <Tabs.Tab id="products">
              {t("console.shop.tab.products")}
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="kit">
              {t("console.shop.tab.kit")}
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="stocktakes">
              {t("console.shop.tab.stocktakes")}
              <Tabs.Indicator />
            </Tabs.Tab>
          </Tabs.List>
        </Tabs.ListContainer>
      </Tabs>
      {view === "products" ? <ProductsTab /> : view === "kit" ? <KitWindow /> : <StocktakesTab />}
    </div>
  );
}

export function ProductDetailRoute() {
  const t = useT();
  const { id } = useParams();
  return (
    <RouteDrawer kind="product" ariaLabel={t("console.shop.detail.product")} size="md">
      <ProductDetail id={id} />
    </RouteDrawer>
  );
}

function ProductDetail({ id }: { id: string | undefined }) {
  const t = useT();
  const L = useCommerceLabels();
  const returnText = useReturnText();
  const q = useAdminProducts();
  const close = t("console.shop.detail.close");

  if (q.isError)
    return (
      <ResourceDrawer cancelLabel={close} title={t("console.shop.detail.product")}>
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </ResourceDrawer>
    );
  if (!q.data)
    return (
      <ResourceDrawer cancelLabel={close} title={t("console.shop.detail.product")}>
        <DetailSkeleton label={t("console.shop.detail.loading")} rows={6} />
      </ResourceDrawer>
    );
  const p = q.data.find((x) => x.id === id);
  if (!p)
    return (
      <ResourceDrawer cancelLabel={close} title={t("console.shop.detail.product")}>
        <p className="type-body text-muted">{t("console.shop.detail.missing")}</p>
      </ResourceDrawer>
    );
  const sizes = sizeList(p);

  return (
    <ResourceDrawer
      cancelLabel={close}
      meta={<ShopStatusChip active={p.active} />}
      subtitle={L.orderKind(p.kind)}
      title={p.name}
    >
      <div className="space-y-6">
        {p.description ? <p className="type-body">{p.description}</p> : null}
        <DrawerSection title={t("console.shop.detail.sale")}>
          <DrawerFacts
            items={[
              { label: t("console.shop.col.price"), value: formatMoney(p.price) },
              { label: t("console.shop.col.returns"), value: returnText(p) },
              ...(p.sessions !== null
                ? [{ label: t("console.shop.detail.sessions"), value: String(p.sessions) }]
                : []),
              {
                label: t("console.shop.col.sizes"),
                value: sizes.join(", ") || (needsSizes(p) ? t("console.shop.noSizes") : "—"),
                wide: true,
              },
            ]}
          />
        </DrawerSection>
      </div>
    </ResourceDrawer>
  );
}
