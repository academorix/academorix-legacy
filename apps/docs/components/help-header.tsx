"use client";

import Link from "fumadocs-core/link";
import { usePathname } from "fumadocs-core/framework";
import { useNotebookLayout } from "fumadocs-ui/layouts/notebook";
import { isLayoutTabActive, LinkItem, type LayoutTab } from "fumadocs-ui/layouts/shared";
import type { ComponentProps } from "react";

import { CHROME } from "@/lib/chrome-copy";
import { isMoreProduct, MORE, productOfPath, TAB_BAR } from "@/lib/help-nav";

import { useHelpLang } from "./use-help-lang";

import { LineIcon } from "./line-icons";
import { MoreMenu, type MoreItem } from "./more-menu";
import { ProductMark } from "./product-mark";
import { StatusBadge } from "./status-badge";

/** A layout tab (one per root folder) with the product its folder holds. */
interface ProductTab {
  product: string;
  tab: LayoutTab;
  active: boolean;
}

function productTabs(tabs: readonly LayoutTab[], pathname: string): ProductTab[] {
  return tabs.flatMap((tab) => {
    const product = productOfPath(tab.url);
    return product ? [{ product, tab, active: isLayoutTabActive(tab, pathname) }] : [];
  });
}

/**
 * The notebook layout's header slot (Fumadocs `slots.header`, nav mode "top", tab mode "navbar";
 * Help canvas v3): the wordmark with "Help Centre", Fumadocs' own search trigger in the field look,
 * the layout's links (status, contact, academorix.com), then the tab row. The tab row is the
 * layout's tabs (one per `root: true` folder) in the boards' order; the More products are one
 * Fumadocs-style menu whose items are drawn as product tiles (components/more-menu.tsx), lit and
 * named after the product while one of its pages is open; Developers comes last after a divider.
 * The words come from the catalogue (lib/chrome-copy.ts), in the language Fumadocs' i18n provider
 * holds; the sidebar, the TOC and the page stay Fumadocs' own.
 */
export function HelpHeader(props: ComponentProps<"header">) {
  const { slots, navItems, props: layout } = useNotebookLayout();
  const pathname = usePathname();
  const lang = useHelpLang();
  const words = CHROME[lang].nav;
  const all = productTabs(layout.tabs, pathname);
  const rank = (p: string) => TAB_BAR.findIndex((t) => t === p);
  const bar = all
    .filter((t) => rank(t.product) >= 0)
    .sort((a, b) => rank(a.product) - rank(b.product));
  const developers = all.find((t) => t.product === "developers");
  const moreItems: MoreItem[] = all
    .flatMap(({ product, tab, active }) =>
      isMoreProduct(product)
        ? [
            {
              product,
              url: tab.url,
              title: tab.title,
              line: CHROME[lang].moreLines[product],
              active,
            },
          ]
        : [],
    )
    .sort((a, b) => MORE.indexOf(a.product) - MORE.indexOf(b.product));
  const barItems = bar.map(({ product, tab }) => ({ product, url: tab.url, title: tab.title }));

  return (
    <header
      id="nd-subnav"
      {...props}
      className="help-header sticky top-(--fd-docs-row-1) z-10 flex flex-col bg-fd-background [grid-area:header] layout:[--fd-header-height:100px] md:layout:[--fd-header-height:112px]"
    >
      <div className="help-top">
        {slots.navTitle ? <slots.navTitle className="help-brand" /> : null}
        {slots.searchTrigger ? (
          <slots.searchTrigger.full className="help-navsearch max-md:hidden" hideIfDisabled />
        ) : null}
        <nav aria-label={words.links} className="help-links max-lg:hidden">
          {navItems.map((item, i) =>
            item.type === "custom" || item.type === "menu" ? null : (
              <LinkItem key={i} className="help-link" item={item}>
                {item.icon}
                {item.text}
                {item.external ? (
                  <LineIcon className="help-link-ext" name="external" size={12} strokeWidth={2.4} />
                ) : null}
              </LinkItem>
            ),
          )}
        </nav>
        <div className="ms-auto flex items-center gap-1 md:hidden">
          {slots.searchTrigger ? <slots.searchTrigger.sm className="p-2" hideIfDisabled /> : null}
          {slots.sidebar ? (
            <slots.sidebar.trigger aria-label={words.openMenu} className="help-iconbutton">
              <LineIcon name="list" size={18} />
            </slots.sidebar.trigger>
          ) : null}
        </div>
      </div>
      <nav aria-label={words.products} className="help-tabs">
        {bar.map(({ product, tab, active }) => (
          <Link
            key={product}
            aria-current={active ? "page" : undefined}
            className="help-tab"
            data-active={active || undefined}
            href={tab.url}
          >
            <ProductMark product={product} />
            {tab.title}
          </Link>
        ))}
        {moreItems.length > 0 ? <MoreMenu bar={barItems} items={moreItems} lang={lang} /> : null}
        {developers ? (
          <>
            <span aria-hidden className="help-vr" />
            <Link
              aria-current={developers.active ? "page" : undefined}
              className="help-tab"
              data-active={developers.active || undefined}
              href={developers.tab.url}
            >
              <ProductMark product="developers" />
              {developers.tab.title}
              <StatusBadge kind="beta" lang={lang} small />
            </Link>
          </>
        ) : null}
      </nav>
    </header>
  );
}
