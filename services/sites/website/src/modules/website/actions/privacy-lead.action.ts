import { PRIVACY_LEAD_KEYS, privacyLeadContact } from "@academorix/domain";
import { api, type Header } from "encore.dev/api";
import { settings } from "~encore/clients";

import { guard } from "#lib/errors";
import { createPlatformValue } from "#lib/platform-value";
import { limited } from "../../public_site/services/limit.service";
import { PUBLIC_RULE } from "../../public_site/services/limit-rule.service";

/*
 * The platform's Privacy Lead contact (owner decision 17 (C), ACA-2014; `@academorix/domain`
 * legal-gates.ts): the role and role address an operator set in `legal.privacyLead.name` / `.email`,
 * shown on the website's privacy policy page and in the console's Data & privacy settings where a
 * Data Protection Officer's contact would be. Both settings are empty by default and nothing is
 * seeded: until the email is set the answer is `contact: null` and no surface shows anything. No
 * DPO is named (apps/academorix/docs/src/internal/runbooks/privacy-lead.md). Public like every `/website/public/*` read: no
 * sign-in, the same answer for everyone, `Cache-Control: public, max-age=60`, limited per visitor.
 */

/** The contact as shown: a role's name and a role address, never a person's own details. */
export interface PublicPrivacyLeadContact {
  name: string;
  email: string;
}

export interface PublicPrivacyLead {
  /** Null while no valid role address is set. */
  contact: PublicPrivacyLeadContact | null;
  /** `public, max-age=60`. */
  cacheControl: Header<"Cache-Control">;
}

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const read = (keys: string[]) => settings.platformValues({ keys });
const leadName = createPlatformValue(read, PRIVACY_LEAD_KEYS.name, text, "");
const leadEmail = createPlatformValue(read, PRIVACY_LEAD_KEYS.email, text, "");

export const publicWebsitePrivacyLead = api(
  {
    expose: true,
    sensitive: true,
    auth: false,
    method: "GET",
    path: "/website/public/privacy-lead",
  },
  async (): Promise<PublicPrivacyLead> =>
    guard(async () => {
      await limited(PUBLIC_RULE);
      const contact = privacyLeadContact(await leadName.value(), await leadEmail.value());
      return { contact, cacheControl: "public, max-age=60" };
    }),
);
