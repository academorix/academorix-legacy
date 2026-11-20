# Plan: one radius scale and one field look

- Date: 2026-11-13. Part of the console revamp (`docs/plans/console-revamp-2026-11-13.md`, PRs R1-01 to R1-03).
- Decided by the owner on 2026-11-13: one radius scale (marks 2, controls 4, surfaces 6, pills full) and
  one field look, set once in the theme. No screen and no component writes its own.
- Canvas: board "One radius, one field" on the Foundations page of
  <https://claude.ai/artifact/AnrfxMbgEabEWW8Hu4YKfN>.
- Measured on `origin/integrate/launch` at `3ea449e59`. Every number below says how it was measured.
  Where something is an estimate or was not checked in a browser, it says so.

## 1. What exists today

### 1.1 Where a corner radius comes from

Six places set a radius. They disagree.

| # | Source | File | Says |
| --- | --- | --- | --- |
| 1 | HeroUI default | `@heroui/styles` 3.2.6, `themes/default/variables.css` | `--radius: 0.5rem`, `--field-radius: calc(var(--radius) * 1.5)` |
| 2 | Brand kit (Brand Definition v1.0.0) | `packages/academorix/brand/tokens.css` | `--radius: 0.25rem`, `--radius-sm: 2px`, `--radius-lg: 6px`, `--radius-full: 9999px`, `--field-radius: var(--radius)` |
| 3 | Theme source | `packages/figentra/theming/src/core/semantic.ts` (`BASE_RADIUS`), generated into `css/theme.css` | `--radius: 0.5rem`, `--field-radius: 0.75rem` |
| 4 | Theme runtime, per academy | `packages/figentra/theming/src/web/vars.ts` (`cssVariables`), `src/core/tokens.ts` (`RADIUS_STEPS`) | sets `--radius` and `--field-radius` inline on `<html>` from the academy's corner step |
| 5 | Console stylesheet | `apps/console/src/styles.css` (lines 216, 627, 644 to 653, 715, 834 to 838) | a few direct `border-radius` rules and two helpers (`rounded-inherit`, `rounded-concentric`) |
| 6 | Screens | `apps/console/src`, `apps/operator/src` | hand-typed `rounded-*` classes (counts in 1.4) |

The console imports them in this order: HeroUI, HeroUI Pro, brand tokens, theme. Source 3 comes last, so it
wins over source 2. The brand says 4 px and the console runs on 8 px.

The target scale in this plan is not new. It is the brand's own scale (source 2), which the theme overrides today.

### 1.2 How HeroUI turns the base into corners

`@heroui/styles` defines the scale in `themes/shared/theme.css` inside `@theme inline`:

| Step | Multiplier of `--radius` | At today's 8 px base |
| --- | --- | --- |
| `xs` | 0.25 | 2 px |
| `sm` | 0.5 | 4 px |
| `md` | 0.75 | 6 px |
| `lg` | 1 | 8 px |
| `xl` | 1.5 | 12 px |
| `2xl` | 2 | 16 px |
| `3xl` | 3 | 24 px |
| `4xl` | 4 | 32 px |
| `field` | `var(--field-radius, calc(var(--radius) * 1.5))` | 12 px |

Because the block is `inline`, a utility compiles to the expression, not to a variable. A console build from
today confirms it: `.rounded-md { border-radius: calc(var(--radius) * .75) }`, `.rounded-3xl { border-radius:
calc(var(--radius) * 3) }`. So the brand's `--radius-sm: 2px` and `--radius-lg: 6px` on `:root` do not change
`rounded-sm` or `rounded-lg`. They only reach rules that read `var(--radius-lg)` directly.

Each HeroUI part then picks a step. Read from the 85 component stylesheets of `@heroui/styles` 3.2.6:

| Part | How HeroUI sets it | Today | Target role |
| --- | --- | --- | --- |
| Button, ToggleButton, Tabs tab and indicator, Pagination link, Calendar cell | `@apply rounded-3xl` | 24 px | control, 4 px |
| Card, Alert, Modal, AlertDialog, Popover, Dropdown, Select and ComboBox popovers, Toast, Accordion surface | `min(32px, var(--radius-3xl))` | 24 px | surface, 6 px |
| Table root, Tabs list, date and colour picker popovers | `calc(var(--radius) * 2.5)` | 20 px | surface, 6 px (Tabs list: control) |
| Chip | `@apply rounded-2xl` | 16 px | pill |
| Menu row, ListBox row | `@apply rounded-2xl` | 16 px | control, 4 px |
| Drawer (top and bottom), Table header and body corners | `min(32px, var(--radius-2xl))` | 16 px | surface, 6 px |
| Tag, Tooltip, CloseButton, Link | `rounded-xl` | 12 px | control, 4 px |
| Switch track | `rounded-xl` | 12 px | pill |
| Input, TextArea, Select trigger, InputGroup, NumberField, SearchField, DateField, InputOTP slot | `rounded-field` | 12 px | control, 4 px |
| Kbd | `rounded-lg` | 8 px | control, 4 px |
| Radio | `rounded-lg` | 8 px | pill (stays round) |
| Checkbox | `rounded-md` | 6 px | mark, 2 px |
| Skeleton, Separator, ProgressBar, Meter | `rounded-sm` | 4 px | mark, 2 px |

So today the console shows at least eight corner sizes (2, 4, 6, 8, 12, 16, 20, 24 px) plus pills.

Setting `--radius` to 4 px is not enough. The multipliers would give a 12 px button and a 12 px card, and
HeroUI puts both on the same step, so no single base value separates them.

HeroUI Pro (`@heroui-pro/react` 1.0.0-beta.10, 66 components) ships compiled CSS. Its corners are literal
`calc(var(--radius) * N)` values: times 2 in 21 components (sidebar, sheet, KPI, widget, command, hover card and
others), times 1, 0.75, 1.5, 3 and 0.5 elsewhere. A change to the Tailwind scale does not reach them.

### 1.3 The academy's corner step

An academy can pick a corner style: `none`, `sm`, `md`, `lg` or `full` (`TenantThemeInput.radius`). The control
is in Settings, Branding (`settings/branding-editor/editor.tsx`) and in onboarding
(`onboarding/academy-journey.tsx`). For any academy that is not on the plain Academorix look, the runtime writes
the step inline on `<html>`. An inline value beats every stylesheet.

Checked by running `computeTheme` and `cssVariables` from the theming package:

| Academy | `--radius` | `--field-radius` | `--field-border` |
| --- | --- | --- | --- |
| No branding | not set, the stylesheet applies | not set | not set |
| A brand colour only | `0.5rem` | `0.75rem` | `oklch(0 0 0 / 0)` (transparent) |
| A brand colour and step `lg` | `0.75rem` | `1rem` | transparent |

Two things follow. First, changing `BASE_RADIUS` alone changes nothing for a branded academy. Second, see 1.5:
the same runtime removes the console's field border.

The mobile app (`native/index.ts`) and the academy's public website (`apps/sites`, `data-radius`) read the
same step.

### 1.4 Hand-typed corner classes

Counted in `.ts` and `.tsx` files, tests and comments left out. Reproduce the six main lines with:

```bash
git grep -o -h -E '(^|[^A-Za-z0-9_-])rounded-(md|lg|full|sm|xl|2xl)($|[^A-Za-z0-9_-])' -- apps/console/src | wc -l   # 616
```

| Class | Console | Files | Today | Operator |
| --- | --- | --- | --- | --- |
| `rounded-md` | 203 | 118 | 6 px | 7 |
| `rounded-lg` | 169 | 113 | 8 px | 3 |
| `rounded-full` | 119 | 67 | pill | 0 |
| `rounded-sm` | 71 | 42 | 4 px | 1 |
| `rounded-xl` | 37 | 25 | 12 px | 0 |
| `rounded-2xl` | 17 | 12 | 16 px | 0 |
| `rounded` (bare) | 6 | 5 | 4 px | 4 |
| `rounded-xs` | 4 | 3 | 2 px | 0 |
| `rounded-inherit` | 3 | 2 | inherits | 0 |
| `rounded-none` | 3 | 3 | 0 | 0 |
| `rounded-3xl` | 2 | 2 | 24 px | 0 |
| `rounded-field` | 2 | 2 | 12 px | 0 |
| `rounded-toolbar` | 2 | 1 | nothing (see below) | 0 |
| Side or one-off forms (`rounded-t-2xl`, `rounded-b-2xl`, `rounded-t-lg`, `rounded-es-sm`, `rounded-e-[4px]`, `rounded-b-[inherit]`, `rounded-bl-none`) | 9 | 6 | mixed | 0 |
| **Total** | **647** | 263 of 846 | | **15** in 11 of 64 |

Notes:

- The canvas board says "about 650" and lists 203, 169, 119, 71, 37 and 17. These counts match it.
- `rounded-toolbar` is not a defined utility. It appears in `notifications/send-announcement.tsx` (lines 132 and
  147) on two hand-made tab buttons and draws no corner.
- The heaviest files: `onboarding/desktop-welcome.tsx` (31), `auth/slides.tsx` (17), `dashboard/ui.tsx` (17),
  `studio/plan-builder.tsx` (10). The heaviest folder: `dashboard/settings` (43).
- Inline styles: `borderRadius` appears 9 times in 3 files, all in the branding editor's previews.
- The existing ratchet (`apps/console/scripts/typography-ratchet.test.mjs`) already holds arbitrary radii
  (`rounded-[...]`) at zero. Two `rounded-e-[4px]` uses in `reports/report-charts.tsx` pass it because its
  pattern does not match side forms.

### 1.5 The field styles

There are three field styles, and a fourth result that nobody designed.

| # | Style | Comes from | Who gets it |
| --- | --- | --- | --- |
| 1 | Filled, no border, 12 px | `semantic.ts`: `field-border` transparent, `FIELD_CHROME` `field-border-width: 0px`, `BASE_RADIUS.fieldRadius` | the landing, the Ops console, the mobile app |
| 2 | Filled, 1 px edge in the muted tone, 12 px | `apps/console/src/styles.css` lines 33 to 55, gated by `scripts/dark-field-borders.test.mjs` | the console, for an academy with no branding |
| 3 | Hand-built | raw elements with their own classes | 14 raw `<input>`, 2 raw `<textarea>` and 67 raw `<button>` in 55 console files; 43 of those buttons carry their own corner class. The Ops console has none |
| 4 | Filled, edge present but transparent | style 2 plus the theme runtime (1.3) | the console, for any academy with a brand colour or logo, and any member on a colour preset |

Style 4 is a defect. The console sets the edge colour in its stylesheet. The runtime then writes
`--field-border: transparent` inline for a branded academy, and the inline value wins. The 1 px edge is still
there and cannot be seen. This was confirmed by running the theme code. It was not checked in a browser.

The theme's test file calls the borderless look an owner request (`test/semantic.drift.test.ts`, "borderless
filled fields (owner request)"). The decision of 2026-11-13 replaces it for the console and Ops.

The Ops console imports the same theme and has no patch, so Ops fields are style 1 while console fields are
style 2 or 4.

## 2. Target

### 2.1 Tokens

| Token | Value | Role |
| --- | --- | --- |
| `--radius-mark` | 2 px | marks |
| `--radius` (alias `--radius-control`) | 0.25rem (4 px) | controls |
| `--field-radius` | `var(--radius)` | every field |
| `--radius-surface` | 6 px | surfaces |
| `--radius-pill` | 9999 px | pills |
| `--field-border-width` | 1 px | every field, both themes |
| `--field-border` | light `oklch(0.58 0.008 120)`, dark `oklch(0.56 0.006 125)` | the field edge at rest |
| `--field-border-hover` | the foreground colour | the edge on hover |
| `--field-border-focus` | the focus colour | the edge on focus |
| `--field-background` | light `oklch(1 0 0)`, dark `oklch(0.19 0.006 125)` | the field fill |

The two edge colours and the two fills are the brand kit's own values (`packages/academorix/brand/tokens.css`
lines 31, 32, 220 and 221). The edge must hold 3:1 against the page and against the fill in both themes
(WCAG 1.4.11). That is an estimate for these values until the test in 3.5 runs.

The names `--radius-sm` and `--radius-lg` are avoided for roles on purpose. HeroUI uses them for multiplier
steps and the brand kit uses them for fixed values, and the two meanings already collide (1.2).

### 2.2 Roles

| Role | Size | What takes it |
| --- | --- | --- |
| Mark | 2 px | speed bars, programme dots, row stripes, checkboxes, skeleton lines, progress and meter tracks, separators |
| Control | 4 px | buttons, every field, selects, programme tags, menu and list rows, tabs in a segment, tooltips, key caps |
| Surface | 6 px | cards, sheets, tables, menus, popovers, dialogs, drawers, alerts, toasts, illustration panels |
| Pill | full | status chips, filter chips, switches, counts, radios. Nothing else |

Three things keep their own shape and sit outside the scale: avatars (rounded square at 27 percent, or a circle
where the row's photos are round), the phone frame in a device preview, and a thing nested inside a padded
parent, which takes the parent's radius less the padding.

### 2.3 The one field

One look for every kind of field (text, picker, date, number, search, amount, text area, one-time code) and every
state: a 1 px edge in `--field-border`, the field fill, 4 px corners and a 2 px focus ring in the focus colour.
A mistake turns the edge to the danger colour and puts the message under the field. A field that cannot be
edited keeps the edge and mutes the text. Height follows the density the person chose, never the page.

## 3. Mechanism

Four parts, all in `packages/figentra/theming`. Screens change only in step 4.

### 3.1 Theme source

In `src/core/semantic.ts`:

- Add `RADIUS_ROLES = { mark: "2px", control: "0.25rem", surface: "6px", pill: "9999px" }`.
- Add `FIELD_LOOK = { "field-border-width": "1px" }` for the new stylesheet. Leave `FIELD_CHROME` (0 px) and
  `BASE_RADIUS` as they are: they still feed `css/theme.css` and `css/native.css`, which the landing and the
  mobile app read. Those two surfaces do not change in release 1 (section 7).
- Give `field-border`, `field-border-hover` and `field-border-focus` real colours in both modes, in place of
  `TRANSPARENT`. Where the width is still 0 px this draws nothing, so the landing and the app look the same.

In `src/core/derive.ts`, `separateFieldFill` stops resetting the three edge tokens. A branded academy then
carries a visible edge colour.

In `src/build/theme-css.ts`, add `renderWebRolesCss()`. `scripts/build.ts` writes its output to `css/roles.css`,
and `package.json` exports it as `@academorix/theming/roles.css`. The file is generated, never hand-edited.

`apps/console/src/styles.css` and `apps/operator/src/styles.css` import it straight after `theme.css`. The
landing does not import it.

### 3.2 What `roles.css` holds

Three blocks, in this order.

**Tokens.** On `:root`, `.light`, `.dark` and the `data-theme` selectors: the tokens of 2.1.

**The scale.** One `@theme inline` block. It adds the screen utilities and folds HeroUI's steps onto the roles:

```css
@theme inline {
  --radius-control: var(--radius);
  --radius-surface: var(--radius-surface-size);
  --radius-xs: var(--radius-mark);
  --radius-sm: var(--radius);
  --radius-md: var(--radius-surface-size);
  --radius-lg: var(--radius-surface-size);
  --radius-xl: var(--radius-surface-size);
  --radius-2xl: var(--radius-surface-size);
  --radius-3xl: var(--radius-surface-size);
  --radius-4xl: var(--radius-surface-size);
}
```

A block of this shape was tested with the console's own Tailwind 4.3.3 and `@heroui/styles` 3.2.6 (the trial
used a slightly different mapping). A later `@theme inline` block replaces HeroUI's values, also inside
HeroUI's own `@apply`: `.rounded-3xl` and `.button` both compiled to the new value, and `rounded-control` and
`rounded-surface` were generated. `.card` kept `min(32px, var(--radius-3xl))`, which then reads the new value
too. `rounded-full` is Tailwind's own.

The fold is by nearest value: 2 stays 2, 4 stays 4, 6 stays 6, and 8, 12, 16 and 24 become 6. It is a bridge. It
makes every hand-typed class land on the scale the moment the file ships, before any class is renamed. Side
forms (`rounded-t-2xl`) follow, because Tailwind builds them from the same keys.

**The component layer.** One `@layer components` block that sets the radius of each HeroUI and HeroUI Pro
part by role. HeroUI's and Pro's own rules are in the same layer and come earlier, so these win by order with
no `!important`. Utilities sit in a later layer, so one of the three allowed classes can still override a part
in the shared kit.

| Role | HeroUI selectors (from the 3.2.6 stylesheets) |
| --- | --- |
| Control | `.button`, `.toggle-button`, `.tabs__list-container`, `.tabs__tab`, `.tabs__indicator`, `.pagination__link`, `.calendar__cell`, `.range-calendar__cell`, `.calendar__nav-button`, `.menu-item`, `.list-box-item`, `.tag`, `.tooltip`, `.kbd`, `.close-button`, `.link`, `.toolbar--attached`, `.date-input-group__segment`, the clear buttons of Select and Autocomplete |
| Control, by side | the first and last child rules of `.button-group` and `.toggle-button-group`, horizontal and vertical, and the start and end cells of a range in `.range-calendar` |
| Surface | `.card`, `.alert`, `.modal__dialog`, `.alert-dialog__dialog`, `.popover`, `.dropdown__popover`, `.select__popover`, `.combo-box__popover`, `.autocomplete__popover`, `.date-picker__popover`, `.date-range-picker__popover`, `.color-picker__popover`, `.toast`, `.accordion--surface` and its corner rules, `.table-root--primary` and the table's corner cells, `.drawer__dialog` top and bottom |
| Mark | `.checkbox__control`, `.skeleton`, `.separator`, `.progress-bar__track`, `.progress-bar__fill`, `.meter__track`, `.meter__fill`, `.table__column-resizer` |
| Pill | `.chip`, `.badge`, `.radio .radio__control`, `.radio .radio__indicator`, `.switch .switch__control`, `.switch .switch__thumb`, `.slider__track`, `.slider__thumb` |
| Own shape | `.avatar` (27 percent) |

Radio and switch take two classes each so they also beat HeroUI's size rules (`.switch--sm .switch__thumb`).

Programme tags are HeroUI `Tag` (control). Status chips are HeroUI `Chip` (pill). They never swap.

HeroUI Pro parts need the same treatment because their multipliers are baked in. For release 1 the layer covers
the Pro parts the console uses in the shell and the list page: sidebar rows (control), segment (control),
command, hover card, sheet, KPI, KPI group, widget, item card, list view, action bar, context menu, drop zone,
empty state (all surface), stepper marks and timeline dots (pill, as shipped). The exact selector list is
built in the PR from Pro's stylesheets with the same script that produced the table in 1.2. That list is not
written here because it was not built yet.

The field edge also needs two structure rules, so a bordered field keeps the height of a button beside it:
`box-sizing: border-box` on the field parts, and block padding reduced by `--field-border-width`.

A working model of this layer exists in Figentra's own Stackra repository, under the MIT licence:
`radiusRoleRules`, `selectionControlRules` and `structureRules` in
`packages/design-system/tokens/src/core/functions/render-web-css.function.ts`. Borrow the selector list and
the reasoning from it. See `docs/plans/stackra-and-brand-engine-recommendation.md`.

### 3.3 The runtime and the academy's corner step

In `src/web/vars.ts`:

- `cssVariables` no longer writes `--radius` or `--field-radius`. Both names stay in `MANAGED_VARS`, so a value
  left inline by an older session is removed on the next apply.
- The three edge tokens it writes now carry real colours (3.1).

In `src/web/storage.ts` and `src/web/prepaint.ts`, the stored record moves from `v: 1` to `v: 2`. An old record
holds the old radius and a transparent edge, and the pre-paint script would paint them for one frame.

The corner control leaves Settings, Branding and onboarding. The stored value stays, and the server keeps
checking it (`services/platform/tenancy/theme.ts`), because the academy's public website still reads it. Open
question 2 in section 8 covers where the control goes.

### 3.4 The three allowed classes in screens

A screen may write `rounded-control`, `rounded-surface` or `rounded-full`, and their side forms
(`rounded-t-surface`). Nothing else that picks a value.

Two helpers pick no value and stay allowed: `rounded-none` (a joined edge) and `rounded-inherit` (an overlay that
follows its parent). `rounded-concentric` stays for the shared kit only.

A screen should seldom need any of them. A HeroUI part already has its corner from 3.2.

### 3.5 Tests in the theming package

- The drift test covers `css/roles.css` as it covers `theme.css`.
- A new test reads every component stylesheet of the installed `@heroui/styles` and fails when a selector that
  sets a radius is not in the role map. An upgrade that adds a part then stops at the test, not in a review.
- The contrast test that `apps/console/scripts/dark-field-borders.test.mjs` runs today moves here and covers both
  modes and a branded academy: edge against page and against fill, at least 3:1.
- The "borderless filled fields" test keeps its fill checks for the landing and the app and drops the rule that
  the edge is transparent.

## 4. The scripted sweep

A script, `apps/console/scripts/radius-codemod.mjs`, renames the hand-typed classes. It reads each JSX
opening tag with a regular expression, the way `check-notices.mjs` does. It runs on the console and on the
Ops console (`--root`). It has a `--dry-run` that prints the plan and a list of lines that need a person.

### 4.1 Rules

An element is a **control** when its tag is `button`, `a`, `input`, `textarea`, `summary` or `label`, or it has
a `role` of button, tab, menuitem, option, switch, checkbox or radio, or it carries `onClick` or `onPress`.
Anything else is a **container**.

| Class today | On a control | On a container |
| --- | --- | --- |
| `rounded`, `rounded-sm`, `rounded-md`, `rounded-lg`, `rounded-xl`, `rounded-field` | `rounded-control` | `rounded-surface` for `md`, `lg`, `xl`; see the mark rule for `rounded` and `rounded-sm` |
| `rounded-2xl`, `rounded-3xl` | `rounded-control`, and listed for a look | `rounded-surface` |
| `rounded-xs` | `rounded-control`, and listed for a look | mark rule |
| `rounded-full` | kept, and listed for a look | kept, and listed for a look |
| side forms | the same mapping on the same side | the same mapping on the same side |
| `rounded-[...]` and `rounded-e-[4px]` | listed for a look | listed for a look |
| `rounded-toolbar` | `rounded-control` | does not occur |
| `rounded-none`, `rounded-inherit` | kept | kept |

**Mark rule.** A container with `rounded`, `rounded-sm` or `rounded-xs` that is 24 px or smaller on one side
(`size-1` to `size-6`, `h-1` to `h-6`, `w-1` to `w-6`) is a mark drawn by hand: a dot, a bar, a stripe. The script
does not rename it. It lists it. The fix is the shared part (`FillMeter`, the speed bar, a programme dot), not a
class. Any other container with those classes becomes `rounded-control`.

**Pill review.** `rounded-full` is right only on a status chip, a filter chip, a switch, a count or a round
avatar. The 119 uses include round icon tiles and dots. The script cannot tell them apart, so it lists all 119
with the element and its size. A person decides: pill, avatar, or a control tile.

Because of the fold in 3.2, a rename changes nothing on screen for `sm`, `md`, `lg`, `xl`, `2xl` and `3xl` on a
container. On a control, `md` and larger go from 6 px to 4 px. That is the intended fix.

### 4.2 Exceptions

Files where a corner is content, not interface. They go on an allow-list in the check, each with its reason,
and the list may only shrink.

| File | Why |
| --- | --- |
| `components/onboarding/desktop-welcome.tsx` | draws a system alert the way macOS or Windows draws one |
| `components/auth/slides.tsx`, `components/auth/carousel.tsx` | product mock-ups inside the sign-in art |
| `components/dashboard/settings/branding-editor/*` | previews of the academy's own look, email included |
| `components/studio/board-canvas.tsx`, `lineup-builder.tsx`, `plan-builder.tsx` | pitch tokens and board objects |
| `components/dashboard/marketing/content-editor.tsx`, `care/message-parts.tsx` | message bubbles with one tight corner |
| `components/dashboard/reports/report-charts.tsx`, `footbar/charts.tsx` | bar ends in a chart |

Raw `<input>`, `<textarea>` and look-alike `<button>` elements are not a rename. They are rebuilt on HeroUI
parts in the PRs that own those screens (the academy switcher, the search box and the filters first, as the
board says). `send-announcement.tsx` moves to `PageTabs`.

## 5. The counter in CI

Extend `apps/console/scripts/typography-ratchet.test.mjs`, which already counts arbitrary radii, with one more
ceiling. It runs with `pnpm --filter @academorix/console test`.

- It counts every corner class in `.ts` and `.tsx` under `src` that is not `rounded-control`,
  `rounded-surface`, `rounded-full`, one of their side forms, `rounded-none` or `rounded-inherit`. Files on the
  allow-list of 4.2 are skipped.
- It fixes the arbitrary-radius pattern so side forms count.
- The ceiling starts at the measured number on the day the PR opens. On `3ea449e59` that is 647 less 119
  (`rounded-full`), 3 (`rounded-none`) and 3 (`rounded-inherit`), so 522 before the allow-list. The allow-list
  will lower it further. The exact start is taken from the script, not from this page.
- The test fails when the count is above the ceiling. A PR that removes classes lowers the constant in the same
  PR. Nobody raises it.
- A second, separate ceiling holds `rounded-full` at 119 and goes down as the pill review clears lines.
- The Ops console gets the same test with its own ceiling. It starts at 15 and reaches zero in the first sweep.
- At zero the test becomes a plain rule in `check-platform.mjs`: any other corner class fails `lint`.

## 6. Order of work

Nothing should look half done at any merge. The fold in 3.2 is what makes that possible.

| Step | PR | What ships | What a person sees |
| --- | --- | --- | --- |
| 1 | R1-01 | `roles.css` with tokens, the fold and the component layer; runtime and pre-paint changes; the console's field patch removed; console and Ops import the file; theming tests | every corner and every field in the console and Ops moves to the scale in one merge |
| 2 | R1-02 | the counter with both ceilings; the codemod script; the allow-list | nothing |
| 3 | R1-03 | the sweep: the script's renames for the console and Ops, the listed lines decided, hand-drawn marks moved to shared parts | hand-built controls go from 6 px to 4 px; nothing else |
| 4 | with each shell and list PR | raw inputs and look-alike buttons rebuilt on HeroUI parts as their screens are touched | those controls gain the one field look |
| 5 | after the sweep | the counter at zero becomes a lint rule | nothing |

Step 1 is one PR on purpose. Splitting tokens from the component layer would ship 12 px buttons for a day.

The corner control leaves Branding and onboarding in step 1, so no one can set a value that no longer applies.

## 7. What does not change in release 1

| Surface | Why | When |
| --- | --- | --- |
| Landing (`apps/web`) | it was designed on the 24 px buttons; a change before launch is a marketing risk | open question 3 |
| Mobile app | HeroUI Native has its own mapping in `apps/mobile/global.css`; a store release is in progress | open question 3 |
| Academy public website (`apps/sites`) | it has its own corner set (`--v2-radius`) and follows the academy's step | stays |
| Email and PDF | they already use 4 px (`packages/academorix/emails/src/tokens.ts`) | no change needed |

## 8. How to verify

### 8.1 Checks that run by themselves

- `pnpm --filter @academorix/theming test` (drift, role map, contrast).
- `pnpm --filter @academorix/console test` and `lint` (counter, platform checks).
- `pnpm --filter @academorix/operator lint`.
- `pnpm --filter @academorix/console build`: the bundle budget. This work adds a few kilobytes of CSS and no
  script. Estimate: under 3 KiB gzip on the initial load, against 1341 KiB.
- A probe of the built stylesheet, kept as a test: `.button` resolves to the control token, `.card` to the
  surface token, `.chip` to the pill, and no rule in the output still holds `calc(var(--radius) * 3)` from
  HeroUI. Pro's baked values are listed and each is either overridden or accepted by name.

### 8.2 Looking at pages

Each page in light and dark, English and Arabic, at 1440 px and at 375 px, on an academy with no branding and
on one with a brand colour. The second academy is the one that shows the transparent edge today.

| Page | What to look at |
| --- | --- |
| Sign-in, the code step, the second step | fields, the one-time code boxes, buttons, the art panel's 6 px corners |
| Home | KPI tiles, widget frames, tabs, the docked panel |
| People, Athletes (list) | toolbar, filter chips, table corners, status chips against programme tags, the bulk bar, row menu |
| An athlete (record drawer) | drawer corners, tabs, fields in the edit form, avatar shape |
| Schedule (calendar) | calendar cells, event blocks, date picker popover |
| Money, an invoice | amount field, dialog for a refund, toast |
| Messages | message bubbles (allow-listed), composer |
| Settings: General, Branding, Roles and permissions | every field kind and state, switches, radios, checkboxes, the save bar |
| Search (Command K) and a confirm dialog | surface corners, key caps, menu rows |
| Coach Studio | toolbar buttons and inputs; the board itself is allow-listed |
| Ops: academies list, one academy, sign-in | the same parts, since Ops has no patch today |

The field check on each page: one edge, one fill, one corner, one focus ring. No field without an edge. No
control with a different corner beside a field.

The e2e suites do not assert corners. `tests/e2e/console/a11y.spec.ts` and `platform-a11y.spec.ts` should stay
green, since contrast only improves. Screenshots for the review come from `rtl.spec.ts` and `mobile-smoke.spec.ts`
runs.

## 9. Open questions for the owner

1. **The earlier "borderless fields" request.** The theme's tests record borderless filled fields as your
   request. The decision of 2026-11-13 gives the console and Ops a 1 px edge. Recommended: confirm that the new
   decision replaces the old one for the console and Ops, and keep the borderless look on the landing and the
   app for now.
2. **The academy's corner style.** Academies can choose one of five corner styles today. With one scale it no
   longer applies to the console or Ops. Recommended: remove the control from Branding and onboarding now, keep
   the stored value, and show the control later in the Website editor, where it still changes the public
   website. Pin the mobile app to its present corners so the choice has no hidden effect there.
3. **The landing and the mobile app.** The brand says 4 px for both. Recommended: move the landing to the same
   scale in its own PR after the pilot, with a design look first. Align the mobile values in the next store
   release that has room for a visual pass.
4. **Round icon tiles.** Many of the 119 `rounded-full` uses are round tiles behind an icon. The rule says only
   chips, switches and counts are pills. Recommended: icon tiles become 4 px control tiles, as the brand kit
   draws them.
