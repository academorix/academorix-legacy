/**
 * Advertising pixels (Meta Pixel, Google Ads, Snap, TikTok, LinkedIn Insight) on the landing. For
 * the pilot they never load in PRODUCTION (owner decision G13, ACA-2109; the cookie policy says no
 * advertising cookies): the ids are not read there, so no adapter is built, no pixel script is
 * added whatever the visitor answers, and the consent banner does not even offer an Advertising
 * choice. Other environments keep them, each with its own Advertising yes. The only code that
 * reads these env names is this file's caller, which hands them straight to `adPixelConfig`.
 */
export type AdPixelEnv = {
  NODE_ENV?: string;
  NEXT_PUBLIC_META_PIXEL_ID?: string;
  NEXT_PUBLIC_GOOGLE_ADS_ID?: string;
  NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL?: string;
  NEXT_PUBLIC_SNAP_PIXEL_ID?: string;
  NEXT_PUBLIC_TIKTOK_PIXEL_ID?: string;
  NEXT_PUBLIC_LINKEDIN_PARTNER_ID?: string;
  NEXT_PUBLIC_LINKEDIN_SIGNUP_CONVERSION_ID?: string;
};

export type AdPixelConfig = {
  metaPixelId?: string;
  googleAdsId?: string;
  googleAdsSignupLabel?: string;
  snapPixelId?: string;
  tiktokPixelId?: string;
  linkedInPartnerId?: string;
  /** The Campaign Manager conversion for the sign-up CTA; without it the tag counts its page load only. */
  linkedInSignupConversionId?: number;
  /** Whether the consent banner offers an Advertising choice at all. */
  offerAdvertising: boolean;
};

export function adPixelConfig(env: AdPixelEnv): AdPixelConfig {
  if (env.NODE_ENV === "production") return { offerAdvertising: false };
  const metaPixelId = env.NEXT_PUBLIC_META_PIXEL_ID || undefined;
  const googleAdsId = env.NEXT_PUBLIC_GOOGLE_ADS_ID || undefined;
  const googleAdsSignupLabel = env.NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL || undefined;
  const snapPixelId = env.NEXT_PUBLIC_SNAP_PIXEL_ID || undefined;
  const tiktokPixelId = env.NEXT_PUBLIC_TIKTOK_PIXEL_ID || undefined;
  const linkedInPartnerId = env.NEXT_PUBLIC_LINKEDIN_PARTNER_ID || undefined;
  const conversion = Number(env.NEXT_PUBLIC_LINKEDIN_SIGNUP_CONVERSION_ID);
  return {
    metaPixelId,
    googleAdsId,
    googleAdsSignupLabel,
    snapPixelId,
    tiktokPixelId,
    linkedInPartnerId,
    linkedInSignupConversionId: Number.isInteger(conversion) ? conversion : undefined,
    offerAdvertising: Boolean(
      metaPixelId ||
      (googleAdsId && googleAdsSignupLabel) ||
      snapPixelId ||
      tiktokPixelId ||
      linkedInPartnerId,
    ),
  };
}
