import { ArrowRight } from "@gravity-ui/icons";

import type { HomeAiSidekickSection } from "@/src/constants/marketing/content";
import { aiSidekickShellCopy } from "@/src/constants/marketing/content/ai-sidekick-shell.constant";
import { localePath } from "@/src/functions/i18n/locale.function";

import { Eyebrow, More, Section, Title } from "#components/land/kit/base";
import { Cta } from "#components/land/kit/cta";
import type { SectionProps } from "#components/land/sections/types";
import { TRUST_ICONS } from "./fixtures-shell";
import { SidekickStage } from "./sidekick-client";

/**
 * `homeAiSidekick` — "Your academy's sidekick" (ACA-2386; spec and prototype in
 * /work/state/specs/ui/ai-sidekick). A dark ink band on the light page: the eyebrow "Academorix AI",
 * the headline with "sidekick" on the lime slab and the lede; the stage where Academorix AI is played
 * for the owner, a coach, a family and Vision (`./sidekick-client.tsx`, a client island); the trust
 * strip; "See Academorix AI" and the page's lime "Book a demo".
 *
 * Its words are the section's own copy (`src/constants/marketing/content/ai-sidekick-shell.constant.ts`, Arabic on
 * `/ar`); each demo reads its own. The third trust line says where the AI answers come from (Anthropic's
 * models in the United States), never a UAE storage claim (ACA-2253). Nothing here calls the AI
 * service: every answer is scripted from invented data.
 */
export function HomeAiSidekick({ section, site }: SectionProps<HomeAiSidekickSection>) {
  const id = section.anchor ?? section._key;
  const copy = aiSidekickShellCopy(site.locale);
  const headingId = `${id}-heading`;
  return (
    <Section
      bare
      className="aisk"
      head={false}
      id={id}
      kind="aisk-sec"
      labelledBy={headingId}
      tone="night"
    >
      <span aria-hidden="true" className="aisk-deco">
        <i />
        <i />
        <i />
      </span>
      <header className="ld-head center aisk-head">
        <Eyebrow>{copy.eyebrow}</Eyebrow>
        <Title id={headingId} mark={copy.titleMark} size="display">
          {copy.title}
        </Title>
        <p className="ld-lead text-muted aisk-lede">{copy.lede}</p>
      </header>

      <SidekickStage copy={copy} locale={site.locale} />

      <ul aria-label={copy.trustLabel} className="aisk-trust">
        {copy.trust.map((line, i) => {
          const Icon = TRUST_ICONS[i] ?? ArrowRight;
          return (
            <li key={line}>
              <span aria-hidden="true" className="aisk-trust-ico">
                <Icon />
              </span>
              {line}
            </li>
          );
        })}
      </ul>

      <div className="aisk-cta">
        <More href={localePath(copy.more.href, site.locale)} track="ai-sidekick.more">
          {copy.more.label}
        </More>
        <Cta href={localePath(copy.demo.href, site.locale)} size="lg" track="ai-sidekick.demo">
          {copy.demo.label}
        </Cta>
      </div>
    </Section>
  );
}
