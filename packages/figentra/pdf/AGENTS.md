# @academorix/pdf — agent notes

- Keep it brand-agnostic: no brand colours, fonts, logos or copy here (they arrive as props / options).
- Digits are Latin in every language (brand decision); money is integer minor units.
- Verify a template by rendering EN and AR to PNG and looking at it (`PREVIEW_DIR` in the commerce
  invoice test writes the PDFs; macOS `sips -s format png x.pdf --out x.png`).

## PII

None stored. Renders whatever the caller passes, in memory.
