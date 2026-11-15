/**
 * `_type → component` map for the earlier Academorix AI section still in use: the home teaser.
 * (The `/ai` page is drawn by `components/land/sections/ai`.)
 */
import { ArrowRight } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "next/link";

import type { AiSection, AiTeaserSection } from "@/lib/marketing/content";

import { AiMark } from "../ai-mark";
import { Badge } from "../badge";
import { Display, Eyebrow } from "../display";
import { Icon } from "../icon";
import { MarkedTitle, TONE, cardCls, textLinkCls } from "../sections/shell";
import type { SectionProps, SectionRenderers } from "../sections/types";

/** Compact home-page teaser: one card, four small assistant tiles, a link to `/ai`. */
function AiTeaser({ section }: SectionProps<AiTeaserSection>) {
  const id = section.anchor ?? section._key;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn(
        "scroll-mt-20 px-4 py-12 sm:px-6 md:py-16 lg:px-10",
        TONE[section.tone ?? "default"],
      )}
      id={id}
    >
      <div
        className={cn(
          cardCls,
          "mx-auto grid max-w-7xl gap-8 p-6 md:p-8 lg:grid-cols-[1fr_1.4fr] lg:items-center lg:gap-12",
        )}
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="new">
              <AiMark className="size-3 text-(--ai-on-volt)" />
              {/* The AI mark replaces the old "✦" (a sparkle the brand never uses); a dataset that
                  still carries it is shown without it until page-home is re-imported. */}
              {section.badge.replace(/^\s*✦\s*/u, "")}
            </Badge>
            <Badge>{section.status}</Badge>
            {section.eyebrow ? <Eyebrow className="ms-1">{section.eyebrow}</Eyebrow> : null}
          </div>
          <Display id={`${id}-heading`} size="title">
            <MarkedTitle mark={section.titleMark} title={section.title} />
          </Display>
          <p className="text-muted">{section.summary}</p>
          <p>
            <Link className={textLinkCls} href={section.link.href}>
              {section.link.label} <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
            </Link>
          </p>
        </div>
        <ul className="grid grid-cols-2 gap-2 sm:gap-3">
          {section.assistants.map((a) => (
            <li
              key={a.name}
              className="flex flex-col gap-2 rounded-(--radius) border border-separator p-3 sm:p-4"
            >
              <Icon className="size-5 text-mark" name={a.icon} />
              <span className="text-sm font-semibold">{a.name}</span>
              <span className="text-xs text-muted">{a.line}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export const AI_SECTIONS: SectionRenderers<AiSection> = {
  aiTeaser: AiTeaser,
};
