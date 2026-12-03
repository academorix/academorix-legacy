# @academorix/web-ui — agent rules

The Academorix parts that the console (`apps/academorix/console`) and Ops (`apps/academorix/ops`) both draw, written
once (ACA-1252). Listed in `apps/academorix/docs/src/internal/standards/ui.md` §2. Product-neutral parts every console shares go
to `@academorix/console-kit` instead; this package may say "Academorix".

- HeroUI v3 and HeroUI Pro, `@academorix/brand` and `@academorix/theming` tokens. Never
  `@stackra/ui` here.
- One part per commit: the console's behaviour is kept, a prop is added where Ops needs one, both
  apps switch to the package and their local copies are deleted. No local twin stays in either app.
- Text through props or `@academorix/i18n` keys the caller passes; light, dark and right to left.
- Never import from `apps/` or `services/`.
- The lock (`src/core/lock`, ui.md "Lock screen (console and Ops)") is the one place this package calls the
  API (`@academorix/api/react` step-up hooks): it must never start an authentication prompt by itself,
  and its rules stay in the React-free `unlock-flow.ts` / `lock-store.ts` / `idle.ts`, tested on their own.

## The duplicate list (from the code, 27 Nov 2026)

| Part | Console | Ops | State |
| --- | --- | --- | --- |
| Wordmark (the lockup) | `components/dashboard/wordmark.tsx` | `components/wordmark.tsx` | moved: `src/core/components/wordmark.tsx` |
| Session lock (lock screen, lock state across tabs, idle timer, ⌘L, unlock flow; 27 Nov 2026) | none (new) | `screens/access.tsx` locked branch, `components/idle-lock.tsx` timer | moved: `src/core/lock/` (`@academorix/web-ui/lock`) |
| Auth frame | `components/auth/auth-frame.tsx` | `components/auth-frame.tsx` | to move |
| Boot splash | `components/boot-splash.tsx` | `components/boot-splash.tsx` | moved (console, ACA-2653 R2): `src/core/components/boot-splash.tsx` (root export); Ops keeps its own until compared |
| Tone chip | `components/dashboard/tone-chip.tsx` | `components/tone-chip.tsx` | to move |
| Password field | `components/password-field.tsx` | `components/password-field.tsx` | to move |
| Code field | `components/platform/code-field.tsx` | `components/code-field.tsx` + `lib/code-field.ts` | moved (console, ACA-2653 R2): `src/core/code-field/` (`@academorix/web-ui/code-field`); Ops keeps its own until compared |
| Same job, another name | console list, drawer, KPI, picker, page actions, step-up and idle parts | `list-screen`, `detail-drawer`, `kpi-tiles`, `picker`, `page-actions`, `step-up-dialog`, `idle-lock` | to compare one by one |

## Parts moved in for the Venue app (ACA-2653 R1)

The console keeps a one-line re-export at each old path; the part's tests moved with it (vitest, in the part's folder).
Plan: `apps/academorix/docs/src/internal/standards/aca-2653-shared-parts.md` §1.

| Part | Here (entry) | Was |
| --- | --- | --- |
| `notify`, `Notice`, the feedback rules (the product's refusal sentence and action reach `notify.apiError` through `setApiErrorExtension`) | `src/core/feedback/` (`@academorix/web-ui/feedback`) | `apps/academorix/console/src/components/platform/notify.ts`, `notice.tsx`, `feedback-rules.ts` |
| `ErrorState`, `EmptyState`, `Pictogram`, `SpotIllustration` | `src/core/states/` (`@academorix/web-ui/states`) | `apps/academorix/console/src/components/platform/error-state.tsx`, `empty-state.tsx`, `dashboard/pictogram.tsx`, `spot-illustration.tsx` |
| `ViewSegment`, `useUrlView`, `FitSegment`, `segmentFits` | `src/core/segment/` | `apps/academorix/console/src/components/dashboard/layout/view-segment.tsx`, `fit-segment.tsx`, `functions/segment-fit.function.ts` |
| `SelectField`, `EnumCombobox` and their types (the API-backed comboboxes stay in the console) | `src/core/pickers/` | `apps/academorix/console/src/components/dashboard/pickers/` |
| `AiMark`, `AiThinking`, `AiDraftLabel`, `AiAction`, the AI failure keys, `Mark` | `src/core/ai/`, `src/core/mark.tsx` | `apps/academorix/console/src/components/platform/ai-*.tsx`, `dashboard/assistant/ai-errors.ts` |
| `Kpi`, `KpiGroup` use, `MetricKpi`, the tile model, the metric formatter | `src/core/kpi/` | `apps/academorix/console/src/components/platform/kpi.tsx`, `dashboard/analytics/metric-kpi.tsx`, `format.ts` |
| `ConfirmDialog` (the confirm key and the phone-sheet rule come in as props), `useLeaveGuard` (the dialog is a parameter), `useDiscardSpec`, `PhoneSheet`, the phone rules | `src/core/overlays/` | `apps/academorix/console/src/components/dashboard/crud/confirm-dialog.tsx`, `drawer/leave-guard.tsx`, `platform/shell/phone-sheet.tsx`, `drawer/drawer-model.ts` |
| The rail's primitives: the count chip and pip, the pin action, the icon tooltip (the key cap comes in as a node), the open-groups and the folded-flyout models (ACA-2653 R2; a rail's pages, roles and counts stay in each app) | `src/core/rail/` (`@academorix/web-ui/rail`) | `apps/academorix/console/src/components/platform/shell/rail/rail-parts.tsx`, `rail-tip.tsx`, `rail-open-model.ts`, `rail-flyout-model.ts`, the count types of `rail-model.ts` |
| `StatePage` (ACA-2653 R2) | `src/core/states/state-page.tsx` | `apps/academorix/console/src/components/platform/state-page.tsx` |
| `purgeOthersLocalStores`: removes what another person left in this browser for a product app, by the names of `PRODUCT_LOCAL_STORES` (ACA-2653 R2) | `src/core/local-stores/` (`@academorix/web-ui/local-stores`) | new (the rules of whose a key is: `@academorix/domain` `product-local-stores`) |
| `useSessionLock`: the signed-in page's lock wiring (store, server follow, idle, shortcut; ACA-2653 R2) | `src/core/lock/use-session-lock.ts` (`@academorix/web-ui/lock`) | `apps/academorix/console/src/app/root.tsx` |
| `useLatest` | `src/core/use-latest.ts` | `apps/academorix/console/src/hooks/use-latest.ts` |
| `PartStrings`, `createPartLoader`: the loader of a catalogue part (`assets/lang/<lang>/<part>.json`), shared by the console's Website editor and Venue views and the Venue app | `src/core/parts/` | `apps/academorix/console/src/components/website/website-strings.tsx` |

## Parts moved in for the Website editor app (ACA-2673 W1)

The same rule as Venue's: the console keeps a one-line re-export at each old path. Plan:
`apps/academorix/docs/src/internal/standards/aca-2673-shared-parts.md` §1.

| Part | Here (entry) | Was |
| --- | --- | --- |
| `ArrowLink` (route), `ArrowButton`, `ExternalLink`, `ExternalMark`, and the link-props `ArrowLink` of the console barrel | `src/core/links/` (`@academorix/web-ui/links`; the link-props `ArrowLink` on `@academorix/web-ui/external-link`) | `apps/academorix/console/src/components/platform/arrow-link.tsx`, `external-link.tsx` |
| `FillMeter`, `SummaryTable` | `src/core/controls/` (`@academorix/web-ui/controls`) | `apps/academorix/console/src/components/platform/fill-meter.tsx`, `summary-table.tsx` |

## PII

None. The parts draw what the caller passes; nothing is stored or sent.
