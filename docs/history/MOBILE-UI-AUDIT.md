# Academorix mobile: UI component inventory and HeroUI Native (Pro) mapping

Scope: `apps/mobile` (Expo SDK 57, expo-router 57, Uniwind, HeroUI Native, HeroUI Native Pro).
Read-only audit, 2026-09-30. Nothing but this file was written.

## 0. How this was produced, and what was not verified

- Catalog: `list_components` on the heroui-native-pro MCP (51 Pro + 39 OSS = 90 components). Full docs were pulled for
  timeline, empty-state, agenda, split-view, morph-button, progress-button, slide-button, table, the charts (area, bar,
  line, radial, pie, composed), progress-circle/bar, and the date/number/rating/segment/stepper/radio family. Because the
  doc payloads were huge, I read the anatomy, tagline and props sections, not every example. Docs for the remaining
  Pro components (carousel, fab, flip-card, widget, badge, autocomplete, combo-box, radar-chart, wheel pickers,
  toggle-button, ...) were read for their one-line description only.
- Inventory: a script counted imports of `heroui-native`, `heroui-native-pro` and `react-native` per file across
  `app/` and `components/`, plus grep counts of custom-component JSX. Roughly 35 files were read in full or in the
  relevant excerpt (all of `components/viz`, `ui`, `goals/goal-ring`, `wearables/splits-chart`, the three timelines,
  day-strip, family agenda, attendance-toggle, filter/choice chips, tab-stack, competition table, roster, assess-sheet,
  native-date-field, and the pay/attendance CTAs). Files I only grepped (not read) are marked "unverified".
- Nothing was run, built or rendered. Fit ratings are from API docs plus source reading, not from a spike.

## 1. Versions installed

| Package                                | Version                 | Note                                                                          |
| -------------------------------------- | ----------------------- | ----------------------------------------------------------------------------- |
| expo / expo-router                     | ~57.0.25 / ~57.0.23     | NativeTabs (`expo-router/unstable-native-tabs`) is used for all 3 tab sets    |
| react-native / react                   | 0.86.3 / 19.2.3         |                                                                               |
| heroui-native (OSS)                    | 1.0.10                  |                                                                               |
| heroui-native-pro                      | 1.0.0-beta.10           | Pro is still a beta. Pin it and re-run the audit's spikes on every bump       |
| uniwind                                | `npm:uniwind-pro@1.7.0` |                                                                               |
| @shopify/react-native-skia             | 2.6.2                   | Used by studio field + elite sheen; also Pro charts' renderer                 |
| react-native-reanimated / worklets     | 4.5.1 / 0.10.1          |                                                                               |
| react-native-gesture-handler           | ~2.32.0                 |                                                                               |
| react-native-svg                       | 15.15.4                 | Used by all hand-rolled viz + brand art + signature pad                       |
| @gorhom/bottom-sheet                   | ^5.2.14                 | 0 direct imports; it is the peer of heroui-native `BottomSheet`, keep it      |
| @react-native-community/datetimepicker | 9.1.0                   | 2 files (iOS/Android native pickers)                                          |
| **victory-native**                     | **not installed**       | **Peer of every Pro chart** (`^41.20.2`). Add before any chart work           |
| **@internationalized/date**            | **not installed**       | **Peer of Agenda, DatePicker, DateField, DateTimePicker, Calendar** (`^3.12`) |
| @internationalized/number              | not installed           | Peer of NumberField / NumberValue / NumberStepper formatting                  |
| react-native-reanimated-dnd            | not installed           | Optional Pro peer (drag/reorder features)                                     |

## 2. Totals

| Metric                                                                                        | Count                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Files scanned (`app/` + `components/`, .ts/.tsx)                                              | 262 (114 in `app/`, 148 in `components/`)                                                                                                                                                                        |
| Files importing HeroUI Native (OSS)                                                           | 114 files, 250 file-x-component imports, 16 distinct of 39 components                                                                                                                                            |
| Files importing HeroUI Native Pro                                                             | 11 files, 13 imports, 6 distinct of 51 (Segment x7, RadioButtonGroup x2, NumberStepper, Stepper, ProgressCircle, EmptyState)                                                                                     |
| Files using neither (screens/components on raw RN + custom primitives, plus pure .ts helpers) | 145                                                                                                                                                                                                              |
| Files using raw `Pressable` as UI                                                             | 44 files, 61 `<Pressable>`                                                                                                                                                                                       |
| Hand-rolled SVG visualisations                                                                | 5 (Sparkline, AttendanceRing, SpeedMeter, SplitsChart, plus the RsvpBar View-bar)                                                                                                                                |
| Hand-rolled timelines                                                                         | 3 (session, order, career)                                                                                                                                                                                       |
| Hand-rolled tables                                                                            | 1 real (standings) + 3 row-grids that behave like tables                                                                                                                                                         |
| RN `Modal` used as a sheet or dialog                                                          | 6 (plus 24 expo-router `formSheet` routes, plus 3 HeroUI `BottomSheet` files)                                                                                                                                    |
| `Alert.alert` call sites                                                                      | 18                                                                                                                                                                                                               |
| `FlatList` / `SectionList` / `FlashList`                                                      | 0 files. Every list is `ScrollView` + `.map()`                                                                                                                                                                   |
| Custom wrapper primitives, JSX uses                                                           | Pill 151 (81 files), Section 124 (61), Card 118 (61), Empty 49 (39), FilterChip 29 (16), Avatar 25 (22), ChoiceChip 19 (6), ButtonSpinner 40 (35)                                                                |
| Third-party UI libs                                                                           | Skia (2 files), react-native-svg (14), qrcode-svg, expo-camera (QR scan), @stripe/stripe-react-native, expo-linear-gradient, lucide-react-native, react-native-view-shot, @react-native-community/datetimepicker |

Most-used HeroUI OSS components: Button 71 files, PressableFeedback 37, TextField 23, FieldError 18, Label 18, Input 15,
TextArea 14, ListGroup 11 (128 JSX uses), Spinner 10, Switch 10, Skeleton 9, Description 7, BottomSheet 3.
Never used from OSS: Card, Chip, Avatar, Tabs, Accordion, Dialog, Popover, Menu, Select, Toast components (only the
`useToast` hook, 111 uses), TagGroup, Slider, Alert (only 2 hits, both `Alert.alert`-adjacent), Separator, Surface, SearchField, InputOTP.

### Replaceable count (the mapping tables in section 4 have 52 rows)

| Fit     | Rows | Meaning                                                    |
| ------- | ---- | ---------------------------------------------------------- |
| exact   | 15   | Drop-in; behaviour and props line up                       |
| partial | 22   | Replace with wrapper/adapter work or a behaviour trade-off |
| none    | 15   | Keep custom (brand, or Pro does not cover it)              |

Two of the 15 exact rows are already done (#10 GoalRing, #26 Empty), so 13 exact + 22 partial = 35 actionable rows; several partial rows are recommended "keep" or "pilot". Segment, RadioButtonGroup, NumberStepper and Stepper are already on Pro (no mapping row).

## 3. Inventory by persona and screen

Route groups: `app/coach/*` (tabs Today, Roster, Plans, Notes, Me), `app/family/*` (Home, Schedule, Progress,
Payments, Family), `app/athlete/*` (Home, Schedule, Progress, Goals, Me), and shared stack screens that all
personas push (events, teams, players, goals, invoices, pay, orders, messages, safety, documents, ...).
Front desk has one screen (`app/front-desk/index.tsx`, header title only; the body is `components/front-desk/front-desk-entry.tsx`).

Shell (all personas): native iOS header via `components/tab-stack.tsx` (`headerLargeTitle`, transparent header for the
liquid-glass edge), `NativeTabs` in `app/{coach,family,athlete}/_layout.tsx` with `sidebarAdaptable`, so headers and
tab bars are already native, not custom chrome. The one custom chrome is `AcademyHeader` (brand lockup) drawn instead of
a native header on the three Home tabs (`app/family/(home)/index.tsx:43`, `app/coach/(today)/index.tsx:241`,
`app/athlete/(home)/index.tsx:75`) and `ProfileButton` (Pressable + custom Avatar) in `tab-stack.tsx`. Leave these.

### Coach

| Screen                                      | HeroUI OSS                | Pro | Raw / hand-rolled                                                                          |
| ------------------------------------------- | ------------------------- | --- | ------------------------------------------------------------------------------------------ |
| `coach/(today)/index.tsx`                   | Button, PressableFeedback | -   | `SplitView` (custom master/detail), `RsvpBar`, Pill, Card, Section, custom "Take" CTA rows |
| `coach/(today)/schedule.tsx`                | -                         | -   | `DayStrip`, day-grouped ScrollView                                                         |
| `coach/(roster)/roster.tsx`                 | PressableFeedback         | -   | `TeamCard` (View/Text card), `SplitView`, `SpeedMeter`, Pill                               |
| `coach/(plans)/plans.tsx`                   | -                         | -   | `SplitView`, cards (unverified detail)                                                     |
| `attendance/[eventId].tsx` (register)       | Button, Spinner           | -   | `AttendanceToggle` (P/L/A/E), Avatar, ScrollView.map register rows                         |
| `players/[id].tsx`                          | -                         | -   | `CareerTimeline`, `AssessSheet` (RN Modal + RatingStepper + TextInput), player card        |
| `teams/[id].tsx` -> `coach/team-detail.tsx` | -                         | -   | `AttendanceRing`, `SpeedMeter` x2 (rows), `CapacityBar`, roster rows                       |
| `competition/table/[competitionId].tsx`     | -                         | -   | Hand-rolled standings table (header row + rows)                                            |
| `competition/[fixtureId].tsx`               | Button, Input?            | -   | Raw `TextInput` for gala times (:286), result entry cards                                  |
| `studio/{board,lineup,plan}/*`              | -                         | -   | Skia pitch (`field-skia.tsx`), SVG board, sets (unverified detail)                         |
| `footbar/session/[id].tsx`                  | -                         | -   | `SplitsChart`, `SpeedMeter` band rows (:150-165), "match timeline" cards                   |
| `coach/(notes)`, `(me)`                     | Button, ListGroup (me)    | -   | `me-screen.tsx` shared                                                                     |

### Family

| Screen                                                                                                                                           | HeroUI OSS                                   | Pro              | Raw / hand-rolled                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `family/(home)/index.tsx`                                                                                                                        | -                                            | -                | `AcademyHeader`, `TwoColumn`, `child-card` (`AttendanceRing`), `NextUp`, `invoice-banner`                                                                                     |
| `family/(schedule)` -> `family/schedule-view.tsx`                                                                                                | -                                            | Segment          | `DayStrip`, `family/agenda.tsx` (day-grouped list), FilterChip row                                                                                                            |
| `family/(progress)/progress.tsx`                                                                                                                 | Skeleton                                     | -                | `TwoColumn`/readable width, `progress-card` (h-1.5 level bars :310), `attendance-panel` (`AttendanceRing` + `Sparkline`)                                                      |
| `family/(payments)/payments.tsx`, `invoices/[id]`, `pay/[invoiceId]`, `pay-split`, `payment-methods/*`, `wallet`, `orders/*`, `refund`, `return` | Button, Spinner, ListGroup, TextField, Radio | RadioButtonGroup | Pay CTAs (plain Button + Spinner), decimal TextInputs, `ChoiceChip`, custom rows (`commerce/rows.tsx`, `order-row.tsx`, `invoice-row.tsx`), `OrderTimeline`, Stripe card form |
| `family/(family)/family.tsx`, `contact-preferences/*`, `consent`, `documents/*`, `enrollment/*`                                                  | ListGroup, Switch, TextField, Checkbox       | Segment          | `household`, `membership-card`, `signature-pad` (SVG), `NativeDateField`                                                                                                      |

### Athlete

| Screen                                                         | HeroUI OSS                                     | Pro                                                                                              | Raw / hand-rolled                                                                                     |
| -------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `athlete/(home)/index.tsx`                                     | -                                              | -                                                                                                | `AcademyHeader`, `TwoColumn`, `event-card` (`RsvpBar`)                                                |
| `athlete/(goals)/goals.tsx`, `goal/[id].tsx`, `goals/[id].tsx` | Button, PressableFeedback, Skeleton, TextField | **ProgressCircle** (`GoalRing`), **Segment**, **NumberStepper**, **Stepper** (`goal-form-sheet`) | `Sparkline` history (`goal-detail.tsx:109-123`), `GoalDateField`, `Alert.alert` for milestone confirm |
| `athlete/(progress)`, `(schedule)`, `(me)`                     | as family/shared                               | -                                                                                                | shared `schedule-view`, `progress-card`, `me-screen`, player-card (SVG + Skia sheen)                  |

### Front desk and safety (shared)

| Screen                                                                                                                                                  | HeroUI OSS                                              | Pro                               | Raw / hand-rolled                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `front-desk/index.tsx`                                                                                                                                  | Button, ListGroup                                       | -                                 | `front-desk-entry` (unverified)                                                                                                                                                                      |
| `safety/index`, `alerts`, `incidents`, `incident/[id]`, `report-incident`, `concern`, `code`, `pickup*`, `roll-call`, `session`, `medical*`, `consents` | Button, ListGroup, Switch, TextField, TextArea          | Segment (verify)                  | `SessionTimeline` (`safety/tracker`), `qr-scanner` (RN Modal + camera), `callout`, `link-row`, `medical-card-view`, `Alert.alert` x8, PIN TextInput (`verify:120`), `phone-pad` (`medical-edit:243`) |
| `messages/*`, `notifications/*`, `announcements`, `cases/*`, `facilities`, `switch-*`, `settings`, `sign-in`, `my-role/*`                               | Button, ListGroup, Switch, TextField, PressableFeedback | Segment (notifications, settings) | Mostly OSS + custom Pill/Card/Section                                                                                                                                                                |

### Shared / brand (intentionally custom, keep)

`components/brand/*` (wordmark, crest, pictogram, illustration, sport-surface, speed-bar), `components/player-card/*`
(SVG portrait, Skia elite sheen, view-shot share), `components/share/*`, `components/studio/field-skia.tsx`,
`components/care/signature-pad.tsx`, `components/ui/typography.tsx` (Eyebrow/BigNum/DataNum brand type).

## 4. Mapping: custom components and patterns to HeroUI Native / Pro

Column key: fit = exact / partial / none. Effort S (under half a day), M (1-2 days), L (3+ days).

### 4.1 Charts and KPIs (charts need `victory-native` installed first)

| #   | Current (file:line)                                                                                              | Used (count / screens)                                                               | Best replacement                                                                                              | Fit     | Benefits                                                                       | Risks                                                                                                                                                                            | Effort | Recommendation                                                                                                |
| --- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------- |
| 1   | `AttendanceRing` `viz/attendance-ring.tsx:13` (SVG circle, centre number)                                        | 3: child-card:62, team-detail:160, attendance-panel:35                               | Pro `ProgressCircle` with children as the centre label (already used in `GoalRing`, `goals/goal-ring.tsx:45`) | exact   | One ring implementation; animation and a11y from the library; deletes 58 lines | Must keep `--color-mark` fill and the no-dot-at-0 rule (`fillColor="transparent"` trick already proven in GoalRing); keep `accessibilityValue`                                   | S      | Replace                                                                                                       |
| 2   | `Sparkline` `viz/sparkline.tsx:12` (SVG polyline, last-point dot, 100% rule, static)                             | 3: goal-detail:112, attendance-panel:39, team-load-panel:~72 (28px rows)             | Pro `LineChart` (sparkline mode, custom tooltip)                                                              | partial | Press indicator, draw-on animation, axes if wanted; shared theming             | Needs victory-native; a Skia canvas per row in `team-load-panel` may cost more than a 28px SVG; null-gap handling and 0-100 clamp need a wrapper; the a11y summary text is on us | M      | Replace in `goal-detail` and `attendance-panel`; keep the SVG for the row-sized use until a perf spike passes |
| 3   | `SplitsChart` `wearables/splits-chart.tsx:17` (SVG stacked bars, legend, spoken summary)                         | 1: footbar/session/[id]                                                              | Pro `BarChart` stacked layout (`BarChart` + `StackedBar`)                                                     | exact   | Tooltips via `ChartTooltip`, animation, consistent axes; legend handled        | Same-row-count animation rule; wrapper padding rule for tooltip anchor; must retain the spoken `accessibilityLabel` summary and colour-not-only cue                              | M      | Replace                                                                                                       |
| 4   | `CapacityBar` `coach/capacity-bar.tsx` (12 lines)                                                                | 1: team-detail:99                                                                    | Pro `ProgressBar`                                                                                             | exact   | Native progressbar semantics, RTL fill                                         | None notable                                                                                                                                                                     | S      | Replace                                                                                                       |
| 5   | `SpeedMeter` `viz/speed-meter.tsx:23` (12-degree parallelogram, RTL flip)                                        | 7: roster, footbar session, progress-card, team-detail x2, capacity-bar, player-card | `ProgressBar` (no skew)                                                                                       | none    | -                                                                              | Loses the brand "speed bar" silhouette                                                                                                                                           | -      | Keep. Optional: swap only non-brand data rows (e.g. `team-detail:244`) for `ProgressBar`                      |
| 6   | `RsvpBar` `viz/rsvp-bar.tsx:10` (3-segment stacked bar + legend)                                                 | 3: coach today, event-card, coach-panel                                              | `BarChart` stacked (horizontal) or `ProgressBar`                                                              | partial | -                                                                              | Neither gives a segmented single bar plus a counts legend; a chart for a 8px bar is heavy                                                                                        | -      | Keep                                                                                                          |
| 7   | Level bars `shared/progress-card.tsx:310` (`h-1.5` segments, per-option colour)                                  | progress cards, athlete/family progress                                              | Pro `Stepper` (segments) or `ProgressBar`                                                                     | partial | Semantics                                                                      | Per-segment swatch colours (`swatch(o)`) not obviously supported                                                                                                                 | S      | Keep, revisit after Stepper spike                                                                             |
| 8   | Belt-progress segments `player-card/player-card.tsx:663`                                                         | player card (rendered to a share image)                                              | -                                                                                                             | none    | -                                                                              | Card is captured with view-shot and brand-styled                                                                                                                                 | -      | Keep                                                                                                          |
| 9   | Big-number KPIs (`DataNum`/`BigNum` + `formatMoney`, `%` strings) e.g. `reports/snapshot-cards.tsx` (unverified) | many                                                                                 | Pro `NumberValue` (locale currency/percent/compact), `TrendChip`, `Widget` (KPI container)                    | partial | Locale-aware formatting; RTL numerals; trend deltas free                       | Locale polyfill bundle cost (docs: import only needed locales); the brand type (`BigNum`) must be passed via className                                                           | M      | Enhance: use `NumberValue` inside `DataNum`, pilot `TrendChip` + `Widget` on reports                          |
| 10  | Goal progress ring `goal-ring.tsx`                                                                               | 2                                                                                    | Pro `ProgressCircle`                                                                                          | exact   | Done                                                                           | -                                                                                                                                                                                | -      | Done, keep                                                                                                    |

### 4.2 Timelines

| #   | Current                                                                                                 | Used                                 | Replacement                                                                                                                                            | Fit     | Benefits                                                     | Risks                                                                                      | Effort | Recommendation                                |
| --- | ------------------------------------------------------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------ | ------ | --------------------------------------------- |
| 11  | `SessionTimeline` `safety/timeline.tsx:19` (91 lines: dot + connector, icon + state word)               | `app/safety/tracker/[athleteId].tsx` | Pro `Timeline` (Item `status`: done=success, current=current, skipped=muted, upcoming=default; time in `Timeline.Leading`; icons as `Marker` children) | exact   | Auto-measured connectors, size/density, animation; less code | Keep the spoken state word in `accessibilityLabel` (Timeline does not add it)              | S      | Replace                                       |
| 12  | `OrderTimeline` `commerce/order-timeline.tsx:22` (105 lines, off-path cancelled/refunded step)          | `app/orders/[id].tsx`                | Pro `Timeline`; off-path steps map to `danger`/`warning` with X / Undo icons in the marker                                                             | exact   | Same as above                                                | Same; RTL mirrored `Undo2` icon already handled by `Icon mirror`                           | S      | Replace                                       |
| 13  | `CareerTimeline` `athlete-profile/career-timeline.tsx:34` (brand `SpeedBar` marker, newest first, Pill) | `app/players/[id].tsx`               | Pro `Timeline` with the `SpeedBar` passed as `Timeline.Marker` child                                                                                   | partial | Rail/connector logic; density                                | Brand skew tick marker must be a custom child; test connector alignment with a 14px marker | S      | Replace, keep brand marker                    |
| 14  | Goal history (`goal-detail.tsx:109-123` Sparkline plus first/last date)                                 | goal detail                          | Pro `AreaChart`/`LineChart` for the trend; `Timeline` for milestone events                                                                             | partial | A real history view                                          | New design decision, not a 1:1 swap                                                        | M      | Enhance (workstream A/B boundary; owned by A) |

### 4.3 Tables, lists and registers

| #   | Current                                                                                                              | Used                                        | Replacement                                                                                  | Fit     | Benefits                                                                                                  | Risks                                                                                                                                                                                   | Effort | Recommendation                                                         |
| --- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------- |
| 15  | Standings `competition/table/[competitionId].tsx:23-70` (fixed `w-N` columns, "ours" row highlight, `#`, tie marker) | 1 screen                                    | Pro `Table` (Column widths, Row, Cell; sort optional)                                        | exact   | Horizontal scroll if columns grow, selection/sort available, a11y roles, virtualised body for big leagues | Row highlight via className on `Table.Row`; `accessibilityLabel` per row must be kept; `DataNum` in cells                                                                               | M      | Replace                                                                |
| 16  | Load rows `wearables/team-load-panel.tsx:55-80` (name, Sparkline, distance)                                          | team dashboard                              | `Table` with a custom `Cell`                                                                 | partial | Column alignment for free                                                                                 | Tappable rows, warning states, embedded sparkline                                                                                                                                       | M      | Keep for now; revisit after #2                                         |
| 17  | Speed-band rows `footbar/session/[id].tsx:150-165` (label, meter, duration)                                          | 1                                           | `Table`                                                                                      | partial | -                                                                                                         | It is a label/bar/value row, not tabular data                                                                                                                                           | -      | Keep                                                                   |
| 18  | Register rows `attendance/[eventId].tsx:230-262` (Avatar + name + `AttendanceToggle`)                                | coach register                              | `Table` with a toggle cell (tablet), or keep list                                            | partial | iPad column layout                                                                                        | Row-level segmented toggle in a table cell has awkward hit targets                                                                                                                      | M      | Keep as list; enhance the toggle (#25)                                 |
| 19  | Roster/team lists, invoice, order, message rows (`ScrollView`+`.map`, `TeamCard` `roster.tsx:25`)                    | ~15 screens                                 | OSS `ListGroup` (already 128 uses) for settings-style rows; keep bespoke cards for rich rows | partial | Consistency                                                                                               | 0 `FlatList` in the app: long lists (messages, roster, notifications) are not virtualised. This is a perf finding, independent of HeroUI; `Table.Body` virtualises only for tables      | M      | Enhance: move long feeds to `FlatList`/FlashList (not a HeroUI change) |
| 20  | Gala time entry raw `TextInput` `competition/[fixtureId].tsx:286`                                                    | 1                                           | OSS `TextField` + `Input`                                                                    | exact   | Consistent focus/invalid styling                                                                          | `w-28`, right-aligned numerals via className                                                                                                                                            | S      | Replace                                                                |
| 21  | Family/athlete agenda list `family/agenda.tsx:13` (day-grouped cards with inline RSVP)                               | family + athlete schedule                   | Pro `Agenda`                                                                                 | none    | -                                                                                                         | Pro Agenda is a time-grid calendar, not a grouped list with rich RSVP cards                                                                                                             | -      | Keep (rename to avoid confusion with Pro `Agenda`)                     |
| 22  | `DayStrip` `schedule/day-strip.tsx` (week chips, dots for session count, tap-to-filter)                              | coach schedule:66, family schedule-view:118 | Pro `Agenda` header calendar (collapsible month/week) or Pro `Calendar`                      | partial | Real calendar with month picker, locale/RTL                                                               | Agenda brings a full pager plus drag-resize surface; filter-by-day plus session-count dots are custom; needs `@internationalized/date` conversion of our ISO/Date                       | M      | Enhance: keep the strip, add month jump via `Calendar` popover         |
| 23  | Coach week schedule `coach/(today)/schedule.tsx` (day-grouped ScrollView)                                            | 1                                           | Pro `Agenda` week/day (set `isReadOnly`, `onEventPress` -> `/events/[id]`)                   | partial | Proper time-grid, now-indicator, month view; huge visual upgrade for coaches                              | Events must be mapped to `CalendarDateTime`; drag/resize must be disabled (read-only) unless rescheduling is a product feature; session RSVP badges need custom `Agenda.Event` children | L      | Pilot (coach only)                                                     |

### 4.4 Layout, empty states, sheets

| #   | Current                                                                                                                                                                                                                                           | Used                                   | Replacement                                                                                                | Fit          | Benefits                                                                                   | Risks                                                                                                         | Effort | Recommendation                                                                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------- |
| 24  | `SplitView` `ui/adaptive.tsx:28` (width-keyed master/detail, side by side)                                                                                                                                                                        | coach today:345, roster:128, plans:126 | Pro `SplitView`                                                                                            | none         | -                                                                                          | Pro SplitView is vertical (top/bottom) with a draggable divider; it cannot do iPad side-by-side master/detail | -      | Keep. Rename our export (`MasterDetail`) to stop the name clash                                                     |
| 25  | `TwoColumn`, `useReadableContentStyle` `adaptive.tsx:46,67`                                                                                                                                                                                       | family home, athlete home, progress    | -                                                                                                          | none         | -                                                                                          | -                                                                                                             | -      | Keep                                                                                                                |
| 26  | `Empty` `ui/empty.tsx:12`                                                                                                                                                                                                                         | 49 uses / 39 files                     | Pro `EmptyState`                                                                                           | exact (done) | Already wraps `EmptyState` with brand `Illustration`/`Pictogram` in `Media`; nothing to do | -                                                                                                             | -      | Done, keep                                                                                                          |
| 27  | Inline text empties (about 20, e.g. `career-timeline.tsx:24`, `team-detail.tsx:46,202`, `footbar/session:52`, `studio/set-view.tsx:49`, `safety/pickup/[athleteId].tsx:87,137`, `documents/index.tsx:49`, `household.tsx:107`, `payments.tsx:53`) | ~20 sites                              | `Empty` (which is `EmptyState`), compact variant                                                           | exact        | Uniform empties with brand pictograms                                                      | `Empty` is `flex-1 py-16`, too big for in-card use: add `compact` prop                                        | S      | Replace                                                                                                             |
| 28a | RN `Modal` sheets: `goals/goal-form-sheet.tsx:56`, `coach/assess-sheet.tsx:55`, `player-card/award-special-sheet.tsx:40`, `shared/native-date-field.tsx:114`                                                                                      | 4                                      | OSS `BottomSheet` (already used in `goal-sheets.tsx`, `family/reason-sheet.tsx`, `ai/assistant-sheet.tsx`) | exact        | Gesture dismiss, snap, keyboard handling, one sheet look                                   | Keyboard-avoiding with multi-field forms; portal/provider ordering                                            | M      | Replace                                                                                                             |
| 28b | `coach/reason-prompt.tsx:34` (fade Modal, TextInput)                                                                                                                                                                                              | 1                                      | OSS `Dialog` + `TextArea`                                                                                  | exact        | Focus trap, a11y                                                                           | -                                                                                                             | S      | Replace                                                                                                             |
| 28c | `safety/qr-scanner.tsx:46` (full-screen camera in Modal)                                                                                                                                                                                          | 1                                      | -                                                                                                          | none         | -                                                                                          | Not a sheet                                                                                                   | -      | Keep                                                                                                                |
| 29  | `Alert.alert` x18 (destructive confirms, sign-out, action menus e.g. `messages/[id].tsx:123`)                                                                                                                                                     | 18                                     | OSS `Dialog` / `Menu`                                                                                      | partial      | Branded                                                                                    | Native alerts are accessible, familiar, and zero-cost                                                         | -      | Keep for confirms; use `Menu` only for the 2 action-list alerts (`messages/[id]:123`, `membership-actions.tsx:115`) |
| 30  | 24 expo-router `formSheet` routes (`app/_layout.tsx:121-428`)                                                                                                                                                                                     | 24                                     | -                                                                                                          | none         | -                                                                                          | Native iOS sheets, correct choice                                                                             | -      | Keep                                                                                                                |

### 4.5 Primitives (wrapper swaps)

| #   | Current                                                            | Used                | Replacement                                         | Fit     | Benefits                      | Risks                                                                                                          | Effort | Recommendation                                                                                          |
| --- | ------------------------------------------------------------------ | ------------------- | --------------------------------------------------- | ------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------- |
| 31  | `Pill` `ui/pill.tsx:46` (soft tone chip, icon + word rule)         | 151 uses / 81 files | OSS `Chip` (soft variant + colors)                  | partial | One chip; theme tokens        | Icon-always-on for warning/danger and the accent = outlined rule must be preserved; re-verify colours `*-soft` | M      | Enhance: keep the `Pill` API, change internals to `Chip` (single-file change, 151 call sites untouched) |
| 32  | `Card` `ui/section.tsx:49`                                         | 118 / 61            | OSS `Card`                                          | partial | Variants, header/footer slots | 118 call sites and spacing (`p-4`, border) must match; low visual gain                                         | M      | Keep or wrap; low priority                                                                              |
| 33  | `Avatar` `ui/avatar.tsx:13` (photo or initials, consent-aware)     | 25 / 22             | OSS `Avatar` (image + initials fallback)            | exact   | Loading/fallback logic, sizes | Keep the neutral-initials design and 4 size tokens                                                             | S      | Replace internals, keep API                                                                             |
| 34  | `Section` + `Eyebrow` (brand slash, pictogram) `ui/section.tsx:13` | 124 / 61            | -                                                   | none    | -                             | Brand                                                                                                          | -      | Keep                                                                                                    |
| 35  | `ButtonSpinner` `ui/button-spinner.tsx`                            | 40 / 35             | OSS `Spinner` in Button (docs show no pending prop) | none    | -                             | -                                                                                                              | -      | Keep                                                                                                    |

### 4.6 Buttons and forms

| #   | Current                                                                                                                                        | Used                              | Replacement                                                                                                     | Fit     | Benefits                                                    | Risks                                                                                                                                                | Effort | Recommendation                                |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | --------------------------------------------- |
| 36  | Pay CTAs: `pay/[invoiceId].tsx:113`, `orders/[id].tsx:88`, `pay-split.tsx:235` (Button + Spinner, "Paying...")                                 | 3                                 | Pro `SlideButton` (slide-to-pay) or `ProgressButton` (hold-to-confirm)                                          | partial | Deliberate confirm on money, fewer accidental payments      | Gesture-only controls are an a11y risk: need a visible tap alternative or `accessibilityActions`; slide inside a `formSheet` may fight sheet dismiss | M      | Pilot behind a flag on `pay/[invoiceId]` only |
| 37  | Submit register `attendance/[eventId].tsx:271-287` (Button + Save draft)                                                                       | 1                                 | `ProgressButton` (press-and-hold to submit)                                                                     | partial | Guards an irreversible submit                               | Long-press conflicts with quick-flow coaches                                                                                                         | S      | Keep Button; optional pilot                   |
| 38  | "Take attendance"/"Take" CTAs `coach/(today)/index.tsx:121,176`, propose goal, sign, sign-off                                                  | many                              | `Button`                                                                                                        | none    | -                                                           | -                                                                                                                                                    | -      | Keep                                          |
| 39  | RSVP inline actions `family/rsvp-actions.tsx` (unverified detail)                                                                              | family schedule cards             | Pro `MorphButton` (collapsed "RSVP" expands to going/not going)                                                 | partial | Saves vertical space on cards                               | New interaction; reason-required path opens a sheet                                                                                                  | M      | Pilot                                         |
| 40  | `FilterChip` `coach/filter-chip.tsx:8` and `ChoiceChip` `commerce/choice-chip.tsx`                                                             | 29 uses/16 files; 19 uses/6 files | Pro `ToggleButtonGroup` / OSS `TagGroup` (filters); Pro `RadioButtonGroup` (single choice; already used in pay) | partial | Selection semantics, group a11y, fewer bespoke Pressables   | Inverted-foreground selected style and Haptics need className/handler; wrap-friendly layout (chips wrap in rows)                                     | M      | Replace behind the existing component names   |
| 41  | `AttendanceToggle` `coach/attendance-toggle.tsx:23` (P/L/A/E, per-status fill)                                                                 | 1, N rows                         | Pro `Segment` or `ToggleButtonGroup`                                                                            | partial | Library semantics                                           | Per-status selected colours (success/warning/danger) are not a stock Segment feature; 36px targets are tuned for one-hand register use               | S      | Keep; enhance haptics only                    |
| 42  | `RatingStepper` `coach/assess-sheet.tsx:304` (+/- Pressables, long-press by 5)                                                                 | 1                                 | Pro `NumberStepper` (already used in `goal-form-sheet.tsx`)                                                     | exact   | Bounds, step, formatting, one stepper                       | Long-press-by-5 and "not rated" null state need checking                                                                                             | S      | Replace                                       |
| 43  | Decimal TextInputs: `pay-split.tsx:175`, `refund/[orderId].tsx:123`, `goal-sheets.tsx:177`, `assess-sheet.tsx:273`, `goal-form-sheet.tsx:375`  | 5                                 | Pro `NumberField` (locale, min/max, step)                                                                       | partial | Locale decimals, clamp, +/-                                 | Currency entry in minor units is app logic; needs `@internationalized/number`                                                                        | M      | Enhance money fields only                     |
| 44  | Date inputs: `shared/native-date-field.tsx:114` (Modal + community `DateTimePicker`, Android dialog branch), `goals/goal-date-field.tsx:42-68` | 2 files (dynamic forms + goals)   | Pro `DatePicker` / `DateTimePicker` (`DateField` for typed entry)                                               | partial | One picker on both platforms, RTL, no Android/iOS branching | Needs `@internationalized/date`; convert `Date`/ISO to `CalendarDate`; wheel vs calendar UX choice                                                   | M      | Replace                                       |
| 45  | PIN entry `safety/verify/[eventId].tsx:120` (`number-pad` TextInput); phone `safety/medical-edit.tsx:243`                                      | 2                                 | OSS `InputOTP`; Pro `PhoneNumberField`                                                                          | exact   | OTP boxes, E.164 validation, country picker                 | Phone field may be free-form emergency text today                                                                                                    | S      | Replace (verify the PIN length is fixed)      |
| 46  | Stripe card fields `commerce/stripe-card-form.tsx`, `payment-methods/new.tsx:161,176`                                                          | 1                                 | -                                                                                                               | none    | -                                                           | Stripe SDK owns the fields                                                                                                                           | -      | Keep                                          |

### 4.7 Charts and art that stay custom

| #   | Current                                                    | Replacement     | Fit  | Recommendation |
| --- | ---------------------------------------------------------- | --------------- | ---- | -------------- |
| 47  | Skia pitch/board `studio/field-skia.tsx`, `board-view.tsx` | none in catalog | none | Keep           |
| 48  | Signature pad `care/signature-pad.tsx` (SVG)               | none            | none | Keep           |
| 49  | Player card + Skia sheen `player-card/*`                   | none            | none | Keep           |
| 50  | QR: `react-native-qrcode-svg`, `qr-scanner`                | none            | none | Keep           |

(Row numbers are only labels; the fit tallies in section 2 count the exact/partial/none cells across 4.1-4.7 excluding rows explicitly marked "done".)

## 5. Answers to the owner's specific asks

- **MorphButton**: not used. Best candidate is inline RSVP on schedule cards (#39). Otherwise our CTAs are plain
  full-width buttons, where a morph adds nothing.
- **Timeline**: exact fit for all three timelines (#11-13). Highest-confidence win. Status enum
  (`default|muted|current|success|warning|danger`) covers done/current/skipped/upcoming and off-path order states.
- **Table**: exact fit for standings (#15) only. The register, load rows and speed bands are not tabular enough.
  Note the Table is horizontal-scroll and can virtualise; the app has zero virtualised lists (#19).
- **EmptyState**: already adopted (`ui/empty.tsx`); remaining work is ~20 inline text empties (#27) and a compact variant.
  Update (ACA-314, 2026-11-26): the compact variant exists; seven more inline empties moved to `<Empty compact>` (tours, skills,
  AI usage, emoji search, wallet credit, medical immunisations, kit return), guarded in `components/ui/kit-adoption.test.ts`.
  A second pass moved six more (Footbar splits, help articles, saved AI conversations, line-up bench, coach availability,
  event-map squad), same guard.
- **Area/bar/line/radial/pie charts**: rings map to `ProgressCircle` (already installed in effect), splits to stacked
  `BarChart`, sparklines to `LineChart`. All charts need `victory-native` and Skia canvases; RTL axes are physical
  (existing code already documents "rtl-physical" for time series), and we must keep the spoken summaries.
- **Agenda**: powerful but a different product from our lists. Best used read-only for the coach schedule (#23);
  family/athlete agenda stays a grouped list (#21). Needs `@internationalized/date`.
- **SplitView**: Pro's is a vertical draggable divider. Our iPad master/detail is horizontal. No replacement (#24).
  Agenda embeds SplitView internally, so we get it for free there.
- **Date/time, steppers, progress/slide buttons, NumberField, radio groups, sheets, segmented controls**: see #36-45, #28.
  Already on Pro: Segment (7 files), RadioButtonGroup (2), NumberStepper + Stepper (1), ProgressCircle (1), EmptyState (1).
- **Headers and tabs**: already native (expo-router native header, `NativeTabs` with `sidebarAdaptable`). Custom chrome
  is only `AcademyHeader` (3 home tabs) and `ProfileButton`. No action.

## 6. Top 15 replacements by impact (usage x fit x consistency gain)

1. `Pill` internals to OSS `Chip` (#31): 151 uses, one-file change.
2. `FilterChip`/`ChoiceChip` to ToggleButtonGroup / RadioButtonGroup (#40): 48 uses, 22 files.
3. Inline text empties to `Empty` (#27): about 20 sites, trivial, brand consistency.
4. `AttendanceRing` to `ProgressCircle` (#1): 3 key KPI spots (family home, team, progress), proven in GoalRing.
5. `OrderTimeline` to `Timeline` (#12).
6. `SessionTimeline` to `Timeline` (#11): safety tracker is a high-trust screen.
7. `CareerTimeline` to `Timeline` with brand marker (#13).
8. Standings to `Table` (#15).
9. `Avatar` internals to OSS `Avatar` (#33): 25 uses.
10. Date fields to Pro `DatePicker`/`DateTimePicker` (#44): removes the Android/iOS branch and a Modal.
11. `SplitsChart` to stacked `BarChart` (#3).
12. `Sparkline` to `LineChart` in goal-detail / attendance-panel (#2).
13. RN `Modal` sheets to `BottomSheet`/`Dialog` (#28a, #28b): 5 components.
14. `RatingStepper` to `NumberStepper` (#42) and `CapacityBar` to `ProgressBar` (#4): cheap.
15. Coach schedule to read-only `Agenda` (#23): biggest visual upgrade, biggest effort, pilot.

Runner-up: pay CTA to `SlideButton` pilot (#36), gated on an a11y fallback.

## 7. Prerequisites and shared risks (do first, single owner)

0. Dependencies (one PR, owned by whoever starts first, everyone rebases): add `victory-native` (^41.20.2),
   `@internationalized/date` (^3.12) and `@internationalized/number` to `apps/mobile/package.json` (version catalog per
   repo rules), then re-run `expo-doctor` and a dev-client rebuild (Skia/victory need a native rebuild check).
   None of these resolve from `apps/mobile` today.
1. Pro is `1.0.0-beta.10`: pin exactly (it already is) and screenshot-test on bump.
2. Bundle size: charts pull victory-native; NumberValue needs locale data (docs: load only the locales you use, en + ar).
3. RTL: Timeline/Table/Segment follow layout direction; charts are physical-x. Check Arabic on every swap.
4. Accessibility: every replaced viz must keep its spoken summary/`accessibilityValue`; gesture buttons need alternatives.
5. Perf: Skia canvases per list row (sparklines in `team-load-panel`) need a device spike before replacing.
6. Naming clashes to clean up: our `SplitView` (`ui/adaptive.tsx`) vs Pro `SplitView`; our `Agenda` (`family/agenda.tsx`) vs Pro `Agenda`.

## 8. Refactor plan: four parallel workstreams (disjoint file sets)

Open work: `REMAINING-TASKS.md` row 4.34 (step 0 is done). The file sets below are the reference for that row.

Status (26 Nov 2026, checked against the code): A and D are in (Pro charts in `viz/trend-chart` and `wearables/splits-chart`, chips on Pro
`ToggleButton`, attendance on `ToggleButtonGroup`, goal and form dates on Pro `DatePicker` /
`DateTimePicker`, goal amounts on `NumberField`, the pay pilots `slide-to-pay-button` /
`hold-to-pay-button`, `MorphConfirmButton` on the undo actions). B's `day-strip` is on
`ToggleButtonGroup` and the coach schedule pages days with Pro `SwipeableTabs` (`schedule/swipeable-days`). C: `Empty` has its compact variant, `Pill` and `Card` render HeroUI `Chip` /
`Card`, the assess sheet is a native formSheet route, and no RN `Modal` sheet is left (only the
full-screen QR camera, #28c). Guarded in `components/ui/kit-adoption.test.ts` (no new RN `Modal`,
no community date picker). Nothing in the four streams is left in code. Money text fields
(`pay-split`, `refund`) stay on `FormField` with `parseMinor`: `NumberField` holds a floating-point
major-unit value, which the money rule forbids, and the fields already read the amount back (F58).

Every file appears in exactly one stream. Where a route file needs a change from two streams, one stream owns the route and
the other changes only its component file. All streams start after step 0 (dependencies).

### A. Charts and KPIs

Components: `components/viz/attendance-ring.tsx`, `viz/sparkline.tsx`, `wearables/splits-chart.tsx`,
`coach/capacity-bar.tsx`, `wearables/team-load-panel.tsx`, `wearables/event-load-panel.tsx`,
`shared/attendance-panel.tsx`, `family/child-card.tsx`, `goals/goal-detail.tsx` (history trend only),
`reports/snapshot-cards.tsx` (unverified, NumberValue/TrendChip/Widget pilot), `coach/team-detail.tsx`.
Routes: `app/footbar/session/[id].tsx`. Keep: `viz/speed-meter.tsx`, `viz/rsvp-bar.tsx`.
Also owns step 0 (`package.json`, lockfile/catalog).

### B. Timelines, tables and agenda

Components: `safety/timeline.tsx`, `commerce/order-timeline.tsx`, `athlete-profile/career-timeline.tsx`,
`schedule/day-strip.tsx`, `family/schedule-view.tsx`, `family/agenda.tsx` (rename only).
Routes: `app/competition/table/[competitionId].tsx`, `app/coach/(today)/schedule.tsx`.
(Route files `safety/tracker`, `orders/[id]`, `players/[id]` are not touched by B: only the component files above.)

### C. Layout, empty states, sheets, surface primitives

Components: `ui/empty.tsx` (compact variant), `ui/adaptive.tsx` (rename `SplitView` to `MasterDetail`, update its 3 call sites:
`app/coach/(today)/index.tsx`, `app/coach/(roster)/roster.tsx`, `app/coach/(plans)/plans.tsx` are C-owned for that rename only, and no
other stream edits those three), `ui/pill.tsx`, `ui/section.tsx` (Card), `ui/avatar.tsx`,
`goals/goal-form-sheet.tsx`, `coach/assess-sheet.tsx` (BottomSheet + NumberStepper swap for `RatingStepper`, both in C),
`coach/reason-prompt.tsx`, `player-card/award-special-sheet.tsx`, `family/reason-sheet.tsx`.
Inline-empty sweep (#27) limited to files no other stream owns: `studio/set-view.tsx`, `athlete-profile/documents-section.tsx`,
`family/household.tsx`, `safety/medical-card-view.tsx`, `app/safety/pickup/[athleteId].tsx`, `app/safety/consents/[athleteId].tsx`,
`app/documents/index.tsx`, `app/family/(payments)/payments.tsx`, `app/studio/lineup/[id].tsx`, `app/safety/verify/[eventId].tsx`
(the `team-detail`, `career-timeline`, `footbar/session` empties go to their owning streams A and B).

### D. Buttons and forms

Components: `coach/attendance-toggle.tsx`, `coach/filter-chip.tsx`, `commerce/choice-chip.tsx`, `family/rsvp-actions.tsx`,
`goals/goal-date-field.tsx`, `goals/goal-sheets.tsx`, `shared/native-date-field.tsx`, `ui/button-spinner.tsx`,
new `commerce/confirm-pay-button.tsx` (SlideButton/ProgressButton pilot).
Routes: `app/attendance/[eventId].tsx`, `app/pay/[invoiceId].tsx`, `app/pay-split.tsx`, `app/orders/[id].tsx` (Pay CTA),
`app/refund/[orderId].tsx`, `app/competition/[fixtureId].tsx`, `app/safety/verify/[eventId].tsx` (PIN; C only touches its
empty text at :218/:333 after D lands, or hands that to D), `app/safety/medical-edit.tsx`.

Conflict notes: `app/safety/verify/[eventId].tsx` is shared by C (empties) and D (PIN); give it wholly to D and drop it from C's sweep.
`components/goals/goal-detail.tsx` is A's. `goal-form-sheet.tsx` (C) imports `goal-date-field.tsx` (D); D must keep that
component's props stable.

Suggested order: step 0, then A/B/C/D in parallel; D's SlideButton and B's Agenda pilots land last and behind a flag.

## 8a. Kit adoption guard (FS-3)

Labelled text fields use `ui/form-field.tsx` (`FormField`) and toggle rows use `ui/switch-row.tsx`
(`SwitchRow`). `components/ui/kit-adoption.test.ts` fails when a file outside `components/ui` draws
HeroUI's raw `TextField` or `Switch` and is not on its allow-list. The list holds the copies left
today, each with its reason (the date picker field, the community tag row, the coach availability
day row, the staff photo "where" row), and may only shrink: move a file to the kit and drop it from
the list in the same change. A pattern the kit cannot draw is added to the kit (and to
`docs/standards/ui.md`) first, never as a new local copy.

## 9. Things Pro lacks that we still need custom

- Horizontal master/detail (iPad): only a vertical SplitView exists.
- Single-bar stacked segments with legend (RsvpBar), and the brand 12-degree "speed bar".
- Per-status coloured toggle (P/L/A/E register control).
- Grouped-by-day event list with rich RSVP cards (Agenda is a time-grid calendar).
- Skia pitch / tactics board, signature pad, QR scanner and code, player-card art and share-image capture.
- Chart accessibility summaries (charts are Skia canvases; the spoken description must be added by our wrapper).
- Virtualised long lists: not a HeroUI feature; use FlatList/FlashList.
- Stripe card entry (SDK-owned).
- Brand typography (Eyebrow, DataNum, BigNum) and brand illustrations inside EmptyState (supported through `Media`).
