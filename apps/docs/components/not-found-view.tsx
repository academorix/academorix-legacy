"use client";

import Link from "fumadocs-core/link";
import { useSearchContext } from "fumadocs-ui/contexts/search";
import { usePathname } from "next/navigation";

import { CHROME } from "@/lib/chrome-copy";
import { COPY } from "@/lib/copy";
import { isLang, type Lang } from "@/lib/i18n";

import { GuideFrame } from "./guide-frame";
import { LineIcon } from "./line-icons";
import { ProductMark } from "./product-mark";

export interface NotFoundData {
  home: string;
  contact: string;
  roles: { title: string; url: string }[];
  popular: { title: string; url: string; product: string }[];
}

/**
 * The branded 404 (Help canvas v3 "page not found"), in the language of the address: the error
 * drawing in the ONE guide frame with its caption, "Error 404", the title, one line, the big
 * search (Fumadocs' search dialog), "Back to the Help Centre" (the one main action, with the
 * ledge) and "Contact support", then the role pages as tags and the editor's Popular pages.
 */
export function NotFoundView({ data }: { data: Record<Lang, NotFoundData> }) {
  const first = usePathname()?.split("/")[1];
  const lang: Lang = isLang(first) ? first : "en";
  const copy = COPY[lang];
  const words = CHROME[lang].notFound;
  const lists = data[lang];
  const { setOpenSearch, enabled } = useSearchContext();
  return (
    <div className="help-404 not-prose">
      <section className="help-404-hero">
        <figure className="help-figure help-404-figure">
          <GuideFrame name="error" size="lead" />
          <figcaption className="help-cap">
            <span aria-hidden className="help-bars">
              <i />
              <i />
              <i />
            </span>
            <span>{words.caption}</span>
          </figcaption>
        </figure>
        <div className="help-404-text">
          <span className="help-eyebrow">
            <span aria-hidden className="help-tick" />
            {words.eyebrow}
          </span>
          <h1 className="help-display-title">{copy.notFoundTitle}</h1>
          <p className="help-lede">{words.lede}</p>
          {enabled ? (
            <button className="help-bigsearch" type="button" onClick={() => setOpenSearch(true)}>
              <LineIcon name="search" size={22} strokeWidth={2.2} />
              <span className="help-bigsearch-hint">{copy.searchPlaceholder}</span>
              <kbd>⌘</kbd>
              <kbd>K</kbd>
            </button>
          ) : null}
          <div className="help-404-actions">
            <Link className="help-cta gap-2" href={lists.home}>
              <LineIcon name="back" size={16} strokeWidth={2.4} />
              {copy.backHome}
            </Link>
            <Link className="help-button" href={lists.contact}>
              {copy.contact}
            </Link>
          </div>
        </div>
      </section>
      <section className="help-404-more">
        <div className="help-404-roles">
          <h2 className="help-h3">{words.roles}</h2>
          <ul className="help-tags">
            {lists.roles.map((r) => (
              <li key={r.url}>
                <Link className="help-pill help-row" href={r.url}>
                  {r.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <nav aria-labelledby="help-404-popular" className="help-panel">
          <h2 className="help-panel-head" id="help-404-popular">
            {words.popular}
          </h2>
          <ul>
            {lists.popular.map((p) => (
              <li key={p.url}>
                <Link className="help-srow help-row" href={p.url}>
                  <span className="help-pic" data-size="sm">
                    <ProductMark product={p.product} size={16} />
                  </span>
                  <span className="min-w-0 flex-1">{p.title}</span>
                  <LineIcon className="text-fd-muted-foreground" name="chevronEnd" size={14} />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </section>
    </div>
  );
}
