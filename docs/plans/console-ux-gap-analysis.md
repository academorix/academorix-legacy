# Console canonical UX plan — gap analysis (2026-10-14)

Source: owner plan "Academrix Console — Canonical UX, IA & Frontend Implementation Plan" (107 sections) plus the
owner's header/preferences/layout notes. Checked against `main`, the `batch/2026-10-14` branch and the GLM lane
worktrees. **In flight** = committed in a lane or the batch, not yet on main. Counts come from grep (approximate).

## Summary by area

| Area | Done | Partial / in flight | Missing |
| --- | --- | --- | --- |
| Shell & header (§3–5) | AppLayout shell, header (breadcrumb, ⌘K, help, bell, language, account), Preferences (theme, density, sidebar, digits, date/time, timezone) | sidebar rail tooltips + reload e2e (051 1.5); language missing on phones; account menu is a dropdown on desktop | brand-banner account drawer |
| Command center & search (§6, §93) | palette, page commands, shortcuts sheet | phone sheet, kind chips (lane); sidebar search filters nav instead of opening ⌘K | **global entity search** (051 2.4 — needs a backend search endpoint); `Kbd` on page/bulk/row actions |
| Dashboard Studio (§7) | — | fixed per-role overview dashboards | **registry, grid, customiser, persistence** (briefs 21–26, 38, 40 written, not run) |
| Page layout, tables, actions (§8–10, §94) | `PageTitle`, `ResourceTable` (sizes, resize, reorder, density, selection), column customizer (dnd-kit, rename), drawers + drawer stack | bulk ActionBar on ~18/47 tables; KPIs on most CRUD pages; sorting opt-in; export in the table toolbar; saved views + server sync (lane/batch) | shared/default saved views with permissions (051 6.3) |
| Status, theme, density, dark mode (§11–14, §81) | status tokens, `data-density` tokens | density opt-in for forms; dark surface hierarchy incomplete; hex in ~10 files | eligibility/attention as separate status dimensions |
| Forms, import, toasts, empty/error, loading (§15–18, §82–84, §96) | drawer architecture, 5-step import drawer, error categories | field errors (lane); ComboBox rarely used; 48 files still on `EmptyNote` | schema → renderer form pipeline; shared skeleton/optimistic primitive |
| Responsive & performance (§85, §97) | lazy routes + preload | phone sheets for nav/palette/columns; table virtualisation memo | table→card fallback everywhere; bundle budget (lane brief 37) |
| IA & routes (§1–2, §88–92) | 18 domains in order; drawer + deep-link routes | Sports under Settings, "Instalment plans" label, "Team load (Footbar)", Reports without sub-items, permissions mostly 2-part keys | explicit page-type classification in config; **module flags didn't gate commerce/communication/pickup — fixed on the batch (`306a881c`)** |
| People (§19–25) | Athlete 360, Guardian (explicit relationships), Staff 360, consents, credentials expiry alerts | Coach 360 KPIs/outcomes; two Person360 copies; documents verify/archive/restore (lane briefs 20–23); Activity not on campaigns/invoices | athlete transfers tab, cover banner |
| Development (§26–35) | performance tests, goals | overview/assessments/progress pages (structure briefs 13–15), awards vs certificates (16), team load provider-neutral (17–18), pathways without confidence/explanation | **skills taxonomy** (technical/tactical/physical/mental), curriculum |
| Health & Safeguarding (§36–43) | medical, safeguarding cases, credentials, access log, emergency alerts, ratios & pickup | injuries split across two services, consents without evidence/grantedBy, pickup pagination (batch) | injury lifecycle (diagnosis, treatment, media, recovery) |
| Competition (§44) | competitions, fixtures, standings | analytics/history (briefs 19–20) | — |
| Finance (§45) | overview first, expenses dropzone, payroll | — | **invoice PDF (English + Arabic)** |
| Commerce (§46–49) | orders, refunds, returns, disputes, cases, payment plans | discounts only on order kinds | **merchant wallet view** (settlements, payouts) |
| Front Desk (§50) | check-in/out, visitors, day passes, approvals | till backend + hooks with no UI | QR scanning |
| Communication & Marketing (§51–55) | messaging, delivery log, automations, audiences | realtime/typing/mentions (comms lane), scalable templates (lane), versioned React Email templates (lane 12–16), SMS provider → Integrations (settings brief 18) | campaign validation + analytics stages |
| Reports (§56) | catalog, saved, schedules, export | — | overview page, exports history |
| Settings (§57–69) | academy hierarchy, audit log with before/after, me-security (TOTP, passkeys, sessions) | business entity (no IBAN, documents, verification), branding (no favicon/PDF/portal), users without table, plan + billing split, domains (lane), audit code viewer (brief 19), calendar sync settings (lane) | **Developer Tools** (brief 20), **Wallets** and **Referrals** settings groups, login history / security events, **integrations app directory**, **tenant website CMS** (comms briefs 30–36) |
| Coach Studio (§70–77) | app mode, tools, timeline/playback, context menus, export PNG/SVG/PDF, modes | panel tabs (Properties, Comments only), collaboration (cursors; comments slot not passed), operation layer exists in the domain but not wired | formation as an object (X.79), **Studio AI** (X.82), MP4/GIF |
| Platform services (§78–80) | realtime hub + change feed | journeys (tours + onboarding runs), live publishers (backend lane) | **OCR / document processing**, generic journey engine |
| Package structure (§86–87) | figentra/academorix families | — | `packages/domains/*`, ui/tables/drawers/dashboards packages (post-launch structure work, ADR 0010) |

## New GLM briefs (2026-10-14)

Lane `console-kit-adoption` (branch `feat/console-kit-adoption`, based on the batch):
01 sortable by default · 02 export as page action · 03 action shortcuts + `Kbd` · 04 sidebar search opens ⌘K ·
05 account drawer with brand banner · 06 language in the phone header · 07–10 bulk actions on the 32 remaining
tables · 11 KPI groups on the log pages · 12–13 `EmptyNote` → `EmptyState` (48 files) · 14 nav/IA alignment ·
15 Front Desk till UI · 16 Activity on campaigns + invoices · 17 Users & Access table.
Coach-studio 24: context panel Layers / Board / Inspector.
Dashboard Studio briefs (console-kit 21–26, 38, 40) now reference `/Users/akouta/dev/stackra/frontend/platform/src/dashboard`.

## Not for GLM (Claude / Sonnet, needs backend or a decision)

1. Global entity search endpoint + ⌘K results (051 2.4).
2. Invoice PDF en/ar (finance + documents rendering).
3. Merchant wallet view (Stripe Connect balances/payouts read model).
4. Development skills taxonomy + overview data.
5. Injury lifecycle merge (medical vs safety incidents) — needs a data decision.
6. Business entity IBAN/documents/verification; branding favicon/PDF/portal.
7. Integrations app directory + capability unlock; Wallets / Referrals settings.
8. Studio operation layer wiring, formation object, Studio AI.
9. OCR / document processing service; journey engine.
10. Login history / security events.
