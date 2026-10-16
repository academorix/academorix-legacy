# invoice-pdf — brand assets for the invoice PDF (backlog 12.2)

`assets/` holds the brand kit's fonts (SIL OFL 1.1, see `assets/fonts/LICENSE.md`) and outlined
logos that the English / Arabic invoice PDF needs. Encore bundles code, not loose files, so
`node services/money/commerce/invoice-pdf/embed-assets.mjs` turns them into the generated module
`assets.generated.ts` (base64) that the template imports.

Status: groundwork only. The invoice template (built on `@academorix/pdf`) and the download /
email-attachment endpoint in commerce are still to build; nothing imports these assets yet.
