/**
 * The decisions of the cookie banner, as plain functions (HIGH RISK: consent). They are the same
 * expressions the banner computed inline before its sheet became a library Modal; they live here so
 * `scripts/__tests__/consent-banner.test.mjs` can replay the old rules against them. Nothing here reads or
 * writes the store: the consent actions are handed in and called in the order the banner always
 * called them (the store first, then the banner's own state).
 */

/** The result of the last answer, for the "saved" confirmation. */
export interface Saved {
  analytics: boolean;
  advertising: boolean;
}

/** The part of `useConsent()` an answer needs. */
export interface ConsentActions {
  acceptAll: () => unknown;
  rejectAll: () => unknown;
  save: (analytics: boolean, replay: boolean, advertising?: boolean) => unknown;
}

/** What shows: the sheet while choosing, the banner while nothing is decided and nobody is choosing. */
export function bannerFlags(input: {
  mounted: boolean;
  shouldAsk: boolean;
  decided: boolean;
  choosing: boolean;
}): { sheetOpen: boolean; bannerVisible: boolean } {
  const { mounted, shouldAsk, decided, choosing } = input;
  return {
    sheetOpen: mounted && choosing,
    bannerVisible: mounted && shouldAsk && !decided && !choosing,
  };
}

/**
 * "Settings open" follows the provider's flag: the render the flag changes, the sheet is shown or
 * hidden with it (`choosing` adopts the flag); any other render keeps what the visitor did.
 */
export function followSettings(seenOpen: boolean, settingsOpen: boolean, choosing: boolean) {
  return seenOpen !== settingsOpen
    ? { seenOpen: settingsOpen, choosing: settingsOpen }
    : { seenOpen, choosing };
}

/** Leaving the sheet (Escape, the scrim, the close button) also closes the settings flag when it was raised or a choice exists. */
export function closesSettingsOnLeave(input: { settingsOpen: boolean; decided: boolean }) {
  return input.settingsOpen || input.decided;
}

/** The sheet's `onOpenChange`: only a close is a "leave"; an open is never asked of it. */
export function onSheetOpenChange(open: boolean, leave: () => void) {
  if (!open) leave();
}

/**
 * "Allow all" covers only what was offered: no advertising yes where no pixel is asked for, and
 * never a replay yes: the landing offers no session replay (the banner and the sheet never name
 * it), so the stored answer and the `consent_updated` event say `replay: false`. The package's
 * `acceptAll()` stores replay true and is therefore not used here (follow-up 7, hr-03).
 */
export function allowAll(consent: ConsentActions, offerAdvertising: boolean): Saved {
  consent.save(true, false, offerAdvertising);
  return { analytics: true, advertising: offerAdvertising };
}

export function onlyNeeded(consent: ConsentActions): Saved {
  consent.rejectAll();
  return { analytics: false, advertising: false };
}

export function saveChoices(
  consent: ConsentActions,
  choices: { analytics: boolean; advertising: boolean; offerAdvertising: boolean },
): Saved {
  const advertising = choices.offerAdvertising && choices.advertising;
  consent.save(choices.analytics, false, advertising);
  return { analytics: choices.analytics, advertising };
}
