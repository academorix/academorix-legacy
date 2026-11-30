/**
 * The 404 and 500 pages (board LandErrorPages): an eyebrow, the title with its marked word, a
 * sentence, two ways on (the home page, the search) and the status number set large, its digits
 * arriving one after another once. No state and no server-only import, so a client boundary can
 * draw it; the page works without JavaScript (the search is a plain form). Never shows a stack:
 * the 500 shows only a short reference the visitor can quote, made from the error's digest. The brand
 * illustration sits over the number (ui.md, "Full-page states always carry a brand illustration").
 */
import { Button } from "@heroui/react";

import { Actions, Cta } from "../kit/cta";
import { Eyebrow, Title } from "../kit/base";
import { InlineLink } from "../kit/link";
import { StateSearch } from "./search-field";
import { BrandIllustration } from "@/src/components/site/spot-illustration";
import type { StatesCopy } from "@/src/constants/marketing/content/schema/site.constant";
import { localePath, type Locale } from "@/src/functions/i18n/locale.function";

/** "8f3a91c2d0" becomes "8f3a 91c2": a reference short enough to read out. */
export function referenceOf(digest: string | undefined): string | null {
  const d = (digest ?? "").replace(/[^a-z0-9]/gi, "").slice(0, 8);
  return d.length >= 4 ? (d.match(/.{1,4}/g) ?? []).join(" ") : null;
}

export function ErrorScreen({
  kind,
  copy,
  search,
  locale,
  reference,
  onRetry,
}: {
  kind: "404" | "500";
  copy: StatesCopy["notFound"] | StatesCopy["serverError"];
  search: StatesCopy["search"];
  locale: Locale;
  /** The 500's quotable reference; nothing is drawn when there is none. */
  reference?: string | null;
  /** The boundary's retry; the 404 has none. */
  onRetry?: { label: string; run: () => void };
}) {
  const titleId = `st-title-${kind}`;
  const is404 = kind === "404";
  const notFound = is404 ? (copy as StatesCopy["notFound"]) : null;
  const serverError = is404 ? null : (copy as StatesCopy["serverError"]);
  // The 404 marks the middle digit, the 500 the first (as drawn).
  const digits = kind.split("");
  const marked = is404 ? 1 : 0;
  return (
    <section aria-labelledby={titleId} className="st-main" role={is404 ? undefined : "alert"}>
      <div className="st-copy">
        <Eyebrow>{copy.eyebrow}</Eyebrow>
        <Title as="h1" className="st-title" id={titleId} mark={copy.titleMark} size="display">
          {copy.title}
        </Title>
        <p className="ld-lead text-muted">{copy.body}</p>
        <Actions className="st-ways">
          <Cta href={localePath("/", locale)} size="lg" track={`error.${kind}.home`}>
            {copy.home}
          </Cta>
          {onRetry ? (
            <Button size="lg" variant="secondary" onPress={onRetry.run}>
              {onRetry.label}
            </Button>
          ) : null}
          <StateSearch action={localePath(search.href, locale)} copy={search} />
        </Actions>
        {notFound ? (
          <p className="ld-fine">
            {notFound.tellBefore}{" "}
            <InlineLink href={localePath(notFound.tellHref, locale)}>
              {notFound.tellLink}
            </InlineLink>{" "}
            {notFound.tellAfter}
          </p>
        ) : serverError ? (
          <p className="ld-fine">
            {reference ? (
              <span className="st-ref">
                {serverError.reference} {reference}
              </span>
            ) : null}{" "}
            {serverError.writeBefore}{" "}
            <InlineLink href={localePath(serverError.writeHref, locale)}>
              {serverError.writeLink}
            </InlineLink>
            {serverError.writeAfter}
          </p>
        ) : null}
      </div>
      <div aria-hidden="true" className="st-side">
        <BrandIllustration className="st-illo" name="error" />
        <div className="st-num">
          {digits.map((d, i) => (
            <i key={i} className={i === marked ? "hl" : undefined}>
              {d}
            </i>
          ))}
        </div>
      </div>
    </section>
  );
}
