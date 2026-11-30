import Link from "fumadocs-core/link";
import { DocsDescription, DocsTitle } from "fumadocs-ui/layouts/docs/page";

import { guideEntry, type GuideEntry } from "@/src/constants/catalog.constant";
import { clipCaption, type HelpCopy } from "@/src/constants/copy.constant";
import { newGuides, POPULAR, TOUR } from "@/src/functions/guides.function";
import { langPath, type Lang } from "@/src/functions/i18n.function";
import { STATUS_URL } from "@/src/functions/site.function";

import { GuideCard, GuideGrid, GuideTag, NewChip } from "../guide-cards/guide-cards";
import { GuideFrame } from "../guide-frame/guide-frame";
import { HeroSearch } from "../hero-search/hero-search";

/**
 * The help home's hero (ACA-2351): the title, one line and the search field, beside the tour video
 * (a placeholder until the owner says where real clips are hosted). On a phone the tour sits under
 * the search field.
 */
export function HomeHero({ copy }: { copy: HelpCopy }) {
  return (
    <header className="grid items-center gap-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-3">
        <DocsTitle className="text-4xl">{copy.heroTitle}</DocsTitle>
        <DocsDescription className="mb-1">{copy.heroBody}</DocsDescription>
        <HeroSearch label={copy.searchPlaceholder} />
      </div>
      <figure className="m-0 flex min-w-0 flex-col gap-2">
        <GuideFrame clip={TOUR.clip} kind={TOUR.frame} name={TOUR.picture} size="lead" />
        <figcaption className="text-sm text-fd-muted-foreground">
          <span className="font-semibold text-fd-foreground">{copy.guides.tourTitle}</span>{" "}
          {clipCaption(copy, TOUR.clip ?? "")}
        </figcaption>
      </figure>
    </header>
  );
}

const entries = (paths: readonly string[], lang: Lang) =>
  paths.map((p) => guideEntry(p, lang)).filter((g): g is GuideEntry => g !== undefined);

/**
 * The editor's Popular and New lists (src/functions/guides.function.ts). New guides show a "New" chip and their date,
 * and leave the list 60 days after it.
 */
export function HomeLists({ copy, lang }: { copy: HelpCopy; lang: Lang }) {
  // Latin digits in Arabic too, as the site (apps/academorix/landing/src/functions/i18n/locale.function.ts).
  const date = new Intl.DateTimeFormat(lang === "ar" ? "ar-u-nu-latn" : lang, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const latest = newGuides();
  const fresh = new Map(latest.map((n) => [n.path, n.date]));
  return (
    <>
      <GuideGrid id="help-popular" rows title={copy.guides.popular}>
        {entries(POPULAR, lang).map((g) => (
          <GuideCard
            description={false}
            eyebrow={g.sectionTitle}
            guide={g}
            key={g.path}
            meta={g.visual.clip ? <GuideTag>{copy.guides.video}</GuideTag> : null}
          />
        ))}
      </GuideGrid>
      {latest.length > 0 ? (
        <GuideGrid id="help-new" rows title={copy.guides.latest}>
          {entries(
            latest.map((n) => n.path),
            lang,
          ).map((g) => (
            <GuideCard
              description={false}
              eyebrow={g.sectionTitle}
              guide={g}
              key={g.path}
              meta={
                <>
                  <NewChip>{copy.guides.newChip}</NewChip>
                  <time dateTime={fresh.get(g.path)}>
                    {date.format(new Date(`${fresh.get(g.path)}T00:00:00Z`))}
                  </time>
                </>
              }
            />
          ))}
        </GuideGrid>
      ) : null}
    </>
  );
}

/**
 * "Still need help?": the help centre's one main action, Contact support, takes the ledge (ui.md
 * 5g.4: the Primary's alone); System status beside it is a quiet secondary button.
 */
export function HelpBand({ copy, lang }: { copy: HelpCopy; lang: Lang }) {
  return (
    <section
      aria-labelledby="help-band"
      className="not-prose mt-12 flex flex-wrap items-center justify-between gap-4 rounded-[6px] border border-fd-border bg-fd-card p-5"
    >
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="help-display text-xl font-semibold" id="help-band">
          {copy.guides.needHelpTitle}
        </h2>
        <p className="m-0 text-sm text-fd-muted-foreground">{copy.guides.needHelpBody}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <a className="help-button" href={STATUS_URL}>
          {copy.status}
        </a>
        <Link className="help-cta" href={langPath("/troubleshooting/contact-support", lang)}>
          {copy.contact}
        </Link>
      </div>
    </section>
  );
}
