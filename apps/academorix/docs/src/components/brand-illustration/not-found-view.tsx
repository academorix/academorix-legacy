"use client";

import Link from "fumadocs-core/link";
import { useSearchContext } from "fumadocs-ui/contexts/search";
import { usePathname } from "next/navigation";

import { CHROME } from "@/src/functions/chrome-copy";
import { COPY } from "@/src/constants/copy.constant";
import { isLang, type Lang } from "@/src/functions/i18n.function";
import type { StartLists } from "@/src/functions/start-lists";

import { GuideFrame } from "../guide-frame/guide-frame";
import { LineIcon } from "./line-icons";
import { Pictogram } from "../pictogram/pictogram";
import { RolePicture } from "./role-picture";

/** The 404's lists: the role pages and the Popular list (lib/start-lists.ts). */
export type NotFoundData = StartLists;

/**
 * The branded 404 (Help canvas v3 "page not found"), in the language of the address: the error
 * drawing in the ONE guide frame with its caption, "Error 404", the title, one line, the big
 * search (Fumadocs' search dialog), "Back to the Help Centre" (the one main action, with the
 * ledge) and "Contact support", then the role pages as pills with the role's picture (the home's
 * faces, lib/role-photos.ts) and the editor's Popular pages, each with its own pictogram.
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
              <LineIcon name="search" />
              <span className="help-bigsearch-hint">{copy.searchPlaceholder}</span>
              <kbd>⌘</kbd>
              <kbd>K</kbd>
            </button>
          ) : null}
          <div className="help-404-actions">
            <Link className="help-cta" href={lists.home}>
              <LineIcon name="back" />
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
                <Link className="help-pill help-row help-role-pill" href={r.url}>
                  <RolePicture size={32} slug={r.slug} />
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
                    <Pictogram name={p.icon} />
                  </span>
                  <span className="help-srow-title">{p.title}</span>
                  <LineIcon className="help-srow-chev" name="chevronEnd" />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </section>
    </div>
  );
}
