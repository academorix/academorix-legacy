import type { Lang } from "@/src/functions/i18n.function";
import { SHELL } from "@/src/functions/shell-copy";
import { BUILD_DAY, PRIVACY_URL, STATUS_URL, TERMS_URL } from "@/src/functions/site.function";

import { LineIcon } from "./line-icons";
import { LanguageSwitch } from "../preferences/preferences";
import { HelpThemeSwitch } from "../theme-switch/theme-switch";

/**
 * The footer under every page (Help Centre style v2, `.v-foot`; proposal principle 8, "every control
 * has one home"): the year and the company, the legal links and System status, the privacy line
 * ("No cookies and no analytics on the Help Centre"), then the language switcher as a quiet text
 * control and the Light / Dark / System segment, the theme's one home. Drawn after Fumadocs' notebook
 * layout, so it spans the page under the sidebar, the article and the rail. The look lives in the
 * help stylesheet (`.help-foot`).
 */
export function HelpFooter({ lang }: { lang: Lang }) {
  const words = SHELL[lang].footer;
  return (
    <footer aria-label={words.label} className="help-foot">
      <span className="help-foot-mark">
        <bdi dir="ltr">© {BUILD_DAY.slice(0, 4)} Figentra</bdi>
      </span>
      <nav aria-label={words.label} className="help-foot-links">
        <a href={PRIVACY_URL}>{words.privacy}</a>
        <a href={TERMS_URL}>{words.terms}</a>
        <a href={STATUS_URL}>{words.status}</a>
      </nav>
      <span className="help-foot-line">
        <LineIcon name="shield" />
        {words.noTracking}
      </span>
      <div className="help-foot-controls">
        <LanguageSwitch lang={lang} variant="quiet" />
        <HelpThemeSwitch lang={lang} />
      </div>
    </footer>
  );
}
