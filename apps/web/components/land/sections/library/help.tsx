/**
 * `libraryHelp` — the Help Centre band on `/resources` (board LandResources, a dark band): search
 * (opens the Help Centre's own search), its three languages and the articles to start with. The
 * Help Centre is the separate docs app (help.academorix.com); every link opens it in the
 * visitor's language unless they pick another.
 */
import { ArrowUpRightFromSquare, Magnifier } from "@gravity-ui/icons";

import type { LibraryHelpSection } from "@/lib/marketing/content";

import { Title } from "../../kit/base";
import type { SectionProps } from "../types";
import { helpHref } from "./data";

export function LibraryHelp({ section, site }: SectionProps<LibraryHelpSection>) {
  const { locale } = site;
  const newTab = site.settings.labels.library.opensInNewTab;
  const id = section.anchor ?? section._key;
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-sec tight pt-0!" id={id}>
      <div className="ld-wrap">
        <div className="rs-help dark">
          <div className="flex flex-col items-start gap-5">
            {section.eyebrow ? <p className="ld-eyebrow">{section.eyebrow}</p> : null}
            <Title id={`${id}-heading`} mark={section.titleMark}>
              {section.title ?? ""}
            </Title>
            <p className="ld-body max-w-[46ch] text-muted">{section.body}</p>
            <a
              className="rs-hsearch"
              href={helpHref(locale, "/search")}
              rel="noopener"
              target="_blank"
            >
              <Magnifier aria-hidden="true" />
              {section.search}
              <span className="rs-host">
                help.academorix.com
                <ArrowUpRightFromSquare aria-hidden="true" className="rtl:-scale-x-100" />
              </span>
              <span className="sr-only">{newTab}</span>
            </a>
            <span className="rs-langs">
              {section.languages.map((l) => (
                <a
                  key={l._key}
                  className="ld-chip"
                  href={helpHref(l.locale)}
                  hrefLang={l.locale}
                  lang={l.locale}
                  rel="noopener"
                  target="_blank"
                >
                  {l.label}
                  <span className="sr-only">{newTab}</span>
                </a>
              ))}
            </span>
          </div>
          <div className="flex flex-col gap-3">
            <p className="ld-label text-muted">{section.listTitle}</p>
            <nav aria-label={section.listLabel} className="rs-top5">
              {section.items.map((item, i) => (
                <a
                  key={item._key}
                  href={helpHref(locale, item.path)}
                  rel="noopener"
                  target="_blank"
                >
                  <i aria-hidden="true">{i + 1}</i>
                  <span>
                    <b>{item.title}</b>
                    <small>{item.area}</small>
                  </span>
                  <ArrowUpRightFromSquare aria-hidden="true" className="rtl:-scale-x-100" />
                  <span className="sr-only">{newTab}</span>
                </a>
              ))}
            </nav>
          </div>
        </div>
      </div>
    </section>
  );
}
