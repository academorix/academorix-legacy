import { ChevronRight } from "@gravity-ui/icons";
import Link from "@/src/components/land/kit/page-link";

import { localePath } from "@/src/functions/i18n/locale.function";
import { getPage, pathOf, type RoleHeroSection } from "@/src/constants/marketing/content";

import { Eyebrow, More, Title } from "#components/land/kit/base";
import { Actions, Cta } from "#components/land/kit/cta";
import type { SectionProps } from "../types";
import { Art } from "./art";
import { withFacts } from "./facts";

/**
 * The trail above a solution page's title: its index page (`/solutions`, by the index page's own
 * title) and the page itself. Nothing is drawn on a page that is not under an index.
 */
async function Crumbs({
  path,
  title,
  locale,
}: {
  path: string;
  title: string;
  locale: SectionProps<RoleHeroSection>["site"]["locale"];
}) {
  const base = path.split("/")[1];
  if (!base || path === `/${base}`) return null;
  const index = await getPage("page", base, locale);
  if (!index) return null;
  return (
    <nav aria-label={index.title}>
      <ol className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
        <li>
          <Link
            className="rounded-(--radius) text-muted transition-colors duration-150 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:opacity-80"
            href={localePath(pathOf(index), locale)}
          >
            {index.title}
          </Link>
        </li>
        <li aria-hidden="true" className="flex">
          <ChevronRight className="size-3.5 rtl:-scale-x-100" />
        </li>
        <li aria-current="page" className="text-foreground">
          {title}
        </li>
      </ol>
    </nav>
  );
}

/**
 * `roleHero` — the top of a role or organisation page (boards LandRole*, LandOrgSchools, canvas
 * v43): light, directly under the product bar. The trail back to `/solutions`, eyebrow, the title
 * with its marked words, the lead, a secondary button and a quiet link; on the far side the role's
 * own composed picture (a screen in its frame cut by the pale panel, a lifted card in front). The
 * page's lime action is the header's and the closing band's; no slanted panel (owner, 15 Nov).
 */
export async function RoleHero({ section, doc, site }: SectionProps<RoleHeroSection>) {
  const id = section.anchor ?? section._key;
  const buttons = section.ctas.filter((c) => c.variant !== "tertiary");
  const links = section.ctas.filter((c) => c.variant === "tertiary");
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-hero ro-hero" id={id}>
      <div className="ld-wrap flex flex-col gap-6">
        <Crumbs locale={site.locale} path={pathOf(doc)} title={doc.title} />
        <div
          className="ro-hero-grid"
          style={{ ["--ro-art-w" as string]: `${section.art.width}px` }}
        >
          <div className="flex min-w-0 flex-col items-start gap-5">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            <Title as="h1" id={`${id}-heading`} mark={section.titleMark} size="display">
              {section.title}
            </Title>
            <p className="ld-lead">{withFacts(section.body)}</p>
            {buttons.length || links.length ? (
              <Actions className="items-center">
                {buttons.map((c) => (
                  <Cta
                    key={c.href + c.label}
                    href={c.href}
                    size="lg"
                    variant={c.variant === "primary" ? "primary" : "secondary"}
                  >
                    {c.label}
                  </Cta>
                ))}
                {links.map((c) => (
                  <More key={c.href + c.label} href={c.href}>
                    {c.label}
                  </More>
                ))}
              </Actions>
            ) : null}
          </div>
          <Art priority art={section.art} className="min-w-0" locale={site.locale} />
        </div>
      </div>
    </section>
  );
}
