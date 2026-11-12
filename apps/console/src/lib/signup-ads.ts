import type { ConsentChoices, TrackedEvent } from "@academorix/analytics";
import {
  googleAdsAdapter,
  metaPixelAdapter,
  readAdAttribution,
  type AdAttribution,
} from "@academorix/analytics/web";
import type { SignupAttribution } from "@academorix/api";

/*
 * The self-serve sign-up's ad conversion (row 20.16). The visitor answers "Advertising" on the
 * landing, which records the yes in the shared `amx_ad` cookie (`@academorix/analytics/web`
 * ad-attribution); the console never asks itself and loads no pixel anywhere else.
 *
 *   signupAttribution()       the `attribution` for `createAcademy`: undefined without that yes;
 *                             with it, the ad platforms' own cookies (`_fbp`, `_fbc`, `_ga`) and
 *                             the landing's Google Ads click id. The server relays them (hashed
 *                             email, no name, no tenant id) to Meta CAPI / GA4 / Google Ads.
 *   fireSignupConversion(id)  after the academy exists: the Meta Pixel `CompleteRegistration` and
 *                             the Google Ads sign-up conversion, each with the server's
 *                             `conversionEventId` (Meta `eventID`, Ads `transaction_id`), so the
 *                             platform counts the browser and the server event once.
 *
 * Ids by env NAME — `VITE_META_PIXEL_ID`, `VITE_GOOGLE_ADS_ID` +
 * `VITE_GOOGLE_ADS_SIGNUP_LABEL` — set per environment by a human. Unset: no pixel, the server-side conversion still runs.
 */
const metaPixelId = import.meta.env.VITE_META_PIXEL_ID as string | undefined;
const googleAdsId = import.meta.env.VITE_GOOGLE_ADS_ID as string | undefined;
const googleAdsSignupLabel = import.meta.env.VITE_GOOGLE_ADS_SIGNUP_LABEL as string | undefined;

/** Meta's standard event for a finished registration (the server's CAPI event name). */
const META_SIGNUP_EVENT = "CompleteRegistration";

function readCookies(): AdAttribution | null {
  try {
    return typeof document === "undefined" ? null : readAdAttribution(document.cookie);
  } catch {
    return null; // cookies blocked: no attribution
  }
}

/** What the sign-up sends as `createAcademy.attribution`; undefined without the Advertising yes. */
export function signupAttribution(): SignupAttribution | undefined {
  return readCookies() ?? undefined;
}

const ADVERTISING_YES: ConsentChoices = {
  necessary: true,
  analytics: false,
  replay: false,
  advertising: true,
};

/**
 * Fire the sign-up pixels with the server's dedupe id. Nothing happens without an id (the
 * request carried no Advertising yes), when the yes was withdrawn since, or with no pixel
 * configured. Never throws: a blocked pixel never breaks the sign-up.
 */
export function fireSignupConversion(conversionEventId: string | null | undefined): void {
  const dedupeId = conversionEventId?.trim();
  if (!dedupeId || !readCookies()) return;
  const isSignup = (e: TrackedEvent) =>
    e.name === "funnel_step" && e.props.step === "academy_created";
  const adapters = [
    ...(metaPixelId
      ? [
          metaPixelAdapter({
            pixelId: metaPixelId,
            conversion: (e) => (isSignup(e) ? META_SIGNUP_EVENT : null),
          }),
        ]
      : []),
    ...(googleAdsId && googleAdsSignupLabel
      ? [
          googleAdsAdapter({
            conversionId: googleAdsId,
            conversion: (e) => (isSignup(e) ? googleAdsSignupLabel : null),
          }),
        ]
      : []),
  ];
  const event: TrackedEvent = {
    name: "funnel_step",
    props: { step: "academy_created", surface: "console" },
    context: { surface: "console" },
    at: new Date().toISOString(),
    dropped: [],
    dedupeId,
  };
  for (const a of adapters) {
    try {
      a.setConsent?.(ADVERTISING_YES);
      a.track(event);
    } catch {
      /* an ad tag failure never breaks the sign-up */
    }
  }
}
