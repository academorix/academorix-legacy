// Academorix file contract:
// Purpose: settings definitions function, part of the forms module.
// Boundary: what settings-definitions.function declares and nothing the rest of the forms module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { defineSettings } from "@academorix/settings";

import { BOT_CHECK_MODES, DEFAULT_BOT_CHECK } from "./bot-check.function";

/*
 * Forms settings (spec 049 Definitions File: data and pure validators only; the Settings
 * Service registry and `pnpm academorix gen settings` import it).
 *
 * `sites.forms.botCheck` (SITE-T35, ACA-1059, CTO decision 2026-11-26; ADR 0021 amendment of that
 * date): how an academy website form tells people from bots. `first-party` is the default and keeps
 * everything on our own hosting (no third party); `turnstile` is an opt-in residency exception (Cloudflare Turnstile on form
 * pages only, Cloudflare named in the form notice). See ./bot-check.ts.
 *
 * Ops holds the global (platform) value and an academy may only tighten it: the options are
 * ranked strictest first for residency, so while the global value is `first-party` no academy can
 * switch Turnstile on, and once Ops allows it (after counsel confirms the exception) an academy may
 * still keep the first-party check. There is no "off" value: one of the two checks always runs.
 */

const EDIT = { tenant: "settings.tenant.edit" } as const;

export default defineSettings("forms", {
  "sites.forms.botCheck": {
    type: "enum",
    default: DEFAULT_BOT_CHECK,
    scopes: ["platform", "tenant"],
    permission: EDIT,
    stricterOnly: { kind: "rank" },
    sensitivity: "public",
    i18n: {
      label: "setting.sites.forms.botCheck",
      description: "setting.sites.forms.botCheck.description",
    },
    keywords: ["bot", "spam", "captcha", "turnstile", "cloudflare", "website", "form"],
    page: "privacy",
    group: "websiteForms",
    validate: (v) =>
      (BOT_CHECK_MODES as readonly unknown[]).includes(v)
        ? null
        : "Choose the first-party check or Cloudflare Turnstile",
    ui: {
      // Strictest first (residency): the first-party check sends nothing to a third party.
      options: [
        { id: "first-party", i18n: "setting.option.sites.forms.botCheck.firstParty" },
        { id: "turnstile", i18n: "setting.option.sites.forms.botCheck.turnstile" },
      ],
    },
    surfaces: ["console"],
  },
});
