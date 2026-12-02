"use client";

import Link from "fumadocs-core/link";
import { usePathname } from "fumadocs-core/framework";
import { useNotebookLayout } from "fumadocs-ui/layouts/notebook";
import { isLayoutTabActive, LinkItem, type LayoutTab } from "fumadocs-ui/layouts/shared";
import { useEffect, useRef, type ComponentProps } from "react";

import { CHROME } from "@/src/functions/chrome-copy";
import {
  isMoreProduct,
  MORE,
  productBadge,
  productOfPath,
  TAB_BAR,
} from "@/src/functions/help-nav";
import { SHELL } from "@/src/functions/shell-copy";
import { ASSISTANT_URL } from "@/src/functions/site.function";

import { useHelpLang } from "./use-help-lang";

import { AiMark } from "./ai-mark";
import { LineIcon } from "./line-icons";
import { MoreMenu, type MoreItem } from "./more-menu";
import { LanguageSwitch } from "../preferences/preferences";
import { ProductMark } from "./product-mark";
import { ProductStageBadge } from "./status-badge";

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
 * The notebook layout's header slot (Fumadocs `slots.header`, nav mode "top", tab mode "navbar"),
 * drawn as Help Centre style v2's two rows. Row 1 (64 px): the wordmark with "Help Centre",
 * Fumadocs' own search trigger in the field look with its ⌘K keys, then the quiet controls: the
 * layout's links (System status in a new tab, Contact support on the Zoho Desk request page), "Ask
 * the Assistant" (the AI mark and words, the console Assistant's deep link) and the language
 * switcher. Row 2 (48 px): the tab row, the layout's tabs (one per `root: true` folder) in the
 * boards' order, the More menu (a Fumadocs popover drawn as product tiles) and Developers last
 * after a divider, its chip read from the products' one stage list (never hand-set). The words come
 * from the catalogues (lib/chrome-copy.ts, lib/shell-copy.ts) in the language Fumadocs' i18n
 * provider holds; the sidebar, the TOC and the page stay Fumadocs' own.
 */
export function HelpHeader(props: ComponentProps<"header">) {
  const { slots, navItems, props: layout } = useNotebookLayout();
  const pathname = usePathname();
  const lang = useHelpLang();
  const tabRow = useRef<HTMLElement>(null);
  const words = CHROME[lang].nav;
  const shell = SHELL[lang].header;
  const all = productTabs(layout.tabs, pathname);
  const rank = (p: string) => TAB_BAR.findIndex((t) => t === p);
  const bar = all
    .filter((t) => rank(t.product) >= 0)
    .sort((a, b) => rank(a.product) - rank(b.product));
  const developers = all.find((t) => t.product === "developers");
  // On a phone the tab row scrolls sideways: the current tab is brought into view on every product.
  const current = [...bar, ...(developers ? [developers] : [])].find((t) => t.active)?.product;
  useEffect(() => {
    if (!current) return;
    tabRow.current
      ?.querySelector<HTMLElement>(`[data-tab="${current}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current]);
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
  // The More footer repeats the tab row, Developers last (Help canvas v3 HelpMoreGrid).
  const barItems = [...bar, ...(developers ? [developers] : [])].map(({ product, tab }) => ({
    product,
    url: tab.url,
    title: tab.title,
  }));

  return (
    <header id="nd-subnav" {...props} className="help-header">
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
                {item.external ? <LineIcon className="help-link-ext" name="external" /> : null}
                {/* An address on another site opens in a new tab (fumadocs-core Link). */}
                {item.url.startsWith("https://") ? (
                  <span className="sr-only">{shell.newTab}</span>
                ) : null}
              </LinkItem>
            ),
          )}
          <a className="help-link help-link-ask" href={ASSISTANT_URL}>
            <AiMark />
            {shell.ask}
          </a>
          <div className="help-link-lang">
            <LanguageSwitch lang={lang} variant="quiet" />
          </div>
        </nav>
        <div className="ms-auto flex items-center gap-1 md:hidden">
          {slots.searchTrigger ? <slots.searchTrigger.sm className="p-2" hideIfDisabled /> : null}
          {slots.sidebar ? (
            <slots.sidebar.trigger aria-label={words.openMenu} className="help-iconbutton">
              <LineIcon name="list" />
            </slots.sidebar.trigger>
          ) : null}
        </div>
      </div>
      <nav ref={tabRow} aria-label={words.products} className="help-tabs">
        {bar.map(({ product, tab, active }) => (
          <Link
            key={product}
            aria-current={active ? "page" : undefined}
            className="help-tab"
            data-active={active || undefined}
            data-tab={product}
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
              data-tab="developers"
              href={developers.tab.url}
            >
              <ProductMark product="developers" />
              {developers.tab.title}
              <ProductStageBadge badge={productBadge("developers")} lang={lang} />
            </Link>
          </>
        ) : null}
      </nav>
    </header>
  );
}
