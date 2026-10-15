# Spec 056 — decisions on the brief's open questions (2026-10-10)

Recommendations by Claude, accepted under the owner's "proceed with all recommendations" unless
the owner overrides. Anything that adds a vendor or dependency also needs an ADR
(`architecture-guardian`) before code.

| # | Question | Decision |
|---|---|---|
| D1 | Drawer or page? | Drawer for contextual CRUD, full page for a workspace (season detail, Studio, Front Desk POS, Dashboard Studio, form builder, tenant website editor). |
| D2 | Form builder: build or buy? | Build on our own versioned JSON schema (sections / fields / rules), rendered by a shared renderer on web and native. Editor UI = HeroUI Pro + dnd-kit. No hosted form SaaS (data residency, minors). |
| D3 | Template / rich-text editor | Tiptap (MIT core, ProseMirror) with a variables extension; stored as JSON, rendered server-side to HTML / PDF. No raw HTML editing. ADR needed (new dependency). |
| D4 | Invoice / document PDFs EN + AR | Server-side rendering in a service (React PDF or HTML → PDF with an RTL-capable font set from the brand kit), stored in private files, signed URLs. ADR picks the renderer. |
| D5 | Tenant website: Sanity or own? | Own: a new `apps/sites` Next.js app (like apps/web) resolving the academy by subdomain / custom domain from bootstrap settings; pages + templates + menus + SEO stored in the academy's own CMS tables (services `cms` sub-domain). Sanity stays for the Academorix marketing site only (per-tenant Sanity datasets don't scale and leak cost). |
| D6 | Payment methods in the App directory | Yes: each method (Stripe card, Apple Pay, cash, bank transfer, later local wallets) is an app in the directory; enabling one makes it appear in Payments. Academorix Pay = Stripe Connect direct charges on the academy's account (amended 2026-10-15, ADR 0006; was destination charges); merchant wallet = ledger balance derived (never a mutable balance column), payouts via Stripe. |
| D7 | Coupons + referrals | Promotions engine in commerce: codes and automatic discounts applicable to sessions, memberships, programmes and products; referral programme under Marketing with referral links, rewards as promotions / wallet credit, mobile invite flow, landing page join. |
| D8 | Global ID format | Keep the existing prefixed public ids as the canonical id; add a human display id per entity type (e.g. `ATH-000123`, per-tenant sequence) shown everywhere with Copy ID; QR codes carry a signed revocable token, never the id or personal data. |
| D9 | Wallet passes | Apple Wallet (PassKit, signing certificate — owner provides) + Google Wallet (issuer account — owner provides); QR = signed revocable token. |
| D10 | Collaboration everywhere | One `activity` capability (timeline + comments + mentions + reactions + attachments) backed by a service with per-entity threads, tenant-scoped, audited; presence from spec 047. |
| D11 | Studio architecture | `StudioDocument` + operations as in brief §23, on the existing Yjs studio-sync; AI proposals as operation batches reviewed by the coach. |
| D12 | 3D facility view, MP4/GIF export | Deferred until the facility hierarchy and the Studio editor are stable (recorded, not built in the first waves). |
| D13 | Payroll scope | Staff payroll (salary, allowances, deductions, WPS SIF export already exists) + benefits (insurance, flights, visa, annual leave) + payslips; "user payroll" = coach / contractor payments via the same engine. |
