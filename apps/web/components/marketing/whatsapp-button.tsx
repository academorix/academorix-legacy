"use client";

import { useConsent } from "@academorix/analytics/web";
import { CommentFill } from "@gravity-ui/icons";

import { useSiteCopy } from "@/components/site/site-copy";
import { whatsappHref } from "@/lib/marketing/site";

/**
 * The floating "Chat with us on WhatsApp" button, bottom-end (left in RTL). The number is
 * `siteSettings.contact.whatsapp`, else `NEXT_PUBLIC_WHATSAPP_NUMBER`; with neither, nothing
 * renders. The message is per locale (`chrome.whatsappMessage`). `data-cta` lets the delegated
 * listener in `lib/analytics.tsx` send the `click`. On phones the consent banner is a full-width
 * bottom sheet, so the button waits until the banner is answered.
 */
export function WhatsAppButton() {
  const { settings } = useSiteCopy();
  const { shouldAsk } = useConsent();
  const href = whatsappHref(
    settings.contact.whatsapp || process.env.NEXT_PUBLIC_WHATSAPP_NUMBER,
    settings.chrome.whatsappMessage,
  );
  if (!href) return null;
  return (
    <a
      className={[
        "fixed end-4 bottom-4 z-40 grid size-14 place-items-center rounded-full bg-[#25d366] text-[#063d1f] shadow-overlay",
        "transition-transform hover:scale-105 motion-reduce:transition-none",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
        shouldAsk ? "max-sm:hidden" : "",
      ].join(" ")}
      data-cta="whatsapp"
      data-cta-area="floating"
      href={href}
      rel="noopener noreferrer"
      target="_blank"
      title={settings.chrome.whatsappLabel}
    >
      <CommentFill aria-hidden className="size-6 rtl:-scale-x-100" />
      <span className="sr-only">
        {settings.chrome.whatsappLabel} {settings.labels.library.opensInNewTab}
      </span>
    </a>
  );
}
