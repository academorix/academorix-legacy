/**
 * The "demo" area of the 2026-11 redesign (`/demo`, boards LandDemo and LandDemoDone, and the
 * ACA-2344 design). The page opens with the `demoBooking` section (`../core.ts`), which gains the
 * optional `booking` words below (mirrored in `apps/studio/schemaTypes/sections/land/demo.ts`
 * as `demoBookingCopy` and drawn by `apps/web/components/land/sections/demo/`). It adds one
 * section type, `demoCall` (how the 30 minutes are spent); the rest of the page is core sections.
 *
 * The form's field labels, options and messages stay in `siteSettings.forms` (shared with the
 * founding application); these are the words around the form: what happens next, the done state
 * with the acknowledgement email, and the three ways a request may not go through.
 *
 * Tokens the components fill: `{name}` (the visitor's first name), `{email}` (the address they
 * typed), `{academy}`, `{address}` (our contact address, `siteSettings.contact.email`) and
 * `{reference}` (the short reference of the request, shown only when the server returns it),
 * `{date}` (when the request was sent), `{query}` (what was typed in a picker's search).
 */
import type { LinkRef, SectionBase } from "../core";

/** The acknowledgement email as it lands (`@academorix/emails` `lead-acknowledged`, kind demo). */
export interface DemoAckEmailCopy {
  /** Sender line: "Academorix · forms@academorix.com". */
  from: string;
  subject: string;
  /** "To {email} · {date}" ({date}: when the request was sent, in the page's language). */
  to: string;
  eyebrow: string;
  title: string;
  intro: string;
  /** "Reference" beside the request's reference. */
  reference: string;
  reply: string;
  /** Why the visitor got the email. */
  reason: string;
  /** What the picture shows, for people who cannot see it (`{email}`). */
  alt: string;
  caption: string;
}

/** The done state: the hero says thanks, the email shows how the acknowledgement lands. */
export interface DemoDoneCopy {
  /** Status chip: "Request received". */
  chip: string;
  /** "Reference" before the request's reference. */
  reference: string;
  /** "Thanks, {name}" (the name is painted on the lime slab). */
  title: string;
  /** "We'll email {email} to find a time that suits {academy}. …" */
  body: string;
  primary: LinkRef;
  more: LinkRef;
  /** "No email from us yet? Check your spam folder, or write to {address} with your reference." */
  help: string;
  /** The same line for a request whose reference is not known. */
  helpNoReference: string;
  ack: DemoAckEmailCopy;
}

/** One way a request may not go through: the alert's bold start, its action and its note. */
export interface DemoFailureCopy {
  /** Bold start of the alert ("We couldn't send that just now."). */
  lead: string;
  /** The rest of the alert. `{address}`. */
  body: string;
  /** The action's label. `{address}`. */
  action: string;
  /** A short line beside the action (optional). */
  aside?: string;
  /** The line under the action. `{address}`. */
  fine: string;
}

/**
 * The small words of the form's pickers (docs/standards/ui.md, "Choosing a value"): the country
 * is a picker without search, the sports a picker in multiple mode with chips. On a phone both
 * open as a bottom sheet.
 */
export interface DemoPickerCopy {
  /** Closes the sheet in multiple mode: "Done". */
  done: string;
  /** Empties a multiple choice: "Clear". */
  clear: string;
  /** The count in multiple mode: "{count} selected". */
  selected: string;
  /** Accessible name of a chip's remove button: "Remove {label}". */
  remove: string;
  /** Accessible name of the sheet's close button: "Close". */
  close: string;
  /**
   * The search field at the top of a list of more than 7 options (the sports): its accessible
   * name and placeholder, "Search".
   */
  search: string;
  /** No option matches what was typed: "No matches for "{query}"". */
  noMatches: string;
  /** Empties the search field: "Clear search". */
  clearSearch: string;
}

/** The optional preferred-time picker (ACA-2153). Ids are `DEMO_TIMES` ids. */
export interface DemoTimeCopy {
  /** "Best time for a call, your time (optional)". */
  label: string;
  options: { id: string; label: string }[];
}

/** The marketing opt-in under the consent box (ACA-2153): unticked by default, never required. */
export interface DemoMarketingCopy {
  /** "Email me Academorix news and tips now and then (optional)". */
  label: string;
  /** The line under it: "You can unsubscribe at any time." */
  hint: string;
}

/** The words of `demoBooking` in the 2026-11 design, beside the form copy of `siteSettings.forms`. */
export interface DemoBookingCopy {
  /** The pickers' small words (country, sports). */
  picker: DemoPickerCopy;
  /** "What happens next" and its three steps (the same steps as the acknowledgement email). */
  nextTitle: string;
  next: string[];
  /**
   * The preferred-time picker and the marketing opt-in (ACA-2153). Optional: a dataset copy made
   * before them draws the form without them.
   */
  time?: DemoTimeCopy;
  marketing?: DemoMarketingCopy;
  /** "Rather try it yourself first?" before the trial link. */
  trialPrompt: string;
  /**
   * The contact route for visitors who cannot or would rather not use the form (ACA-2345):
   * "Rather write to us? Email {address} and mention the demo.", `{address}` the site's contact
   * address as a mail link. Optional: a dataset copy made before it draws the intro without it.
   */
  contact?: string;
  /** "Start 15-day free trial" → `console:/sign-up`. */
  trial: LinkRef;
  /** The form's heading: "Tell us about your academy". */
  formTitle: string;
  /** The consent box's name in the error summary ("Permission to contact you"). */
  consentName: string;
  /** "We use these details only to arrange your demo, and store them on Google Cloud in Doha, Qatar. Read the {link}." */
  privacy: string;
  privacyLink: LinkRef;
  /** Accessible name of the hosting country's flag (Qatar) beside the privacy line. */
  flag: string;
  done: DemoDoneCopy;
  /** Shown in place of the form when the request did not go through. */
  failed: {
    /** "Your answers are still here." */
    kept: string;
    /**
     * Short labels of the kept answers where the form's own (siteSettings.forms) are long:
     * "Academy", "Sports". Name and email keep the form's labels.
     */
    keptLabels: { academy: string; sports: string };
    /** "Change my answers": back to the form, nothing lost. */
    edit: string;
    /** The email could not be sent, or the connection dropped: try again. */
    retry: DemoFailureCopy;
    /** Offline: the alert's words (the action and lines are `retry`'s). */
    offline: { lead: string; body: string };
    /** Too many requests: the button waits. */
    wait: DemoFailureCopy;
    /** The form is switched off: write to us instead. */
    mail: DemoFailureCopy;
  };
}

/** One part of the call: how long it takes, what it covers. */
export interface DemoCallPart {
  /** Whole minutes; the parts' sum is the call's length and sets each part's share of the bar. */
  minutes: number;
  title: string;
  body: string;
}

/**
 * `demoCall` (design ACA-2344 §2, "On the call"): the title and lede on the reading-start side; on
 * the other a bar split by minutes (a picture, named in words by `barPart`) and one column per part.
 * The minutes are the information, so the parts are never numbered 01, 02, 03.
 */
export interface DemoCallSection extends SectionBase {
  _type: "demoCall";
  title: string;
  /**
   * The minutes above a part: "{minutes} min". `{total}` is the whole call's minutes, for a language
   * whose count words agree with the number ("5 of 30").
   */
  unit: string;
  /**
   * One part as the bar's accessible name says it: "{minutes} minutes: {title}" (`{total}` too).
   * The parts are joined as a list in the page's language.
   */
  barPart: string;
  parts: DemoCallPart[];
}

/** The section types the demo area adds. */
export type LandDemoSection = DemoCallSection;
