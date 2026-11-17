<!--
Academorix file contract:
Purpose: Tells an agent what is local to the academy websites Worker: how a site is resolved and rendered, the cookie and header rules and the personal data it touches.
Boundary: Local rules and the unit's PII table only; the root AGENTS.md holds everything shared, and no rule here overrides it.
Runtime: none (documentation read by agents and reviewers).
Governing contract: .claude/worktrees/MEMBER-STANDARD.md
-->

# AGENTS — sites

Read the root AGENTS.md first; this file holds only what is local to this unit.

- **What it is:** `@academorix/sites`, one multi-tenant Cloudflare Worker (Next.js through OpenNext) that renders every academy's public website (ADR 0021). The request `Host` is the only input: `GET /sites/resolve?host=` on the API answers the academy's branding and its published `SiteDocument`, and every miss is a 404. Only `lib/site.ts`, `lib/live.ts` and `lib/preview-site.ts` call the API, on the server, with the host (tenant and scope are never request parameters, root rules 1 and 10).
- **Content is plain text:** sections are allow-listed and the app never renders HTML from content; logos, favicons and share images must be `https` and may not point at our own hosts (`lib/site-url.ts`, `httpsUrl`). Labels are in English, Arabic and Russian (`lib/labels.ts`); the redesigned site is server components only (`components/v2/site.tsx`).
- **Cookies:** the Worker entry (`custom-worker.mjs`, `lib/edge-request.ts`) drops `Cookie` and `Authorization` before the app runs and any `Set-Cookie` on the way out, because the console session cookie (`Domain=academorix.com`) reaches these hosts; only `POST /api/revalidate` keeps `Authorization`. Nothing in the app reads a cookie (`scripts/site-edge.test.mjs`), and `build:cf` refuses to build without the wrapper (`scripts/check-worker-entry.mjs`).
- **Headers and indexing:** every answer carries a CSP with `connect-src 'self'`, HSTS and `nosniff` (`security-headers.mjs`); only production is indexable, every other `ACADEMORIX_APP_ENV` is `noindex, nofollow` with an empty sitemap (`lib/seo.ts`).
- **One UI (root rule 11):** styling comes from the academy's published look and public branding (`lib/color.ts`, `styles/`); `lint` runs `check-rtl` and `check-illustrations`, so keep logical (RTL-safe) classes.
- **Secrets (rule 8):** runtime vars `ACADEMORIX_APP_ENV` and `ACADEMORIX_API_URL` are public; `SITES_REVALIDATE_TOKEN` and `EDGE_WORKER_SHARED_SECRET` are Worker secrets set by the owner, read by name only and never written into a file (`wrangler.jsonc`, `lib/site.ts`).
- **Build and checks:** `build:cf` (Worker entry check, then OpenNext), `smoke:cf` (the built Worker under local workerd with a stand-in API, no network), `typecheck`, `lint`, `test` (the `scripts/site-*.test.mjs` files).

## PII

| Data | Where | Notes |
| --- | --- | --- |
| None of a member, athlete or family: the app renders only the academy's published site text and public branding; the academy's own published contact details (email, phone, address) and a visitor's address for rate limiting pass through, nothing is stored | `apps/sites` (`lib/site.ts`, `lib/live.ts`, `components/sections.tsx`, `components/v2/site.tsx`) | no form, cookie, storage or analytics call in the source; the Worker drops the visitor's `Cookie` / `Authorization` and any `Set-Cookie`; the visitor's address (`CF-Connecting-IP`) is forwarded to the API only for its per-visitor rate limit, with the Worker's edge proof, and is not logged here; the live payload is whitelisted by the API (opaque keys, numbers, times, enums; never a name, a member or a child, `SiteLiveItem` in `@academorix/domain`); the contact email and phone come from the document the academy chose to publish and are shown as typed |
