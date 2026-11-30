/**
 * NL2: the visitor's acknowledgement, built from what passed the form's checks. Pure (no I/O):
 * `deliver.ts` renders and sends it, the handler decides when (once, after the lead was accepted).
 *
 * It takes the visitor's address and nothing else they typed: the email says what happens next
 * for the form kind in fixed copy (`@academorix/emails` `lead-acknowledged`) and quotes our
 * reference, so no free text is ever echoed back to an address.
 */
import type { LeadAcknowledgedEmailProps, LeadAcknowledgedKind } from "@academorix/emails";

import {
  DEFAULT_LOCALE,
  copyLocale,
  isLocale,
  localeOfPath,
  type Locale,
} from "../i18n/locale.function";
import type { FormKind } from "./schemas.function";

/** Sent by `submitForm` with the page's route locale (`/ar/demo` → `ar`). */
export const PAGE_LOCALE_HEADER = "x-page-locale";

/**
 * The language of the page the form was sent from: the explicit header when it names a landing
 * locale, else the Referer's path, else English. Anything else a client sends is ignored.
 */
export function pageLocale(header: string | null, referer: string | null): Locale {
  if (header && isLocale(header)) return header;
  if (referer) {
    try {
      return localeOfPath(new URL(referer).pathname);
    } catch {
      // not a URL: fall through
    }
  }
  return DEFAULT_LOCALE;
}

/**
 * The template's copy for each form. The Enterprise enquiry has no copy of its own yet (the
 * template is keyed per kind and translated, en / ar / ru): it uses the demo request's, which
 * promises the same next steps (we read it, we email to find a time, a call). The backend's
 * fallback acknowledges it the same way, since it keeps the enquiry as a demo lead (`persist.ts`).
 *
 * The contact message, the newsletter sign-up and the Oversight briefing request get no
 * acknowledgement (null): the template has no copy for any of them (an authority's briefing request is
 * answered by a person), and none of its kinds says the right thing (a contact may be a family's
 * question; a sign-up's confirmation belongs to whichever list tool the owner chooses).
 */
const ACK_COPY: Record<FormKind, LeadAcknowledgedKind | null> = {
  demo: "demo",
  dpa: "dpa",
  beta: "beta",
  enterprise: "demo",
  contact: null,
  newsletter: null,
  oversight: null,
};

export interface Acknowledgement {
  to: string;
  template: "lead-acknowledged";
  props: LeadAcknowledgedEmailProps;
  /** Resend dedupes a repeat of the same submission's acknowledgement for 24 h. */
  idempotencyKey: string;
}

/**
 * The acknowledgement for one accepted submission, or null when there is no address or the form
 * is not acknowledged.
 */
export function buildAcknowledgement(
  kind: FormKind,
  values: { email?: unknown },
  ref: string,
  locale: Locale,
): Acknowledgement | null {
  const to = typeof values.email === "string" ? values.email.trim() : "";
  const copy = ACK_COPY[kind];
  if (!to || !copy) return null;
  return {
    to,
    template: "lead-acknowledged",
    props: { kind: copy, reference: ref, locale: copyLocale(locale) },
    idempotencyKey: `ack-${kind}-${ref}`,
  };
}
