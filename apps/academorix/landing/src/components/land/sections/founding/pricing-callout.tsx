/**
 * The founding callout for `/pricing`, sitting on top of the Pro card (dark, never lime; the card's
 * own button stays). Mount it in the plans grid above the offer's plan:
 *
 *   <FoundingPricingCallout locale={locale} className="…" />
 *
 * Words: the website endpoint's `pricing_callout` promotion for `/pricing` (`./announcement.ts`);
 * none returned, nothing drawn. Only when the endpoint does not answer: the founding page
 * document's `foundingHero.callout` while the offer is open (places remain; the fallback is
 * recorded). `OfferGate` hides a promotion past its own end instant, when it has one. The card
 * under it may square its top corners (`rounded-t-none`) so the two read as one.
 */
import { cn } from "@heroui/styles";

import type { Locale } from "@/src/functions/i18n/locale.function";

import { More } from "#components/land/kit/base";
import { OfferGate } from "./gate";
import { calloutFor } from "./announcement";
import { OFFER } from "./offer";

/** A promotion with no end date never closes: an instant no clock reaches. */
const NO_END = "9999-12-31T00:00:00.000Z";

/** The plan the callout belongs above (`pro`): the offer's plan, from code. */
export const FOUNDING_PLAN = OFFER.plan;

export async function FoundingPricingCallout({
  locale,
  className,
}: {
  locale: Locale;
  className?: string;
}) {
  const callout = await calloutFor(locale);
  if (!callout) return null;
  return (
    <OfferGate
      closesAt={callout.endsAt ?? NO_END}
      open={
        <aside aria-label={callout.label} className={cn("dark fd-callout", className)}>
          <p className="flex flex-wrap items-center gap-2">
            <span className="ld-st new">{callout.tag}</span>
            <b>{callout.title}</b>
          </p>
          {callout.body || callout.places ? (
            <p className="ld-small">
              {callout.body}
              {callout.places ? <b> {callout.places}</b> : null}
            </p>
          ) : null}
          <More
            className="fd-bar-more self-start"
            href={callout.link.href}
            track="founding.pricing"
          >
            {callout.link.label}
          </More>
        </aside>
      }
    />
  );
}
