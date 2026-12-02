import { Banner } from "fumadocs-ui/components/banner";

import { CHROME } from "@/src/functions/chrome-copy";
import type { Lang } from "@/src/functions/i18n.function";

import { Badge } from "./status-badge";

/**
 * The review-pending banner (Help canvas v3 "states" 4; CTO ruling 29 Nov): Fumadocs' `Banner`,
 * drawn in the page on a page the production gate holds back (lib/publish-gate.ts), on staging and
 * preview builds only; the public site never shows it. It has no `id`, so Fumadocs gives it no close
 * button: it can't be dismissed. It changes no layout height and stores nothing.
 */
export function ReviewBanner({ lang }: { lang: Lang }) {
  const words = CHROME[lang].review;
  return (
    <Banner changeLayout={false} className="help-review static" height="auto" role="note">
      <span className="help-review-text">
        <strong>{words.title}</strong> {words.body}
      </span>
      <Badge tone="internal">{words.badge}</Badge>
    </Banner>
  );
}
