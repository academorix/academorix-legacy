/**
 * `libraryHelp` — the Help Centre band on `/resources` (board LandResources, a dark band): search
 * (opens the Help Centre's own search), its three languages and the articles to start with. The
 * Help Centre is the separate docs app (help.academorix.com); every link opens it in the
 * visitor's language unless they pick another.
 */
import { Magnifier } from "@gravity-ui/icons";

import type { LibraryHelpSection } from "@/lib/marketing/content";

import { Title } from "../../kit/base";
import { ExternalMark, SiteLink } from "../../kit/link";
import type { SectionProps } from "../types";
import { helpHref } from "./data";

export function LibraryHelp({ section, site }: SectionProps<LibraryHelpSection>) {
  const { locale } = site;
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
            <SiteLink className="rs-hsearch" href={helpHref(locale, "/search")} mark={false}>
              <Magnifier aria-hidden="true" />
              {section.search}
              <span className="rs-host">
                help.academorix.com
                <ExternalMark />
              </span>
            </SiteLink>
            <span className="rs-langs">
              {section.languages.map((l) => (
                <SiteLink
                  key={l._key}
                  className="ld-chip"
                  href={helpHref(l.locale)}
                  hrefLang={l.locale}
                  lang={l.locale}
                >
                  {l.label}
                </SiteLink>
              ))}
            </span>
          </div>
          <div className="flex flex-col gap-3">
            <p className="ld-label text-muted">{section.listTitle}</p>
            <nav aria-label={section.listLabel} className="rs-top5">
              {section.items.map((item, i) => (
                <SiteLink key={item._key} href={helpHref(locale, item.path)} mark={false}>
                  <i aria-hidden="true">{i + 1}</i>
                  <span>
                    <b>{item.title}</b>
                    <small>{item.area}</small>
                  </span>
                  <ExternalMark />
                </SiteLink>
              ))}
            </nav>
          </div>
        </div>
      </div>
    </section>
  );
}
