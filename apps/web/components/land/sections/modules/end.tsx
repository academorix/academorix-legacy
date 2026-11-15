/**
 * The end of a capability page: previous / next cards for the sibling pages (kit prevnext,
 * PAGE-TYPES section 3) and the light closing band (kit LandCtaBand). Server components.
 *
 * `moduleSiblings` draws the shared previous / next cards (`PrevNextFor`, from the product bar's
 * data, so every page of a group agrees); the section's own words are the fallback for a page the
 * product bar does not list.
 */
import { ArrowLeft, ArrowRight } from "@gravity-ui/icons";

import type { CSSProperties } from "react";

import type { ModuleClosingSection, ModuleSiblingsSection } from "@/lib/marketing/content";

import { Bars, Eyebrow, More } from "../../kit/base";
import { Cta, type CtaVariant } from "../../kit/cta";
import { motion, PRESS, Wipe } from "../../kit/motion";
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
            className="mod-next-card ld-press hover:bg-surface-secondary active:bg-surface-tertiary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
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
            className="mod-next-card is-next ld-press hover:bg-surface-secondary active:bg-surface-tertiary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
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

/**
 * A closing action's look. The first is the page's lime action unless it says otherwise; the second
 * is the outline button; "secondary" always means the outline one here, "tertiary" the quiet one.
 * ("Start free trial" is never lime: it is written as `secondary`.)
 */
function closingVariant(
  variant: "primary" | "secondary" | "tertiary" | undefined,
  fallback: CtaVariant,
): CtaVariant {
  if (variant === "primary") return "primary";
  if (variant === "secondary") return "outline";
  if (variant === "tertiary") return "ghost";
  return fallback;
}

export function ModuleClosing({ section }: SectionProps<ModuleClosingSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section aria-labelledby={`${id}-heading`} className="mod-cta" id={id}>
      <Bars className="mod-cta-bars max-md:hidden" size="sm" />
      <div className="ld-wrap mod-cta-grid">
        {/* the speed bars sweep behind the headline, then the buttons rise */}
        <Wipe
          also={["mark"]}
          bg="var(--surface-secondary)"
          className="flex flex-col items-start gap-5"
        >
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <h2 className="ld-h1" id={`${id}-heading`}>
            <MarkTitle mark={section.titleMark} style="slab" title={section.title} />
          </h2>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
        </Wipe>
        <div
          className="mod-cta-act"
          {...motion("stagger")}
          style={{ "--mo-delay": "200ms" } as CSSProperties}
        >
          <Cta
            block
            className={PRESS}
            href={section.primary.href}
            size="lg"
            variant={closingVariant(section.primary.variant, "primary")}
          >
            {section.primary.label}
          </Cta>
          {section.secondary ? (
            <Cta
              block
              className={PRESS}
              href={section.secondary.href}
              size="lg"
              variant={closingVariant(section.secondary.variant, "outline")}
            >
              {section.secondary.label}
            </Cta>
          ) : null}
          {section.fine ? <p className="ld-fine">{section.fine}</p> : null}
        </div>
      </div>
    </section>
  );
}
