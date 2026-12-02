import { api } from "encore.dev/api";

import { caller } from "../../../../../service-kit/authz";
import { guard } from "../../../../../service-kit/errors";
import { supportSettings } from "../../support_chat/services/settings-read.service";
import type { SupportChatIdentityWire } from "../functions/wire.function";

/*
 * Which support chat the platform runs (spec 046; `support.chat.provider`, default and only
 * choice "none": in-app support only). `GET /support/chat/identity` answers the provider only, so
 * both apps follow the server and never keep a copy of the setting. With "none" they load no chat:
 * help articles, the Help Centre and contact-support tickets are the support path.
 *
 * The answer carries no identity and no personal data. Support runs on Zoho Desk, not in a chat:
 * the self-hosted chat was retired on 29 Nov 2026 (ACA-2838) and the outside chat provider was
 * declined by the owner on 23 Nov 2026 (ACA-2884). A new provider needs a processors-registry row
 * and a privacy review first.
 */

/** `GET /support/chat/identity`: the platform's support chat provider for the caller's academy. */
export const supportChatIdentity = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/support/chat/identity" },
  async (): Promise<SupportChatIdentityWire> =>
    guard(async () => {
      const a = caller();
      const settings = await supportSettings(a.tenantID);
      return { provider: settings.chatProvider };
    }),
);
