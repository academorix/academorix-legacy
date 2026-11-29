# AI privacy notice pack for counsel (ACA-1444, AI-D31, task row 7.4)

**Draft for counsel review. Not legal advice. Nothing here is published or sent.**

| | |
| --- | --- |
| Who reviews | Outside counsel, with Layla (privacy) checking the facts. Native Arabic and Russian reviewers read the translated strings after counsel approves the English. The owner approves the final text. |
| What we need back | Each file's approval table filled in, and answers to its questions. For the CSV: "OK" or "Fix" with a note in the last two columns of each row. |
| By when | TO SET |

## Files

| File | What it is | For whom |
| --- | --- | --- |
| `privacy-policy-ai-text.md` | Proposed text for the privacy policy (§6, §8, §10, §16), the DPA Annex C AI lines, the in-product notice and consent words, and the website lines to change | Counsel, Layla, owner |
| `store-privacy-labels-ai.md` | App Store App Privacy and Google Play Data safety answers that AI changes | Counsel, Layla, release lead |
| `live-ai-wording.csv` | Every live product string about AI providers, in English, Arabic and Russian, with screen, glossary hint, proposed English, and OK / Fix columns | Counsel (English), native reviewers (Arabic, Russian) |
| `make.mjs` | Rebuilds the CSV from the real catalogs | Engineering |

Rebuild the sheet after any catalog change (no dependencies):

```bash
node docs/reviews/ai-privacy-notice-2026-11-26/make.mjs
```

## Related

- DPIA addendum for AI outside the hosting region: `docs/policies/dpia-ai-us-inference-addendum-2026-11-25.md`
  (ACA-2253), with its one-page summary `docs/reviews/ai-inference-counsel-2026-11-26/counsel-summary.md`.
- Feature-by-feature AI assessment: `docs/policies/dpia-ai-agent-addendum.md`.
- Retention: `docs/policies/ai-retention.md`.
- Live legal text: `docs/legal/v1.0/privacy.en.md`, `docs/legal/v1.0/dpa.en.md`. No agent edits these.
