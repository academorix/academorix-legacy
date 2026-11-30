import { api } from "encore.dev/api";

import { caller } from "../../../../../service-kit/authz";
import { guard } from "../../../../../service-kit/errors";
import { supportSettings } from "../../support_chat/services/settings-read.service";
import type { SupportChatIdentityWire } from "../functions/wire.function";

/*
 * Which support chat the platform runs (spec 046; `support.chat.provider`: none | intercom, default
 * none). `GET /support/chat/identity` answers the provider only, so both apps follow the server and
 * never keep a copy of the setting:
 *
 *   none      no chat anywhere (the default)
 *   intercom  the apps go on to `GET /support/intercom/identity` (intercom.ts), which applies the
 *             audience rule, the academy and mobile switches and the guardian's consent
 *
 * The answer carries no identity and no personal data. The self-hosted support chat this endpoint
 * used to sign for was retired on 29 Nov 2026 (ACA-2838): support runs on Zoho Desk, not in a chat.
 */

/** `GET /support/chat/identity`: the platform's support chat provider for the caller's academy. */
export const supportChatIdentity = api(
  { expose: true, auth: true, method: "GET", path: "/support/chat/identity" },
  async (): Promise<SupportChatIdentityWire> =>
    guard(async () => {
      const a = caller();
      const settings = await supportSettings(a.tenantID);
      return { provider: settings.chatProvider };
    }),
);
