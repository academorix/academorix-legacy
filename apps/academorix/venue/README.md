# Venue by Academorix

The venue as a plan and in 3D, and its editor, as an app of its own that lives at `/venue` on every console host
(`console.academorix.com`, `<slug>.academorix.com`, a verified custom domain). To the person it is still the console:
the same sign-in, academy, theme, language and lock. ADR 0079 has the decision; `AGENTS.md` has the rules.

Status (ACA-2653): R3, the views. The live page (`/venue`), the wall (`/venue/wall`), the editor (`/venue/:venueId/edit`) and
the developer bench (`/venue/bench`) moved here from the console, which keeps only its "Open Venue" entry, the old addresses
and a `/venue/*` stub. The deploy wiring is R4.

```bash
pnpm --filter @academorix/venue-app dev      # http://localhost:3400/venue/ (proxies /api to VITE_API_URL)
pnpm --filter @academorix/venue-app build
```
