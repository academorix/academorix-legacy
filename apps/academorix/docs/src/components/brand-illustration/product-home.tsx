import Link from "fumadocs-core/link";
import { DocsBody, DocsDescription, DocsTitle } from "fumadocs-ui/layouts/notebook/page";

import { Pictogram } from "@/src/components/pictogram/pictogram";
import { ProductMark } from "@/src/components/brand-illustration/product-mark";
import {
  ProductStageBadge,
  StatusBadge,
  UpdatedBadge,
} from "@/src/components/brand-illustration/status-badge";
import { helpFolder, helpFolders } from "@/src/constants/catalog.constant";
import { CHROME, joinSurfaces, joinWords } from "@/src/functions/chrome-copy";
import { COPY } from "@/src/constants/copy.constant";
import { isProduct } from "@/src/functions/guides.function";
import { isMoreProduct, productBadge } from "@/src/functions/help-nav";
import { langPath, type Lang } from "@/src/functions/i18n.function";
import { folderIcon } from "@/src/functions/nav-icons.function";
import { neighbourTabs, productLanding, type LandingPage } from "@/src/functions/product-home";
import { source } from "@/src/functions/source.function";

/** A product's one line: the home's line for it, or its More tile's line. */
export function productLine(lang: Lang, product: string): string {
  if (isProduct(product)) return COPY[lang].products[product];
  if (isMoreProduct(product)) return CHROME[lang].moreLines[product];
  return "";
}

/** The product folders of `lang`'s menu that hold pages (the tabs and More tiles shown). */
function productsWithPages(lang: Lang): string[] {
  return helpFolders(lang)
    .filter((f) => !f.path.includes("/"))
    .map((f) => f.path);
}

/** How many section titles a section card lists as its line. */
const LINE_TITLES = 3;

/**
 * A product tab's own page (`/<lang>/<product>`; Help canvas v3, HelpProductLanding and its dark
 * board; ACA-2681): the product's stage and newest "Updated" day, its name and line, a strip with
 * the apps its pages apply to, its status and how many articles it has, then a card per sidebar
 * section (pictogram, name, its first article titles, its count, and "Off until your academy asks"
 * when every page in it is off by default), then "Not in this tab?" with the next two tabs. Every
 * fact comes from the articles' frontmatter and flags.ts (lib/product-home.ts); no word is typed
 * here but the headings (lib/chrome-copy.ts). A section's own page stays the card-per-article list.
 */
export function ProductHome({ lang, product }: { lang: Lang; product: string }) {
  const words = CHROME[lang];
  const copy = COPY[lang];
  const pages = source.getPages(lang).filter((p) => p.slugs[0] === product);
  const facts = productLanding(
    product,
    pages.map((p): LandingPage => ({
      slugs: p.slugs,
      product: p.data.product,
      status: p.data.status,
      appliesTo: p.data.appliesTo,
      updated: p.data.updated,
    })),
  );
  const stage = productBadge(product);
  const sectionPages = (slug: string) =>
    pages.filter((p) => p.slugs[1] === slug && p.slugs.length > 2);
  const neighbours = neighbourTabs(product, productsWithPages(lang));
  return (
    <>
      <div className="help-badges not-prose">
        <ProductStageBadge badge={stage} lang={lang} />
        {facts.updated ? <UpdatedBadge day={facts.updated} lang={lang} /> : null}
      </div>
      <DocsTitle className="help-display-title">
        {helpFolder(product, lang)?.title ?? product}
      </DocsTitle>
      <DocsDescription className="help-lede">{productLine(lang, product)}</DocsDescription>
      <div aria-label={words.productHome.facts} className="help-strip not-prose" role="group">
        {facts.surfaces.length > 0 ? (
          <div className="help-strip-cell">
            <span className="help-strip-key">{words.appliesTo.whichApp}</span>
            <span className="help-strip-value">
              {joinSurfaces(
                facts.surfaces.map((s) => words.appliesTo.surfaces[s]),
                lang,
              )}
            </span>
          </div>
        ) : null}
        {stage ? (
          <div className="help-strip-cell">
            <span className="help-strip-key">{words.appliesTo.status}</span>
            <span className="help-strip-value">
              <StatusBadge kind={stage} lang={lang} />
            </span>
          </div>
        ) : null}
        <div className="help-strip-cell">
          <span className="help-strip-key">{words.productHome.inTab}</span>
          <span className="help-strip-value">{copy.parts.articles(facts.pages)}</span>
        </div>
      </div>
      <DocsBody>
        <section aria-labelledby="help-product-sections" className="not-prose help-product-part">
          <h2 className="help-eyebrow" id="help-product-sections">
            <span aria-hidden className="help-tick" />
            {words.productHome.sections}
          </h2>
          <ul className="help-tile-grid">
            {facts.sections.map((section) => {
              const path = `${product}/${section.slug}`;
              const icon = folderIcon(path) ?? folderIcon(product) ?? "ui-info";
              const titles = sectionPages(section.slug)
                .slice(0, LINE_TITLES)
                .map((p) => p.data.title);
              return (
                <li key={section.slug}>
                  <Link className="help-tile" href={langPath(`/${path}`, lang)}>
                    <span className="help-tile-pic">
                      <Pictogram name={icon} />
                    </span>
                    <span className="help-tile-text">
                      <span className="help-tile-title">
                        {helpFolder(path, lang)?.title ?? section.slug}
                      </span>
                      <span className="help-tile-line">{joinWords(titles, lang)}</span>
                      <span className="help-tile-foot">
                        <span className="help-tile-meta">{copy.parts.articles(section.pages)}</span>
                        {section.offByDefault ? (
                          <StatusBadge kind="academy" lang={lang} small />
                        ) : null}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
        {neighbours.length > 0 ? (
          <section aria-labelledby="help-product-elsewhere" className="not-prose help-product-part">
            <h2 className="help-eyebrow" id="help-product-elsewhere">
              <span aria-hidden className="help-tick" />
              {words.productHome.elsewhere}
            </h2>
            <ul className="help-tile-grid">
              {neighbours.map((other) => (
                <li key={other}>
                  <Link className="help-tile" href={langPath(`/${other}`, lang)}>
                    <span className="help-tile-pic">
                      <ProductMark product={other} />
                    </span>
                    <span className="help-tile-text">
                      <span className="help-tile-title">
                        {helpFolder(other, lang)?.title ?? other}
                      </span>
                      <span className="help-tile-line">{productLine(lang, other)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </DocsBody>
    </>
  );
}
