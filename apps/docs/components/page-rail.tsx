import { BookOpen, FileText, LayoutCellsLarge } from "@gravity-ui/icons";
import { useId } from "react";

import { CHROME, fill, formatDay, formatShortDay, readTime } from "@/lib/chrome-copy";
import type { Lang } from "@/lib/i18n";

import { AiMark } from "./ai-mark";
import { CopyButton } from "./copy-button";
import { FeedbackWidget } from "./feedback-widget";
import { LineIcon } from "./line-icons";

/** What the rail says about one page (worked out by the page route). */
export interface RailFacts {
  /** The page's own path, `/<lang>/<product>/…`. */
  page: string;
  /** Its full address, for "Copy page link". */
  address: string;
  /** The day the page last changed what it says, `YYYY-MM-DD`. */
  updated: string;
  /** The day this build checked the page against the code (frontmatter v2), `YYYY-MM-DD`. */
  checked: string;
  /** Reading time in whole minutes. */
  minutes: number;
  /** Where "Explain this page" opens the Assistant. */
  explain: string;
}

/**
 * The rail under "On this page" (Fumadocs `tableOfContent.footer`; Help Centre style v2 `.v-prog`,
 * `.v-meta`, `.v-short`, `.v-fb`; reading progress sits above it, components/reading-progress.tsx):
 * Updated, "Checked against the product on …" and the reading time; the
 * Shortcuts (View as Markdown: the page's own `.md`; Explain this page; Copy page link); then
 * "Was this page helpful?" (ACA-2690).
 */
export function PageRail({ lang, facts }: { lang: Lang; facts: RailFacts }) {
  const words = CHROME[lang].rail;
  const id = useId();
  return (
    <div className="help-rail">
      <ul className="help-meta-list">
        <li className="help-meta">
          <LineIcon name="clock" />
          <time dateTime={facts.updated}>
            {fill(words.updated, { date: formatDay(facts.updated, lang) })}
          </time>
        </li>
        <li className="help-meta">
          <LineIcon name="check" />
          <time dateTime={facts.checked}>
            {fill(words.checked, { date: formatShortDay(facts.checked, lang) })}
          </time>
        </li>
        <li className="help-meta">
          <BookOpen aria-hidden className="help-ic" />
          {readTime(facts.minutes, lang)}
        </li>
      </ul>
      <section aria-labelledby={`${id}-short`}>
        <p className="help-rail-head" id={`${id}-short`}>
          <LayoutCellsLarge aria-hidden className="help-ic" />
          {words.shortcuts}
        </p>
        <ul className="help-short">
          <li>
            <a className="help-short-item" href={`${facts.page}.md`} type="text/markdown">
              <FileText aria-hidden className="help-ic" />
              {words.markdown}
            </a>
          </li>
          <li>
            <a className="help-short-item" href={facts.explain}>
              <AiMark />
              {words.explain}
            </a>
          </li>
          <li>
            <CopyButton
              copied={words.linkCopied}
              failed={words.copyFailed}
              label={words.copyLink}
              value={facts.address}
              variant="row"
            />
          </li>
        </ul>
      </section>
      <FeedbackWidget lang={lang} page={facts.page} />
    </div>
  );
}
