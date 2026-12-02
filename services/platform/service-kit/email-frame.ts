import type { Academy } from "@academorix/emails";
import type { EmailPalette } from "@academorix/theming/email";

/*
 * #65: the one mapping from a `tenancy.brandingFor` answer to the email frame (logo pair,
 * palette, footer contact). Every academy email — notifications, invites, account mail — takes
 * its branding from tenancy this way; nothing a client sends reaches it.
 */
export interface BrandingAnswer {
  academy: { name: string };
  logoUrl: string | null;
  logoOn: "light" | "dark";
  logoDarkUrl?: string | null;
  palette: EmailPalette | null;
  contact?: Academy["contact"];
}

export function emailFrameOf(b: BrandingAnswer): Academy {
  return {
    name: b.academy.name,
    logoUrl: b.logoUrl,
    logoOn: b.logoOn,
    logoDarkUrl: b.logoDarkUrl ?? null,
    palette: b.palette,
    contact: b.contact ?? null,
  };
}
