# Deck sources

The source of the two Academorix decks. The brand-kit deck engine (`~/Projects/brand-kits/_deck`,
shared by every Figentra brand) renders them; the brand itself (logos, tokens, pictograms,
illustrations, email previews) stays in the brand kit.

| Path        | What                                                                                                                                                  |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `content/`  | Slide text: `academorix-sales.{en,ar,ru}.json` (customer deck → `apps/academorix/pitch/public`); the investor deck's text is private and not in this repo |
| `media/`    | `screens/` product screenshots from the demo academy (fictional data; `web/` holds the sizes the decks embed); founder portraits are private, not in this repo |
| `linkedin/` | Founder profile pictures with the Academorix badge, and the brand kit's LinkedIn cover (en, ar)                                                       |
| `tools/`    | PDF export, the investor-site assembler, the profile-picture maker, a colour-maths stand-in for the engine                                            |

## Build

```sh
bash apps/academorix/pitch/scripts/build-decks.sh              # the customer deck → apps/academorix/pitch/public (and the investor deck where its private folder exists)
bash apps/academorix/pitch/scripts/build-decks.sh --pdf out/   # also image-based PDFs
```

Then deploy with `wrangler deploy` from `apps/academorix/pitch` (the investor site deploys from its private folder).

## Rules for the content

- Every claim is checked against the code and the owner decisions before it ships: live / not live
  follows `apps/academorix/help/src/internal/runbooks/owner-decisions-*.md`; prices follow `packages/academorix/domain` and
  `apps/academorix/help/src/internal/product/sales/pricing-sheet.md`.
- No customer logos, testimonials or case studies until real ones exist. Demo data is fictional and is
  labelled so.
- Presenter notes are public on the customer deck (press N): no internal paths or instructions.
- Arabic and Russian carry the engine's "draft — needs native review" line until a native speaker
  has reviewed them.
- The investor deck holds the ask, the targets and the founders' names and portraits. It is private: it is
  not in this repository (`$ACADEMORIX_INVESTOR_DIR` on the owner's machine), and is never deployed without
  Cloudflare Access or to a workers.dev address.
