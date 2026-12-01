# @academorix/ui — agent rules

Shared web parts used by the landing AND the console (owner feedback, 19 Nov 2026): the arrow link, the
callout family, the immersive hero stage and the header tone, plus `parts.css` (concentric segmented
groups, one trigger look, the link and callout and hero styles). The pattern for each is in
`apps/academorix/docs/src/internal/standards/ui.md` "Shared parts". Fix a cause HERE, never page by page.

- Plain React and the icon set only. No HeroUI import in a component (the CSS targets HeroUI's classes).
- Logical properties only (`ms-`, `ps-`, `inset-inline-*`, `translate` through `--dir`); the arrow mirrors in
  Arabic. Colour is never the only signal; reduced motion keeps the final state.
- Never import from `services/` or `apps/`. Never write a copy string: the app passes its own words.

## PII

none | — | —
