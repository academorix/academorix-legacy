# Deck sources

The source of the two Academorix decks. The brand-kit deck engine (`~/Projects/brand-kits/_deck`,
shared by every Figentra brand) renders them; the brand itself (logos, tokens, pictograms,
illustrations, email previews) stays in the brand kit.

| Path        | What                                                                                                                                                  |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `content/`  | Slide text: `academorix-sales.{en,ar,ru}.json` (customer deck → `apps/pitch/public`), `academorix-investors.{en,ar}.json` (→ `apps/investors/generated`) |
| `media/`    | `screens/` product screenshots from the demo academy (fictional data; `web/` holds the sizes the decks embed), `team/` founder portraits              |
| `linkedin/` | Founder profile pictures with the Academorix badge, and the brand kit's LinkedIn cover (en, ar)                                                       |
| `tools/`    | PDF export, the investor-site assembler, the profile-picture maker, a colour-maths stand-in for the engine                                            |

## Build

```sh
bash apps/pitch/scripts/build-decks.sh              # both decks → apps/pitch/public and apps/investors/generated
bash apps/pitch/scripts/build-decks.sh --pdf out/   # also image-based PDFs
```

Then deploy each site with `wrangler deploy` from its folder (`apps/pitch`, `apps/investors`).

## Rules for the content

- Every claim is checked against the code and the owner decisions before it ships: live / not live
  follows `docs/runbooks/owner-decisions-*.md`; prices follow `packages/academorix/domain` and
  `docs/sales/pricing-sheet.md`.
- No customer logos, testimonials or case studies until real ones exist. Demo data is fictional and is
  labelled so.
- Presenter notes are public on the customer deck (press N): no internal paths or instructions.
- Arabic and Russian carry the engine's "draft — needs native review" line until a native speaker
  has reviewed them.
- The investor deck holds the ask, the targets and the founders' names and portraits. It is private:
  never deploy it without Cloudflare Access, never to a workers.dev address.
