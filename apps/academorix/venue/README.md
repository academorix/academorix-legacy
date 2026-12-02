# Venue by Academorix

The venue as a plan and in 3D, and its editor, as an app of its own that lives at `/venue` on every console host
(`console.academorix.com`, `<slug>.academorix.com`, a verified custom domain). To the person it is still the console:
the same sign-in, academy, theme, language and lock. ADR 0079 has the decision; `AGENTS.md` has the rules.

Status (ACA-2653): R2, the shell. Sign-in round trip, tenant and scope from the session, the rail with the console's
places, the top bar, the lock screen, the states and an empty canvas at `/venue`. The views arrive with R3, the deploy
wiring with R4.

```bash
pnpm --filter @academorix/venue-app dev      # http://localhost:3400/venue/ (proxies /api to VITE_API_URL)
pnpm --filter @academorix/venue-app build
```
