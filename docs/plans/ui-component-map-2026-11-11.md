# UI component map, 2026-11-11

Backlog O2 (the map), input for O3 / T15 (the refactor), and the items it folds in: E23 (KPI tiles),
S12 (time fields), T2 (loading states), S7 (grey status chips, the rest of the product), M4 (mobile
searchable picker), plus the bold illustration set (launch session, 2026-11-11).

Branch `backlog/components-account` from `integrate/launch` (`8becfa06c`). Read-only audit of
`apps/console/src`, `apps/operator/src`, `apps/mobile`, plus `apps/web`, `apps/sites` and the email
templates for illustrations. Nothing here was seen running; findings come from reading the code.
Call-site counts are what the audit found by search; recount before changing a shared primitive.

## How to read this

- **Replacement** names a component that exists in the installed packages (see "Library inventory").
  "Keep" means no library equivalent, with the reason.
- **Risk** is about what a mistake touches: money, child data (medical, safeguarding, pickup),
  sign-in, or wide reach (a primitive many screens use).
- **Area** is who may change the file now: `mine` (backlog-3), `backlog-1` (search and shell, import
  drawers and `dashboard/drawer/**`, invite hold, notification gaps), `backlog-2` (Branding, payments
  settings, onboarding journeys, bulk wording), `desktop` (`src-tauri`, desktop welcome, the web
  download page), `community`. Part C Step 1 changes only `mine` rows; the rest wait for Step 2.
- The correct layer is the app's own primitive when one wraps the library (ui.md §3): a primitive
  that renders a HeroUI component is not a finding.

## Library inventory (checked, not guessed)

The `heroui-pro` and `heroui-native-pro` MCP servers answered 401 (they need the owner's
`HEROUI_PERSONAL_TOKEN`), so the lists come from the skills' live doc scripts for the open-source
packages and from the installed packages' exports for Pro.

| Package | Version | Notes for this map |
| --- | --- | --- |
| `@heroui/react` | 3.2.6 installed (docs 3.2.7) | 73 components. **`TimeField` is here**; there is no Pro time field on the web, so S12's "Pro time field" is HeroUI `TimeField`. Also `DateField`, `DatePicker`, `DateRangePicker`, `Meter`, `ProgressBar`, `ProgressCircle`, `NumberField`, `ToggleButtonGroup`, `TagGroup`, `Disclosure`, `Alert`, `Pagination`, `Avatar`. |
| `@heroui-pro/react` | 1.0.0-beta.10 | Subpath imports. `kpi`, `kpi-group`, `segment`, `timeline`, `empty-state`, `data-grid`, `number-stepper`, `rating`, `list-view`, `item-card`, `context-menu`, `hover-card`, `drop-zone`, charts. No month picker, no resource-lane agenda. |
| `heroui-native` | 1.0.10 installed (docs 1.0.11) | 39 components incl. `Select`, `Menu`, `Tabs`, `Accordion`, `Alert`, `InputOTP`, `Skeleton`, `SkeletonGroup`, `Spinner`, `Avatar`, `Checkbox`, `RadioGroup`, `ListGroup`. |
| `heroui-native-pro` | 1.0.0-beta.11 | **Has `combo-box` and `autocomplete`**, so M4's premise ("HeroUI Native has no combobox") is out of date. Also `date-picker`, `time-picker`, `date-time-picker`, `phone-number-field`, `number-field`, `number-stepper`, `stacked-meter`, `progress-bar`, `stepper`, `timeline`, `badge`, `carousel`, `widget`, `number-value`. |

`docs/standards/ui.md` §5 still says mobile "keeps its native pickers until a HeroUI Native
searchable version lands". It has landed (Native Pro `combo-box`); the line changes with M4.

## Summary

| App | Findings (rows) | Highest risk | Biggest reach |
| --- | --- | --- | --- |
| Console | see §1 | messages recipient picker, pickup method toggle, freeze date range, child consent chips | `FlowLoading` (every CreateFlow), filter-bar value submenu (~39 tables), `Notice` not on `Alert` |
| Operator | see §2 | plan change through `Choice`, operator capabilities through `MultiChoice` | `Loading` (21 sites), `Empty` / `LoadError` (~47) |
| Mobile | see §3 | pickup `AthletePicker`, release checkboxes, e-signature double toggle, codes not on `InputOTP`, roll-call bar | 120+ value pickers; 12 hand-styled notices |
| Illustrations | see §4 | none | mobile story slides (14 stories, ~45 slides) |

Already right and not findings: console `MetricKpi` / `KpiStrip` / `ResourceKpis` (Pro KPI),
`RowsSkeleton` / `DetailSkeleton` / `FormSkeleton` / `KpiSkeleton` (HeroUI `Skeleton`), `ViewSegment`
(Pro `Segment`), `ActivityTimeline` (Pro `Timeline`), `EmptyState` (Pro `empty-state`),
`SummaryTable` (HeroUI `Table`), `ResourceTable` (Pro `DataGrid`), `ConfirmDialog` (`AlertDialog`),
`InlineHelp` (`Popover`), the form kit's `kind:"date" | "number" | "select"` fields (`DatePicker`,
`NumberField`, `ComboBox`). Operator `Picker` (`Autocomplete`), `DetailDrawer` (`Drawer`),
`LifecycleChip`, `DataGrid` in 11 screens. Mobile `components/ui/*` (`Empty` → Pro `EmptyState`,
`Pill` → `Chip`, `Avatar` → `Avatar`, `ListSkeleton` → `Skeleton`), `ChoiceChip` / `FilterChip`
(Pro `ToggleButton`), `capacity-bar` (`ProgressBar`), `goal-date-field` (`DatePicker`).

## Step 1 order (mine, most call sites first)

1. Console loaders (T2): `FlowLoading` → `FormSkeleton`; "Checking…" texts → `Spinner` + label.
2. Console date and time fields (S12): `TimeField` / `DatePicker` / `DateRangePicker`.
3. Console KPI tiles (E23) → `MetricKpi` / `KpiStrip`.
4. Console meters → `Meter`; disclosures → `Disclosure`; grey and icon-less status chips (S7 rest).
5. Operator: `Loading` → skeleton; `Choice` view filters → `ToggleButtonGroup`, value fields → `Picker`; status chips with icons; raw tables.
6. Mobile (M4): a shared searchable picker on Native Pro `ComboBox`, then `AthletePicker` and the roster chips; `InputOTP` for codes; the double-toggle checkbox.
7. Illustrations: web menu shield → `security`; mobile story slides → the set.

Rows marked high risk get a separate commit each so they can be reviewed alone.

## 1. Console (`apps/console/src`)

Paths relative to `apps/console/src`. `d/` = `components/dashboard/`.

### 1a. KPI tiles (E23)

| File:line | What it is | Replacement | Sites | Risk | Area | Stackra equivalent |
| --- | --- | --- | --- | --- | --- | --- |
| `d/analytics/finance-dashboard.tsx:402-409` | credit forecast `<dl>`, 4 figures | `KpiStrip` + `MetricKpi` | 1 | med: money | mine | `KpiGroup` (renamed) + `Kpi` (props differ) |
| `d/development/performance-view.tsx:483-503` | latest / best / age-median `<dl>` per test | `KpiStrip` + `MetricKpi` | 1 (loop) | med: child data | mine | `KpiGroup` (renamed) + `Kpi` (props differ) |
| `d/footbar/footbar-settings-page.tsx:221-235` | "used / cap" figure over a hand meter | `MetricKpi` with `progress` | 1 | low | mine | `Kpi` (props differ: no money kind, no loading) |
| `d/footbar/epts.tsx:216-224` | cost tile in a paid-fetch confirm | `MetricKpi kind="money"` | 1 | med: money | mine | `Kpi` (props differ: no money kind, no loading) |
| `d/marketing/audience-builder.tsx:149-153` | recipient count | `MetricKpi` | 1 | low | mine | `Kpi` (props differ: no money kind, no loading) |
| `d/sports-settings-view.tsx:296-315` | enrolled / teams `<dl>` | `KpiStrip` + `MetricKpi` | 1 | low | mine | `KpiGroup` (renamed) + `Kpi` (props differ) |
| `components/studio/set-builders.tsx:237-258`, `plan-builder.tsx:469-490` | session totals figures | `KpiStrip` + `MetricKpi` | 2 | low | mine | `KpiGroup` (renamed) + `Kpi` (props differ) |
| `d/finance-ops/overview-view.tsx:158`; `d/ui.tsx:116-138` `KpiSkeleton` (3 via `PageSkeleton` in `app/root.tsx:216`) | hand tile frames as KPI loaders | `KpiStripSkeleton` | 4 | low | mine | `KpiGroup` (renamed) + `Kpi` (props differ) |
| `d/flows/m1.tsx:581-594` | region facts as tinted tiles (facts, not figures) | `DrawerFacts` | 1 | low | mine | `PropertyList` (renamed) |
| `components/platform/import-drawer.tsx:461-472` | rows / ready / errors tiles | `KpiStrip` + `MetricKpi` | 1 | med | backlog-1 | `KpiGroup` (renamed) + `Kpi` (props differ) |
| `d/front-desk/till-print.tsx:198`, `d/analytics/charts.tsx:245`, player-card preview, `components/auth/slides.tsx:226` | receipt amount, chart centre label, card art | keep: print layout / chart overlay / brand art | 4 | — | mine | — |

### 1b. Date and time fields (S12)

`TimeField`, `DateField` and `DatePicker` from `@heroui/react` are not used directly anywhere in the
console; `kind:"date"` form-kit fields already render `DatePicker`.

| File:line | What it is | Replacement | Sites | Risk | Area | Stackra equivalent |
| --- | --- | --- | --- | --- | --- | --- |
| `d/notifications/settings-page.tsx:285-324` | academy quiet hours + digest time as 5-char text, checked by `validClock` | `TimeField` | 3 | med: every family | mine | `TimeField` (props differ) |
| `d/settings/framework/setting-field.tsx:83` | registry control `time` rendered as `kind:"text"` | `TimeField` (a `time` control) | every registry time setting | med, wide | mine | `TimeField` (props differ) |
| `d/marketing/settings-view.tsx:251-270` | marketing quiet hours as text | `TimeField` | 2 | med | mine | `TimeField` (props differ) |
| `d/facilities/facility-drawer.tsx:358`, `:373`, `:469`, `:475` | opening hours (×7 days) and peak window `type="time"`; the peak "from" label reuses `console.onb.notifications.quiet.start` | `TimeField` (+ own label key) | 4 | med: bookings, pricing | mine | `TimeField` (props differ) |
| `d/private-sessions/private-sessions-view.tsx:926-945` | coach availability `type="time"` | `TimeField` | 2 / row | med | mine | `TimeField` (props differ) |
| `d/marketing/campaign-wizard/steps.tsx:293`, `:315`, `:323` | `datetime-local` send time, weekly `time`, `date` until | `DatePicker` (minute granularity) / `TimeField` / `DatePicker` | 3 | med: sends to families | mine | `TimeField` (props differ) |
| `d/memberships/memberships-view.tsx:283`, `:287` | freeze from / until `type="date"` | `DateRangePicker` | 2 | **high**: billing freeze | mine | `DateRangePicker` (props differ) |
| `d/marketing/reports-view.tsx:86`, `:90` | `type="month"` | keep: no month picker in either library | 2 | low | mine | — |
| `components/onboarding/personal-journey.tsx:485-494` | personal quiet hours `type="time"` (S12's own row) | `TimeField` | 2 | low | backlog-2 | `TimeField` (props differ) |

### 1c. Loaders (T2)

| File:line | What it is | Replacement | Sites | Risk | Area | Stackra equivalent |
| --- | --- | --- | --- | --- | --- | --- |
| `d/flows/create-flow.tsx:507-520` `FlowLoading` | `animate-pulse` divs | `FormSkeleton` | every CreateFlow | med, wide | mine | `PageSkeleton` / `Skeleton` (props differ) |
| `app/root.tsx:215` `PageSkeleton` | `animate-pulse` title bar | `Skeleton` | every lazy route | med, wide | mine | `PageSkeleton` / `Skeleton` (props differ) |
| `app/root.tsx:130-132` `FullScreenSpinner` | `Spinner` plus a hand `boot-bar` | `ProgressBar isIndeterminate`, or drop the bar | 4 | high: every boot | mine | `ProgressBar` (props differ) |
| `components/studio/drill-library.tsx:90` | `animate-pulse` tile | `Skeleton` | 1 | low | mine | `PageSkeleton` / `Skeleton` (props differ) |
| `d/athletes/register-flow.tsx:955`, `d/athletes/profile-enrollments.tsx:111`, `d/athletes/transfer-flow.tsx:125`, `d/commerce/refund-flow.tsx:73`, `d/facilities/bookings-view.tsx:459` | bare "Checking…" text | `Spinner` + the same text | 5 | med: enrolment, money | mine | `Spinner` (props differ) |
| `d/facilities/global-id-links-view.tsx:517`, `:519` | "Loading…" text and a hand `text-danger` error | `DetailSkeleton` + `ErrorNote` | 1 | med | mine | `PageSkeleton` / `Skeleton` (props differ) |
| `d/settings/forms/forms-page.tsx:433-436`; `components/studio/roster-panel.tsx:113`; `lineup-builder.tsx:438` | bare "Loading…" | `FormSkeleton` / `RowsSkeleton` | 3 | low | mine | `PageSkeleton` / `Skeleton` (props differ) |
| `routes/me-security.tsx:223`, `:566`, `:766` | bare small `Spinner` as the loading state | `RowsSkeleton` | 3 | sign-in security | mine | `PageSkeleton` / `Skeleton` (props differ) |
| `d/private-sessions/private-sessions-view.tsx:588`, `:821`; `d/trials/trials-view.tsx:434` | drawer title reads "Loading…" | real title + `DetailSkeleton` in the body | 3 | low | mine | `PageSkeleton` / `Skeleton` (props differ) |
| `components/studio/studio-kit.tsx:376-384` | fake "Loading sessions…" option in a picker | the combobox's loading state | 1 | low | mine | `ComboBox` `isLoading` (props differ) |
| `d/athletes-view.tsx:1170-1185` | copy of `LoadingRows` | `RowsSkeleton` | 1 | low | mine | `PageSkeleton` / `Skeleton` (props differ) |
| `d/notifications/bell.tsx:215` | `Spinner` + "Loading…" | `RowsSkeleton` | 1 | med | backlog-1 (shell) | `PageSkeleton` / `Skeleton` (props differ) |

### 1d. Meters and progress

| File:line | What it is | Replacement | Sites | Risk | Area | Stackra equivalent |
| --- | --- | --- | --- | --- | --- | --- |
| `d/safety/kit.tsx:234-266` `ProgressMeter` | `role="meter"` span + width % (roll-call) | `Meter` | 1 | **high**: live roll-call | mine | `Meter` (props differ: label required) |
| `d/structure-kit.tsx:128-160` `CapacityBar` | `role="progressbar"` used as capacity | `Meter` | 2 | med | mine | `Meter` (props differ: label required) |
| `d/teams-view.tsx:68-81` | roster fill `role="meter"` | `Meter` | every team row | med, wide | mine | `Meter` (props differ: label required) |
| `d/season-detail-view.tsx:313-324`; `d/branch/overview-tab.tsx:152-165`; `d/facilities/facilities-view.tsx:552-560`; `d/rosters/rosters-view.tsx:404-414` | fill bars | `Meter` | 4 | low–med | mine | `Meter` (props differ: label required) |
| `d/footbar/footbar-settings-page.tsx:236-262` | meter with an "alert at" tick in `title=` | `Meter` + the threshold in text | 1 | low | mine | `Meter` (props differ: label required) |
| `d/onboarding/onboarding-checklist.tsx:112-116` | checklist progress | `ProgressBar` | 1 | low | mine | `ProgressBar` (props differ) |
| `d/reports/report-charts.tsx:233-250`; `d/footbar/charts.tsx:285-310` | funnel and speed bands drawn with width % | Pro `BarChart` (horizontal) | 2 | low | mine | `BarChart` / `LineChart` (props differ) |
| `components/studio/set-builders.tsx:248-256`, `plan-builder.tsx:503-518` | zone bars; stacked phase strip | `Meter` per zone; stacked strip keep (no web stacked meter) | 2 | low | mine | — |
| `d/drawer/progress-tabs.tsx:59-73` | phone-width progress | `ProgressBar` | 3 callers | med | backlog-1 | `ProgressBar` (props differ) |
| `components/onboarding/resume-card.tsx:91-100` | journey progress | `ProgressBar` | 1 | low | backlog-2 | `ProgressBar` (props differ) |

### 1e. Segmented controls, toggle groups, tabs

| File:line | What it is | Replacement | Sites | Risk | Area | Stackra equivalent |
| --- | --- | --- | --- | --- | --- | --- |
| `d/schedule/attendance-register-drawer.tsx:276-300` | per-athlete status as `aria-pressed` buttons | `ToggleButtonGroup` (single) | every athlete row | **high**: daily attendance | mine | `ToggleButtonGroup` (same, re-export) |
| `d/schedule/attendance-correction.tsx:66-84` | corrected status, same pattern | `ToggleButtonGroup` | 1 | **high** | mine | `ToggleButtonGroup` (same, re-export) |
| `d/front-desk/reception-view.tsx:585-600` | pickup method buttons; "selected" only in the aria-label | `ViewSegment` / `RadioGroup` | 1 | **high**: pickup | mine | `SegmentedControl` (renamed, props differ) |
| `d/trials/trials-view.tsx:557-572` | outcome decision `aria-pressed` | `ToggleButtonGroup` | 1 | med | mine | `ToggleButtonGroup` (same, re-export) |
| `d/notifications/send-announcement.tsx:128-160` | language "tabs" as raw buttons, no role | `Tabs` | 1 | **high**: broadcast | mine | `Tabs` (props differ: items array) |
| `components/auth/auth-frame.tsx:264-295` `LanguageSwitch` | raw-button segmented control | Pro `Segment` (`ViewSegment`) | 1 | **high**: sign-in | mine | `SegmentedControl` (renamed, props differ) |
| `components/signup/academy-step.tsx:409-432` | sr-only native radios styled as pills | Pro `radio-button-group` | 1 | **high**: sign-up | mine | `RadioButtonGroup` (props differ) |
| `components/signup/academy-step.tsx:354-375` | multi-select chips | Pro `checkbox-button-group` | 1 | **high**: sign-up | mine | `CheckboxButtonGroup` (props differ) |
| `components/studio/board-editor.tsx:1699-1730` | `role="tablist"` without arrow keys (and a `querySelector` hack at :813) | `Tabs` | 1 | low | mine | `Tabs` (props differ: items array) |
| `components/studio/studio-shell.tsx:213-262`; `studio/formation-picker.tsx:94-110`; `studio/board-toolbar.tsx:123-140`; `studio/studio-kit.tsx:189-215` | mode buttons; card grid choice; toolbar without roving focus; nav pills | `ToggleButtonGroup`; `ChoiceCards`; `Toolbar` + `ToggleButtonGroup` + `Separator`; `Tabs` | 4 | low | mine | `ToggleButtonGroup` (same, re-export) |
| `d/development/performance-view.tsx:548-562`; `d/facilities/facilities-view.tsx:476-488`; `d/facilities/facility-drawer.tsx:648-660` (aria-label reuses `console.athletes.transfer.kind`) | view toggles | `ViewSegment` | 3 | low | mine | `SegmentedControl` (renamed, props differ) |
| `d/facilities/facility-drawer.tsx:110-135` `DayChips` | weekday multi-select | `ToggleButtonGroup` (multiple), as campaign steps' `CheckList` | 1 | low | mine | `ToggleButtonGroup` (same, re-export) |
| `d/assistant/assistant-panel.tsx:320`, `:598`; `d/crud/resource-table.tsx:921`; `d/layout/page-shell.tsx:248` | `Button` + `aria-pressed` on/off | `ToggleButton` | 4 | low | mine | `ToggleButtonGroup` (same, re-export) |
| `components/onboarding/academy-journey.tsx:668-690`, `:840-856`; `onboarding/sport-teams-row.tsx:86-105` | chips; colour swatches | `checkbox-button-group`; `ColorSwatchPicker` | 3 | low | backlog-2 | `CheckboxButtonGroup` (props differ) |
| `components/platform/command-center/command-center.tsx:424-450` | kind filter pills | Pro `Segment` | 1 | med | backlog-1 | `SegmentedControl` (renamed, props differ) |

### 1f. Status chips grey only or colour only (S7, outside the payments pages)

| File:line | What it is | Replacement | Sites | Risk | Area | Stackra equivalent |
| --- | --- | --- | --- | --- | --- | --- |
| `routes/me-security.tsx:370-380` | two-step "Off" grey, no icon | warning + icon | 1 | **high**: account security | mine | `Chip` (props differ: `tone` + `startIcon`) |
| `d/people/verification-checks.tsx:60` | background check `not_started` grey | warning + icon | 1 | **high**: safeguarding | mine | `Chip` (props differ: `tone` + `startIcon`) |
| `d/staff/staff-labels.ts:56-61` (`staff-profile.tsx:495`, `:555`, `:901`) | certificate expiry `none` grey; no icons on expiry chips | warning + icons | 3 | **high**: safeguarding | mine | `Chip` (props differ: `tone` + `startIcon`) |
| `d/status.tsx:93-98` `InvoiceChip` | invoice `issued` ("Due") grey | warning + icon | finance, billing panel | **high**: money | mine | `Chip` (props differ: `tone` + `startIcon`) |
| `d/development/awards-view.tsx:314`, `:318`; `d/families/families-view.tsx:214`, `:587` | consent / share chips colour only | icons | 4 | **high**: child consent | mine | `Chip` (props differ: `tone` + `startIcon`) |
| `d/notifications/channels-card.tsx:29`, `:100-107` | channel "Not set up" grey, template missing → default | warning + icon | 2 | med | mine | `Chip` (props differ: `tone` + `startIcon`) |
| `d/private-sessions/private-sessions-view.tsx:97-104` | booking `proposed` / `cancelled` grey; no icons at all | `ToneChip` with icons; proposed → warning | 2 | med | mine | `Chip` (props differ: `tone` + `startIcon`) |
| `d/settings/users-access-page.tsx:143-160` | grant chip active grey / expiring warning, no icon, inside a raw `<button>` | `StatusChip` with icon | per grant | med | mine | `Chip` (props differ: `tone` + `startIcon`) |
| `d/competition/competition-views.tsx:80` `OutcomeChip`, `:862` | cancelled / draw grey; no icons | `CancelledChip` / icons | 4 | low | mine | none (domain chips stay in the app, on `Chip`) |
| `d/front-desk/kit.tsx:104`; `d/care/documents-view.tsx:793`; `d/enrollment/lead-drawer.tsx:110`; `d/enrollment/waitlist-view.tsx:299`; `d/commerce/settings-invoicing.tsx:235`, `:408` | redacted / archived / stage / full / ZATCA status grey or no icon | `LifecycleChip` / `AttentionChip` / shared stage chip | 6 | low–med | mine | none (domain chips stay in the app, on `Chip`) |
| `d/finance-ops/payroll-view.tsx:159`, `:308`, `:321`; `d/finance-ops/overview-view.tsx:144`; `d/development/pathways-view.tsx:1222` | colour only | icons | 5 | med: money | mine | `Chip` (props differ: `tone` + `startIcon`) |
| `d/settings/organization-page.tsx:286`; `d/notifications/labels.tsx:24`; `studio/board-editor.tsx:1939`; `studio/plan-builder.tsx:404`; `d/trials/trials-view.tsx:286-290`; `d/regions/regions-view.tsx:155`, `:526` | setup / queued / saved / open chips grey or without icon | tone + icon | 8 | low | mine | `Chip` (props differ: `tone` + `startIcon`) |

### 1g. Pickers check-pickers misses

`check-pickers.mjs` holds for raw `<select>`, HeroUI `Select` and `NativeSelect`. It misses namespace
imports, the `@heroui/react/select` subpath, Pro `inline-select` / `cell-select`, `Dropdown` used with
`selectionMode` outside `pickers/`, long `RadioGroup`s, native radio groups, and free text standing in
for an enum; it reports one hit per rule per file.

| File:line | What it is | Replacement | Sites | Risk | Area | Stackra equivalent |
| --- | --- | --- | --- | --- | --- | --- |
| `d/crud/filter-bar.tsx:61-78` | each filter's values in a `Dropdown.Menu` submenu, no search | `EnumCombobox` inside the filter popover | ~39 tables | med, wide | mine | `ComboBox` (props differ) |
| `d/regions/billing-regions.tsx:182-184` | currency typed into a 3-character `Input` | `EnumCombobox` of currencies | 1 | **high**: money | mine | `ComboBox` (props differ) |
| `d/facilities/facilities-view.tsx:112-124` | one button per branch (unbounded) | `ScopeCombobox` | 1 | low | mine | `TreeSelect` (closest) |
| `d/enrollment/registrations-view.tsx:625` | `RadioGroup` of every team placement | `TeamCombobox`, or keep radio cards if capacity detail is needed | 1 | med | mine | — |

### 1h. Numbers, text inputs, other controls

| File:line | What it is | Replacement | Sites | Risk | Area | Stackra equivalent |
| --- | --- | --- | --- | --- | --- | --- |
| `d/regions/region-edit-drawer.tsx:239`; `d/regions/billing-regions.tsx:188`; `d/private-sessions/private-sessions-view.tsx:902`; `d/facilities/facility-drawer.tsx:307`, `:445`, `:461`, `:508`, `:789` | tax %, rates, capacity as `type=number` / decimal text | `NumberField` (percent / currency format) | 8 | **high**: money | mine | `NumberField` / `MoneyField` (props differ) |
| `d/competition/competition-views.tsx:1301-1381`; `d/marketing/settings-view.tsx:278`, `:289`; `d/rosters/rosters-view.tsx:508`; `d/schedule/attendance-correction.tsx:90`; `d/settings/ai-page.tsx:107` | scores, caps, shirt number, minutes late as numeric text | `NumberField` | 11 | low–med | mine | `NumberField` / `MoneyField` (props differ) |
| `d/notifications/send-announcement.tsx:178-200` | raw `<input>` / `<textarea>`, label not linked, Arabic and Russian placeholders hard-coded | `TextField` + `Input`, `TextArea`, catalogue placeholders | 2 | **high**: broadcast, a11y, i18n | mine | `TextField` / `TextArea` (props differ) |
| `components/studio/studio-kit.tsx:36-160` (+ `plan-builder.tsx:203`, `:255`; `studio/timeline.tsx:164`, `:189`, `:198`; `board-editor.tsx:1629`, `:1649`; `lineup-builder.tsx:608`) | Studio's own input kit on raw `<input>` / `<textarea>`, range, checkboxes | `TextField`, `TextArea`, `NumberField`, `Slider`, `Checkbox` | ~45 | low–med | mine | `NumberField` / `MoneyField` (props differ) |
| `d/care/messages-view.tsx:662-706` | recipient chips with a raw `<button>×`, contact list of raw buttons | `TagGroup` + `ComboBox` | 1 | **high**: messaging minors | mine | `ComboBox` (props differ) |
| `d/care/messages-view.tsx:176`, `:205`, `:423` | search hits, thread rows, report link as raw `<button>` | Pro `ListView` / `ListBox`; `Link` | 3 | med | mine | `List` / `ListItem` (renamed) |
| `d/care/medical-view.tsx:683-706` `InjuryTimeline` | hand `<ol>` | `ActivityTimeline` | 1 | **high**: medical | mine | `Timeline` (props differ) |
| `d/safety/incidents-view.tsx:416-445` | return-to-play stages | Pro `Stepper` (vertical) | 1 | **high**: child health | mine | `Stepper` (props differ) |
| `components/signup/signup-shell.tsx:39-75` `SignupProgress` | step bars | Pro `Stepper` | 1 | **high**: sign-up | mine | `Stepper` (props differ) |
| `d/help/coach-mark.tsx:34-50` | hand popover (no portal, no RTL flip) + `animate-ping` dot | `Popover` + `Badge` | 2 | low–med | mine | `Badge` (props differ); coach marks: `CoachMark` |
| `d/finance-ops/payroll-view.tsx:433`; `d/finance-ops/overview-view.tsx:654`; `d/footbar/charts.tsx:53`; `d/marketing/household-marketing.tsx:243`; `components/platform/route-boundary.tsx:42`; `d/reports/kit.tsx:239`; `d/reports/report-view.tsx:181`; `d/settings/website-editor.tsx:574`; `aria-expanded` toggles in `forms-page.tsx:766`, `structure-view.tsx:325`, `structure-tree.tsx:94`, `help/help-panel.tsx:75` | `<details>` and hand disclosures | `Disclosure` | 12 | med for payslip | mine | `Disclosure` / `Accordion` (props differ) |
| `d/footbar/charts.tsx:95`, `:233`; `d/development/kit.tsx:~118-170` `Sparkline` | hand SVG bars and sparkline | Pro `BarChart` + `chart-tooltip`; `LineChart` / `KPI.Chart` | 5 | med: child data | mine | `Kpi` (props differ: no money kind, no loading) |
| `d/marketing/campaigns-view.tsx:211-228`; `d/marketing/referrals-view.tsx:229-246` | "First page / Next page" buttons | `Pagination` | 2 | low | mine | `Pagination` / `CursorPagination` (props differ) |
| `d/development/pathways-view.tsx:485` `Stars` | read-only stars | Pro `Rating` | 1 | low | mine | `Rating` (props differ) |
| `components/auth/carousel.tsx`, `auth/tip-line.tsx:41` | hand WAI-ARIA carousel | Pro `Carousel` | 1 | med: sign-in | mine | `Carousel` (props differ) |
| `components/studio/studio-context-menu.tsx` | hand `role="menu"` with its own focus and positioning | platform `ContextMenu` (or Pro `context-menu`) | 1 | low | mine | `ContextMenu` (props differ) |
| `d/ui.tsx:183-195` `InitialsAvatar`; `d/presence/presence-avatars.tsx:62-108`; `components/auth/auth-frame.tsx:196-206` | initials circles, overflow "+N" | `Avatar` / `AvatarGroup` | 4 (+3 via `RecordPresence`) | med | mine | `Avatar` / `AvatarGroup` (props differ) |
| `d/branch/branch-page.tsx:194-215`, `branch/staff-tab.tsx:32-60`, `facilities-tab.tsx:47-65`, `maintenance-tab.tsx:62-85` | bordered card lists via `.map` | `ResourceTable` or Pro `ListView` | 4 | med: unbounded | mine | `DataTable` (props differ) |
| `d/my-notifications-view.tsx:65`; `d/notifications/settings-page.tsx:159`; `d/development/performance-view.tsx:1024`; `d/footbar/charts.tsx:57`; `d/structure-view.tsx:281`; `d/player-card/attribute-radar.tsx:63` | raw `<table>` (allowlisted in `check-platform.mjs`) | `SummaryTable` (matrices, chart alternatives), `DataGrid` (editable results, expandable rows) | 6 | med for results entry | mine | `DataGrid` (props differ) |
| `d/reports/report-charts.tsx:269` | retention heat grid | keep: no library heatmap | 1 | low | mine | — |
| `d/help/confirm-dialog.tsx` `SupportConfirmDialog` | second confirm dialog on `AlertDialog` | the platform `ConfirmDialog` | 5 | med: support grants | mine | `AlertDialog` / `useConfirmation` (props differ) |
| `d/sports-settings-view.tsx:211`; `d/registers/registers-view.tsx:134` | reasons only in a `title=` attribute | `Tooltip` | 2 | med | mine | `Tooltip` (props differ: string content) |
| ~60 panel-level "No …" lines (`coach-tabs.tsx` ×8, `users-access-page` ×4, `safety-settings-page` ×3, branch tabs, studio, `me-security:226` …) | hand empty text where a whole panel is empty | `EmptyState`; one-liners inside rows stay | ~60 | low | mine | `EmptyState` (props differ: no illustration slot) |
| raw `<button>` rows (`help-panel:254`, `help/my-requests:63`, `me-security:574`, `staff-profile:1030`, `connectors-page:216`, schedule `list-view:52`, `map-view:118`, `drill-library:381`, `rosters-view:383`, `sports-settings-view:194`, `care/kit.tsx:155`, `goals-kit.tsx:392`, `profile-guardians.tsx:90`, `athlete-footbar-tab.tsx:192`) | hand pressable rows | Pro `ListView` / `ItemCard`, or `Button` / `Link` | 14 | med | mine | `List` / `ListItem` (renamed) |
| `d/workspace/workspace-switcher.tsx:114`, `workspace-picker:77`, `d/notifications/bell.tsx:238` | same | same | 3 | med | backlog-1 (shell) | `List` / `ListItem` (renamed) |
| raw `<a>` and link-styled buttons (`staff-view:114`, `:126`, `staff-profile:463`, `:470`, `help-panel:319`, `:332`, `signup/account-step:229`, `:238`, `audience-note.tsx:41`, `settings-page-header.tsx:113`) | links | `Link` | ~10 | low | mine | `Link` / `Button` (props differ: `tone`) |
| `components/platform/notice.tsx:96-134` | `Notice` draws its own tinted strip (78 users); ui.md names it the standard | `Alert` inside `Notice`, same props (owner decides) | 78 | med, wide | mine | `Alert` (props differ: no tip kind, no dismiss) |
| `components/platform/error-state.tsx:63-106` | centred icon / title / action by hand | compose Pro `empty-state` as `EmptyState` does | 8 + 222 via `ErrorNote` | med, wide | mine | `EmptyState` (props differ: no illustration slot) |
| `d/footbar/athlete-footbar-tab.tsx:89`, `footbar-settings-page.tsx:264`, `epts.tsx:52-66`, `:226` | hand warning lines | `Notice` | 4 | low | mine | `Alert` (props differ: no tip kind, no dismiss) |
| `d/settings/kit.tsx:233-300` `ContextualSaveBar` | fixed bar via portal | keep (ui.md names it); Pro `action-bar` is an option | 103 | med | mine | — |

Keep: `d/footbar/charts.tsx:328` `PhasesTimeline` (positional strip); `d/facilities/facilities-view.tsx:324-440`
`DayBoard` and `d/schedule/resource-view.tsx:233-245` (Pro `agenda` has no resource lanes; the two
should become one); `d/structure-tree.tsx:60-190` (org tree); drag handles that carry dnd-kit
listeners; `studio/timeline.tsx:125-150` (editable frames); stretched-row `<button>`s inside
`DataGrid` cards and KPI tiles; `ConfirmPressButton` (press-twice is the rule; Pro hold-confirm is a
different gesture); `InlineConfirm` (in-drawer panel, ui.md); `PageTitle`.

Found in passing (not library issues): `d/event-row.tsx:53` hard-codes the English word "going";
`facility-drawer.tsx:469` and `:648-660` reuse other screens' label keys.

## 2. Operator (`apps/operator/src`)

All rows are `mine`. Paths relative to `apps/operator/src`.

| File:line | What it is | Replacement | Sites | Risk | Stackra equivalent |
| --- | --- | --- | --- | --- | --- |
| `screens/prices.tsx:47` | raw `<table>` of plan × currency prices, one per price book | HeroUI `Table` (no `SummaryTable` in operator) or Pro `DataGrid` | 1 (× books) | med: money, read-only | `DataGrid` (props differ) |
| `screens/flags.tsx:108` | raw `<table>` of plan limits and monthly price | HeroUI `Table` / `DataGrid` | 1 | low–med | `DataGrid` (props differ) |
| `screens/dashboard.tsx:182` `Tile`, `:245`, `:294` `InviteTile` | `KPI` with a hand `<span>` value in a hand CSS grid | Pro `KPIGroup` + `KPI.Value` | 8 tiles | med: MRR | `KpiGroup` (renamed) + `Kpi` (props differ) |
| `screens/health.tsx:42`, `payments.tsx:110`, `subscriptions.tsx:114`, `leads.tsx:71` | same tile pattern | `KPIGroup` + `KPI.Value` | 4 grids | low–med: money | `KpiGroup` (renamed) + `Kpi` (props differ) |
| `screens/dashboard.tsx:659-666` | "athletes / cap" text and a "near limit" chip | `KPI.Progress` or `Meter` | 1 | low | `Kpi` (props differ: no money kind, no loading) |
| `ui.tsx:188` `Choice` as view filters (`tenants.tsx:173`, `:182`; `invites.tsx:357`; `tickets.tsx:123`) | `Button`s with `aria-pressed`, 2–5 options | `ToggleButtonGroup` | 4 | low | `ToggleButtonGroup` (same, re-export) |
| `ui.tsx:188` `Choice` as values (`tenant-detail.tsx:528` change plan, `tickets.tsx:136` category, `tenants.tsx:191` plan filter, `invites.tsx:140` expiry, `:149` language, `announcements.tsx:91` kind, `flags.tsx:201` override) | a value chosen from a list, not searchable | `Picker` (ui.md §5) | 7 | **high** for the plan change (money) | `Autocomplete` (props differ) |
| `ui.tsx:237` `MultiChoice` → `screens/operators.tsx:183` | operator capabilities as pressed buttons | `ToggleButtonGroup` (multiple) / Pro `checkbox-button-group` | 1 | **high**: grants operator powers | `ToggleButtonGroup` (same, re-export) |
| `screens/verification.tsx:112` | all / escalated toggle | `ToggleButtonGroup` | 1 | med | `ToggleButtonGroup` (same, re-export) |
| `screens/verification.tsx:458` `StatusChip` | every case status grey, no icon | `Chip` with tone + icon map (as `LifecycleChip`) | 1 (every row) | med | none (domain chips stay in the app, on `Chip`) |
| `academy-state.tsx:49` `BillingLabel`; `tickets.tsx:240`; `subscriptions.tsx:93`, `:98`; `payments.tsx:71`; `tenant-detail.tsx:265`, `:307` | coloured `Chip` without icon | `Chip` + icon | 7 | med: billing | `Chip` (props differ: `tone` + `startIcon`) |
| `ui.tsx:111` `Loading` | centred `Spinner` for a page | `Skeleton` (as `BlockSkeleton`) | 21 / 16 files | low, wide | `PageSkeleton` / `Skeleton` (props differ) |
| `ui.tsx:133` `Empty`, `:120` `LoadError`, `dashboard.tsx:156`, `:171` | hand icon + text + retry | Pro `EmptyState` (error: with an action, or `Alert`) | ~47 | low, wide | `EmptyState` (props differ: no illustration slot) |
| `verification.tsx:470` `Notice` (2), `tenant-detail.tsx:134` | bordered `role="status"` box | `Alert` | 3 | low | `Alert` (props differ: no tip kind, no dismiss) |
| `tenant-detail.tsx:391`, `dashboard.tsx:748`, `verification.tsx:274`, `:294`, `health.tsx:136` | `<ol>` / `<ul>` trails | Pro `Timeline` | 5 | low–med | `Timeline` (props differ) |
| `tickets.tsx:252` | thread as bordered bubbles | Pro `ChatMessage`, or keep | 1 | med | — |
| `sign-in.tsx:382` | hand "or" divider | `Separator` | 1 | low | `Separator` (props differ) |
| `components/two-step-setup.tsx:162-306` | five steps, no indicator | Pro `Stepper` (optional) | 1 | low–med | `Stepper` (props differ) |
| `ui.tsx:143` `Section` | bordered section | `Card` (optional) | 37 | low | `Card` (props differ) |

## 3. Mobile (`apps/mobile`)

No community screens exist in this tree, so every row is `mine`. 120+ places pick a value from a list
(`ChoiceChip` 25, `FilterChip` 30, `Segment` 11 files, ~13 hand-drawn radio cards, ~7 `ListGroup`
radio rows, ~10 typed date or time fields). Unused so far: heroui-native `Select`, `Menu`, `Tabs`,
`Accordion`, `Alert`, `InputOTP`; Native Pro `combo-box`, `autocomplete`, `time-picker`,
`date-time-picker`, `phone-number-field`, `number-field`, `stacked-meter`, `widget`, `badge`, `carousel`.

### 3a. Pickers (M4)

| File:line | What it is | Replacement | Sites | Risk | Stackra equivalent |
| --- | --- | --- | --- | --- | --- |
| `app/safety/verify/[eventId].tsx:365` `AthletePicker` (`:188`, `:303`) | whole waiting roster as `FilterChip`s | shared `SearchableSelect` on Native Pro `ComboBox` | 2 | **high**: which child is released | `ComboBox` (props differ) |
| `app/safety/concern.tsx:132`, `app/safety/report-incident.tsx:182` | session roster as chips | `SearchableSelect` | 2 | **high**: safeguarding | `ComboBox` (props differ) |
| `app/private-sessions/new.tsx:97`, `:113`; `app/cases/new.tsx:112`, `:130`; `app/staff/clearance/[athleteId].tsx:147`; `app/goals/team.tsx:54`; `app/medical/team.tsx:31` | entities as chips | `SearchableSelect` | 7 | med–high | `ComboBox` (props differ) |
| `app/messages/new.tsx:120-150` (+ `:103`, `:86`) | hand-made autocomplete | Native Pro `Autocomplete` + `TagGroup`; mode → `Segment` | 3 | **high**: staff ↔ minor messaging | `SegmentedControl` (renamed, props differ) |
| ~20 fixed-enum chip rows (`refund/[orderId].tsx:154`, `:169`; `return/[orderId].tsx:216`, `:246`; `pay-split.tsx:219-233`; `cases/new.tsx:96`; `help/contact.tsx:88`; `help/grant.tsx:163`, `:177`; `safety/concern.tsx:150`; `safety/report-incident.tsx:200`; `safety/medical-edit.tsx:148`; `staff/clearance/[athleteId].tsx:139`, `:166`; `player-card/award-special.tsx:170`; `documents/new.tsx:182`) | 2–5 options on Pro `ToggleButton` | keep at 2–5; above that `SearchableSelect` | ~20 | high for refund / pay-split | — |
| `components/coach/assess-sheet.tsx:315` | academy-defined options as chips | `SearchableSelect` | 1 | low | `ComboBox` (props differ) |
| `app/settings.tsx:188`, `components/settings/user-settings.tsx:145`, `components/appearance/app-icon-picker.tsx:61`, `components/onboarding/journey-frame.tsx:212` (2), `app/switch-profile.tsx:115` | `ListGroup` rows with `role="radio"` | keep for now | ~7 | low | — |

### 3b. Controls drawn by hand

| File:line | What it is | Replacement | Sites | Risk | Stackra equivalent |
| --- | --- | --- | --- | --- | --- |
| `app/calendar-subscribe.tsx:111`; `app/return/[orderId].tsx:127`; `app/safety/concern.tsx:169`; `app/safety/verify/[eventId].tsx:336` `FilterRow`; `components/goals/goal-form.tsx:531` (3); `components/coach-notes/coach-notes.tsx:104` (3); `components/appearance/appearance-editor.tsx:104`; `app/avatar.tsx:234` | `Pressable` + drawn radio | `RadioGroup` + `Radio` / Native Pro `RadioButtonGroup` | ~13 | **high** for severity, pickup | `RadioButtonGroup` (props differ) |
| `app/academorix-id/[linkId].tsx:161`; `app/safety/session/[eventId].tsx:421` | drawn checkboxes | `Checkbox` | 2 | **high**: consent; release | `Checkbox` (props differ: label makes one control) |
| `app/documents/sign/[id].tsx:173` | `Checkbox` inside a toggling `Pressable`: one tap can toggle twice | `Checkbox` + `ControlField` / `Label` | 1 | **high**: e-signature | `Checkbox` (props differ: label makes one control) |
| `components/shared/native-date-field.tsx:2`, `:61`, `:158`, `:132` | community datetimepicker in a hand RN `Modal` | Native Pro `DateTimePicker` (+ `BottomSheet`) | 1 | med | `DateTimePicker` |
| `app/documents/new.tsx:219`, `:230` | dates typed "YYYY-MM-DD" | Native Pro `DatePicker` | 2 | med | `DatePicker` (props differ) |
| `app/safety/report-incident.tsx:214`; `app/notifications/preferences.tsx:402` `ClockField` (3); `components/onboarding/coach-availability.tsx:91`, `:103` | times typed "HH:MM" | Native Pro `TimePicker` | 6 | med | `TimePicker` (props differ) |
| `app/competition/[fixtureId].tsx:196` `Stepper` (4); `app/return/[orderId].tsx:193-208` | hand −/+ | Native Pro `NumberStepper` | 5 | low–med | `Stepper` (props differ) |
| `app/competition/[fixtureId].tsx:379`; `components/coach/assess-sheet.tsx:294`; `components/event/session-booking-panel.tsx:223` | raw RN `TextInput` | `NumberField`; `TextField` | 3 | med | `NumberField` / `MoneyField` (props differ) |
| `app/pay-split.tsx:243`, `app/refund/[orderId].tsx:135` | money in a decimal-pad `Input` | Native Pro `NumberField` | 2 | **high**: money | `NumberField` / `MoneyField` (props differ) |
| `components/goals/goal-form.tsx:370`, `goal-sheets.tsx:157` | numeric targets | `NumberField` | 2 | low | `NumberField` / `MoneyField` (props differ) |
| `app/phone-sign-in.tsx:96`, `components/onboarding/attach-phone.tsx:102`, `app/safety/medical-edit.tsx:255` | phone in a phone-pad `Input` | Native Pro `PhoneNumberField` | 3 | **high**: sign-in; emergency contacts | `NumberField` / `MoneyField` (props differ) |
| `app/phone-sign-in.tsx:96` (code), `attach-phone.tsx:89`, `app/security/two-factor.tsx:226`, `components/auth/two-factor-step.tsx:79`, `app/safety/verify/[eventId].tsx:138` | one-time codes in a plain `Input` | `InputOTP` | 5 | **high**: sign-in; pickup | `OtpInput` (renamed) |
| `app/avatar.tsx:180`, `app/front-desk/index.tsx:108`, `app/front-desk/gate.tsx:131` | `Pressable` + `role="tab"` | Native Pro `Segment` / `Tabs` | 3 | med | `SegmentedControl` (renamed, props differ) |
| `app/welcome.tsx:139`, `components/auth/brand-panel.tsx:99` | pager + drawn dots | Native Pro `Carousel` | 2 | low–med | `Carousel` (props differ) |
| `components/shared/announcement-card.tsx:28`, `components/event/coach-panel.tsx:304` | hand expand / collapse | `Accordion` | 2 | low | `Disclosure` / `Accordion` (props differ) |
| `app/messages/[id].tsx:117`, `:255` | `ActionSheetIOS` / `Alert.alert` as a menu | `Menu` / `BottomSheet` | 2 | low | `Menu` / `ActionMenu` / `Sheet` |

### 3c. Loaders, progress, stats, notices, chips

| File:line | What it is | Replacement | Sites | Risk | Stackra equivalent |
| --- | --- | --- | --- | --- | --- |
| `components/shared/ocr-read.tsx:101` | RN `ActivityIndicator` | `Spinner` | 1 | low | `Spinner` (props differ) |
| `app/find-academy.tsx:106`, `components/player-card/enrollment-card.tsx:74`, `app/athlete/(home)/index.tsx:108`, `components/goals/team-goals-link.tsx:22` | spinner / grey box / "Loading…" placeholders (T2) | `Skeleton` / `SkeletonGroup` | 4 | low | `PageSkeleton` / `Skeleton` (props differ) |
| `app/safety/roll-call/[id].tsx:87-95` | two-part `width:%` bar | Native Pro `StackedMeter` | 1 | **high**: roll-call | `StackedMeter` (props differ) |
| `components/viz/rsvp-bar.tsx:44` | three-part bar | `StackedMeter` | 3 | low–med | `StackedMeter` (props differ) |
| `components/onboarding/onboarding-cards.tsx:65`; `journey-frame.tsx:93` | `width:%` bar; step dots | Native Pro `ProgressBar` / `Stepper` | 2 | low | `ProgressBar` (props differ) |
| `components/viz/speed-meter.tsx` (5) | SVG slanted bar | `ProgressBar`, or keep as brand mark (owner) | 5 | low | — |
| `components/safety/rtp-progress.tsx:73` | drawn vertical stages | Native Pro `Stepper` / `Timeline` | 2 | **high**: return-to-play | `Timeline` (props differ) |
| `components/goals/goal-detail.tsx:193` | hand timeline | Native Pro `Timeline` | 1 | low | `Timeline` (props differ) |
| `app/front-desk/index.tsx:141`, `app/coach/(today)/index.tsx:199`, `app/invite-friend.tsx:95`, `app/development/[athleteId].tsx:150`, `app/footbar/sessions/[athleteId].tsx:117`, `app/footbar/session/[id].tsx:108`; `components/viz/kpi-card.tsx` | local `Stat` tiles (E23 on mobile) | Native Pro `Widget` + `NumberValue` + `TrendChip` | ~17 / 7 files | low–med | `Kpi` (props differ: no money kind, no loading) |
| `components/notifications/bell.tsx:22` | drawn unread badge | Native Pro `Badge` | 1 (every header) | low, wide | `Badge` (props differ); coach marks: `CoachMark` |
| `components/presence/presence-avatars.tsx:94`; `app/safety/session/[eventId].tsx:452`; `app/avatar.tsx:258` | initials circle; corner marks | `Avatar` + `Badge` | 5 | low | `Badge` (props differ); coach marks: `CoachMark` |
| `app/players/[id].tsx:252`, `app/safety/verify/[eventId].tsx:298`, `components/event/event-detail.tsx:145`, `app/documents/index.tsx:142`, `components/coach/assess-sheet.tsx:223`, `components/onboarding/onboarding-cards.tsx:29`, `permission-primer.tsx:184`, `notifications/push-primer.tsx:233`, `components/ui/offline-banner.tsx:29`, `settings/sandbox-banner.tsx:31`, `security/factor-grace-banner.tsx:50`, `config-gate.tsx:222` | hand `bg-*-soft` boxes | `Alert` | 12 | med | `Alert` (props differ: no tip kind, no dismiss) |
| `coach/(roster)/roster.tsx:81`, `players/[id].tsx:235`, `:306`, `studio/player-status.tsx:34`, `family/child-card.tsx:78`, `competition/index.tsx:151`, `safety/emergency-alert-card.tsx:88`, `event/session-booking-panel.tsx:183`, `family/rsvp-actions.tsx:104`, `attendance/[eventId].tsx:407`, `athlete/recent-list.tsx:51`, `safety/pickup/[athleteId].tsx:339` | neutral `Pill` (no icon) for a status (S7 on mobile) | an icon on the neutral tone, or the right tone | ~12 | med | `Chip` (props differ: `tone` + `startIcon`) |

Keep: `components/story/progress-bars.tsx` (frame-driven timer); `components/viz/sparkline.tsx` (a chart
per row costs too much); `components/schedule/day-strip.tsx`; slot chips in `app/facilities/index.tsx:206`
and `app/private-sessions/new.tsx:141` (only offered slots); `components/ui/password-field.tsx`; RN page
sheets and `Alert.alert` confirms (AGENTS rule 7); player-card art and Coach Studio drawings.

## 4. Illustrations (bold set)

The set is `packages/academorix/brand/illustrations.ts` (`ILLUSTRATION_ART`, 32 names, 64 light and dark
SVGs, no leftovers). Console, operator, `apps/sites` and every email template (34 templates plus
`services/lib/email-frame.ts`) already use only set illustrations or none. No Lottie, Rive, stock or
old spot files exist.

| File:line | What it shows | Where | Set replacement | Sites | Area | Stackra equivalent |
| --- | --- | --- | --- | --- | --- | --- |
| `apps/web/components/marketing/nav/menu-content.tsx:495` | thin outline shield with a tick | site header "Company" menu, "Trust & safety" | `security` | 1 (every marketing page) | mine | none (no illustration set in Stackra) |
| `apps/mobile/app/story/[id].tsx:288` + `apps/mobile/walkthroughs/illustrations.ts:31-51` | lucide icon at 96 px on a tinted tile, a stated stand-in | walkthrough stories (14, ~45 slides) | CalendarDays `empty-week`, CalendarCheck `primer-calendar`, ClipboardCheck `attendance`, ShieldCheck `welcome-safety`, Users `team-pennant`, UserRound `primer-profile`, Bell `notifications`, ListChecks `preferences`, Home `welcome-family`, Receipt `fees`, CreditCard `payment`, TrendingUp `welcome-progress`, Trophy / Flag `pennant-win`, LayoutDashboard `structure` | 3 entry points | mine | `Card` (props differ) |
| `apps/web/components/marketing/sports/heroes.tsx:48`, `:126`, `:226`, `:322`, `:378` | sport heroes: pitch formation, pool rings, court key, apparatus line-art, track lanes, in the sport tint | `/[locale]/sports/[slug]` | **none fits**; closest `sports` | 5 | mine, waits for art | none (no illustration set in Stackra) |

Missing from the set (add to the brand package first): Target (goal), FileSignature (signed document),
Eye (access log), Newspaper (news feed), MapPin (venue); pitch, court, apparatus, track, pool.

Borderline (icon heroes, not illustrations; swap if wanted): mobile `notifications/push-primer.tsx:251`
(`notifications`), `app/security/add-passkey.tsx:57` (`primer-biometric`), `app/security/required.tsx:55`
(`security`); `verify-email`, `whats-new`, `invite-friend`, `share-academy`, `sign-in:494`,
`magic-link:68`, `suspended:25`, `safety/medical`; success icons in `safety/concern.tsx:274`,
`safety/report-incident.tsx:332`, `help/grant.tsx:116`.

**Round 2, 2026-11-12 (branch `feat/illustrations-round-2`).** The set now has 63 names: `sport-*` (11),
`surface-*` (5), `venue`, `goal`, `signed-document`, `access-log`, `news-feed`, `perf-*` (7) and `ai-*` (3).
The three rows above are closed: the header menu already used `security`; the walkthrough stories show
set drawings only (the icon kind and `walkthroughs/illustrations.ts` are deleted); the sport heroes show
`sport(key).illustration` and their hand drawings are deleted. The borderline icon heroes are switched:
push primer `notifications`, add passkey and medical card locked `primer-biometric`, security required,
concern sent and support grant created `security`, verify email and magic link sent `empty-inbox`,
what's new `news-feed`, invite a friend `team-pennant`, share academy `academy`, magic link failed and
suspended `error`, incident report sent `attendance`. Nearest fits, not exact subjects: `empty-inbox`
for mail, `team-pennant` for an invitation, `error` for a suspended academy. A new hand drawing now
fails `ci/scripts/check-illustrations.mjs`.

## 5. Left for Step 2 (other workers' areas)

| Area | Rows |
| --- | --- |
| backlog-1 (left: branch not merged yet) | `platform/import-drawer.tsx:461-472` KPI tiles; `d/drawer/progress-tabs.tsx:59-73` phone progress; `d/notifications/bell.tsx:215`, `:238` loader and rows; `workspace-switcher.tsx:114`, `workspace-picker:77` rows; `command-center.tsx:424-450` kind pills |
| backlog-2 (merged, Step 2 done 2026-11-12; see §7) | done: `onboarding/personal-journey.tsx` quiet hours → `ClockField` (`8ba727049`), channel matrix lock → `LockedReason` (`1e01d379b`); `onboarding/resume-card.tsx` progress → `FillMeter` (`6bf23bd75`); payments pages S7: nothing left (every status chip already has tone + icon through `ViewChip` / `OnOffChip` / `HeroChip` / `StatusChip`). Then, with four new wrappers (each named in ui.md in its own commit): `onboarding/academy-journey.tsx` sport cards → `MultiChoiceCards` (`93d6260f0`), brand swatches → `SwatchPicker` (`35be14252`); `onboarding/sport-teams-row.tsx` disclosure header → `DisclosureSection` (`456296ebd`), age chips → `MultiChoiceCards` chip size (`48b57675d`); `onboarding/wizard-frame.tsx` `WizardProgress` → `StepProgress` (`dc2b8bd74`; the "to finish" state kept through the wrapper's per-step `status`: ring glyph + the words under the name). Settings → Integrations status chip → `StatusChip` with tone + icon (`86b46f1aa`) |
| desktop, community | none found |
| Waits for art | sport heroes; five story subjects |
| Owner decisions | decided 2026-11-12, see §7 "Design calls" |

## 6. Stackra (`@stackra/ui` 0.32.0), for a later move

The owner may move Academorix onto `@stackra/ui` after launch; it is **not** adopted and not
installed. Read-only comparison against its source
(`stackra/core/packages/design-system/ui`, `src/react`, `src/native`, `src/contracts`). The
"Stackra equivalent" column above names the export per row. Summary: nearly every replacement has a
counterpart, but Stackra takes data as props (`items`, `options`, `sections`, `tone`, a required
`label`) instead of HeroUI compound children, never imports HeroUI Pro (every Pro piece is a rebuild
on free HeroUI), and reads its default words from `@stackra/i18n`. So most rows are "props differ";
only `ToggleButton`, `ToggleButtonGroup`, `Toolbar`, `Kbd` (web) and `ListGroup` (native) are
re-exports and match exactly. This is why Part C routes every replacement through one local wrapper
(`ClockField`, `DayField`, `CheckingLine`, `SkeletonBlock`, the dashboard skeletons): a later swap is
one file per component.

### Academorix primitives against Stackra

| Academorix | Stackra | Match |
| --- | --- | --- |
| `MetricKpi` / `KpiStrip` / `ResourceKpis` | `Kpi` / `KpiGroup` / none | props differ (no null / loading value, no money `kind`, no `href`, `progress` → `target`) |
| `RowsSkeleton` / `FormSkeleton` / `DetailSkeleton` | `PageSkeleton` (`layout`, required `loadingLabel`, no `rows`) | props differ |
| `ViewSegment` | `SegmentedControl` | renamed (no URL sync) |
| `ActivityTimeline` | `Timeline` | props differ (`items` with required `at`) |
| `EmptyState` / `ErrorState` / `ErrorNote` | `EmptyState` / `ErrorState` / none | props differ (no illustration slot; 4 error kinds vs 8) |
| `SummaryTable` / `ResourceTable` | `Table` / `DataTable` (+ `FilterBar`, `BulkActionBar`, `ExportDialog`) | props differ (no totals row; collection controller, not `Resource`) |
| `ConfirmDialog` | `AlertDialog`, `useConfirmation` | props differ (`cancelLabel` required) |
| `ConfirmPressButton`, `InlineConfirm`, `LockedReason` | none | — |
| `InlineHelp` | `ContextualHelp` | renamed, props differ (no structured slots) |
| `Notice` | `Alert` (+ `SystemBanner`) | props differ (no tip kind, no dismiss, no role override) |
| `EnumCombobox` / `EntityCombobox` / `ScopeCombobox` / `TeamCombobox` / operator `Picker` | `ComboBox` / `EntityPicker` / `TreeSelect` / none / `Autocomplete` | props differ |
| `StatusChip`, `ToneChip` / `LifecycleChip`, `AttentionChip`, `EligibilityChip` | `Chip` / none | props differ / domain maps stay in the app |
| `ContextMenu` / `ContextualSaveBar` / `ChoiceCards` / `DrawerFacts` | `ContextMenu` / `SaveBar` / `RadioButtonGroup` / `PropertyList` | props differ / renamed / no preview slot / renamed |
| `OverlaySheet`, `ResourceDrawer` | `Sheet`, `Drawer` | props differ (no layer / escape gate) |
| `ClockField` / `DayField` (new in Part C) | `TimeField` / `DatePicker` | props differ (flat props: `label`, `value`, `onChange`) |
| mobile `Pill` / `Avatar` / `Empty` / `ListScreen` / `ChoiceChip`, `FilterChip` | `Chip` / `Avatar` / `EmptyState` / `List` / `ToggleButton` | props differ |
| mobile planned `SearchableSelect` | native `ComboBox` (Select + SearchField in a sheet) | props differ |

Stackra closes four gaps this map marked "keep": a web `StackedMeter`, `HeatmapChart` (retention
grid), `SchedulingBoard` with resource lanes (facilities day board, staff lanes; fit not checked), and
`CoachMark`.

### What Academorix needs that Stackra lacks

- HeroUI Pro look and behaviour (Stackra rebuilds on free HeroUI; `@stackra-pro/ui` not found).
- `ConfirmPressButton`, `InlineConfirm`, `LockedReason`; domain chips; `KpiStripSkeleton`,
  `ResourceKpis`; `TeamCombobox`, `ScopeCombobox` logic; `ErrorNote`; totals rows; the
  `Resource` / CSV table model.
- KPI states (loading, no data), money / percent kinds, drill-down `href`, tones, wall-screen size.
- Eight error kinds (Stackra has four); `Notice` tip kind, dismiss, role.
- The searchable-picker rule as a lint (`check-pickers.mjs`); `textValue` / `depth` on options.
- Native `Autocomplete` with chips (staff ↔ minor messaging recipients).
- A month picker (still none).
- The brand illustration set, pictograms, character avatars, card frames, sport patterns; an
  illustration slot on `EmptyState`; any native illustration.
- Sport-specific UI (team pickers, player cards, Coach Studio boards).
- Passkey / WebAuthn UI, magic-link and two-step setup flows.
- App-wide density tokens (Stackra has density on collections only).
- Russian (Stackra ships ar, de, en, es, fr, it, nl); Academorix's `useT` and tenant label
  overrides (hosting Stackra means mounting its `I18nProvider` too, or passing every label).
- Academorix's RTL CI checks; academy theming from `@academorix/brand` (would become Stackra theme
  documents); `@gravity-ui/icons` (Stackra resolves Lucide names; others only as element slots).
- The overlay layer controller and `useUrlView`.

### Version gaps

| Package | Academorix | Stackra peer | Gap |
| --- | --- | --- | --- |
| `@heroui/react` (+ `@heroui/styles`) | 3.2.6 | ^3.2.7 | bump to 3.2.7 |
| `@heroui-pro/react` / `heroui-native-pro` | beta.10 / beta.11 | not used | Stackra drops Pro |
| `heroui-native` | 1.0.10 | ^1.0.10 | none |
| `uniwind` | `uniwind-pro@1.7.0` | ^1.12.1 (free); Stackra apps `uniwind-pro@1.9.0` | gap |
| `expo` | ~57.0.25 | Expo 57 (catalog 57.0.30) | patch |
| `@expo/ui` | 57.0.20 (transitive) | ^57.0.25, optional | bump if native `DatePicker` is used |
| `react-native` | 0.86.3 | >=0.86.0 | none |
| `react` / `react-dom` | 19.3.0 web, 19.2.3 mobile | >=19.2.0 | none |
| `recharts` | ^3.10.1 | ^3.10.1 | none |
| `react-aria` / `react-aria-components` | ^3.52.1 / ^1.21.1 | ^3.53.1 / ^1.22.1 | raise the console floor (duplicate-copy risk) |
| `motion` | ^13.4.4 | ^12.43.0 | **major mismatch** |
| `lucide-react` / `lucide-react-native` | not installed / ^1.48.0 | ^1.54.0 (optional) / ^1.54.0 | add / bump |
| `@internationalized/number` | ^3.6.8 (mobile) | ^3.6.9 | minor |
| reanimated, safe-area, svg, skia, victory-native, haptics, react-hook-form | same | same | none |
| Node engine | >=22.12 | >=24.0.0 | gap |
| TypeScript | 5.9.3 console / operator, ~6.0.3 mobile | 6.0.3 / 7.0.2 | only matters if consumed from source |

## 7. Progress (backlog-3, 2026-11-11)

Step 1 (areas outside other workers', most call sites first; every replacement through one local
wrapper):

| Area | Commit | Wrapper | Done | Left in this area |
| --- | --- | --- | --- | --- |
| Console loaders (T2) | `7b3523e28`, `b0cd56e44` | `FormSkeleton`, `RowsSkeleton`, `DetailSkeleton`, new `SkeletonBlock`, new `CheckingLine`; `EnumCombobox` `isLoading` | `FlowLoading`, route title bar, drill tile, 5 "Checking…" lines, security-page spinners, forms page, shared record, studio squad lists; boot hand bar dropped (Spinner alone), private session / coach availability / trialist drawers (real title + skeleton), studio session picker loading state, athletes-view `LoadingRows` | none (bell loader is backlog-1, §5) |
| Console date and time (S12) | `86920dfc4` | new `ClockField` (TimeField), new `DayField` (DatePicker) | notification quiet hours + digest, marketing quiet hours, facility hours + peak, private-session windows, campaign weekly time + until, membership freeze | registry `time` control (needs a forms-package kind), campaign one-off `datetime-local` |
| Operator primitives | `f0ed1176b` | `Loading`, `Choice`, `MultiChoice` (rebuilt inside) | 21 + 12 call sites | value fields still on `Choice` → `Picker`; status chips; raw tables; KPI tiles |
| Console meters | `309d28086` | new `FillMeter` (Meter) | roll-call, structure capacity, team roster, season windows, branch capacity | two decorative bars; studio zone bars |
| Mobile picker (M4) | `e617c87ad` | new `SearchableSelect` (Native Pro ComboBox) | pickup verification, concern, incident roster pickers | other entity chip rows (§3a), messages autocomplete |
| Illustrations | `73f1dcffb`, `614c2d74a` | `SpotIllustration`, `Illustration` | web Trust & safety shield; mobile story slides | sport heroes and 5 story subjects wait for art |
| Status chips (S7) | `9489add79`, `ffd109394` (consent, high risk), `84f91695d` (money), `89adca528` | `StatusChip`, `ToneChip`, `LifecycleChip`, new `LeadStageChip`, new studio `SaveStateChip` | invoice Due, background check not started, two-step Off, staff expiry icons; award sharing + family consent / owes chips; payroll warnings, missing bank / WPS, ledger balance; private sessions, channels + WhatsApp templates, grants, competition outcomes, lead stage, waitlist, redacted visitor, archived document, regions, ZATCA onboarding, trials, pathways, studio save state | none in §1f (notification "queued" and organization "setup" already carry an icon; neutral grey kept); payments pages are backlog-2 (§5) |
| KPI tiles (E23) | `ad009922d`, `f25612f20` | `KpiStrip`, `MetricKpi`, `KpiStripSkeleton`, `DrawerFacts` | credit forecast, EPTS cost, performance latest / best / median, Footbar weekly usage (the hand meter goes, alert threshold in text), audience count, sport enrolled / teams, swim set distance, session plan totals, `KpiSkeleton` tiles, new-branch region facts | none (import drawer tiles are backlog-1, §5) |
| Mobile view switch | `e12b1be32` | new `ViewSegment` (Native Pro `Segment`) | new message People / Whole team | screens that render `Segment` directly move as touched (ui.md §5) |
| Step 2, backlog-2 rows (after the merge `d846fde1c`) | `8ba727049`, `1e01d379b`, `6bf23bd75` | `ClockField`, `LockedReason`, `FillMeter` | personal journey quiet hours (S12) and locked notification rows (S13); resume card journey progress; payments pages S7 checked, nothing left | none (the rows left here are done in the next row) |
| Step 2, last backlog-2 rows + integrations chip | `86b46f1aa`, `93d6260f0`, `35be14252`, `456296ebd`, `48b57675d`, `dc2b8bd74` | new `MultiChoiceCards` (Pro `CheckboxButtonGroup`), new `SwatchPicker` (`ColorSwatchPicker`), new `DisclosureSection` (`Disclosure`), new `StepProgress` (Pro `Stepper`); `StatusChip` | academy-journey sport cards + brand swatches, sport-teams-row disclosure header + age chips, wizard-frame step progress (four step states through the wrapper), Settings → Integrations status chips (tone + icon) | none |

Step 2 (after the other branches merge into `integrate/launch`): §5 rows, then the "left" column
above, then the rest of §1–§3 by call sites.

Design calls (owner: "proceed with recommendations", 2026-11-12), decided:

| Call | Decision |
| --- | --- |
| `Notice` on `Alert` | keep `Notice`; it already wraps HeroUI `Alert`, so its 78 users stay as they are |
| `ContextualSaveBar` vs Pro `action-bar` | keep `ContextualSaveBar` (it owns the leave-page prompt and press-again discard) |
| Footbar speed meter | keep as a brand mark, not a library meter |
| D7 location | stays out of this refactor |
