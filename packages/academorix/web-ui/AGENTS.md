# @academorix/web-ui — agent rules

The Academorix parts that the console (`apps/console`) and Ops (`apps/operator`) both draw, written
once (ACA-1252), and the parts the console shares with the website (`apps/web`): the holo player card. Listed in `docs/standards/ui.md` §2. Product-neutral parts every console shares go
to `@academorix/console-kit` instead; this package may say "Academorix".

- HeroUI v3 and HeroUI Pro, `@academorix/brand` and `@academorix/theming` tokens. Never
  `@stackra/ui` here.
- One part per commit: the console's behaviour is kept, a prop is added where Ops needs one, both
  apps switch to the package and their local copies are deleted. No local twin stays in either app.
- Text through props or `@academorix/i18n` keys the caller passes; light, dark and right to left.
- Never import from `apps/` or `services/`.
- The lock (`src/lock`, ui.md "Lock screen (console and Ops)") is the one place this package calls the
  API (`@academorix/api/react` step-up hooks): it must never start an authentication prompt by itself,
  and its rules stay in the React-free `unlock-flow.ts` / `lock-store.ts` / `idle.ts`, tested on their own.

## The duplicate list (from the code, 27 Nov 2026)

| Part | Console | Ops | State |
| --- | --- | --- | --- |
| Wordmark (the lockup) | `components/dashboard/wordmark.tsx` | `components/wordmark.tsx` | moved: `src/wordmark.tsx` |
| Holo player card (composition and face; no sheen on any tier, owner 28 Nov) | `components/dashboard/player-card/player-card-preview.tsx` (and its notches) | the website: `components/land/kit/holo-card-client.tsx`, `holo-player-card.tsx` | moved: `src/holo-player-card.tsx`; each app fills the face's middle (the console's `CardBody` by layout, the website's figure and stats) and keeps no twin of the card |
| Session lock (lock screen, lock state across tabs, idle timer, ⌘L, unlock flow; 27 Nov 2026) | none (new) | `screens/access.tsx` locked branch, `components/idle-lock.tsx` timer | moved: `src/lock/` (`@academorix/web-ui/lock`) |
| Auth frame | `components/auth/auth-frame.tsx` | `components/auth-frame.tsx` | to move |
| Boot splash | `components/boot-splash.tsx` | `components/boot-splash.tsx` | to move |
| Tone chip | `components/dashboard/tone-chip.tsx` | `components/tone-chip.tsx` | to move |
| Password field | `components/password-field.tsx` | `components/password-field.tsx` | to move |
| Code field | `components/platform/code-field.tsx` | `components/code-field.tsx` + `lib/code-field.ts` | to move |
| Same job, another name | console list, drawer, KPI, picker, page actions, step-up and idle parts | `list-screen`, `detail-drawer`, `kpi-tiles`, `picker`, `page-actions`, `step-up-dialog`, `idle-lock` | to compare one by one |

## PII

None. The parts draw what the caller passes; nothing is stored or sent.
