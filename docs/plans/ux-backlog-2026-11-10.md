# Console and ops UX backlog, frozen 2026-11-10

Source: the owner's three review passes on staging (screenshots 37 to 89; the screenshots are not
in the repository, they stayed with the owner)
plus defects found while preparing the pilot launch. Frozen: new feedback goes to a new file.

Status words: **done** (merged), **in PR** (built, not merged, PR named), **open**.
"Decision" lines are the owner's answers or the recommendation the owner accepted.

Not in tomorrow's production release unless marked **launch**.

## A. App shell: sidebar and header

| # | Item | Status |
| --- | --- | --- |
| A1 | A parent click in the sidebar only expands or collapses; never navigates to the first child, never loops on collapse | in PR 852 |
| A2 | Accordion: opening one section closes the others; the current route's section stays marked | in PR 852 |
| A3 | Gap between menu rows so hover and selected never touch | in PR 852 |
| A4 | No sidebar overflow; long labels truncate or wrap with a tooltip | in PR 852 |
| A5 | Wider sidebar, larger labels and icons | in PR 852 |
| A6 | Collapsed rail flyout: clickable links, wider, one-line description each | in PR 852 |
| A7 | Sidebar "Automatic" mode does nothing visible: define it (collapse to the rail below a width, expand on hover or focus) and make it work, or remove the option | open |
| A8 | Sidebar and page title sit too close together (see 66.webp); fix the gutter | open |
| A9 | One search entry point (header); remove the sidebar "Jump to" | in PR 852 |
| A10 | Command palette: larger, categories with icons, "Ask the assistant" row | in PR 852 |
| A11 | Header clean-up: the language icon leaves the header once language lives in the account drawer; the assistant button becomes icon plus the word; decide whether notifications stay in the header (recommendation: stay, the bell is checked often) | open |
| A12 | Dashboard footer: recommendation is none on app pages (version already sits in the account menu) | open, decision needed |

## B. Account drawer (replaces the user popover)

Decision 2026-11-10 (third review): the owner wants the account menu as a **drawer** with in-drawer
navigation, reversing the earlier "keep it a menu". Build it as one drawer with a root list and
sub-views that slide in and back:

| # | Item | Status |
| --- | --- | --- |
| B1 | Account drawer: identity block, then rows for My profile, Sign-in and security, Preferences, My notifications, Privacy choices, Switch academy, Help, Keyboard shortcuts, Sign out. Each row opens its view inside the drawer with a back control | open |
| B2 | Remove the light/dark and language segmented controls from the root: they live in Preferences only (no duplication) | open |
| B3 | Preferences view: an icon per section (mode, theme, density, sidebar, language, digits, date, time, time zone) | open |
| B4 | My notifications and Privacy choices become drawer views instead of pages or a floating card (keep the routes as deep links that open the drawer) | open |
| B5 | Keyboard shortcuts: keep a dialog, make it wider (two columns), grouped, with a short description per shortcut | open |
| B6 | Sign out in the danger colour (text and icon) | open |
| B7 | Language list: each language in its own script plus English name, searchable, no country flags | in PR 852 |
| B8 | One academy switcher component, reachable from the sidebar card and the drawer | in PR 852 |
| B9 | Help drawer: wider, action cards, "Grant support access" merged into "Support access" | in PR 852 |

## C. Preferences that do not work

| # | Item | Status |
| --- | --- | --- |
| C1 | Density (comfortable, compact, dense) changes tables only; cards, forms, lists and settings pages ignore it. Make density a token set every platform primitive reads | open |
| C2 | Sidebar "Automatic" (same as A7) | open |

## D. Sign-in and security

| # | Item | Status |
| --- | --- | --- |
| D1 | Console sign-in: Google, Apple and passkey on the first screen; password and email link after the email | open |
| D2 | A staff member whose second-factor grace period ended is let in and sent to the security page instead of "uses the mobile app" | in PR 849 |
| D3 | **launch** Operators can set up a second factor inside the ops app | done (PR 850) |
| D4 | Stale production session cookie from before 2026-10-17 breaks sign-in ("Sign-in didn't create a session"): sign-in must expire the old host-only cookie | open |
| D5 | Old production build shows raw "not found" for an account with no academy (fixed on main; goes out with the release) | done on main |
| D6 | Security page copy: a passkey already counts as the second factor; say so, and do not suggest turning on two-step as well unless the person wants a backup | open |
| D7 | Signed-in devices: parsed device and browser name with an icon instead of the raw user agent, approximate location from the hashed-IP rules (no stored IP), last active as relative time, a detail drawer per session; "Sign out" in danger style | open |
| D8 | Security lists (recent sign-ins, academy sign-ins, security events): show 10 to 20 rows, "View all" opens a wide drawer with pagination | open |
| D9 | Recovery for an operator who lost their second factor: another operator with the roster capability can reset it, recorded in the operator trail | open |
| D10 | Ops reset-password email should open the reset page on the ops host | open |

## E. Settings pages

| # | Item | Status |
| --- | --- | --- |
| E1 | One page header for every settings page: icon, title, one or two lines saying what the page controls and what it applies to, "Learn more". Sports and terminology (and any other page using the dashboard "Get started" strip) moves to the same header | open |
| E2 | The info icon sits on its own line above the field label; put it inline after the label, as a tooltip or popover trigger | open |
| E3 | Section titles with inconsistent casing ("messaging", "rsvp" beside "Coaching", "Units"): sentence case everywhere, from the i18n catalogue; add a lint check | open |
| E4 | Settings secondary sidebar: remove the user card; "Finish setting up" only where it is not shown elsewhere | in PR 852 (user card) |
| E5 | Plan and billing: the "Plan" and "Subscription" rows look clickable (chevron) and do nothing; wire them or remove the affordance | open |
| E6 | Payments: "Open Academorix Pay" leaves the settings sidebar with nothing selected; keep Payments selected and give the sub-page a back control | open |
| E7 | Payments: "Continue setup" and "Open Stripe Dashboard" as clear buttons; group the Stripe rows | open |
| E8 | Payments: the payouts block shows "You're offline" plus a toast when the server call fails; find the failing call on staging, fix it, and show a server error state that says so | open |
| E9 | Memberships and plans link in settings opens Finance: decide one home. Recommendation: the catalogue stays in Finance (it is daily work), settings keeps only its defaults and links there | open, decision needed |
| E10 | Policies: prefilled draft policy texts per academy (terms, refund, privacy) with Draft and Publish; counsel must approve the templates before they ship | open, needs counsel |
| E11 | Ratios and pickup: opening it from settings jumps to Health and safeguarding; keep the settings context or link back | open |
| E12 | Venues and facilities: no way to add a venue or location from the settings page; add the action or link to where it is done | open |
| E13 | Notifications in settings are the academy's defaults; "My notifications" is personal and moves to the account drawer (B4). Name the two clearly | open |
| E14 | Branding hub: email branding, console and app branding, website and storefront under one Branding area | open |
| E15 | Web address and domains: explain the workspace address; show the added custom domain with its check state at the top; offer DNS setup through the provider (Cloudflare, GoDaddy via Domain Connect) where supported; keep manual records as the fallback | open (provider DNS needs backend work) |
| E16 | Appearance and language (academy-wide) versus Preferences (personal): say which is which on both | open |
| E17 | Staff and access: member detail drawer is nearly empty; show roles, scopes, permissions summary, last sign-in, invites | open |
| E18 | Invite staff: recommendation is email plus role plus teams, name optional, several addresses at once; keep it a drawer | open |
| E19 | Unsaved-changes confirmation appears as a centred dialog over the drawer; show it inside the drawer, and make Escape on a dirty drawer raise it instead of doing nothing | open |
| E20 | Destructive confirmations: keep a dialog for irreversible actions; for discard-style actions use the inline "press again to confirm" button only where a mistake is cheap. One rule in ui.md | open |
| E21 | API keys: add rotate next to revoke | open (backend) |
| E22 | Custom roles: not possible today; needs a design (permission groups already exist for API keys) | open (backend, design) |
| E23 | Audit log and other KPI rows: use the HeroUI Pro KPI component everywhere instead of hand-made tiles | open |
| E24 | Light theme: lime as text, icons and outlines is unreadable; fields have no edge; amber text too faint | in PR 852 |

## F. Notices

| # | Item | Status |
| --- | --- | --- |
| F1 | One Notice primitive with kinds (tip, info, success, warning, danger) | in PR 852 |
| F2 | Convert the remaining per-screen notice strips (about 50) to it | open |

## G. First run

| # | Item | Status |
| --- | --- | --- |
| G1 | Welcome tour (scope switcher, search, help), once per member | in PR 852 |
| G2 | Add the tour as a real step of the personal journey (needs a domain and server change) | open (backend) |

## H. Avatars

| # | Item | Status |
| --- | --- | --- |
| H1 | Default avatar set by role and sport with a stable tint per person | done (PR 851) |
| H2 | Pictograms for volleyball, handball and padel (brand kit work) | open |
| H3 | Academy mark text must stay readable on any academy brand colour (pick black or white lettering) | open |

## I. Operator app

| # | Item | Status |
| --- | --- | --- |
| I1 | **launch** Sign-in journeys, sidebar shell, dashboard, second-factor setup | done (PR 850) |
| I2 | Rework the inner screens one group at a time, most used first: academy page, invites, support inbox and access; then subscriptions, payments, price books; then the rest | open |
| I3 | Dashboard data the API lacks: revenue and sign-ups over time, usage per academy, health history, the operator's own name in the session | open (backend) |
| I4 | Operator screens for the admin and finance staff roles once they can be invited | open |

## J. Pilot and onboarding gaps found on 2026-11-10

| # | Item | Status |
| --- | --- | --- |
| J1 | **launch** Invited founders and staff get accounts; go-live without online payments; operator invite and Mark live screens | done (PRs 847, 845) |
| J2 | History import for a migrating academy: past sessions and attendance (the product refuses past sessions today) | open (backend) |
| J3 | Medical card import path, or a first-sign-in prompt for families to confirm medical details | open, policy decision |
| J4 | Start a membership for an existing athlete without an immediate first invoice | open (backend) |
| J5 | Admin, branch manager and finance roles cannot be invited | open (backend) |
| J6 | A switch to hold family invite emails during an import | open (backend) |
| J7 | Bulk "set season" for imported teams | open |
| J8 | The academy page in ops cannot show whether an academy is live | open (backend) |
| J9 | `@academorix/tenancy` hard-codes "All {level}" in English | open |

## K. Engineering follow-ups

| # | Item | Status |
| --- | --- | --- |
| K1 | 381 API endpoints answer 4xx without a stable error code (API sweep baseline) | open |
| K2 | Deeper health endpoint for the status page | in PR 846 (draft) |
| K3 | Old test-box and AWS documents and scripts to remove | open |
| K4 | 37 dependency alerts on main (14 high) | open |
| K5 | Staging rollouts are reported failed when the new instance starts slowly | open |
| K6 | Backend tests in parallel inside one job (they share databases today) | open |
| K7 | Demo seed restarts the second-factor grace period | in PR 849 |
