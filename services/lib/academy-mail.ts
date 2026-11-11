import { emailLocale, type Academy, type EmailLocale } from "@academorix/emails";

import { emailFrameOf, type BrandingAnswer } from "./email-frame";

/*
 * The frame and language for an email a producer sends itself (through notifications'
 * `sendTransactionalEmail`): from tenancy's one branding read, never from a request. Best effort:
 * a branding outage gives the Academorix frame in English and the message still goes out.
 *
 * The caller passes `tenancy.brandingFor` itself: Encore attributes a `~encore/clients` call to the
 * service whose file makes it, so a shared lib file can't make it.
 */
export type BrandingCall = (req: {
  tenantId: string;
}) => Promise<{ branding: (BrandingAnswer & { defaultLocale: string | null }) | null }>;

export const ACADEMORIX_FRAME: Academy = { name: "Academorix", logoUrl: null, logoOn: "light" };

export async function academyFrame(
  tenantId: string,
  ask: BrandingCall,
): Promise<{ frame: Academy; locale: EmailLocale }> {
  try {
    const { branding: b } = await ask({ tenantId });
    if (b) return { frame: emailFrameOf(b), locale: emailLocale(b.defaultLocale) };
  } catch {
    // The message still goes out, in the Academorix frame.
  }
  return { frame: ACADEMORIX_FRAME, locale: "en" };
}

/** The first word of a display name ("Reem Aziz" → "Reem"); empty when there is none. */
export const firstNameOf = (name: string | null | undefined): string =>
  (name ?? "").trim().split(/\s+/)[0] ?? "";
