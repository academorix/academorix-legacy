/**
 * The end of a capability page: previous / next cards for the sibling pages (kit prevnext,
 * PAGE-TYPES section 3) and the light closing band (kit LandCtaBand). Server components.
 *
 * `moduleSiblings` draws the shared previous / next cards (`PrevNextFor`, from the product bar's
 * data, so every page of a group agrees); the section's own words are the fallback for a page the
 * product bar does not list.
 */
import { ArrowLeft, ArrowRight } from "@gravity-ui/icons";

import type { ModuleClosingSection, ModuleSiblingsSection } from "@/lib/marketing/content";

import { Bars, Eyebrow, More } from "../../kit/base";
import { Cta } from "../../kit/cta";
import { PrevNextFor } from "../../shell/product-bar";
import { SmartLink } from "../../util/smart-link";
import type { SectionProps } from "../types";
import { MarkTitle } from "./parts";

export async function ModuleSiblings({ section, doc, site }: SectionProps<ModuleSiblingsSection>) {
  const path = "path" in doc && typeof doc.path === "string" ? doc.path : undefined;
  const shared = path
    ? await PrevNextFor({ path, locale: site.locale, id: section.anchor ?? "keep-exploring" })
    : null;
  if (shared) return shared;
  const id = section.anchor ?? section._key;
  return (
    <section aria-labelledby={`${id}-heading`} className="mod-next" id={id}>
      <div className="ld-wrap">
        <div className="mod-next-head">
          <h2 className="ld-h4" id={`${id}-heading`}>
            {section.title}
          </h2>
          <More href={section.all.href}>{section.all.label}</More>
        </div>
        <div className="mod-next-grid">
          <SmartLink
            className="mod-next-card hover:bg-surface-secondary active:bg-surface-tertiary active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            href={section.prev.href}
            icon={false}
            rel="prev"
          >
            <span className="mod-next-dir">
              {/* rtl-physical: the arrow mirrors with the reading direction */}
              <ArrowLeft aria-hidden="true" className="rtl:-scale-x-100" />
              {section.prevLabel}
            </span>
            <b>{section.prev.name}</b>
            <span className="ld-fine">{section.prev.brief}</span>
          </SmartLink>
          <SmartLink
            className="mod-next-card is-next hover:bg-surface-secondary active:bg-surface-tertiary active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            href={section.next.href}
            icon={false}
            rel="next"
          >
            <span className="mod-next-dir">
              {section.nextLabel}
              {/* rtl-physical: the arrow mirrors with the reading direction */}
              <ArrowRight aria-hidden="true" className="rtl:-scale-x-100" />
            </span>
            <b>{section.next.name}</b>
            <span className="ld-fine">{section.next.brief}</span>
          </SmartLink>
        </div>
      </div>
    </section>
  );
}

export function ModuleClosing({ section }: SectionProps<ModuleClosingSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section aria-labelledby={`${id}-heading`} className="mod-cta" id={id}>
      <Bars className="mod-cta-bars max-md:hidden" size="sm" />
      <div className="ld-wrap mod-cta-grid">
        <div className="flex flex-col items-start gap-5">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <h2 className="ld-h1" id={`${id}-heading`}>
            <MarkTitle mark={section.titleMark} style="slab" title={section.title} />
          </h2>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
        </div>
        <div className="mod-cta-act">
          <Cta block href={section.primary.href} size="lg">
            {section.primary.label}
          </Cta>
          {section.secondary ? (
            <Cta block href={section.secondary.href} size="lg" variant="outline">
              {section.secondary.label}
            </Cta>
          ) : null}
          {section.fine ? <p className="ld-fine">{section.fine}</p> : null}
        </div>
      </div>
    </section>
  );
}
