# Internal documents

The internal collection of `apps/academorix/help`: architecture decision records, runbooks, security, policies, DPIAs, specs and
standards. It is read in the repository and is never part of the public Help Centre: `source.config.ts` builds only
`src/content/docs`, and `scripts/check-public-build.mjs` fails the build when any
document of this folder reaches the build output (`scripts/public-build.test.mjs` tests the check).

Moved here from the root `docs/` folder by `academorix structure docs` (Window B, ACA-2841; the map is
`.generated/structure/docs.json`), the architecture decision records included: the repository has no root `docs/`
folder. `cbc6fc6270:docs/plans` and `cbc6fc6270:docs/history` were deleted: Linear holds the plans and git keeps
the history. A reference to a deleted document is written `cbc6fc6270:<path>`; read it with
`git show cbc6fc6270:<path>`.

| Folder | What it holds | Files |
| --- | --- | --- |
| [adr/](adr/) | the architecture decision records | 74 |
| [api/](api/) | the generated API catalogues (actions, events, measures, add-ons, residency) and the release baseline | 6 |
| [blueprints/](blueprints/) | generic how-tos that are not Academorix-specific | 1 |
| [domain-connect/](domain-connect/) | the Domain Connect template for custom domains | 2 |
| [guides/](guides/) | the pilot guides handed to academy staff (not the Help Centre) | 3 |
| [integrations/](integrations/) | provider contracts and onboarding notes | 3 |
| [oversight/](oversight/) | Oversight conformance and inspection records | 10 |
| [policies/](policies/) | legal texts (hash-pinned), DPIAs, retention and the processor register | 69 |
| [privacy/](privacy/) | the generated field classes | 1 |
| [product/](product/) | design references and sales material | 48 |
| [release/](release/) | release notes and store answers | 2 |
| [runbooks/](runbooks/) | operating procedures | 56 |
| [security/](security/) | the threat model, the pen-test pack and security audits | 2 |
| [specs/](specs/) | product specifications | 32 |
| [standards/](standards/) | engineering, UI and content standards | 26 |

Kept from the deleted folders, because live code, a test, an ADR or an AGENTS.md references them:

- `apps/academorix/help/src/internal/standards/member-standard-maps` is now `apps/academorix/help/src/internal/standards/member-standard-maps`: tool data: structure check-maps, move-unit, move-wave, module-readmes, unit-check, propose-map and product-move read the module maps.
- `apps/academorix/help/src/internal/standards/member-standard-2026-11.md` is now `apps/academorix/help/src/internal/standards/member-standard-2026-11.md`: the unit standard (version 2): the governing contract the file-contract headers of the services and CLI name.
- `apps/academorix/help/src/internal/standards/member-standard-inventory-2026-11.md` is now `apps/academorix/help/src/internal/standards/member-standard-inventory-2026-11.md`: the counts the unit standard cites; `units inventory --doc` writes its tables.
- `apps/academorix/help/src/internal/standards/structure-inventory.md` is now `apps/academorix/help/src/internal/standards/structure-inventory.md`: written by `structure inventory`, the read-only layout scan the repository standard names.
- `apps/academorix/help/src/internal/specs/050-mobile-e2e/mobile-parity-screenshot-list-2026-11-17.md` is now `apps/academorix/help/src/internal/specs/050-mobile-e2e/mobile-parity-screenshot-list-2026-11-17.md`: written by apps/academorix/mobile scripts/parity-list.mjs from the route inventory of spec 050.
- `apps/academorix/help/src/internal/security/landing-analytics-audit-2026-11-17.md` is now `apps/academorix/help/src/internal/security/landing-analytics-audit-2026-11-17.md`: a privacy audit that apps/academorix/landing scripts/landing-ui-pins.test.mjs pins (row F3, its residual risk).
- `apps/academorix/help/src/internal/integrations/identity-verification-kyc-kyb.md` is now `apps/academorix/help/src/internal/integrations/identity-verification-kyc-kyb.md`: a carve-out file of the company-name guard (the KYB plan): the repository scan must read it.
- `apps/academorix/help/src/internal/integrations/kyc-phase-0-decisions.md` is now `apps/academorix/help/src/internal/integrations/kyc-phase-0-decisions.md`: a carve-out file of the company-name guard, and the fixture its test plants a line into.
- `apps/academorix/help/src/internal/product/stackra-and-brand-engine-recommendation.md` is now `apps/academorix/help/src/internal/product/stackra-and-brand-engine-recommendation.md`: a living document the company-name test reads: it must name the company by its registered name.
- `apps/academorix/help/src/internal/product/community-word-lists/make.mjs` is now `apps/academorix/help/src/internal/product/community-word-lists/make.mjs`: a carve-out file of the company-name guard (a place name in a test sentence).
- `apps/academorix/help/src/internal/product/community-word-lists/pack-ar.md` is now `apps/academorix/help/src/internal/product/community-word-lists/pack-ar.md`: a carve-out file of the company-name guard (generated from make.mjs: the same test sentence).

Merged duplicates (every reference names the file kept):

- `apps/academorix/help/src/internal/blueprints/mobile-app-publishing.md` into `apps/academorix/help/src/internal/blueprints/mobile-app-publishing.md`: a three-line pointer: the generic EAS how-to is the publishing blueprint.
- `apps/academorix/help/src/internal/runbooks/mobile-release.md` into `apps/academorix/help/src/internal/runbooks/mobile-release.md`: a three-line pointer to the mobile release runbook.
