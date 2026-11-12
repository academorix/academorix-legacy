# DPIA note: brand import from an academy's website (context.dev)

Status: **DRAFT. Not live until the owner signs.** The backend exists behind the flag
`branding.import.contextDev` (off in every environment). No key is set and no real call has been
made. This row is **not** in the public sub-processor list, and must not be added there until the
owner signs below.

Plan: `docs/plans/ai-assistant-phases-2026-11-11.md` item 12. Code: `services/platform/tenancy/brand-import.ts`
(endpoint), `brand-import-rule.ts` (checks), `brand-context-dev.ts` (client), `brand-provider.ts`
(key and provider choice), `fake-brand.ts` (the only provider under `encore test`).

## Processing

| Item | Answer |
| --- | --- |
| Purpose | Fill in an academy's branding (logo, colours, fonts, name) from its own public website, so the owner does not type it by hand |
| Who starts it | An owner / admin (`settings.tenant.edit`) presses "import from website" and types the address |
| Data sent | The bare public domain only (for example `youracademy.com`). Never a path, query, academy id, user id, name, email or any record |
| Data received | The site's public brand profile: title, logo URLs, colours, font family names. Each field is re-checked and anything unexpected is dropped |
| Stored by Academorix | Nothing from the answer. The proposal goes back to the browser. The owner keeps what they want through the normal branding save. The audit records the action and the domain only. A per-academy rate counter (hashed key, 2 h expiry) lives in the cache |
| Subjects | None directly. The academy's public website is about an organisation. A site title or logo could contain a person's name (for example a coach-owned academy). That is public business information the owner chose to import |
| Recipient | context.dev (formerly Brand.dev), as a processor or sub-processor |
| Lawful basis | Legitimate interest of the academy (setting up its own branding), started by the academy's owner |
| Special category | None. No child, guardian, health or safeguarding data is involved |

## Sub-processor row (DRAFT, not live until the owner signs)

| Sub-processor | Purpose | Data | Location | Status |
| --- | --- | --- | --- | --- |
| context.dev (formerly Brand.dev) | Reads the public brand (logo, colours, fonts) of an academy's own website when an owner asks | The website's domain name only | To be confirmed from its DPA | **DRAFT, not live until the owner signs; not in the public list** |

## Risks and controls

- **Address abuse (SSRF).** Academorix never opens the address itself. Only a public hostname
  passes (`brandDomain`): no IP address, localhost, private suffix (`.local`, `.internal`, `.lan`,
  …), port or credentials. Only that bare domain goes to the provider.
- **Hostile answers.** The provider's answer is untrusted. Names lose markup and control
  characters and are cut to 80 characters. Logos must be https URLs without credentials. Colours
  must be `#rrggbb` (at most six). Font names must be plain letters, digits, spaces and dashes.
- **Logos hosted by the provider.** The proposal's logo URLs point at the provider's storage.
  Showing them in the browser shows the viewer's IP address to that host. The branding page should
  copy a kept logo into the academy's own private files before saving it (UI not built yet).
- **Cost and misuse.** 10 previews per academy per hour. An `Idempotency-Key` replay answers the
  same without a second call.
- **Key handling.** `secret("ContextDevApiKey")` is read only through `readAppSecret`. It is
  never logged, returned or stored in a file. Errors carry the HTTP status only.
- **Off by default.** With the flag off the endpoint answers `not_found` and nothing is sent.

## Before the flag turns on (owner)

1. Sign this note, and confirm context.dev's DPA, data region and retention of looked-up domains.
2. Re-check the two endpoint paths in `brand-context-dev.ts` against docs.context.dev.
3. Set `ContextDevApiKey` per environment (`encore secret set`). The value stays with the owner.
4. Add the sub-processor row above to the public list.
5. Turn `branding.import.contextDev` on, first in development.

The branding page and onboarding UI that call `useBrandImportPreview` are not built. They belong
to the worker who owns those pages.

Owner sign-off: ________________ Date: __________
