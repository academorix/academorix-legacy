# Academorix — remaining tasks

Done this week (removed): 0.1 (legacy-repo PR #19, seed coverage opt-in; no figentra PR), 0.4, 0.8, 1.6, 2.1, 2.3, 2.5, 2.16, 3.2, 3.4, 3.6, 4.1, 4.2, 5.9, 11.18 (no PR found for these); 1.7 (#142); 2.4 (#136); 2.14 (#137); 2.24 (#133); 2.28 (#152, #153); 11.1 (#132); 12.1 (#138); 13.1 (#139); 13.2 (#135); 13.4 (#144); 13.12 (#134); 15.2 (#149); 15.1 (no PR found).

Landed by the merge train (#245, 2026-10-17): 2.6 (#158); 2.7 (#192); 2.12 (#196); 2.15 (#197); 2.23 (#151); 2.26 (#159); 2.27 (#201); 3.7 (#198); 3.9 (#200); 3D.2 (#203); 3D.3 (#205); 3D.4 (#207); 3D.5 (#202); 3D.6 (#206); 3D.7 (#212); 3D.8 (#211); 3D.9 (#213); 3D.12 (#210); 3D.14 (#208); 4.4 (#183); 4.14 (#209); 4.22 (#186); 6.4 (#214); 6.5 (#215); 6.10 (#219); 9.12 (#220); 10.1 (#217); 10.2 (#216); 11.3 (#176); 11.5 (#218); 11.6 (#171); 11.8 (#175); 11.9 (#222); 11.10 (#223); 11.11 (#173); 11.12 (#225); 11.14 (#180); 11.19 (#179); 12.3 (#226); 12.4 (#224); 12.6 (#227); 12.7 (#228); 12.9 (#231); 12.10 (#230); 12.11 (#229); 12.15 (#233); 12.16 (#234); 12.18 (#235); 12.19 (#236); 13.3 (#161); 13.5 (#240); 13.6 (#239); 13.7 (#238); 13.13 (#237); 14.16 (#241); 15.4 (#187); 15.5 (#168); 15.6 (#167); 15.7 (#163); 15.11 (#188); 15.13 (#169); 15.14 (#178); 15.15 (#170); 15.43 (#157); 15.45 (#165); 15.46 (#162); 15.47 (#166); 15.48 (#164); 16.2 (#190); 16.3 (#193); 16.5 (#189); 17.2 (#191); 17.3 (#194). Also #243, #244 (test fakes, safety local day). Partial (slice 1, row kept): 1.2, 1.3, 2.32, 11.4, 11.7, 12.8, 15.44, 17.4. Parked: 2.2 disputes slice (#185).

> **This is the single source of open work.** Edit it directly. When an item ships, delete its row in the same PR. Ids are stable; never renumber, and give a new item the next id after its section's last row. It replaces the retired backlog, tasks, tasklist, pending-tasks, owner-actions, handoff, status and store checklist files (in git history). Source ids such as `TASKLIST L.3`, `TASKS:104`, `LP:102` or `PT:26` in the Source columns cite those retired lists. Spec plans stay in `docs/specs/**/tasks.md` and `checklist.md`; rows point at them for detail. `.agents/specs/001–041` belong to other products (Stackra/Vellum) and are not Academorix work; see 10.7. All work runs on Claude models.

Legend — **P0** blocks pilot launch · **P1** before selling widely · **P2** soon after launch · **P3** later.
Owner — **You** (a human: account, decision, value, signature) · **Claude** · **3rd** (lawyer, DPO, printer, Apple…).

## Where things stand

Open rows per section, grouped by who can move them. Speed run = P0 rows Claude can do alone; queued = Claude-only P1 and below; needs the owner = rows that include You, 3rd or a DPO.

| Section | Open | In the current speed run (P0, Claude alone) | Queued for agents (Claude alone, P1 and below) | Needs the owner (You, 3rd, DPO) |
|---|---|---|---|---|
| 0. Right now (found today) | 6 | 0.2 | 0.11 | 0.3, 0.7, 0.9, 0.10 |
| 1. Launch blockers (pilot go/no-go) | 9 | 1.4 | — | 1.1, 1.2, 1.3, 1.9, 1.10, 1.11, 1.13, 1.15 |
| 2. Backend | 19 | — | 2.8, 2.9, 2.10, 2.11, 2.13, 2.20, 2.22, 2.29, 2.30, 2.31, 2.32, 2.33, 2.34, 2.35 | 2.2, 2.17, 2.18, 2.19, 2.21 |
| 3. Console | 17 | — | 3.5, 3.10, 3.11, 3.13, 3.15, 3.16, 3D.10, 3D.15, 3.17, 3D.16, 3D.17 | 3.8, 3.12, 3.14, 3D.1, 3D.11, 3D.13 |
| 4. Mobile & EAS | 17 | — | 4.10, 4.11, 4.13, 4.15, 4.21, 4.23, 4.24 | 4.6, 4.7, 4.8, 4.9, 4.12, 4.16, 4.17, 4.18, 4.19, 4.20 |
| 5. Landing, Sanity, SEO | 10 | — | 5.5, 5.10, 5.13, 5.14 | 5.1, 5.2, 5.3, 5.7, 5.11, 5.12 |
| 6. Infra & CI | 6 | — | 6.6, 6.7 | 6.1, 6.2, 6.8, 6.9 |
| 7. Security & compliance | 9 | — | 7.7, 7.9 | 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.8 |
| 8. Owner decisions (blocking work) | 20 | — | — | 8.1–8.20 (decisions) |
| 9. Sales & marketing | 11 | — | 9.1, 9.2, 9.3, 9.4, 9.10 | 9.5, 9.6, 9.7, 9.8, 9.9, 9.11 |
| 10. Docs hygiene | 3 | — | 10.4, 10.6 | 10.7 |
| 11. Share, SEO, localization, email (owner request 2026-10-14) | 6 | — | 11.4, 11.7, 11.17, 11.20 | 11.15, 11.16 |
| 12. Console canonical UX plan — gaps (review 2026-10-14) | 13 | — | 12.2, 12.8, 12.12, 12.13, 12.14, 12.17, 12.20, 12.21, 12.22, 12.23, 12.24, 12.25 | 12.5 |
| 13. Messaging channels and CI/CD resilience (owner request 2026-10-14) | 6 | — | 13.8, 13.10, 13.11, 13.15 | 13.9, 13.14 |
| 14. API data layer and Encore extensions (owner request 2026-10-14, post-launch) | 21 | — | 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8, 14.10, 14.11, 14.12, 14.13, 14.15, 14.17, 14.18, 14.19, 14.20, 14.21 | 14.9, 14.14, 14.22 |
| 15. Found in the 2026-10-15 inventory | 34 | — | 15.8, 15.12, 15.17, 15.18, 15.20, 15.22, 15.24, 15.25, 15.26, 15.27, 15.28, 15.29, 15.30, 15.31, 15.32, 15.33, 15.34, 15.35, 15.36, 15.37, 15.39, 15.41, 15.42, 15.44, 15.49 | 15.3, 15.9, 15.10, 15.16, 15.19, 15.21, 15.23, 15.38, 15.40 |
| 16. UAE PASS sign-in and verified identity (owner request 2026-10-15) | 5 | — | 16.4, 16.6 | 16.1, 16.7, 16.8 |
| 17. Identity verification — KYC + KYB (owner request 2026-10-15) | 5 | — | 17.4, 17.5, 17.6 | 17.1, 17.7 |
| 18. Needs you — owner actions (from the retired owner-actions runbook, 2026-10-11) | 14 | — | — | 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.8, 18.9, 18.10, 18.11, 18.12, 18.13, 18.14 |
| 19. Release checklist (every store release) | 12 | — | — | 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7, 19.8, 19.9, 19.10, 19.11, 19.12 |
| 20. Owner review 2026-10-17 | 39 | 20.1, 20.2, 20.3, 20.4, 20.23 | 20.6, 20.7, 20.8, 20.9, 20.10, 20.11, 20.12, 20.13, 20.14, 20.18, 20.19, 20.20, 20.21, 20.24, 20.25, 20.26, 20.28, 20.29, 20.30, 20.31, 20.32, 20.33, 20.34, 20.36, 20.37, 20.38 | 20.5, 20.15, 20.16, 20.17, 20.22, 20.27, 20.35, 20.39 |
| **Total** | **282** | | | |

---

## 0. Right now (found today)

| # | Task | P | Owner |
|---|---|---|---|
| 0.2 | Its second test also failed (`a second run is idempotent`: one table grew). Re-check once 0.1 runs in GitHub CI; fix the non-idempotent seed step | P0 | Claude |
| 0.3 | After 0.1: roll out prod; confirm `api.academorix.com` answers (today: "Encore application for custom domain not found") | P0 | You (trigger) / Claude (verify) |
| 0.7 | Merge PR #18 (ignore `.claude/worktrees`) | P1 | You |
| 0.9 | **Films' Remotion project is gone** (scratchpad cleared by the reboot): locate any copies of the rendered MP4s; otherwise rebuild the project | P1 | You (search) / Claude |
| 0.10 | TestFlight staging build (terminal tab 9) — confirm it uploaded; add testers to "Academorix Internal" | P1 | You |
| 0.11 | Review + commit the finished `web-lint-shell-footer` brief | P2 | Claude |

## 1. Launch blockers (pilot go/no-go)

| # | Task | P | Owner | Source |
|---|---|---|---|---|
| 1.1 | Backups + PITR configured; one restore tested on staging | P0 | You + Claude | LP:102, PT:26 |
| 1.2 | Monitoring: Better Stack uptime + `status.academorix.com`, alerts, on-call, incident runbook, one-command rollback **Slice 1 landed (#182); the rest is open.** | P0 | You + Claude | LP:103, PT:57 |
| 1.3 | Error tracking (Sentry or similar) in console, mobile, landing **Slice 1 landed (#184); the rest is open.** | P1 | You (account) + Claude | PT:58 |
| 1.4 | Staging smoke + e2e journeys green (register→pay, RSVP→attendance, pickup, refund, transfer, payroll, booking, announcement; EN + AR; desktop + phone) | P0 | Claude | LP:96-97 |
| 1.9 | Legal decision A8 recorded; terms/privacy/cookies/DPA reviewed by a UAE lawyer (or pilot on "Pending legal review" drafts + signed pilot agreement) | P0 | You + 3rd | LP:105, PT:95 |
| 1.10 | Pilot agreement template (incl. founding-offer clause, expiry, 10-academy cap, logo/quote consent) | P0 | You + 3rd (Claude drafts) | PT:97, sales |
| 1.11 | Virus scanning: every upload is marked clean today (`services/platform/files/api.ts:265`) — pick a provider or block uploads | P0 | You (decide) + Claude | PT:18 |
| 1.13 | Production secrets: provider values (Stripe, Google, Microsoft, Apple, Footbar, Expo, Resend prod, Better Auth dash) — today 10 are empty/"off" | P0/P1 | You | S5 |
| 1.15 | Resend: DMARC record; domain verified for prod | P1 | You | EMAILS:129 |

## 2. Backend

| # | Task | P | Owner |
|---|---|---|---|
| 2.2 | Stripe Connect beyond the skeleton: Express onboarding, payouts, disputes (+ file evidence), live refunds, destination charges with `application_fee_amount`, PaymentSheet + Apple/Google Pay **Disputes text-evidence slice parked as `parked/bl/2-2-disputes` (#185): it duplicates the dispute endpoints already in `services/money/commerce/api-admin.ts`; fold its Stripe evidence submission into those.** | P1 | Claude + You (approval) |
| 2.8 | Settings migration (049 task 9): move every service store (tenancy `scope_settings`, commerce, finance, front-desk, development, facilities, scheduling, safety, documents, notifications, calendar-sync, branding, security) + remove the `INTEGRATION(042/043/044/046/049)` stand-ins (29 markers; several already stale) | P2 | Claude |
| 2.9 | 042: operator UI for `/internal/config/*`; move override tables into settings; drop `tenancy.tenants.flags` **Superseded by 20.19.** | P2 | Claude |
| 2.10 | Event-wiring gaps (structure/scheduling/commerce/medical/wearables subscribers — TK:1150-1272) | P2 | Claude |
| 2.11 | Commerce subscribes to facilities booking events | P2 | Claude |
| 2.13 | M8 Staff & HR module (not built; finance + front desk wait on it) | P2 | Claude |
| 2.17 | Calendar OAuth live (Google/Microsoft ids + secrets + scope verification); commit migration 3 | P2 | You + Claude |
| 2.18 | Footbar live (tier, client id, fixtures from first real response) | P3 | You + Claude |
| 2.19 | ZATCA Phase 2 + UAE e-invoicing (needs Saudi VAT number) | P3 | You + Claude |
| 2.20 | Analytics Phase 2 endpoints on `services/insights/reports` (blocks AI M2–M5) | P2 | Claude |
| 2.21 | Wallet passes service (Apple/Google) | P3 | Claude + You (Pass Type ID) |
| 2.22 | AI engine (`services/platform/ai`, M0–M6, ~22 engineer-weeks) | P3 | Claude |
| 2.29 | Data import tooling: CSV / spreadsheet migration of an academy's existing athletes, families and balances (check what the console import stepper already covers before building) (was STATUS) | P2 | Claude |
| 2.30 | Operator console for Academorix staff: tenant list, audited and consented support impersonation, usage, incidents. There is no `apps/operator`; 2.9 covers only the `/internal/config/*` UI (was pending-tasks 13, STATUS) **Superseded by 20.19.** | P2 | Claude |
| 2.31 | Audit hash-chain anchor: confirm the chain head is anchored (service exists, `verifyAuditChain` is on http) (was pending-tasks 16) | P3 | Claude |
| 2.32 | Trials and enrolment gaps: the console trials board keeps its own store, so unify it with enrollment's `TrialSession` / `TrialBooking` (lead-linked) so Leads and Trials show the same bookings; a coach availability editor (seeded today); session packs / credits (debit on attendance, expiry); a scheduled plan change applied at renewal; per-region currency / tax / locale editing (the commercial `Region` stays on each branch); `ResourceTable` per-row action visibility; `saveAttendance` should invalidate `["registers"]`; delete the six unused `catalog.ts` planned entries (was TASKS "Console pages") **Slice 1 landed (#199); the rest is open.** | P2 | Claude |
| 2.33 | Development leftovers: performance goals from Footbar metrics; check-in photos; move `hideNumbersUnderAge` out of `dev_settings` once the player-card settings have an endpoint; development's non-goal methods are fixture-only in http mode, so an achieved goal's award shows in `awards()` only on the backend; a term-review report block (was TASKS "Goals") | P3 | Claude |
| 2.34 | Wave 2-3 module depth: tenant-editable norm tables, belt grading, tennis ladders and tournament group stages, drills and curriculum, awards auto-grants and certificate export, recurring hires and deposits (was pending-tasks 84) | P3 | Claude |
| 2.35 | Reports: saved and scheduled reports, and integrations / webhooks (DSAR export is built) (was pending-tasks 85) | P3 | Claude |

## 3. Console

| # | Task | P | Owner |
|---|---|---|---|
| 3.5 | Disabled Edit on Team and Staff detail; read-only nav items (Organizations, Seasons, Sports, Coaches, Check-in, Progress cards, Assessments) | P2 | Claude |
| 3.8 | Bundle budget decision (~1080 KiB initial / ~2300 total) + CI check | P2 | You (decide) + Claude |
| 3.10 | Full click-through QA at desktop + 375 px | P1 | Claude |
| 3.11 | `adminHouseholds` API (Families page is N+1) | P2 | Claude |
| 3.12 | Set `VITE_POSTHOG_KEY` | P2 | You |
| 3.13 | Tauri desktop app — expanded into §3D below | P2 | — |
| 3.14 | Workspace hosts: decide `.app` vs `.com`; wildcard DNS (see 15.22-15.23) | P2 | You |
| 3.15 | Dynamic branding: verify end to end on staging (change an academy's colour, then check the console, the app and emails) (was TASKLIST 3.7) | P2 | Claude |
| 3.16 | Console Arabic beyond the shell: most page content is still English (only shell / nav / settings chrome is in the catalog). English sentences that start with a number jumble inside an RTL paragraph ("13 athletes at drop-out risk" reads "athletes at drop-out risk 13"). The fix is translation, not layout; the console formatters (`format.ts`, `schedule/time.ts`) are English-locked and should follow the UI locale (was TASKS "RTL rules") | P1 | Claude |
| 3.17 | Console UI/UX polish to the best standard (better-ui, better-typography, heroui-pro-design-taste, interaction-design skills): concentric radii and optical alignment pass; surface depth and dark-mode hierarchy; micro-interactions (hover, press, focus, drawer and toast motion) with reduced-motion support; skeleton / empty / error states on every page and drawer; typography scale and tabular numerals in tables and money; keyboard focus order and visible focus rings; RTL mirrored icons; one audit document per domain with before/after screenshots | P2 | Claude |

### 3D. Desktop app (Tauri 2) — full-fledged

Today (2026-10-13): `apps/console/src-tauri` is a bare shell — one window loading the console build,
`core:default` permissions only. `Cargo.toml` declares window-state, deep-link, updater and single-instance
plugins but `lib.rs` registers none of them; version `0.1.0`; no CI build, no signing, no release channel.

| # | Task | P | Owner |
|---|---|---|---|
| 3D.1 | **Decisions:** target OSes (macOS universal, Windows x64/arm64, Linux AppImage/deb?); direct download vs Mac App Store / Microsoft Store; one app for all academies (workspace switch) vs per-tenant builds; staging + prod channels | P2 | You |
| 3D.10 | Errors + analytics: Sentry for the Rust side and the webview (no PII, like mobile ADR-0008); PostHog `platform: desktop` after consent | P3 | Claude |
| 3D.11 | Signing: Apple Developer ID certificate + notarization (`notarytool`), Windows code-signing (EV / Azure Trusted Signing), Linux GPG; updater signing key pair — private key and passwords in Infisical `/ci` (prod), set by a human | P2 | You (certs, keys) + Claude |
| 3D.13 | Distribution: `/download` page on the landing (exists — add desktop links + checksums), store listings if 3D.1 says so | P3 | Claude + You |
| 3D.15 | Docs: `apps/console/src-tauri/README.md` (dev, build, sign, release, rollback), PII table row for anything stored on the device | P3 | Claude |
| 3D.16 | Silent printing for the front desk (decision 2026-10-16: stay on Tauri, no Electron): a `print` Rust command (`tauri-plugin` style, permission-gated) that prints a rendered PDF/HTML to a named printer without the system dialog — receipt (80 mm roll), badge (86 × 54 mm), pickup slip (A5), invoice (A4); printer list + default per kiosk in desktop settings; falls back to the webview print dialog on the web; serial / USB (cash drawer, scale) only if they reach the roadmap | P2 | Claude |
| 3D.17 | Shortcut system: one global `useShortcuts()` in the shell bound from the command-center registry (`Mod+K`, `Mod+N`, `/`, `?` …; ignores inputs; binds by `event.code` so Arabic layouts work); the Tauri menu accelerators generated from the same registry (`CmdOrCtrl`, Windows `Alt` mnemonics); platform-correct `Kbd` glyphs in the shortcuts sheet; a `ContextMenu` platform primitive (HeroUI `Menu` at the pointer, long-press on touch) used by resource-table rows (same actions as the `•••` menu), People 360 headers and file lists | P2 | Claude |

## 4. Mobile & EAS

| # | Task | P | Owner |
|---|---|---|---|
| 4.6 | Store listing EN/AR, screenshots, privacy labels (children), age rating, support/privacy URLs | P1 | You + Claude |
| 4.7 | App Store Connect API key (needs an Admin / Account Holder) — or keep the app-specific password | P2 | You |
| 4.8 | Android: Play Console app, first manual upload, service account | P1 | You |
| 4.9 | Apple team transfer to Figentra (app currently on a third-party team) | P2 | You |
| 4.10 | Offline attendance/RSVP queue (SQLite, idempotency, conflict inbox) | P2 | Claude |
| 4.11 | Maestro flows green against staging | P1 | Claude |
| 4.12 | Device QA: all personas, VoiceOver, dynamic type, Arabic/RTL (garbled large titles, reverts to English), biometric re-auth | P1 | You + Claude |
| 4.13 | Orphan placeholder screens (PrivateSession, MatchDay, SquadDetail) and unused `placeholder.tsx` — wire or delete | P2 | Claude |
| 4.15 | Mobile presence/live boards (047), Intercom behind consent (046) | P3 | Claude |
| 4.16 | `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` (prod) + `EXPO_PUBLIC_POSTHOG_KEY` values | P1 | You |
| 4.17 | Delete the unused Play drafts `com.academorix.app` and `com.academorix.coach` (was TASKLIST M.9) | P3 | You |
| 4.18 | Android production build: the broken NDK 27.0.12077973 was replaced, so re-run `eas build --platform android --profile production --local` and upload the `.aab` to Play Internal testing (was TASKLIST M.1) | P0 | You |
| 4.19 | Native rebuilds: dev-client rebuild for `modules/subject-lift` (`cd apps/mobile/ios && pod install`, then `expo run:ios`; the photo fallback is used until then, never run on a device) and a native rebuild (`expo prebuild` + `expo run:ios`) to see the mobile icon and splash (was TASKS) | P3 | You + Claude |
| 4.20 | Demo portraits for the seed: Gemini and Bedrock generators (`tools/portraits/gen/gen_gemini.py`, `gen.py`, cast of 54 in `cast_prompts.json`) are blocked on billing. Owner choice: free stock photos downloaded by hand from pexels.com (API key issuance paused) and each recorded in `services/lib/seed/assets/portraits/LICENSES.json`. Rule: adults = portraits; children = action shots without an identifiable face. The seed uploads any file at `services/lib/seed/assets/portraits/<group>/<slug>.jpg` (+ `-cutout.png`) (was HANDOFF 4) | P2 | You |
| 4.21 | PostHog React Native native SDK + native consent sheet (was pending-tasks 39) | P2 | Claude |
| 4.23 | Native navigation chrome (Linear-style, Expo Router 57): migrate every `headerRight` / `headerLeft` to `Stack.Toolbar` (buttons with SF icons, menus with nested sub-menus, badges, search slot); bottom `Stack.Toolbar` on list screens for filters and bulk actions (iOS) with Pro `segment` fallback on Android; `NativeTabs.BottomAccessory` compose FAB for the coach and front-desk personas; keyboard-attached formatting toolbar (`react-native-keyboard-controller` `KeyboardStickyView`) in messaging and notes; glass surfaces via HeroUI `glass-view` / `expo-glass-effect`; RTL verified on device | P2 | Claude |
| 4.24 | Mobile UI/UX polish to the best native standard (apple-design + heroui-pro-design-taste skills): every screen gets a designed empty, loading (skeleton), error and offline state; spring motion and interruptible transitions (Reanimated), press feedback + haptics on every confirmation, pull-to-refresh everywhere; typography scale and optical alignment pass; dark mode surface hierarchy; large-title and search-bar behaviour consistent; Dynamic Type and VoiceOver labels on every pressable; Arabic/RTL mirrored icons and alignment; one visual audit document per persona with before/after screenshots | P2 | Claude |

## 5. Landing, Sanity, SEO

| # | Task | P | Owner |
|---|---|---|---|
| 5.1 | Sanity imports in order (backup → migration → landing `--missing` → en-replace → ar-full → library → case studies → cleanups) | P0 | You (token) + Claude |
| 5.2 | Revoke the two old Sanity tokens; read token + revalidate secret per Worker | P0 | You |
| 5.3 | Deploy Studio; revalidate webhook; draft mode | P1 | You + Claude |
| 5.5 | Make Sanity the only content source (drop local fallbacks) | P2 | Claude |
| 5.7 | GA4 + PostHog projects/keys; Search Console | P1 | You |
| 5.10 | Landing pricing follow-ups: BHD / KWD / QAR / OMR need authored prices (tables are per currency, not FX-derived); region tabs once there are more than two languages; retire the unused `chrome.switchLanguage*` and `labels.pricing.currencyRegion` fields; re-run the landing e2e `pricing` + `navigation` specs green (was TASKS L7) | P2 | Claude |
| 5.11 | AI copy on the landing: the `/ai` page, nav badge, "What's new" and pricing rows (`content/docs/ai.ts`, `content/navigation.ts`, `content/docs/pricing.ts`) all say "Coming soon" + waitlist. Follows the AI decision (section 8 item 15, 2.22): ship live AI, or take the AI copy off the site (was TASKLIST S.55) | P1 | You (decide) + Claude |
| 5.12 | SOC 2 / ISO 27001 shown as "planned" (`content/docs/safety.ts:731-741`): update the status as each is achieved (was TASKLIST S.59) | P3 | You |
| 5.13 | Email wordmark as a public PNG of the full wordmark (only the icon PNGs are public today) (was TASKLIST W.3) | P3 | Claude |
| 5.14 | `sport-tennis` pictogram lacks the kit's racket-head `<ellipse>`: update the extractor tag union and the web / console / native renderers first, then add it (was TASKS "Brand kit applied") | P3 | Claude |

## 6. Infra & CI

| # | Task | P | Owner |
|---|---|---|---|
| 6.1 | Production region: decide Encore Cloud vs AWS me-central-1 (data residency N2) | P1 | You |
| 6.2 | GitHub environments `production`/`mobile-production` with reviewers; Turbo remote cache | P2 | You |
| 6.6 | Confirm WebSockets through Cloudflare; CDN caching for `/config/bootstrap` | P2 | Claude |
| 6.7 | vitest 3 → 4 | P3 | Claude |
| 6.8 | Local Docker down since reboot (needed for `encore run`/tests) | P1 | You |
| 6.9 | `LHCI_GITHUB_APP_TOKEN` is missing in Infisical `/ci` (Lighthouse works without it) (was TASKLIST 1.10) | P3 | You |

## 7. Security & compliance

| # | Task | P | Owner |
|---|---|---|---|
| 7.1 | Child-data DPIA, UAE/KSA PDPL review, sub-processor list, DPA | P1 | You + DPO |
| 7.2 | Threat model + external pen test | P2 | 3rd |
| 7.3 | Data residency decision; encryption/key management confirmation; person registry stays off until then | P1 | You |
| 7.4 | Privacy notice: Intercom region; AI providers if shipped; App Store/Play children's labels | P1 | You + 3rd |
| 7.5 | Marketing consent texts, Arabic STOP keywords, promo opt-in, TDRA sender ID, Meta templates | P2 | 3rd + You |
| 7.6 | DPO decisions: breach check fail-open/closed; `front_desk` protected role; support grant durations; Special Allowance; retention floors | P1 | You + DPO |
| 7.7 | WAF in front of the API | P2 | Claude |
| 7.8 | Photography of minors: guardian consent before capture/use | P1 | You |
| 7.9 | Landing forms rate limit: `apps/web/app/api/forms/*` send email themselves and use a per-isolate in-memory limit, so add a Workers `ratelimits` binding (none in `wrangler.jsonc`); and `X-Forwarded-For`'s first hop is client-supplied, so confirm what the production edge (Cloudflare / Encore gateway) puts there before keying on it (was pending-tasks 17; see 15.35) | P1 | Claude |

## 8. Owner decisions (blocking work)

1. Brand override depth (043 Q1) — **blocking**
2. Settings owner service (049 Q1) — **blocking** (de facto: `services/platform/settings` exists; confirm)
3. Max session lifetime (044 Q1; 30 days assumed)
4. Protected 2FA roles + grace (044 Q4; 14 days assumed)
5. Personal onboarding steps per role (045 Q1)
6. Sample data shape (045 Q4/Q5)
7. Intercom region (046 Q1; EU assumed)
8. Operator identity (046 Q2; roster now, SSO later)
9. Collaboration phasing (047 Q1) — **blocking**
10. Marketing: managed vs BYO, credits/top-ups, one WABA vs shared (048 Q1/Q2/Q7) — **blocking Phase 2**
11. Public branding by slug (042 Q3)
12. Stricter-only settings keys (049 Q4)
13. Billing per organization vs per academy; owner/admin entering assessments; console-only staff on mobile; "by figentra" endorsement
14. Russian locale timing; Cyrillic fonts
15. AI: inference location, spend cap, pricing — when AI is scheduled
16. Maps provider for production
17. Founding offer: written expiry date; referral reward (1 month free?)
18. Help centre host (`help.academorix.com`?)
19. Academorix Pay checks before go-live (BL 2.28, ADR 0006): Stripe's UAE card processing rates for the academy-facing copy; Saudi Arabia and Bahrain connected-account support with these `controller` settings (full Dashboard, Stripe-owned losses); mada (KSA) and Benefit (Bahrain) through Stripe; (the marketing / legal pages and the charge now share the per-plan `payFeeBps`)
20. Spec 050 owner decisions: iPad orientations, the account-deletion policy, and the coach Notes tab (hide or build) (was HANDOFF)

Decisions already accepted on 2026-10-11 (brand override depth, session lifetime, marketing managed vs BYO, founding offer, help-centre host, maps, AI region and cap, and others) are recorded in `docs/runbooks/owner-decisions-2026-10-11.md`; items above that match them only need the owner to confirm.

## 9. Sales & marketing

| # | Task | P | Owner |
|---|---|---|---|
| 9.1 | Deck v3 Phase B full redesign (Phase A hotfix live) | P1 | Claude |
| 9.2 | Update deck truth tables now 043/044/048 are merged (brand, 2FA, SMS no longer "coming soon") | P1 | Claude |
| 9.3 | Regenerate the internal sales-team deck; capture missing screens (access log, credentials, invoicing, front desk, pickup, pay, attendance) | P1 | Claude |
| 9.4 | Films: owner/coach/family EN+AR × 9:16/16:9 + AR overview re-render (after 0.9); 1:1 cuts, 15 s bumpers, subtitles (WebVTT), covers; recreate music licence record | P1 | Claude |
| 9.5 | Collateral: pricing sheet, child-safety FAQ, demo cheat sheet, import CSV template, case-study template, WhatsApp clips; fill `[Contact]` in the one-pager | P1 | Claude + You (facts) |
| 9.6 | Business facts for brand kit (215 placeholders: legal name, CR, VAT, IBAN, address, phone, socials) | P1 | You |
| 9.7 | Native Arabic review (985 brand-kit strings, i18n catalogs, emails, decks, films); Russian review | P1 | 3rd |
| 9.8 | Printer proof of CMYK/Pantone (Volt out of gamut → test PANTONE 802 C) | P3 | 3rd |
| 9.9 | Recruit 3 design-partner academies; train 2 field reps; book 2 tournaments; 3 Instagram posts/week; pipeline + KPI tracking | P1 | You |
| 9.10 | App Store listing text EN/AR | P1 | Claude |
| 9.11 | Real testimonials/logos (case studies are illustrative — never publish as real) | P2 | You |

## 10. Docs hygiene

| # | Task | P | Owner |
|---|---|---|---|
| 10.4 | Copy worktree `tasks.md` for specs 042–049 into `.agents/specs/`; tick 046/048 to match commits | P2 | Claude |
| 10.6 | `services/academy/scheduling` and `apps/pitch` have no README | P3 | Claude |
| 10.7 | `.agents/specs/001–041` are Stackra/Vellum/Figentra specs — confirm they belong in this repo | P3 | You |

## 11. Share, SEO, localization, email (owner request 2026-10-14)

Goal: every URL anyone can share (landing, public academy pages, invitations, QR codes, events, pay
and sign links, the app) previews well, ranks, and deep-links; every module owns its own translations;
every email is machine-readable.

| # | Task | P | Owner |
|---|---|---|---|
| 11.4 | **JSON-LD**: Organization, WebSite (+SearchAction), SportsOrganization/LocalBusiness per academy, SportsEvent for public sessions/camps/trials, Product/Offer for plans, FAQPage, BreadcrumbList, MobileApplication; validated in CI against schema.org **Slice 1 landed (#174); the rest is open.** | P2 | Claude |
| 11.7 | **Short links + QR service**: signed, expiring, revocable codes; UTM convention; scan analytics without PII; printable QR with academy branding **Slice 1 landed (#221); the rest is open.** | P2 | Claude |
| 11.15 | **Inbox requirements**: one-click `List-Unsubscribe` (RFC 8058) on marketing mail, BIMI logo (+ VMC), DMARC reports + Google Postmaster monitoring | P1 | You + Claude |
| 11.16 | **Store listings**: localized ASO metadata, screenshots en/ar, deep-link previews for app store links | P2 | You + Claude |
| 11.17 | **Web app PWA**: manifest, icons, theme colour per academy brand, install prompt; web push where the app isn't installed | P3 | Claude |
| 11.20 | **`security.txt`, `humans.txt`, status page link** in footer + `/.well-known` | P3 | Claude |

## 12. Console canonical UX plan — gaps (review 2026-10-14)

Full analysis: `docs/plans/console-ux-gap-analysis.md`. Claude work is briefed in lane `console-kit-adoption`
(01–17), coach-studio 24 and the Dashboard Studio briefs (console-kit 21–26, 38, 40); the items below need backend
work or a decision.

| # | Task | P | Owner |
|---|---|---|---|
| 12.2 | **Invoice PDF in English and Arabic** (RTL, invoice entity from Settings, VAT/ZATCA fields, brand), download + email attachment. **Owner decision 2026-10-15:** React components rendered to PDF with `@react-pdf/renderer` (fontkit shaping; pdf-lib + bidi-js is the fallback if Arabic joining/bidi fails the visual check) in a brand-agnostic `packages/figentra/pdf` (render fn, page/table/money primitives, fonts passed in as options — no HeroUI: it needs a browser DOM). **Follow the brand kit** at `~/Projects/brand-kits/academorix` (separate repo — read its README decisions, `stationery/{en,ar}/invoice.html` + `receipt.html` are the layouts to reproduce, `fonts/` has the OFL WOFF2 files: Tajawal = Arabic body, Changa = Arabic display, Barlow/Barlow Condensed = Latin; Latin digits in both languages; outlined logos from `assets/logos/`). Copy the font + logo files the PDF needs into the repo with their OFL licence. Invoice template + endpoint in commerce. Verify by rendering EN and AR samples to PNG and looking at them | P1 | Claude |
| 12.5 | Injury lifecycle: merge or link `medical.injuries` and `safety.incidents`; diagnosis, treatment, media, restrictions, recovery timeline | P2 | You (decision) + Claude |
| 12.8 | Integrations app directory (cards, install, configure, permissions) and capability unlock in the domain (e.g. Unifonic → SMS provider) **Slice 1 landed (#232); the rest is open.** | P2 | Claude |
| 12.12 | Studio AI: tool definitions on `platform/ai` + proposal → preview → apply/reject UI (X.82) | P3 | Claude |
| 12.13 | OCR / document processing service (passport, ID, visa, certificates, invoices, receipts) with confidence + user review | P3 | Claude |
| 12.14 | Journey engine (definitions, conditions, step types, progress, analytics) on top of onboarding runs | P3 | Claude |
| 12.17 | Discounts applicable to registrations and payment plans, not only order kinds | P3 | Claude |
| 12.20 | Status semantics: eligibility and attention as separate dimensions | P3 | Claude |
| 12.21 | Forms: schema → renderer pipeline; ComboBox for searchable selectors (see 15.24) | P3 | Claude |
| 12.22 | Remaining kit cleanup: hex colours (~10 files), dark-mode surface hierarchy, shared skeleton/optimistic primitive, table → card fallback, bundle budget | P3 | Claude |
| 12.23 | Package structure for domains/UI primitives (`packages/domains/*`, tables/drawers/dashboards) — with ADR 0010 Wave C | P3 | Claude |
| 12.24 | Shot & event maps (2.5D replay, tagging, zone stats; post-launch): sport-agnostic event model in `domain` (`{athleteId, sessionId/matchId, kind, from:{x,y} court-normalised, target, result, t}` with surface + target from `sport(key)`); two-tap tagging on the console board and the mobile coach screen (undo via the Studio operation layer); aggregations in `insights/reports` (per-athlete / team maps, zones, % by zone, trend; heat map); Studio "Replay" mode on the existing playback engine: isometric 2.5D court on Konva / Skia, shots as progressive Bézier arcs (made / missed colours), filters (athlete, zone, period), camera presets; export PNG / SVG / MP4 + family share card; performance data of a minor: coaches, family, console staff only, never marketing, retention per academy policy; real 3D, wearables / CV ingestion later | P3 | Claude |
| 12.25 | Stylised player avatars (consent-gated; post-launch): third style of the player-card pipeline — photo → guardian consent check (7.8) → stylised full-body avatar provider (Ready Player Me-class; rigged GLB + 2D render) → stored as a `FileRef` in `platform/files` (private bucket, signed URLs) → used as board tokens, card art, replay figures and the mobile profile; never photoreal likeness of a minor; provider contract behind an interface with a local fake; props (kit, ball, cones, trophies) via an image→3D provider (Meshy-class) for the Studio only; DPIA note + PII table rows; delete on consent withdrawal | P3 | Claude + You (consent, DPIA) |

## 13. Messaging channels and CI/CD resilience (owner request 2026-10-14)

**Decision.** SMS and WhatsApp are unified in `platform/notifications`, not under one vendor: WhatsApp stays on the
Meta Cloud API direct (no per-message markup; already built), SMS stays behind the provider registry (Twilio as the
managed default, Unifonic for KSA sender IDs, bring-your-own per academy). Email templates stay internal (React Email,
versioned, en/ar, tenant-branded); Resend is transport + webhooks only — templates are **not** pushed to Resend.
CI: GitHub Actions stays the gate and the normal deploy path (Encore push-to-deploy stays off); a documented manual
fallback covers an Actions outage. Figentra CI takes over after launch with the encore-compose work.

| # | Task | P | Owner |
|---|---|---|---|
| 13.8 | Console: channel preferences, fallback order, template status, test send per channel | P2 | Claude |
| 13.9 | Twilio account out of **trial** (trial sends only to verified numbers with a prefix); UAE alphanumeric sender registration; KSA via Unifonic | P1 | You |
| 13.10 | Restricted Twilio API key (Messaging → Messages: Create + Read) instead of the auth token; webhook signing keeps the auth token | P3 | Claude |
| 13.11 | Email: keep React Email rendering internal; send rendered HTML + text via Resend; Resend webhooks → 13.4; no Resend-hosted templates or Broadcasts (marketing consent stays in `comms/marketing`) | P2 | Claude |
| 13.14 | Fix GitHub org billing / spending limit (Actions `startup_failure` since 2026-10-14) | P0 | You |
| 13.15 | Figentra CI generates the pipelines (post-launch, with `docs/plans/structure-v2.md` and the encore-compose plan) | P3 | CI agent |

## 14. API data layer and Encore extensions (owner request 2026-10-14, post-launch)

**Decision.** No in-house Refine clone and no all-in Refine: generate the glue from Encore's metadata plus one
hand-written resource map, and keep Refine as a console-only adapter. Design brief:
`docs/plans/api-hooks-generator.md`. Encore partnership: publish proven `figentra/*` capabilities as libraries
first; core changes (workflows, extension API) only agreed with Encore upstream.

| # | Task | P | Owner |
|---|---|---|---|
| 14.1 | Hooks generator reads the **endpoint registry** (14.17): TanStack hooks (`useX`, `useInfiniteX`, `useXMutation`), query keys and typed fixtures for athletes first; same exported names, hand-written file re-exports | P2 | Claude |
| 14.2 | Hooks/Refine generation as a stage of `figentra encore compose`; its single `--check` replaces `gen:client:check` and a separate `gen:hooks:check` | P2 | Claude + CI agent |
| 14.3 | Generator rules: idempotency key inside every mutation, declared invalidations, `gcTime: 0` for `sensitive` endpoints, no tenant/scope params, streaming wrappers | P2 | Claude |
| 14.4 | Move the remaining domains to generated hooks, one brief per domain (~56 files) | P3 | Claude (after 14.1–14.3) |
| 14.5 | Generated Refine data provider from the resource map; delete the hand-written one and its special cases | P3 | Claude |
| 14.6 | Generate the `AcademorixClient` interface + fixture adapter skeleton; delete the duplicates | P3 | Claude |
| 14.7 | Lint: no hand-written query keys or `newIdempotencyKey()` outside generated code | P3 | Claude |
| 14.8 | Test: every write endpoint belongs to exactly one resource and declares ≥ 1 invalidation | P2 | Claude |
| 14.9 | **Encore partnership scoping**: ask about an extension API, durable workflows, multi-package app assembly, hook generation and licence terms before building anything upstream | P2 | You |
| 14.10 | Strip product literals from `packages/figentra/*` (tenancy, iam, audit, db, backend-kit, settings) so they can be published | P3 | Claude |
| 14.11 | Publish tier 1 as `@figentra/encore-*`: tenancy + RLS + isolation test kit, transactional outbox, idempotency, audit, prefixed ids + cursor pagination | P3 | Claude |
| 14.12 | Tier 2: authz (`check()` over the scope tree), MikroORM adapter, webhook intake (verify, dedupe, replay), realtime presence fan-out, vault → Encore secret sync, per-tenant settings, API → MCP tools, privacy ops (export, erasure, retention) | P3 | Claude |
| 14.13 | Publish the generator as `@figentra/encore-query` (TanStack hooks + Refine adapter) | P3 | Claude |
| 14.14 | Tier 3 with Encore: durable workflows/sagas, extension hooks (transactions, middleware order), multi-package app assembly (the encore-compose plan), per-tenant data residency | P3 | Encore + CI agent |
| 14.15 | **Durable workflows on Encore** (`docs/plans/workflows.md`, Medusa-style; library first, upstream later): transactional outbox (publish only after commit) + `defineWorkflow()` steps persisted in Postgres, retries with backoff, timers ("wait 10 min, then SMS"), compensation, a sweeper cron and a console view of stuck runs. First users: scope-node provisioning, enrolment → invoice → payment, messaging fallback (13.2), journeys (12.14) | **P1 (first post-launch track)** | Claude |
| 14.17 | **`defineEndpoint()` + endpoint registry on encore-compose** (`docs/plans/define-app.md`, revised): endpoint options (method, path, auth) and metadata (resource, invalidates, idempotent, permission, sensitive, audit, MCP tool) in the package; compose emits literal `api()` wrappers and `services/endpoints.json`, read by hooks, Refine, permission catalog, MCP tools and ⌘K. Superseded: `app.ts` / `service.def.ts` / `figentra encore gen` / `container.ts` | P2 | Claude + CI agent |
| 14.18 | Consolidate the ~15 hand-rolled service outboxes (e.g. `GoalOutbox`) into the workflow engine's outbox, service by service | P2 | Claude (pattern) |
| 14.19 | System workflow runs (no tenant): `tenant_id NULL`, operator-only, migration-template bypass clause, per-tenant child runs | P1 (with 14.15) | Claude |
| 14.20 | Event versioning policy: v1 → v2 dual publish, consumer cut-over, removal; compose validates `version` and the predecessor | P2 | Claude |
| 14.21 | ADRs on acceptance: workflows engine, provider fakes, hooks generator, `defineEndpoint` + registry (compose has its own) | P2 | Claude |
| 14.22 | Ask the CI agent to add to encore-compose: `defineEndpoint` options + `endpoints.json`, presets in `kind-encore-app`, `workflows: true`, event `version` validation (`docs/plans/define-app.md` → "Manifest additions") | P1 | You (hand-off) |

### Post-launch order (sections 13–14)

1. Structure Wave B (Tue 2026-10-20).
2. In parallel: **workflows engine (14.15, 14.19) → messaging fallback (13.2) and channel router (13.1)**, and
   **provider fakes (14.16)** — neither waits for compose.
3. encore-compose ships (CI agent, with 14.22) → `defineEndpoint` + registry (14.17) with structure Wave C.
4. Hooks + Refine generation from the registry (14.1–14.8).
5. Outbox consolidation (14.18), event versioning (14.20), then publishing (14.10–14.14).
## 15. Found in the 2026-10-15 inventory

Open items found by sweeping every other task list, the specs and the unmerged branches against this file and the code. Sources are paths under `docs/` unless noted. Lane rows below hold finished-but-unmerged work; the code in the land-lane rows was written by GLM (provenance only; Claude does all future work).

| # | Task | P | Owner | Source |
|---|---|---|---|---|
| 15.3 | Families-policy SDK check (PostHog, Sentry) for an under-13 audience; gates the Play target-audience form | P1 | You + Claude | TASKLIST L.25/M.7:65,175; mobile-release.md 6.3 #9 |
| 15.8 | Walkthrough stories (spec 053), mobile half: player (story slide, `use-tab-story`, a11y mode) and push primer after a story; flag `walkthroughs` is still dev-only | P2 | Claude | specs/053-walkthrough-stories/tasks.md:109-249; TASKLIST 5.x:224-226 |
| 15.9 | Walkthrough stories (spec 053), content: EN/AR/RU copy for 24+14 stories, illustrations, a11y + perf gates, turn the flag on | P2 | Claude + You (copy review, translators) | specs/053-walkthrough-stories/tasks.md:109-249 |
| 15.10 | Mobile staff mode (spec 054) waves 0-1: `staff` persona + `STAFF_MODE_ROLE_KEYS` (`identity/me.ts`), staff tabs (Today / Athletes / Incidents / Inbox); owner decisions OD-1..OD-12 (spec 054) first | P1 (v1.1) | Claude + You (decisions) | specs/054-mobile-staff-mode/tasks.md:32-244; TASKLIST 5.7, 5.14 |
| 15.12 | Mobile staff mode (spec 054) wave 4: approvals / expenses / clearance, staff push, Check-in Pass, store readiness | P1 (v1.1) | Claude | specs/054-mobile-staff-mode/tasks.md:32-244 |
| 15.16 | Session entitlements + pricing (spec 058) Phase 1a: price book, unit lots, funding engine (E.1-E.33, commerce side; migrations end at `8_zatca_phase2`) | P2 (v1.1) | Claude + You (SOW confirmations) | specs/058-session-entitlements-billing/tasks.md; TASKLIST §12:698 |
| 15.17 | Session entitlements + pricing (spec 058) Phase 1b: session bookings, extras, PAYG, deferred revenue | P2 (v1.1) | Claude | specs/058-session-entitlements-billing/tasks.md |
| 15.18 | Session entitlements + pricing (spec 058) Phase 1c: mobile wallet + booking sheet, console Pricing / Entitlements / Exceptions; Phase 2 (E.34-41) and 3 (E.42-44) follow | P2 (v1.1) | Claude | specs/058-session-entitlements-billing/tasks.md |
| 15.19 | App icons + academy branding (spec 057) part 1: alternate app icons, `appIcon` setting key, icon art | P2 (v1.1) | Claude + You (icon art) | specs/057-app-icons-branding-persona-settings/tasks.md; TASKLIST §11:686 |
| 15.20 | App icons + academy branding (spec 057) part 2: `brandingFor` on email / push / PDF (overlaps 11.14, 11.15, 12.7) | P2 (v1.1) | Claude | specs/057-app-icons-branding-persona-settings/tasks.md |
| 15.21 | App icons + academy branding (spec 057) part 3: persona settings, first-run, MVP recommendations (V.1-V.47) | P2 (v1.1) | Claude + You (decisions) | specs/057-app-icons-branding-persona-settings/tasks.md |
| 15.22 | Tenant website `apps/sites`: subdomain / custom-domain resolution, menus, sections, SEO (3.14 is only the host decision) | P2 | Claude | TASKLIST X.69:661, S.12:458; STATUS:255 |
| 15.23 | Tenant CMS pages (policies, terms) and finish custom-domain serving: host -> tenant lookup + TLS via Cloudflare for SaaS (`workspace-host.ts` parses only `<slug>.CONSOLE_APEX`) | P2 | Claude + You (Cloudflare token) | TASKLIST X.70:662 |
| 15.24 | Document templates editor (Tiptap, variables, branding, versions, preview, publish) on the existing versioned-template backend in `services/care/documents` | P2 | Claude | TASKLIST X.68:660 |
| 15.25 | Referral programme: dashboard, rewards, mobile invite flow, landing join (owner decision: 1 month free both sides; 12.9 lists only the settings group) | P2 | Claude | TASKLIST X.59:646; owner-actions §16 #10 |
| 15.26 | Realtime: `record-changed` publishers for tenancy, people/athletes, scheduling, attendance (spec 051 X.42) | P2 | Claude | TASKLIST 3.10:141, X.42:619 |
| 15.27 | Staging seed errors: "pickup people" and "inbox" internal errors; 4 empty tables (`notifications.provider_credentials`, `studio.board_documents`, ...); prerequisite for 0.8 | P1 | Claude | TASKLIST 1.6:105 |
| 15.28 | Audit health: confirm no `audit-append` errors on staging/prod after #52/#54 | P1 | Claude | TASKLIST B.2:193 |
| 15.29 | Extend the `catalog-coverage` guard to permissions + flags | P3 | Claude | TASKLIST B.3:194 |
| 15.30 | File uploads everywhere: wire the remaining surfaces to `useFileUpload` + `FileDropzone` (19 planned, 10 files use it) | P2 | Claude | TASKLIST 3.3:134, X.28, X.66 |
| 15.31 | Public `brand-assets` bucket so the academy logo works before sign-in and in emails (owner accepted 2026-10-11); confirm 3.3 (signed URLs, PR #128) has not superseded it | P2 | Claude | TASKLIST 3.4:135; owner-actions §16 #2 |
| 15.32 | Landing fonts self-hosted (drop `next/font/google` in `apps/web/components/site/fonts.ts`) so the landing builds offline | P2 | Claude | TASKLIST 1.8:107 |
| 15.33 | Mobile press latency (HeroUI `Button` taps late in simulator) + audit other `BottomSheet` uses on pushed screens (same portal bug as reason sheets) | P2 | Claude | TASKS:104-105 |
| 15.34 | Player-card follow-ups: `AdminAthleteDetail.can.assess` from the server, past-season enrollments on `AthleteDetail`, `AthleteCardPanel` in the athlete drawer, Footbar deltas pre-fill `suggested`, card-as-image | P3 | Claude | TASKS:574-579; pending-tasks #38 |
| 15.35 | Dedicated `lead-received` email template (landing leads reuse `announcement`) + a shared rate limit for landing forms (check 1.8) | P2 | Claude | TASKS:777 |
| 15.36 | Per-user server flags for dismissals (onboarding checklist, academy-notice) instead of per-browser localStorage | P2 | Claude | TASKLIST S.28:474 |
| 15.37 | Console nav items still `partial`, delivery-log retry disabled reason, `refetch: () => {}` in awards / pathways (3.5 covers only the read-only nav items) | P3 | Claude | TASKLIST S.4, S.20, S.21:450,466-467 |
| 15.38 | Resend webhook secret + signature-verified endpoint for bounce / complaint suppression (13.4 covers the status model only) | P1 | Claude + You (secret) | EMAILS.md:125-136 #3 |
| 15.39 | `secrets-doctor` compares against `encore secret list` per env; provider smoke tests after each staging deploy; Apple client-secret JWT generated in code (no 6-month expiry) | P3 | Claude | runbooks/integrations-and-secrets.md "Automate later" |
| 15.40 | Spec 051 leftovers: Check-in and credentials page under Attendance, Studio audit task list (3.1), Competition ops workspace (3.4), mobile parity review (6.5), `check-platform` error mode with empty allow-list (6.6), Phase 1 gate sign-off (1.17) | P2 | Claude + You | specs/051-console-canonical-ux-ia/tasks.md:47,61,66,69,88-89 |
| 15.41 | Spec 055 academy community (feed, stories, live streaming): idea only, no spec dir yet — write the spec before any build | P3 | Claude | TASKLIST 5.15:232 |
| 15.42 | Staff head-coach-only console role: `consoleRoleOf` returns `coach` only for the `coach` grant, so head-coach-only staff get no console role | P2 | Claude | TASKS:1336; `services/platform/identity/me.ts:64` |
| 15.44 | **Land lane.** Land via review: GLM-written and unreviewed, so review it hard. `feat/settings-control-plane`: 10 unpushed commits; member theme selectors, locale digits, UI dismissals, workspace wildcard routes + by-host client, Cloudflare custom hostnames, settings hero standard, invoicing entity move; 45 files (overlaps 15.23, 15.36). Commit any uncommitted worktree files on the branch, merge origin/main, run `.agents/bin/worktree-deps.sh`, run the checks, push and open a PR; split into several PRs if over ~1500 lines. **Slice 1 landed (#160); the rest is open.** | P1 | Claude | Branch inventory 2026-10-15 |
| 15.49 | A "What's new" sheet in the console and app, fed from the changelog, shown once per release | P3 | Claude | TASKLIST 5.11 |

## 16. UAE PASS sign-in and verified identity (owner request 2026-10-15)

UAE PASS is the national digital identity (OAuth 2.0 / OIDC; staging `stg-id.uaepass.ae`, production `id.uaepass.ae`, `/idshub/authorize|token|userinfo|logout`). Login returns verified profile attributes (`fullnameEN`/`fullnameAR`, `firstnameEN`…, `nationalityEN`/`AR`, `gender`, `mobile`, `email`, `idn` = Emirates ID number, `userType` = SOP1/2/3, `uuid`/`spuuid`). SOP1 = only mobile + email verified (no `idn`); SOP2/3 = Emirates ID verified. Trade-licence / company data is **not** in the login profile — it needs UAE PASS corporate accounts / Data & Document Sharing (private entities only) or another registry (16.7). Docs: https://docs.uaepass.ae (Attributes List, Web Integration, Mobile SDK, Buttons Guidelines).

| # | Item | Priority | Owner |
|---|---|---|---|
| 16.1 | **Onboarding with UAE PASS** (private entity): register on the UAE PASS Developer Portal with the trade licence; submit the Authentication questionnaire (+ Data Sharing if 16.7 goes that way), user-journey diagram and UI wireframes (Claude drafts them from 16.2); receive staging credentials; sign the SPA. Phases: Initiation → Development → Assessment → Go-live | P1 | You (Claude drafts the documents) |
| 16.4 | **Console + web: "Sign in with UAE PASS"** button per the UAE PASS Buttons Guidelines (official assets, EN/AR); link/unlink in Settings → Security; "Verified with UAE PASS" badge; sign-out also signs out of UAE PASS | P1 | Claude |
| 16.6 | **Verified identity in the product**: verified badge on guardian/staff profiles and the Figentra ID; prefill EN/AR names from UAE PASS; staff onboarding can require a verified identity (academy setting); safeguarding/credential checks can show "identity verified" (never the `idn`) | P2 | Claude |
| 16.7 | **Academy KYB (trade licence)** (superseded by section 17): research and pick the source — UAE PASS corporate account / Data & Document Sharing vs. the emirate's economic-department or Ministry of Economy registry; prefill and verify the academy's legal name, licence number and expiry in Settings → Business entity (also helps Stripe onboarding and ZATCA/VAT data) | P2 | Claude (research) + You (access) |
| 16.8 | **UAE PASS assessment and go-live**: staging assessment with video recordings of every scenario (checklist from UAE PASS), Go-Live form, production credentials set as secrets, production assessment, service-desk contact recorded in owner-actions | P1 | You + Claude |

## 17. Identity verification — KYC + KYB (owner request 2026-10-15)

Plan: `docs/plans/identity-verification-kyc-kyb.md` (provider-neutral orchestration; Didit KYC + Didit KYB as first POC; Veriff as comparison). **Adapted to our architecture:** an Encore service `services/platform/verification` (product-agnostic; not NestJS — ADR-0090), secrets via `secret()` (not Doppler), MikroORM + `withTenant`/RLS FORCE, versioned events on `encore.dev/pubsub`, signed raw webhooks via `api.raw`. UAE PASS (section 16) covers verified identity for UAE residents at sign-in; this section covers document/selfie KYC where UAE PASS isn't available and business KYB (supersedes the research in 16.7).

| # | Item | Priority | Owner |
|---|---|---|---|
| 17.1 | **Phase 0 decisions**: launch countries + ID types; which roles need document KYC (proposal: coaches/staff working with children, tenant admins; guardians only when policy requires; athletes via guardian, no child biometrics); when KYB is required (proposal: before Academorix Pay / payouts, not at trial); AML off by default | P1 | You (decide) + Claude (drafts) |
| 17.4 | **Backend MVP**: cases, attempts, evidence references, consent records, policy engine, Didit KYC + KYB adapters, signed idempotent webhooks, KYB parent/linked-person aggregation, retention/deletion jobs, audit, isolation tests **Slice 1 landed (#195); the rest is open.** | P1 | Claude |
| 17.5 | **Manual review console** (platform operators): queue, reason codes, least-privilege reviewer role with MFA, audited decisions, appeal/resubmit | P2 | Claude |
| 17.6 | **Product workflows**: coach/staff onboarding check, guardian step-up, academy KYB before Pay activation (feeds Stripe onboarding + Settings → Business entity), verified badges; "verified business" never grants admin rights | P2 | Claude |
| 17.7 | **Pilot + launch gate**: live UAE (and KSA if in scope) tests, security review of webhooks/tenant isolation/reviewer console, deletion + incident drills, cost dashboard, feature flag + kill switch per provider | P2 | You + Claude |

## 18. Needs you — owner actions (from the retired owner-actions runbook, 2026-10-11)

Everything on the launch line that needs **you** (an account login, a payment, a key, a legal call). Rows give the full steps; where a row details an earlier row, it says so. Ground rules: secret **values** never go into a file, a chat message or a commit. Application secrets: `encore secret set --type <development|production> NAME` (staging is its own environment: `encore secret set --env staging NAME`). Public ids (client ids, publishable keys) go into `services/lib/env-config.ts` by a PR: send Claude the id, it is not a secret. Live facts and the accepted decisions of 2026-10-11 are in `docs/runbooks/owner-decisions-2026-10-11.md`.

| # | Task | P | Owner |
|---|---|---|---|
| 18.1 | **Relink the Encore app to `figentra/academorix`.** Encore builds a rollout from the commit SHA in the linked repo; it is still linked to the removed legacy `academorix/academorix`, so Encore's source stops at `8b340e58` (2026-10-11) and nothing newer can be deployed (blocks 0.3 and the launch). Steps: 1. <https://app.encore.cloud/academorix-xt52> → **App Settings** → **Git Connect / GitHub**. 2. **Disconnect** `academorix/academorix`. 3. **Connect** → *Install the Encore GitHub App* → choose the **figentra** organization → *Only select repositories* → `figentra/academorix` → Install (GitHub asks you to approve this). 4. Back in Encore pick `figentra/academorix`, root directory as before (the folder with `encore.app`). 5. Keep push-to-deploy **off**: Environments → `staging` → Settings → Deploy trigger = none / manual; same for `prod` (`.github/workflows/backend.yml` triggers rollouts through the API with `ENCORE_CLIENT_ID/SECRET` from Infisical `/ci`, already there). No interim: mirroring is no longer possible. Verify: Encore → app → Settings shows `figentra/academorix`; `gh workflow run backend.yml -R figentra/academorix` → the rollout link in the log goes green. Then tell Claude "Encore relinked" and it redeploys staging, then prod, from figentra main | P0 | You |
| 18.2 | **GitHub Actions billing (steps for 13.14).** No CI job starts, so nothing merges green and `backend.yml` cannot roll out. 1. <https://github.com/organizations/figentra/settings/billing> (as an org owner). 2. **Payment information** → add or update the card (the error says a payment failed). 3. **Budgets and alerts** → the Actions budget: raise it from $0 or untick "Stop usage when budget limit is reached". A $50/month Actions budget is plenty (October: 1,879 min; the free org allowance is 2,000 min/month for private repos, Linux $0.006/min above that, so overflow is roughly $10-30/month). 4. Optional: upgrade the org to **Team** ($4/user/month); it also unlocks branch protection on private repos (today `main` cannot be protected). Verify: <https://github.com/figentra/academorix/actions> → *Re-run all jobs* on the latest `Verify` run; jobs start. Tell Claude "billing fixed" | P0 | You |
| 18.3 | **Production provider ids and secrets (steps for 1.13).** An empty client id means the provider is **off** in production (sign-in buttons, calendar sync, card payments, Footbar all report "not configured"). All 25 declared secrets already have a **production** value group in Encore (`AppleClientSecret BetterAuthApiKey BetterAuthSecret CalendarTokenEncryptionKey DemoAccountPassword ExpoAccessToken FootbarClientSecret FootbarTokenEncryptionKey FootbarWebhookPathToken GoogleCalendarClientSecret GoogleClientSecret IntercomIdentitySecret MicrosoftCalendarClientSecret MicrosoftClientSecret PickupCodePepper ProviderCredentialKey ResendApiKey SeedKey SettingsEnvelopeKey StripeConnectWebhookSecret StripeSecretKey StripeWebhookSecret TwilioAccountSid TwilioAuthToken UnifonicAppSid UnifonicWebhookSecret`). Gaps: `MicrosoftClientSecret` and `MicrosoftCalendarClientSecret` have no staging value; Google / Microsoft / Footbar / Stripe prod secrets were set on 2026-10-04 before the prod apps existed, so treat them as placeholders and re-set each when you create the app. Coming with open lanes: `ResendWebhookSecret`, `WhatsAppAccessToken`, `WhatsAppAppSecret`, Bedrock credentials. **Stripe live:** <https://dashboard.stripe.com> live mode (activate the account) → Developers → API keys; `pk_live_…` → `STRIPE_PUBLISHABLE_KEY.production` **and** EAS production env `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` (missing today: `eas env:create --environment production --name EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY --visibility plaintext`); secret `StripeSecretKey` (prefer a restricted live key). **Stripe webhook:** Developers → Webhooks → Add endpoint `https://api.academorix.com/webhooks/stripe`, events `payment_intent.succeeded`, `payment_intent.payment_failed`, `setup_intent.succeeded`, `charge.dispute.created`, `charge.dispute.closed` → secret `StripeWebhookSecret` (`whsec_…`). **Stripe Connect webhook:** add endpoint `https://api.academorix.com/webhooks/stripe/connect`, *Listen to events on Connected accounts*: `account.updated`, `payout.paid`, `payout.failed`, `payment_intent.succeeded`, `payment_intent.payment_failed`, `setup_intent.succeeded`, `refund.created`, `refund.updated`, `refund.failed`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed` (direct charges: family payments happen on the academy's account, ADR 0006) → secret `StripeConnectWebhookSecret`. **Google sign-in:** <https://console.cloud.google.com> project **academorix** → APIs & Services → OAuth consent screen (External, app name Academorix, homepage `https://academorix.com`, privacy `https://academorix.com/legal/privacy`, authorised domain `academorix.com`) → Credentials → OAuth client *Web application* "Academorix Sign-in"; JS origin `https://console.academorix.com`; redirect URI `https://api.academorix.com/auth/callback/google`; id → `GOOGLE_SIGN_IN_CLIENT_ID.production`; secret `GoogleClientSecret`. **Google Calendar:** same project → enable *Google Calendar API* → OAuth client *Web* "Academorix Calendar"; add scope `https://www.googleapis.com/auth/calendar.events` to the consent screen and **submit for verification** (sensitive scope: demo video + privacy policy, takes days to weeks); redirect `https://api.academorix.com/integrations/calendar/google/callback`; id → `GOOGLE_CALENDAR_CLIENT_ID.production`; secret `GoogleCalendarClientSecret`. **Microsoft sign-in:** <https://entra.microsoft.com> → App registrations → New "Academorix Sign-in", *Accounts in any organizational directory and personal Microsoft accounts*; Web redirect URIs `https://api.academorix.com/auth/callback/microsoft` **and** `https://staging.api.academorix.com/auth/callback/microsoft` (one id serves both envs); Certificates & secrets → New client secret (24 months; diary the expiry); id → `MICROSOFT_SIGN_IN_CLIENT_ID`; secret `MicrosoftClientSecret` for prod **and** staging. **Microsoft Calendar:** new registration "Academorix Calendar", same account type; Web redirects `https://api.academorix.com/integrations/calendar/microsoft/callback` + `https://staging.api.academorix.com/integrations/calendar/microsoft/callback`; API permissions → Microsoft Graph → Delegated `Calendars.ReadWrite`, `offline_access`; id → `MICROSOFT_CALENDAR_CLIENT_ID`; secret `MicrosoftCalendarClientSecret` for prod **and** staging. **Footbar (prod):** ask Footbar (partner contact) for a production app like "Academorix Staging"; redirect `https://api.academorix.com/integrations/footbar/callback`; webhook `https://api.academorix.com/integrations/footbar/webhook/<the FootbarWebhookPathToken value>` (you paste it; never send it to Claude); id → `FOOTBAR_PRODUCTION_CLIENT_ID`; secret `FootbarClientSecret`. **Apple sign-in:** already configured (`app.academorix.signin`, team X9L33G82W3); `AppleClientSecret` is a JWT signed with key `5N7FA2XD53` that **expires 2027-04-01**: set a reminder for 2027-03-15 and read 18.6 before revoking that key. Verify: the Google / Microsoft buttons appear on `https://console.academorix.com/sign-in`; Settings → Calendar → Connect completes; `GET https://api.academorix.com/config/member` returns a non-null `publishableKey`. Tell Claude the public ids (paste them) and "secrets set for X"; it opens the env-config PR and redeploys | P0/P1 | You |
| 18.4 | **Resend (email): verify, scope, webhook.** `ResendApiKey` has dev, staging and prod values; `academorix.com` carries the Resend DKIM record and the `send.` MX/SPF; DMARC is `p=none`. 1. <https://resend.com/domains> → `academorix.com` → confirm **Verified** (sender is `notifications@academorix.com`). 2. Check the prod key is a **sending-only** key scoped to `academorix.com` (API Keys → "Sending access"); if not, create one and `encore secret set --type production ResendApiKey`. 3. **Webhook** (delivery / open / click / bounce / complaint; branch `feat/notifications-delivery`; builds on 15.38): when it merges, Resend → Webhooks → Add endpoint `https://api.academorix.com/notifications/webhooks/resend`, events `email.delivered`, `email.opened`, `email.clicked`, `email.bounced`, `email.complained` → copy the signing secret (`whsec_…`) → `encore secret set --type production ResendWebhookSecret` (and `--env staging` with the staging API host). Opens / clicks need Resend open and click tracking switched on for `academorix.com` (Domains → Configuration). 4. After 2 weeks of clean DMARC reports, tighten to `p=quarantine` in Cloudflare DNS (1.15). Tell Claude "Resend verified" (+ "webhook secret set") | P1 | You |
| 18.5 | **Virus scanning, AWS side (steps for 1.11; ADR 0004).** The scanner is built (`services/platform/files/scan.ts`, branch `feat/files-malware-scan`) but has no AWS side yet: until done, staging / production uploads stay "checking for viruses" and cannot be opened (fail closed). The `care-files` bucket is Encore-managed (euw1), not in an AWS account of ours, so GuardDuty cannot attach to it directly; the accepted design is GuardDuty Malware Protection for S3 on small **scan-staging buckets** in a Figentra AWS account in `eu-west-1` (the same account serves Bedrock, 18.9). The files service copies each new upload there, waits for the `GuardDutyMalwareScanStatus` tag, marks the file `clean` or quarantines it, and deletes the copy. 1. AWS account: use the Figentra AWS account (Claude cannot create accounts), region **eu-west-1**. 2. S3 → Create bucket `academorix-scan-prod` (Block all public access ON, SSE-S3, lifecycle: expire objects after 1 day); repeat `academorix-scan-staging`. 3. GuardDuty console → **Malware Protection for S3** → *Enable* (works without enabling the rest of GuardDuty) → *Browse S3* → `academorix-scan-prod` → all objects (no prefix). 4. **Tag scanned objects: Enabled** (adds `GuardDutyMalwareScanStatus` = `NO_THREATS_FOUND` / `THREATS_FOUND` / `UNSUPPORTED` / `ACCESS_DENIED` / `FAILED`). 5. **Service access:** *Create and use a new service role*; Enable; repeat for staging. 6. IAM → Users → **one user per environment** (so a staging key can never touch production bytes), no console access: `academorix-files-scanner-prod` with an inline policy of `s3:ListBucket` on `arn:aws:s3:::academorix-scan-prod` (so a missing copy answers 404, not 403) and `s3:PutObject`, `s3:GetObjectTagging`, `s3:DeleteObject` on `arn:aws:s3:::academorix-scan-prod/*`; `academorix-files-scanner-staging` the same on `academorix-scan-staging` only. One access key per user. **Rotate** every 90 days and at once if a key may be exposed or someone with access leaves: create the second key, set it (step 7), confirm a staging EICAR run (step 9), then deactivate and delete the old key (IAM → the user → Security credentials shows key age). 7. Set the secrets (values from step 6, the matching user per environment): `encore secret set --type production ScanAwsAccessKeyId`, `encore secret set --type production ScanAwsSecretAccessKey`, then the same with `--env staging` and the staging user's key. 8. **DPIA:** record that upload bytes (documents and photos of minors included) are copied from Encore's account into the Figentra AWS account in the same region for at most one day (normally minutes), scanned by GuardDuty and deleted; confirm this is acceptable before step 7 in production. 9. Check on staging: upload a file with the EICAR test string (eicar.org) as a document in the console; within about two minutes the row reads "Failed the virus scan and was removed" and an "An upload was blocked" notification arrives; a normal PDF turns "Ready". A file still "checking" after 15 minutes logs `virus-scan verdict overdue` with what to check. Cost: GuardDuty S3 malware protection is billed per GB scanned plus per object evaluated (<https://aws.amazon.com/guardduty/pricing/>); at pilot volume expect a few US dollars a month. Tell Claude "scan buckets ready"; it verifies the EICAR run on staging | P0 | You |
| 18.6 | **Rotate the App Store Connect key `5N7FA2XD53` and the Sign in with Apple secret together.** The key was exposed. `env-config.ts` says `AppleClientSecret` is signed with the same key, so revoking it first breaks Apple sign-in. 1. <https://developer.apple.com/account/resources/authkeys/list> → check what `5N7FA2XD53` is enabled for (Sign in with Apple / APNs). 2. Create a **new key** with the same capabilities and download the `.p8` once (password manager; never the repo or chat). 3. <https://appstoreconnect.apple.com/access/integrations/api> → Team Keys → **Generate API Key** (access: App Manager) → download (needs an Admin / Account Holder; see 4.7). 4. In `apps/mobile`: `npx eas-cli credentials -p ios` → production → *App Store Connect API Key* → *Set up a new key* → the new `.p8`. If APNs used the old key: *Push Notifications* → the new key too. 5. Regenerate the Sign in with Apple client secret JWT with the new key (team X9L33G82W3, client `app.academorix.signin`, max 6 months) → `encore secret set --type production AppleClientSecret` (+ `--env staging`, `--type development`). 6. Only now revoke `5N7FA2XD53` in both places. Tell Claude "ASC + Apple key rotated" | P0 | You |
| 18.7 | **Firebase access and FCM V1 key (Android push; part of 4.4).** 1. `npx firebase-tools login:list` sees **no projects**: either `npx firebase-tools login:add` with the Google account that owns project `academorix` (526761810384), or in <https://console.firebase.google.com/project/academorix/settings/iam> add `figentra@gmail.com` as a member. 2. Project settings → *Your apps*: iOS `app.academorix.mobile` and Android `app.academorix.mobile` both exist (EAS already holds `GOOGLE_SERVICE_INFO_PLIST` / `GOOGLE_SERVICES_JSON` for production and preview). 3. Project settings → **Service accounts** → *Generate new private key* (JSON). 4. `npx eas-cli credentials -p android` → production → *Google Service Account* → *Manage your Google Service Account Key for Push Notifications (FCM V1)* → upload the JSON; delete the local JSON afterwards. Tell Claude "FCM uploaded, Firebase access granted"; it re-checks `firebase projects:list` and sends a test push on staging | P1 | You |
| 18.8 | **Legal placeholders (counsel; steps for 1.9).** Every open placeholder in `apps/web/lib/marketing/content/docs/legal.ts` (the AR and RU copies in `content/ar/legal.ts`, `content/ru/legal.ts` translate the same strings): line 21 `[effective date — to be set on approval]` (effective date of all four documents); 226 payment fee refunded with a refund `[to be confirmed]` (commercial policy: is the Academorix fee returned on refunds); 357 liability cap floor `[USD 100 — for counsel to confirm]`; 358 higher cap for DPA breaches, fees + indemnities outside the cap; 396 RAK courts exclusive jurisdiction `[For counsel to confirm.]` (forum: RAK courts vs DIFC/ADGM vs arbitration); 560 analytics retention `[to be confirmed in each provider's settings]` (set PostHog / GA4 retention, then state it); 736 breach notice `[48 hours — for counsel to confirm]`; 768 DPA liability `[— for counsel to confirm]` (inside the Terms cap or not); 886 2FA / passkey cookie names `[to be confirmed]` (factual; Claude fills from code). **Factual mismatch to fix first:** `REGION` (line 20) and the sub-processor table in `content/docs/safety.ts` say hosting is **UAE (AWS me-central-1)**, but production runs on **Encore Cloud euw1 (Ireland)** with **Neon** databases; either the text changes to the truth or hosting moves (decision 5 in `docs/runbooks/owner-decisions-2026-10-11.md`). Sub-processors in `safety.ts`: rows marked "To be confirmed" (Stripe, Resend, Expo, Footbar, Better Stack and others) need their region; **missing rows:** Neon (databases), Twilio and Unifonic (SMS), Intercom (support), Sentry (errors), Google Firebase / FCM and Apple APNs (push), Meta WhatsApp (when 18.10 ships), AWS Bedrock (AI, 18.9), AWS GuardDuty (scan, 18.5). Counsel also signs off the DPA text (same file, the `DPA` document), a child-data DPIA and a PDPL (UAE + KSA) review (7.1); until then the "Pending legal review" banner stays. Tell Claude counsel's answers per row; it edits EN + AR + RU in one PR | P0 | You + 3rd |
| 18.9 | **Bedrock model access for the AI engine.** Decision 14: the AI engine (2.22) calls Claude models on Amazon Bedrock; Encore Cloud gives no Bedrock access, so this uses the Figentra AWS account from 18.5. 1. AWS console → region **eu-west-1** → Amazon Bedrock → **Model catalog** → Anthropic → Claude Sonnet and Claude Haiku (current versions) → *Request access / submit use case details* (Anthropic's use-case form and terms are yours to accept). 2. Use the **EU cross-region inference profiles** (`eu.anthropic.…`) so data stays in the EU. 3. IAM → user or role `academorix-ai` with only `bedrock:InvokeModel` and `bedrock:InvokeModelWithResponseStream` on those inference profiles → access key. 4. The ai-engine lane declares the secret names; you then run `encore secret set --type production <name>` for each (Claude lists them in that PR). 5. Billing → Budgets → a monthly budget with an alert (platform budget USD 500/month during the pilot). Tell Claude "Bedrock access granted in eu-west-1" | P2 | You |
| 18.10 | **WhatsApp Cloud API account (for section 13).** 1. <https://business.facebook.com> → Business settings → verify **Figentra Technologies FZ-LLC** (trade licence; Business verification). 2. <https://developers.facebook.com/apps> → Create app → type *Business* → add product **WhatsApp** → link the business portfolio. 3. WhatsApp → API Setup → *Add phone number* (a number not used on the WhatsApp app; display name "Academorix", needs Meta approval) → verify by SMS/voice. 4. Business settings → Users → **System users** → Add (Admin) → *Assign assets*: the app (full control) + the WhatsApp account → *Generate new token*: app = yours, expiry **Never**, permissions `whatsapp_business_messaging`, `whatsapp_business_management` → `encore secret set --type production WhatsAppAccessToken`. 5. App → Settings → Basic → **App secret** → `encore secret set --type production WhatsAppAppSecret` (signs the webhook). 6. Templates (WhatsApp Manager → Message templates), category *Utility*, EN + AR: family invite, session reminder, payment due, pickup code (Claude supplies the exact text with the lane). 6b. Template exactly: name `academy_update`, category *Utility*, languages English + Arabic, body EN `New message from {{1}}: {{2}}`, AR `رسالة جديدة من {{1}}: {{2}}` (samples: `Falcons Academy`, `Training moved to 6pm`); this one template carries every notification outside the 24-hour window. 7. Webhook: App → WhatsApp → Configuration → callback URL `https://api.academorix.com/notifications/webhooks/whatsapp`, verify token = a random string you also set with `encore secret set --type production WhatsAppWebhookVerifyToken` (set it **before** pressing Verify); subscribe to `messages`. 8. Put the Phone Number ID in `services/lib/env-config.ts` → `WHATSAPP_PHONE_NUMBER_ID` (or tell Claude). Tell Claude the phone number id and WABA id (public) + "tokens set" | P2 | You |
| 18.11 | **ZATCA onboarding (KSA e-invoicing Phase 2; for 2.19).** Onboarding is per **Saudi VAT-registered issuer**: each KSA academy that issues invoices (and Figentra only if it registers for KSA VAT). The issuer needs: VAT registration number (15 digits), CR number, national address. 1. <https://fatoora.zatca.gov.sa> → sign in with the taxpayer's ERAD credentials. 2. *Onboard new solution unit / device* → **Generate OTP** (valid about 1 hour): do this only when Claude is ready to submit the CSR in the same session. 3. Claude's onboarding flow sends the CSR with the OTP → compliance CSID → compliance checks → production CSID; the CSID is stored as an application secret, set by a human. Tell Claude the first issuer's VAT and CR numbers (not secret) and a time to do the OTP | P3 | You |
| 18.12 | **Sanity re-import and token revocation (steps for 5.1 and 5.2).** `apps/studio/scripts/seed.ts` only **writes** ndjson files; the imports are `sanity dataset import … production --missing / --replace`. `--replace` overwrites live documents (including Studio edits), and 5.1 requires a backup and a schema migration first. `SANITY_AUTH_TOKEN` exists in Infisical `/ci`. 1. `cd apps/studio && npx sanity dataset export production backup-2026-10-11.tar.gz`. 2. `pnpm --filter @academorix/studio seed` (validates, writes `apps/studio/seed/*.ndjson`). 3. Run the migration `apps/studio/migrations/translation-metadata-language-field` if not yet run (`npx sanity migration run translation-metadata-language-field --dataset production`, dry run first); the 4 `translation.metadata` docs in `production` still key languages by `_key`, so until migrated the Studio's Translations menu does not see the EN-AR links (the site is unaffected). 4. In order: `npx sanity dataset import seed/landing.ndjson production --missing` → `seed/landing-en-replace.ndjson … --replace` → `seed/landing-ar-full.ndjson … --replace` → `seed/library.ndjson … --missing` → `seed/case-studies-drafts.ndjson … --missing` (includes `page-pricing`, EN via en-replace, AR via ar-full). 5. Delete the stale ids the seed prints (`npx sanity documents delete …`; solution-parents and the two `post-parent-communication-*` articles, each with `-ar` and translation.metadata; the `resource-status*` docs), add the library types to the revalidate webhook filter, upload template files. 6. <https://www.sanity.io/manage> → project → API → Tokens → **revoke the two old tokens**; create one read token per Worker + a revalidate secret and set them as Worker secrets (`npx wrangler secret put …` per Worker); then `npx sanity deploy` for the Studio (5.3). Or tell Claude "go ahead with the Sanity import": it can run steps 1-5 with `infisical run --path /ci --env prod --silent -- …`. Verify: <https://academorix.com/pricing> and `/ar/pricing` show the 15-day trial and AED 249 / 449 / 799 / 2,500+ | P0 | You |
| 18.13 | **Store links on the landing, after both listings are live.** Send Claude the App Store and Play URLs; the landing PR on branch `feat/landing-launch-content` (not opened yet) makes the store badges config-driven and Claude adds the URLs there | P1 | You |
| 18.14 | **GitHub repo hygiene.** Settings → General → tick *delete branch on merge* (off today; many stale branches on `figentra/academorix`). `main` cannot be protected on the free plan (needs Team, see 18.2) | P3 | You |

## 19. Release checklist (every store release)

Per-release App Store and Play checklist (was `apps/mobile/store/CHECKLIST.md`). The listing is config as code in `apps/mobile/store.config.json` (EAS Metadata). Who: **push** = set by `eas metadata:push` from `store.config.json`; **build** = from the binary (`app.json`) or the EAS build/submit pipeline; **manual** = a person does it in App Store Connect. App: Apple ID `6818081943`, bundle id `app.academorix.mobile`, Team `X9L33G82W3`. Release runbook: `docs/runbooks/mobile-release.md`. Privacy label answers: `apps/mobile/store/APP-PRIVACY.md`. After a release ships, close the rows by editing them, never by renumbering.

| # | Task | P | Owner |
|---|---|---|---|
| 19.1 | **Account deletion (guideline 5.1.1(v)): built, verify before submit.** The screen is `apps/mobile/app/account-deletion.tsx`, reached from Settings (commit `d79978e1`). Test it on a device with a throwaway account, then add the path to `apple.review.notes` in `store.config.json` under "WHAT TO TRY" (check the real path in `app/settings.tsx`) | P0 | You + Claude |
| 19.2 | **Review contact.** In `store.config.json` → `apple.review`, `firstName` and `lastName` are filled (commit `e5afd795`). Fill `phone` (`+971 …`); it is blank on purpose: `eas metadata:lint` / `push` fail until it is filled, so a placeholder can never reach Apple. `email` is `hello@academorix.com`; change it if review mail should go elsewhere | P0 | You |
| 19.3 | **Demo account.** A guardian account in a dedicated review academy on **production** (fictional children, upcoming sessions, an open invoice, a document to sign, a pickup person; run `POST /ops/seed-demo` mode `review` once prod is up). Put the email in `apple.review.demoUsername`. **Do not commit the password**: type it in App Store Connect → the version → App Review Information → Sign-In Information → Password, after the push (EAS would push `demoPassword` from the file, which is why it is not in the file). Keep the account working for the whole review. The same login goes into the Play review sign-in | P0 | You + Claude |
| 19.4 | **Listing per locale (en-US, ar-SA), pushed from config:** name (≤ 30), subtitle (≤ 30), promotional text (≤ 170), description (≤ 4000), keywords (≤ 100 total; en 96, ar 99), What's New (Apple ignores it for a first version), marketing URL `https://academorix.com` / `/ar`, support URL `https://academorix.com/contact` / `/ar/contact` (there is no `/support` page), privacy policy URL `https://academorix.com/legal/privacy` / `/ar/legal/privacy`, copyright `2026 Figentra Technologies FZ-LLC`. Privacy Choices URL optional, not set. Manual: App Information → Primary Language **English (U.S.)**, and add **Arabic** as a localization before pushing (or the push creates it). Arabic name rule: the title keeps "Academorix" in Latin; the Arabic name أكاديموريكس is still a Brand System [TBD] (`brand-kits/academorix/ARABIC-REVIEW.md`) and is used **only** as an ar-SA keyword; drop it from the keywords if the brand review rejects it | P1 | Claude (push) + You |
| 19.5 | **Push the listing.** From `apps/mobile` with the owner's Apple ID (App Store Connect Admin or App Manager): `npx eas-cli@latest metadata:lint` (must print "Store configuration is valid.") then `npx eas-cli@latest metadata:push` (prompts for the Apple ID login and 2FA). It writes the listing, categories, age rating, copyright, release setting and review information to the newest editable version. To pull dashboard edits back: `npx eas-cli@latest metadata:pull`, then remove any `demoPassword` it writes before committing | P1 | You |
| 19.6 | **Screenshots (manual upload; EAS Metadata does not upload images), en-US and ar-SA** (the Arabic set must show the app in Arabic, RTL; re-capture after the RTL + i18n merges). Required: iPhone 6.9" 1320 x 2868 (or 1290 x 2796; 16/17 Pro Max, 15 Pro Max; Apple scales it down for smaller iPhones); iPhone 6.5" 1284 x 2778 (or 1242 x 2688) only if no 6.9" set is uploaded; iPad 13" 2064 x 2752 (or 2048 x 2732) **required** because `supportsTablet: true`. 1 to 10 per set, 3 to 5 is enough; suggested order: family Home (next session), safe pickup code, coach register, schedule, invoices, documents / sign. Show **only** features on in production: no AI, Studio, Footbar, messaging or medical profile screens. Fictional demo world only, no real child's name or face. Files and regenerator: `apps/mobile/store/screenshots/` (`compose.mjs`, `captions.json`; `06-payments` deliberately left out). App Preview videos optional | P1 | You + Claude |
| 19.7 | **App information (manual, once).** Category primary **Sports**, secondary **Education** (families, coaches and athletes following a training programme match Education; Business would suit the owners' console, not this app). Content rights: "third-party content?" → **No**. Age rating `advisory` in config: everything NONE except **Medical/Treatment Information: Infrequent/Mild** (injury reports, availability status); also **Yes** to in-app messaging / chat (messaging threads are on for pilot academies); expected 4+ (or 9+ under Apple's 2025 ratings). Apple's newer questions are not in the EAS schema; answer in App Store Connect: Messaging and chat **No** (messaging is off in production; change to Yes when it ships), User-generated content **No**, Advertising **No**, Parental controls **No**, Age assurance **No**. Kids category: not in it (`kidsAgeBand: null`). **App Privacy:** enter the answers in `APP-PRIVACY.md`, then **Publish**. License agreement: Apple's standard EULA | P1 | You |
| 19.8 | **Pricing and availability (manual).** Price **Free** (Tier 0); no in-app purchases (academy fees are payments for real-world coaching, outside guideline 3.1.1 per 3.1.3(e); card payment is off in 1.0). Availability: start with **United Arab Emirates**, then Saudi Arabia, Qatar, Kuwait, Bahrain, Oman; add others only when academies there are onboarded (Bahrain: confirm Stripe support first). Pre-orders off. Distribution: public App Store (not unlisted, not Apple Business Manager) | P1 | You |
| 19.9 | **Build and version.** `version` in `apps/mobile/app.json` equals `apple.version` in `store.config.json` (`1.0.0`; see 15.4 for the CI check). Build from `apps/mobile`: `eas workflow:run .eas/workflows/production.yml` (production profile, `EXPO_PUBLIC_APP_ENV=production`, so only pilot modules show). Wait for TestFlight processing, smoke-test it, then App Store Connect → the version → **Build** → pick it (manual). App icon comes from the build (`./assets/brand/icon.png`). Export compliance is answered by the binary (`ios.config.usesNonExemptEncryption: false`). Sign in with Apple must stay on the app (capability `usesAppleSignIn: true`; Apple and Google sign-in sit next to email and password, ADR 0009, guideline 4.8). Release: `automaticRelease: false`, so release by hand after approval (or switch to phased release). EAS builds failed earlier on the HeroUI Pro postinstall "Invalid or inactive CI/CD license key"; if it recurs, check the EAS env vars | P0 | You + Claude |
| 19.10 | **App Review information.** Contact first / last name and phone (push; phone is 19.2), contact email `hello@academorix.com`, sign-in required `demoRequired: true`, demo user name (19.3), demo password **manual only**, notes (done in config: who the app is for, why sign-in needs an academy account, how to sign in, what to try, privacy; add the account-deletion line from 19.1). Optional attachment: a short screen recording of sign-in, family home, pickup code | P1 | You |
| 19.11 | **Submit iOS and Android.** `cd apps/mobile && npx eas-cli build --profile production --platform all`; iOS: `npx eas-cli submit -p ios --latest` → App Store Connect → the version → review notes → *Add for Review* → *Submit for Review* once 19.1-19.10 are closed (screenshots uploaded for en-US and ar-SA, App Privacy published, build selected, demo password entered); Android: `npx eas-cli submit -p android --latest` (Internal testing) → test → promote to Production. Prerequisites: CI (18.2), `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` (18.3), 18.6, 18.7 and the review academy on prod | P0 | You |
| 19.12 | **Play Console forms (answers derived from `apps/mobile/app.json` and the PII table in `AGENTS.md`).** App access: Restricted, add the review academy login (you type it). Ads: **No ads**; Advertising ID **No** (`com.google.android.gms.permission.AD_ID` is in `blockedPermissions`). Content rating (IARC): category *Reference, News, or Educational / Utility*; violence, sex, drugs, gambling none; **users can interact / communicate: Yes** (staff-family messaging, guardian copied on every staff-under-18 thread); shares location No; digital purchases No. Target audience **13-15, 16-17, 18+** (recommended: own logins for a child from 13, guardians manage younger children); choose under-13 only if younger children log in, then the Families policy applies and PostHog / Sentry must be Families-certified (15.3). Data safety collected: personal info (name, email, phone, user ids), health and fitness (medical card, wearables, optional), photos (pickup people, athlete photos), files and docs (documents, signatures), messages (in-app), financial (purchase history; card data goes to Stripe), app activity (analytics, **only after consent**), app info and performance (crash logs), device ids (push token). Not collected: location, contacts, audio, web history, SMS, calendar (the device calendar is written on the device only). Practices: encrypted in transit Yes; deletion Yes (in-app *Delete account* + `https://academorix.com/legal/delete-account`); shared with third parties No (processors only); analytics optional. Permissions declared: `CAMERA` (QR check-in, documents), `READ/WRITE_CALENDAR` (add sessions), `USE_BIOMETRIC` (re-auth) | P0 | You + Claude |

## 20. Owner review 2026-10-17 — onboarding, pricing, ops console, analytics

From `docs/plans/owner-asks-2026-10-17.md` (detail and rationale there).

| # | Task | P | Owner |
|---|---|---|---|
| 20.1 | Fix toggles/radio cards/checkboxes needing double clicks: one root-cause fix in shared form primitives + sweep every usage in console (and mobile equivalents) | P0 | Claude |
| 20.2 | Fix logo upload failure on prod (`platform/files` signed upload); onboarding + branding page use the HeroUI Pro dropzone | P0 | Claude |
| 20.3 | Fix sample-data load failure; move sample data to a background job with progress (see 20.14) | P0 | Claude |
| 20.4 | Academorix logo keeps fixed brand colours everywhere (never the academy accent) | P0 | Claude |
| 20.5 | Prod Stripe secrets for card payments + Connect (`encore secret set --type prod`) | P0 | You |
| 20.6 | VAT: registration status (registered / not yet / exempt), per-country number validation (AE, SA, BH, EG, QA, KW, OM), field no longer red by default | P1 | Claude |
| 20.7 | One onboarding journey: verify → security (passkey/2FA, required before money moments) → plan (pre-selected from `?plan=`) → academy steps → finish; fold personal preferences in; remove the second wizard | P1 | Claude |
| 20.8 | Onboarding redesign: wider two-column steps, context panel, info tooltips, brand-tinted illustrations, new finish page | P1 | Claude |
| 20.9 | Branding step: HeroUI Pro colour picker (hex/RGB/HSL), OKLCH palette generation (50–950, secondary, contrast-checked, light+dark), font pair + radius presets, live brand preview across onboarding | P1 | Claude |
| 20.10 | Structure step "Describe it" mode via `platform/ai` (schema-validated, editable preview, confirm before create) with manual mode fallback | P2 | Claude |
| 20.11 | Staff invite step Linear-style: multi-email token field, batch role, optional team, no name field | P1 | Claude |
| 20.12 | Fees step: payment-method icons, working offline toggle, callout/badge notes | P1 | Claude |
| 20.13 | Subscription checkout: Stripe Checkout (subscription, trial, Apple/Google Pay, Stripe Tax) + Billing customer portal; trial-ending reminders | P1 | Claude |
| 20.14 | Background jobs: queued jobs for sample data, imports, exports, bulk sends; "Running" group + completion notification in the notification centre | P1 | Claude |
| 20.15 | Tenant subdomains: wildcard DNS + Worker route, public branding-by-host endpoint, branded sign-in, subdomain as hint only  — follow ADR 0014 | P1 | Claude + You (DNS) |
| 20.16 | Analytics event catalog + wiring: landing GA4/Ads/Meta Pixel after consent; PostHog console/mobile/desktop funnels; server-side conversions (Meta CAPI, Google Ads, GA4 MP) with hashed ids | P1 | Claude + You (keys) |
| 20.17 | Regional price books for Academorix plans: markets → price book, per-currency authored prices, Stripe Prices, billing-country binding, landing geo display via `CF-IPCountry`, grandfathering + versioned effective dates | P1 | Claude + You (prices) |
| 20.18 | Academy regional pricing: membership plan price per region/branch + currency in commerce | P2 | Claude |
| 20.19 | Ops console `apps/operator` (architecture-guardian first): operator auth + 2FA, Tenants, Subscriptions & revenue, Price books, Payments ops (Connect balances/payouts/disputes/app-fee ledger), Technical ops (jobs/DLQ/crons/flags/config), Releases (versions, EAS channels, force update), Support & audit. Supersedes 2.9 + 2.30 | P1 | Claude |
| 20.20 | AI-guided onboarding (optional chat beside the form; AI proposes, user confirms) | P3 | Claude |
| 20.21 | Short links + QR on `go.academorix.com` for SMS/WhatsApp/push/QR only (extends 11.7) | P2 | Claude |
| 20.22 | Set the Resend webhook signing secret in staging (and check prod); fix Stripe live "past due" tasks; reset PostHog sign-in; revoke the exposed "test" API key | P0 | You |
| 20.23 | Fix the AI assistant failing every request; move provider/limit/on-off config to Settings → AI | P0 | Claude |
| 20.24 | Inline 2FA + passkey enrolment in onboarding (no redirect) | P1 | Claude |
| 20.25 | Scoped settings UI: scope switcher (org/academy/branch), inherited badge, Override + Reset, i18n titles/descriptions from the registry | P1 | Claude |
| 20.26 | Sidebar: collapsed group click selects first item + HeroUI popover with item titles/descriptions; expanded group header navigates | P1 | Claude |
| 20.27 | Custom domains Resend-style (DNS records, verify, status timeline, Cloudflare for SaaS TLS); shorter built-in address; fix domain validation  — follow ADR 0014 | P1 | Claude + You (Cloudflare for SaaS) |
| 20.28 | Sandbox academy per tenant (test mode, staff-only notifications, banner) + copy settings to live | P2 | Claude |
| 20.29 | Outbound webhooks: event catalog, endpoints, signing, retries, delivery log + replay | P2 | Claude |
| 20.30 | API keys with scope (org/academy/branch) + per-resource permissions capped by the creator's grants, expiry | P1 | Claude |
| 20.31 | Shortcut registry + HeroUI `Kbd` hints on primary actions across the console | P2 | Claude |
| 20.32 | Billing page: entitlements + usage meters, AI credits (allowance, top-ups, usage), Stripe portal; billing questions become support cases | P1 | Claude |
| 20.33 | Users & access + API keys as members table + assignment drawer + roles tab (Azure/Claude style) | P1 | Claude |
| 20.34 | Illustrated choice cards for appearance/layout settings; spot illustrations on empty states | P2 | Claude |
| 20.35 | Data residency: tenant `region` field now; ADR for per-region environments after decision 6.1 | P2 | You (6.1) + Claude |
| 20.36 | Integrations as connectors: grid, detail page, per-connector config + activity log | P1 | Claude |
| 20.37 | Host map (ADR 0014): `auth.academorix.com` serves every sign-in screen and sets the `Domain=academorix.com` session cookie; `app.` for no-academy console; `console.` 301 → `app.`; reserved-slug list + slug rules in `@academorix/domain`; move `figentra.yaml`, desktop `auth.rs` apexes, deep links and email links to the new hosts; security headers + CORS allow-list | P1 | Claude |
| 20.38 | Per-tab academy context (ADR 0014 §5): console sends `X-Tenant-Hint` from its host; `authHandler` accepts it only with an active membership, else session default; isolation tests for foreign hint → not_found | P1 | Claude |
| 20.39 | Domains, owner actions: buy the staging domain (proposed `academorix.dev`), enable Cloudflare for SaaS on `academorix.com`, create a Custom-Hostnames-scoped API token and `encore secret set CloudflareApiToken`, approve the DNS records Claude lists | P1 | You |
