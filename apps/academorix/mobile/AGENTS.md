# apps/academorix/mobile — agent guide

The family, coach and athlete app: Expo (expo-router), HeroUI Native and Uniwind. Read `README.md` (environments,
commands), `apps/academorix/help/src/internal/standards/ui.md` and the root `AGENTS.md` first: the rules there are this app's rules, in
particular 1 to 7 (hooks from `@academorix/api/react` only, sport-agnostic wording, money as integer minor units,
writes through mutation hooks, persona is presentation, Uniwind + HeroUI Native, native feel).

## Rules

1. **The app only talks to the Encore API**; the environment (`EXPO_PUBLIC_APP_ENV`) picks the origin. There is no
   fixture or demo mode, and tenant and scope are never request parameters.
2. **Layout:** `app/` holds routes; code is in `src/{components,constants,functions,hooks,types}`, one export per
   file, tests in `__tests__/` beside their subject (`apps/academorix/help/src/internal/standards/repo-layout.md`). Build helpers are in
   `scripts/functions/`, never a `lib/` folder.
3. **The `scripts/` checks gate a change** (pressables labelled, no hex colours, RTL icons, toast haptics, pressed
   state, query pending and titles, route inventory, store version …); a new rule is a new check, not a comment.
4. **Store and device material** lives in `store/`, `store.config.json`, `walkthroughs/` and `device-qa/`; the
   release steps are in `apps/academorix/help/src/internal/runbooks/mobile-release.md`; screenshots are of demo accounts only.
5. **Native feel:** native stack headers, `NativeTabs`, `formSheet` modals, `expo-haptics` on confirmations,
   pull-to-refresh through `<Screen onRefresh>`.
6. **Secrets:** only `EXPO_PUBLIC_*` public values are in the app; no key or token is written to a file.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Session token | device SecureStore | cleared on sign-out |
| Athlete, guardian, medical, pickup and safeguarding data | shown from the API only | not cached for medical and pickup routes (`gcTime: 0`); see the PII table in the root `AGENTS.md` for who may read what |
| Push device token | registered per user with `registerPushDevice` | never logged, shown or returned |
| Crash reports and analytics | Sentry (`EXPO_PUBLIC_SENTRY_DSN`), analytics only after consent | no personal data; catalogued props only (root `AGENTS.md`) |
