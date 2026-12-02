import { useAdminProducts } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { Chip } from "@heroui/react";
import { Link } from "react-router";

import { EmptyState } from "@/components/platform";
import { PageState } from "@/components/platform/page-states";
import { useT } from "@/components/i18n/i18n";

import { kitHeldBack, kitWindow, needsSizes, returnWindow, sizeList } from "./shop-model";

/*
 * The kit window: the kit a family can buy today, as the family sees it (name, price, sizes and
 * the return window), and the kit held back from them. Read from the catalogue only.
 */
export function KitWindow() {
  const t = useT();
  const q = useAdminProducts();
  return (
    <PageState
      error={q.error}
      isPending={!q.data}
      label={t("console.shop.kit.loading")}
      onRetry={() => void q.refetch()}
      rows={4}
    >
      {q.data ? <KitWindowBody products={q.data} /> : null}
    </PageState>
  );
}

function KitWindowBody({
  products,
}: {
  products: NonNullable<ReturnType<typeof useAdminProducts>["data"]>;
}) {
  const t = useT();
  const open = kitWindow(products);
  const held = kitHeldBack(products);
  if (open.length === 0 && held.length === 0)
    return (
      <EmptyState
        why={t("console.shop.kit.empty.description")}
        title={t("console.shop.kit.empty.title")}
      />
    );

  return (
    <div className="space-y-6">
      <section aria-labelledby="kit-open" className="space-y-3">
        <h2 className="type-h3" id="kit-open">
          {t("console.shop.kit.open", { count: open.length })}
        </h2>
        {open.length === 0 ? (
          <p className="type-body text-muted">{t("console.shop.kit.noneOpen")}</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {open.map((p) => {
              const w = returnWindow(p);
              const sizes = sizeList(p);
              return (
                <li key={p.id} className="rounded-surface border border-border bg-surface p-4">
                  <Link
                    className="type-body font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                    to={p.id}
                  >
                    {p.name}
                  </Link>
                  <p className="mt-1 type-data">{formatMoney(p.price)}</p>
                  {p.description ? (
                    <p className="mt-2 type-small text-muted">{p.description}</p>
                  ) : null}
                  <div className="mt-3 flex flex-wrap gap-1">
                    {sizes.map((s) => (
                      <Chip key={s} size="sm" variant="soft">
                        <Chip.Label>{s}</Chip.Label>
                      </Chip>
                    ))}
                    {needsSizes(p) ? (
                      <span className="type-small text-muted">{t("console.shop.noSizes")}</span>
                    ) : null}
                  </div>
                  <p className="mt-3 type-small text-muted">
                    {w.kind === "days"
                      ? t("console.shop.returnDays", { count: w.days })
                      : t("console.shop.notReturnable")}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {held.length > 0 ? (
        <section aria-labelledby="kit-held" className="space-y-2">
          <h2 className="type-h3" id="kit-held">
            {t("console.shop.kit.held", { count: held.length })}
          </h2>
          <p className="type-small text-muted">{t("console.shop.kit.heldHint")}</p>
          <ul className="space-y-1">
            {held.map((p) => (
              <li key={p.id} className="type-body">
                <Link className="hover:underline" to={p.id}>
                  {p.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
