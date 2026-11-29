"use client";

import Link from "fumadocs-core/link";
import { Popover, PopoverContent, PopoverTrigger } from "fumadocs-ui/components/ui/popover";
import { useState, type ReactNode } from "react";

import { CHROME, fill } from "@/lib/chrome-copy";
import { productBadge, type MoreProduct } from "@/lib/help-nav";
import type { Lang } from "@/lib/i18n";

import { LineIcon } from "./line-icons";
import { ProductMark } from "./product-mark";
import { ProductStageBadge } from "./status-badge";

/** A More product with pages: its tab (root folder) URL, its name and its one line. */
export interface MoreItem {
  product: MoreProduct;
  url: string;
  title: ReactNode;
  line: string;
  active: boolean;
}

/**
 * The More menu (Help canvas v3, "custom 5"): a Fumadocs popover (`fumadocs-ui/components/ui/popover`,
 * the primitive Fumadocs' own nav `menu` link uses) whose items are drawn as product tiles: the
 * product's glyph, its name "by Academorix", its one line and its stage badge (never "Coming": a
 * product without pages is not listed, so Planner stays out). While a More product's page is open
 * the trigger is lit and named after it ("More products, showing Care"); the footer repeats the
 * tab row's products as tags.
 */
export function MoreMenu({
  lang,
  items,
  bar,
}: {
  lang: Lang;
  items: readonly MoreItem[];
  bar: readonly { product: string; url: string; title: ReactNode }[];
}) {
  const [open, setOpen] = useState(false);
  const words = CHROME[lang].nav;
  const current = items.find((i) => i.active);
  const label = current
    ? fill(words.moreShowing, {
        product: typeof current.title === "string" ? current.title : current.product,
      })
    : words.moreLabel;
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger
        aria-label={label}
        className="help-tab"
        data-active={current ? true : undefined}
        data-open={open || undefined}
      >
        <ProductMark product={current?.product ?? "more"} />
        {current ? current.title : words.more}
        <LineIcon className="help-tab-chev" name="chevronDown" size={12} strokeWidth={2.6} />
      </PopoverTrigger>
      <PopoverContent align="start" className="help-more" sideOffset={8}>
        <div className="help-more-head">
          <span className="help-eyebrow">
            <span aria-hidden className="help-tick" />
            {words.moreLabel}
          </span>
          <span className="help-more-hint">{words.moreHint}</span>
        </div>
        <ul className="help-more-grid">
          {items.map((item) => (
            <li key={item.product}>
              <Link
                aria-current={item.active ? "page" : undefined}
                className="help-prod help-row"
                href={item.url}
                onClick={() => setOpen(false)}
              >
                <span className="help-pic" data-size="lg">
                  <ProductMark product={item.product} size={24} />
                </span>
                <span className="help-prod-text">
                  <span className="help-prod-name">
                    <span className="help-prod-title">{item.title}</span>
                    <span className="help-prod-by">{words.by}</span>
                  </span>
                  <span className="help-prod-line">{item.line}</span>
                  <span>
                    <ProductStageBadge badge={productBadge(item.product)} lang={lang} />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="help-more-foot">
          <span className="help-more-hint">{words.inTabBar}</span>
          {bar
            .filter((b) => b.product !== "start")
            .map((b) => (
              <Link
                key={b.product}
                className="help-pill help-row"
                href={b.url}
                onClick={() => setOpen(false)}
              >
                <ProductMark product={b.product} size={14} />
                {b.title}
              </Link>
            ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
