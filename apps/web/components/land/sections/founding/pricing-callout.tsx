/**
 * The founding callout for `/pricing`, sitting on top of the Pro card (dark, never lime; the card's
 * own button stays). Mount it in the plans grid above the offer's plan:
 *
 *   <FoundingPricingCallout locale={locale} className="…" />
 *
 * Rendered only while the offer is open; gone once the places are taken or the date has passed.
 * The places clause appears only when the server returns a number. Words: the founding page
 * document's `foundingHero.callout`; facts: the offer and the price book (`./offer.ts`). The card
 * under it may square its top corners (`rounded-t-none`) so the two read as one.
 */
import { cn } from "@heroui/styles";

import type { Locale } from "@/lib/i18n/locale";

import { More } from "../../kit/base";
import { OfferGate } from "./gate";
import { foundingNow } from "./load";
import { CLOSES_AT, OFFER, offerText } from "./offer";

/** The plan the callout belongs above (`pro`): the offer's plan, from code. */
export const FOUNDING_PLAN = OFFER.plan;

export async function FoundingPricingCallout({
  locale,
  className,
}: {
  locale: Locale;
  className?: string;
}) {
  const now = await foundingNow(locale);
  if (!now || now.state !== "open") return null;
  const { callout } = now.hero;
  return (
    <OfferGate
      closesAt={CLOSES_AT}
      open={
        <aside aria-label={callout.chip} className={cn("dark fd-callout", className)}>
          <p className="flex flex-wrap items-center gap-2">
            <span className="ld-st new">{callout.chip}</span>
            <b>{offerText(callout.title, now.values)}</b>
          </p>
          <p className="ld-small">
            {offerText(callout.body, now.values)}
            {now.left != null ? (
              <b> {offerText(callout.placesLeft, now.values, now.left)}</b>
            ) : null}
          </p>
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
