# Theming standard: one theme, HeroUI's variables

Read with `apps/academorix/help/src/internal/standards/ui.md` (the look) and `cbc6fc6270:docs/plans/radius-and-field-unification.md` (PR R1-01).

Checked on 2026-11-13 against the packages the product installs: `@heroui/styles` 3.2.6,
`@heroui-pro/react` 1.0.0-beta.10, `heroui-native` 1.0.10. Read the installed package, never an older copy or
a docs page: between 3.0.4 and 3.2.6 the calculated variables changed name (`--color-accent-hover` became
`--accent-hover`), and HeroUI's own docs list several default values that its source does not have.

## 1. How HeroUI themes

**Three kinds of variable** (HeroUI's own words: base, theme, calculated).

| Kind | What | Who sets it |
| --- | --- | --- |
| Source | `--background`, `--foreground`, `--surface` and its two levels, `--overlay`, `--muted`, `--default`, `--accent`, `--success`, `--warning`, `--danger`, each with its `-foreground`; `--segment`, `--border`, `--separator`, `--focus`, `--link`, `--backdrop`; the field set (`--field-background`, `--field-foreground`, `--field-placeholder`, `--field-border`, `--field-border-width`, `--field-radius`); the three shadows; `--radius` | the theme author |
| Calculated | hover (`--accent-hover`: 90% the colour, 10% its foreground), soft (`--accent-soft`: 15% over transparent, 12% in dark), soft hover, soft foreground, `--surface-hover`, field hover and focus, the border and separator levels, the radius scale (`--radius` times 0.25 up to 4) | HeroUI, with `color-mix(in oklab)` and `calc`, in each theme block |
| Component | `--button-bg`, `--button-bg-hover`, `--button-fg`, `--chip-bg`, `--input-bg`, `--switch-control-bg`, and in Pro `--sidebar-width`, `--navbar-height` | the component; a variant sets them |

- A `-foreground` is never computed. Change `--accent` and leave `--accent-foreground`, and the text can
  become unreadable.
- A component's size is a Tailwind utility in its class, not a variable. Its corner is a step of the scale:
  a button and a card are `--radius` times 3, a chip times 2, a field `--field-radius`.
- Tailwind sees the variables through a mapping (`@theme inline`, for example
  `--color-accent: var(--accent)`). Because the mapping is inline, a class such as `bg-accent` is compiled
  to `var(--accent)` itself. So setting `--color-accent` or `--radius-3xl` yourself changes some parts and
  not others.
- HeroUI defines no font variables. The font comes from Tailwind's `--font-sans`; on mobile the app
  supplies its own `--font-*`.
- CSS layers, lowest first: `theme`, `base`, `components`, `utilities`. HeroUI's variables sit in the
  lowest. A rule written outside any layer wins over all of them, whatever its selector.
- Import order: `tailwindcss`, then `@heroui/styles`, then `@heroui-pro/react/css`, then ours.
- HeroUI Pro reads the same variables. It adds five of its own, `--chart-1` to `--chart-5`, worked out from
  `--accent`.
- HeroUI Native uses the same names through Uniwind (`@variant light`, `@variant dark`), with two
  differences: `--opacity-disabled` for the web's `--disabled-opacity`, and no spacing, motion or easing
  tokens. Every theme must declare the same variables. Uniwind mixes colours in sRGB, so a calculated
  colour is slightly different from the web's. The provider takes no colours, fonts or radius.

**The documented ways to change the look**, in order of reach:

1. Set source variables for light and dark.
2. Restyle a component everywhere with its class names inside `@layer components`, setting the
   component's own variables where it has them.
3. Add a variant by wrapping the component (`tv({ extend })`).
4. One instance: its props, then `className`.

## 2. How ours is wired today

| Layer | File | What it does today |
| --- | --- | --- |
| Brand | `packages/academorix/brand/assets/css/tokens.css` (generated from the Brand Definition) | brand scales (volt, amber, ink, programme), type, motion, **and every HeroUI role** |
| Theme | `packages/figentra/theming/assets/css/theme.css` and `css/native.css`, generated from `src/core/semantic.ts` | every HeroUI role again, for web and mobile. It is imported after the brand file, so it wins |
| App | `apps/academorix/console/src/styles/styles.css` and the others | fonts, the field edge, density, its own variables, and about 52 rules on HeroUI and Pro parts (13 with `!important`). Ops has none of them. Mobile has 4 |
| Run time | `applyTheme` in `packages/figentra/theming/src/core/web/apply.ts` | for a branded academy, writes 50 colour variables (every token but `field-background`, which `roles.css` sets as `var(--surface)`) and four font variables inline on `<html>`. Since R1-01 it never writes `--radius`, `--field-radius` or the field fill; it still removes them if an older session left them. Inline beats every stylesheet |

The theme layer is already built the HeroUI way: its token names are HeroUI's, it sets the source variables
and the hover and soft forms it needs for both themes, web and mobile are generated from one definition, and
tests hold them equal. What is not right:

| # | Finding | Effect |
| --- | --- | --- |
| 1 | Two files declare the roles, with different answers. The brand file says `--radius` 4px and a visible field edge; the theme file says 8px and no edge, and wins | `ui.md` says 4px; buttons and cards render at 24px (8 times 3) |
| 2 | The console repairs the look in its own stylesheet: the field edge, density, sidebar, toast, table, agenda, command palette | Ops, the landing and mobile do not get the repairs. Console and Ops look different |
| 3 | The run time writes `--radius`, `--field-radius`, the field edge and the fonts inline | for a branded academy the console's field edge disappears, and the Arabic font override is likely lost |
| 4 | The console redefines `--surface-hover`, a variable HeroUI calculates | the name means one thing in HeroUI and another here |
| 5 | Variables of ours live in an app: `--warning-text`, `--surface-selected`, `--brand-mark`, `--density-*`, `--certificate-*`, `--settings-accent-*` | not available to Ops or mobile; medal colours already differ between web and mobile |
| 6 | The brand file's `--radius-lg` uses Tailwind's token name with a fixed value (`--radius-sm` is now `var(--radius)`, the 2 px corner is `--radius-mark`: ACA-1014) | `rounded-lg` and `var(--radius-lg)` give two different sizes |
| 7 | Fonts are declared again in the console, Ops, the landing and the Help Centre | four stacks to keep equal |
| 8 | The same cursor block is copied into five stylesheets | five places to change |
| 9 | Web and mobile differ: button corner 24px and 8px, card 24px and 12px, a keyline on the primary button only on mobile | one product, two looks |
| 10 | `--success-soft-hover`, `--warning-soft-hover` and `--danger-soft-hover` are left to HeroUI's formula (16% of the colour over the surface in dark) while we fix their soft fills at a stronger value | computed, not seen in a browser: in dark the hover comes out slightly darker and about half as saturated as the rest state |
| 11 | Unused brand tokens: `--space-*`, the `--cursor` colour | noise |

## 3. The rules

1. **One owner.** The theme package (`packages/figentra/theming`) owns every role and every component-wide
   look. The brand package owns brand scales, type, motion and assets, and does not declare roles. An app
   stylesheet owns nothing that changes the look.
2. **An app imports one file from us**, after HeroUI and Pro. That file may be built from several
   (primitives, roles, the Tailwind mapping, the component layer). The split is ours; the entry is one.
   Until R1-38 makes it one entry, the console and Ops import two files, in this order: `theme.css`, then
   `roles.css`. The landing and the mobile app import `theme.css` or `native.css` only.
3. **Set source variables only.** Never a Tailwind token (`--color-*`, `--radius-xs` to `--radius-4xl`).
4. **Never one calculated variable alone.** If we fix a soft fill, we set its family in both themes: soft,
   soft hover and soft foreground.
5. **Every `-foreground` is set by hand and gated** by the contrast test.
6. **A component-wide change goes in the theme's component layer**: the component's class, inside
   `@layer components`, setting the component's own variables where it has them. Never
   `background-color` on a variant, never `!important`, never a doubled selector. If Pro wins, fix the
   order, not the specificity.
7. **One instance** uses the component's props. `className` is for layout.
8. **The run time writes source variables only**, and never one the component layer owns (radius, the field
   edge, fonts chosen by script). The edge colours stay written by the run time; the field fill does not
   (`roles.css` makes it the card's own colour, `var(--surface)`, so it follows an academy's own surface).
9. **Web and mobile declare the same names in every theme.** Mobile gets a written value for each calculated
   colour.
10. **A new variable follows section 4.** It is never born in an app.

## 4. Adding a variable

Example: an "info" colour.

1. **Say what it is.** A brand scale step (a colour of the palette), a role (a meaning, such as info), or a
   knob of one component. Only the first two are theme variables.
2. **Define it for every theme** in `packages/figentra/theming/src/core/semantic.ts`: `info` and
   `info-foreground` for light and dark. If it has a soft form, add `info-soft`, `info-soft-hover` and
   `info-soft-foreground` too. HeroUI calculates nothing for a colour it does not know.
3. **Decide who may change it** by its group in `src/core/tokens.ts`: locked to the baseline (status
   colours), or owned by the academy or the person.
4. **Map it once** in the theme's `@theme inline` block: `--color-info: var(--info)`. Now `bg-info` and
   `text-info-foreground` exist. Do not map it in an app.
5. **Regenerate** `css/theme.css` and `css/native.css`. The drift test fails until both carry it, in both
   themes.
6. **Gate it.** Add its pairs to `test/status-contrast.test.ts`.
7. **Write it down.** One line in `apps/academorix/help/src/internal/standards/ui.md` if it is a new meaning, and in the Brand System.
8. **Use it** through the utility or the variable. Never a hex, never a new name in an app.

A component knob (step 1, third kind) is not a theme variable: set it in the theme's component layer, on
the component's class.

**The glass of the floating tier** (ui.md 5e "Glass, on the floating tier only", 28 Nov 2026) is one material,
not a colour role: `GLASS` in `semantic.ts` gives the six `--glass-*` variables (ground, mix, blur, saturate,
highlight, edge) for light and dark. They are generated into `css/theme.css` and `css/native.css` with the same
names on both platforms (mobile gets written colours), listed as `GLASS_VARIABLE_NAMES` for the contract test,
and read only by the `glass` utility (`css/roles.css` on the web, `css/native.css` for Uniwind). No app sets
them and no screen writes a backdrop blur itself (`pnpm academorix check glass`).

## 5. Where a change goes

| I want to change | Do this | Not this |
| --- | --- | --- |
| A colour of the product | the source variable in `semantic.ts`, both themes | a utility colour in a screen |
| Corners | the radius roles in the theme's roles file (R1-01) | `--radius-3xl`, or a `rounded-*` class other than the three role classes |
| Every button, field or toast | the component layer in the theme package | the console's stylesheet |
| One button | its `variant` or `size` | `className` with colours |
| A new meaning (info, readable amber) | section 4 | a variable in an app stylesheet |
| An academy's own colour | the engine (`computeTheme`), which writes source variables | an inline style in a component |
| Mobile | the same definition, regenerated | a value typed into `apps/academorix/mobile/src/styles/global.css` |

## 6. Gates

Existing: `semantic.drift.test.ts` (web equals mobile, generated files equal the definition),
`status-contrast.test.ts`, `field-contrast.test.ts` (in the theming package; it replaced `dark-field-borders.test.mjs`),
`radius-role-map.test.ts`, `roles-probe.test.ts`, `density-tokens.test.mjs`,
`typography-ratchet.test.mjs`, `check-platform.mjs`, `check-cursors.mjs`.

To add:

- **A contract with HeroUI.** Read the source variables from the installed
  `@heroui/styles/dist/themes/default/variables.css` and fail when our theme leaves one unset or sets one
  that no longer exists. It runs on every HeroUI upgrade.
- **No look rules in an app stylesheet.** A ratchet on selectors that reach a HeroUI or Pro class or
  `data-slot`, starting from today's 52 in the console, going down only.
- **The dark ladder.** Each surface level at least 1.1:1 over the one below, a line at least 1.25:1, a
  field edge at least 3:1, for the baseline, every preset and a sample of academies.

## 7. Taste: where we follow HeroUI and where the brand differs

HeroUI's design principles and ours agree on: semantic variants over visual ones, one primary action per
view, depth from surface levels and never a surface inside a surface, the rail on the page ground with
section labels and the account at its foot, a floating bulk bar, tabular figures, subordinate destructive
actions, the switch at the end of its row, tooltips on icon-only buttons, and no emoji in product text.

The brand differs on purpose in five places:

| HeroUI | Academorix | Why |
| --- | --- | --- |
| No capitals for headings | italic capitals for the page title and stage headings; tracked capitals for labels | the brand's sport voice; only on names of places |
| Title Case | sentence case | plain language |
| Large soft corners (8px base, pill buttons) | 2, 4 and 6px by role | the brand is tight and exact |
| A subdued field on a card | every field keeps a 1px edge | a field must be visible in both themes (3:1) |
| Blue accent, green success | lime accent, teal success | the accent is the brand; success must not look like it |

## 8. What changes, and where

| Change | PR |
| --- | --- |
| Radius roles and the one field look in the theme; the run time stops writing radius | R1-01 |
| The component layer shared by the console and Ops; the console's 52 rules move into it | R1-01, then R1-38 |
| The console's own variables move into the theme (section 2, finding 5) | R1-38 |
| The run time stops writing the field edge and fonts inline | R1-38 |
| The brand file stops declaring roles | R1-38, with the brand kit's owner |
| The three gates of section 6 | R1-38 |
| Mobile corners, keyline and medal colours brought to the same definition | with the next store release |

**Where this stands (17 Nov 2026, branch `claude/console-revamp-5e9f89`, R1-38).** Done: the console's look rules
on HeroUI and Pro parts live in the theme's component layer (`src/build/console-look.ts`, written into
`css/roles.css`), so Ops gets them; the console stylesheet keeps one selector that reaches a part (the desktop
app's no-select rule) and six `!important` (the reduced-motion rule). `--surface-selected`, `--surface-row-hover`,
`--brand-mark`, `--certificate-*` and `--settings-accent-*` are theme variables (web and mobile); densities, fonts
and the cursor block are declared once in `css/roles.css`; the console no longer redefines `--surface-hover`.
The status soft fills have their hover partners. The run time no longer writes fonts inline: it sets
`data-academy-font` on the root and `css/roles.css` maps each vetted font (Arabic rules keep winning); the
pre-paint record is version 3. Gates: `test/heroui-contract.test.ts`, `apps/academorix/console/scripts/__tests__/app-stylesheet-ratchet.test.mjs`,
and the existing `test/dark-ladder.test.ts`. Open: part f (the brand file stops declaring roles) is the build
lane's, after the owner's go; the findings table of section 2 describes the state before this work.
