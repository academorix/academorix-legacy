"use client";

import { ArrowRotateRight, TriangleExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";

import { ErrorPage } from "@/src/components/site/error-page";
import { BrandIllustration } from "@/src/components/site/spot-illustration";
import { localePath } from "@/src/functions/i18n/locale.function";

import { Eyebrow, More, Title } from "../kit/base";
import { useSiteCopy } from "../util/site-copy";

/**
 * One part of a page did not load (board LandErrorPages, "This page could not load"): the page,
 * its header and menu stay, and one card says what happened and offers a retry. With `heading` the
 * page's own eyebrow and title stay above the card (the Resources hub's), so the page keeps its
 * place. `role="alert"` announces it; nothing the visitor typed is touched. It takes the place of the
 * page, so the brand illustration sits above the card (ui.md, "Full-page states always carry a brand
 * illustration").
 */
export function SectionFailure({
  onRetry,
  heading = true,
}: {
  onRetry: () => void;
  heading?: boolean;
}) {
  const { locale, settings } = useSiteCopy();
  const states = settings.states;
  if (!states) return <ErrorPage reset={onRetry} />;
  const copy = states.couldNotLoad;
  return (
    <section aria-label={copy.cardTitle} className="st-page">
      {heading ? (
        <div className="st-page-h">
          <Eyebrow>{copy.eyebrow}</Eyebrow>
          <Title as="h1" mark={copy.titleMark} size="display">
            {copy.title}
          </Title>
        </div>
      ) : null}
      <div aria-hidden="true" className="st-fail-art">
        <BrandIllustration name="error" />
      </div>
      <div className="st-fail" role="alert">
        <span aria-hidden="true" className="ld-picto st-fail-ic">
          <TriangleExclamation />
        </span>
        <div className="st-fail-t">
          <h2 className="ld-h3">{copy.cardTitle}</h2>
          <p className="ld-small text-muted">{copy.cardBody}</p>
        </div>
        <div className="st-fail-act">
          <Button size="lg" variant="secondary" onPress={onRetry}>
            {/* rtl-physical: a retry arrow is a rotation, not a direction */}
            <ArrowRotateRight aria-hidden="true" className="size-4" />
            {copy.retry}
          </Button>
          <More href={localePath("/", locale)} track="error.section.home">
            {copy.home}
          </More>
        </div>
      </div>
    </section>
  );
}
