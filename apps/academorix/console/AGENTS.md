# apps/academorix/console — agent guide

The academy management console: a Vite + React Router + Refine single-page app on a Cloudflare Worker, wrapped by
Tauri for the desktop app (`src-tauri/`). Read `README.md`, `apps/academorix/help/src/internal/standards/ui.md` and
`apps/academorix/help/src/internal/standards/console-conventions.md` first; the root `AGENTS.md` rules hold here.

## Rules

1. **The console only talks to the Encore API** through `@academorix/api/react` hooks; there is no fixture or demo
   mode, and a screen never calls `fetch` itself.
2. **Tenant and scope come from the session**, read through `@academorix/tenancy` (`useTenant`, `useActiveScope`,
   `useCan`); never from a route parameter or client input, never a hard-coded academy name.
3. **The page never holds a token.** Sign-in is a Better Auth cookie session (`credentials: "include"`); in the
   desktop app the session token lives in the OS keychain only.
4. **Server's answer decides permissions.** Hide what a persona cannot do, rely on `canManage` and the like.
5. **One UI:** HeroUI v3 / HeroUI Pro and the brand theme tokens, light and dark, RTL, an accessible label on
   every control (`apps/academorix/help/src/internal/standards/ui.md`).
6. **Public build variables are not secrets** (`VITE_*`); no key, token or licence value goes into a file.
7. **Desktop:** what the app keeps on the device is listed in `src-tauri/README.md` ("On the device"); a change
   to it updates that list and the PII table in the root `AGENTS.md`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Everything the signed-in member may see (athletes, guardians, staff, money) | shown from the API only | nothing is cached or stored by the console beyond the session; medical and safeguarding routes are not cached (`gcTime: 0`) and masked in analytics and replay |
| Session (cookie on the web, token in the OS keychain on the desktop) | the browser cookie jar; OS keychain entry `session-token` | cleared on sign-out; see the PII rows for the desktop app in the root `AGENTS.md` |
| Product analytics and crash reports | PostHog and Sentry, only after consent / with no personal data | catalogued props only; see the root `AGENTS.md` rows |
