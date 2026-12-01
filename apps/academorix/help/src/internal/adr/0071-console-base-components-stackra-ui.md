# 0071 — The console's base components come from @stackra/ui

- Status: Proposed
- Date: 2026-11-25
- Deciders: owner (25 Nov: "test Stack UI by replacing all buttons, the fields, like the core elements and components
  to it, and reduce Hero UI and Hero UI Pro calls as much as we can for all base components, and then the drawer");
  Idris (CTO, lead); Claude (design)
- Issue: ACA-2378 (spec `/work/state/specs/ACA-2378.md` on the build box)
- Related: `apps/academorix/docs/src/internal/standards/ui.md` §2 "Base components" and §3; `apps/academorix/docs/src/internal/standards/theming.md`; ACA-2377 (drawer stacking)

## Context

The console builds every screen from `@heroui/react` v3 and the licensed `@heroui-pro/react`, wrapped by its own
platform primitives. Stackra, Figentra's framework, ships a design system, `@stackra/ui`, whose web half
(`@stackra/ui/react`) is a set of thin components on the same HeroUI v3: one component contract shared by web and
native, with accessible names required by type (an icon-only button is `IconButton` with its `label`), shortcut
hints, a catalogue of its own words in seven languages, and the drawers (stack, recess, resize) the console wants
next. The owner asked to move the console's base components to it, prove the move with a checked codemod, and then
the drawers.

Facts on 25 Nov: `@stackra/ui` and `@stackra/tokens` 0.33.1 are built on `@heroui/react` 3.2.8, React 19.3 and
Tailwind 4.3; the workspace held HeroUI at 3.2.6 because 3.2.7's stylesheet had corner selectors the theming radius
map had no role for. The Stackra registry (`npm.stackra.figentra.com`) serves `@stackra/*` without a token, and the
root `.npmrc` already maps the scope to it.

## Decision

1. **Base components from `@stackra/ui`.** In the console, Button (every variant), Link, TextField / Input /
   TextArea, Checkbox and CheckboxGroup, Switch, RadioGroup and Radio, and any other base component with an exact
   mapping, come from `@stackra/ui/react`. HeroUI Pro stays where Stackra has no equivalent (charts, data grid,
   kanban, timeline, prompt input, stepper, KPI, drop zone, empty state; the sheet until stage 2), and HeroUI stays
   for everything not yet mapped. Ops (`apps/operator`), the landing and the mobile app are out of scope.
2. **Moved by a checked codemod, never by hand.** The mapping (component, prop renames and removals, compound
   parts) is generated from both packages' type definitions into `tools/codemods/stackra-ui/MAPPING.md`, and a
   TypeScript codemod in the same folder applies it. Anything without an exact mapping is left as it is and listed
   with file and line; re-running it after a rebase applies cleanly. One commit per component family, each
   validated: console typecheck with no new error against the base error set, unit tests, the e2e smoke, axe in LTR
   and RTL, screenshots of ten fixed pages before and after.
3. **Our theme, not Stackra's.** Stackra's components read HeroUI's variables, which the Academorix theme sets, and
   about sixty Stackra tokens (motion, z-layers, focus ring, opacities, sizes, two shadows, two corners, `core`).
   `apps/console/src/stackra-bridge.css` gives each an Academorix value (the corner roles of `roles.css`, the
   theme's shadows and scrim, the brand's motion, the drawer widths of ui.md 5g.5); `@stackra/tokens`'s own theme
   file is never loaded. Stackra-only families (blueprint, the Tamo mascot, code syntax, chart ramps) are not
   bridged; `tools/codemods/stackra-ui/theme-bridge.test.mjs` (`pnpm stackra-ui:test`) fails when a token the
   components read has no value. The `core` and `glass` variants and the glass materials are not used.
4. **Versions move together.** `@stackra/ui` and `@stackra/tokens` are pinned exactly in the `stackra` catalog;
   `@heroui/react` and `@heroui/styles` follow the version Stackra is built on (3.2.8 now). The radius role map is
   ported in the same change (the sheet now in HeroUI itself, the slider step, the input-group input, the column
   resizer's line; the avatar sizes now set a variable, not a corner); its test reads the installed stylesheet.
5. **Order.** Stage 0 (registry, versions, bridge, this ADR and the ui.md section) lands first, on its own; then
   stage 1 (mapping, codemod, the families); then stage 2 (the drawers, keeping ACA-2377's behaviour and Stackra's
   STA-2792 fixes). Each stage is HIGH: two reads (one strict on UI) and the checker.

## Consequences

- The console depends on a second design-system package whose releases we take deliberately; a Stackra upgrade
  that reads a new token or moves HeroUI fails `stackra-ui:test` or the radius map test before it reaches a screen.
- `@stackra/ui/react` is one bundle: once the console's Tailwind scans its web build (`@source`, native and test
  entries excluded), the stylesheet carries the utilities of Stackra components we do not render yet. Measured at
  stage 0 (Tailwind 4.3.5, HeroUI Pro's CSS left out on both sides): 620 → 695 kB minified, 69.2 → 79.9 KiB gzip,
  all in the initial CSS the bundle budget (`ci/scripts/console-bundle-budget.mjs`) counts. So stage 0 adds the
  bridge only (a few hundred bytes); the scan arrives with the first family that renders a Stackra component, which
  measures the budget, and narrowing the scan to the components in use is weighed there.
- Peer versions outside Stackra's ranges, accepted: `motion` 14.14 (Stackra asks ^12.43; its web entry uses
  `AnimatePresence`, `MotionConfig`, `animate`, `motion`, `useAnimate`, `useMotionValue`, `useReducedMotion`, all in
  14), React 19.3.1 against Stackra's internal packages' 19.3.0. pnpm installs Stackra's optional peers
  (`lucide-react`, native packages) for the console; only what the web entry imports reaches the bundle.
- HeroUI Pro calls fall by the families moved; the licence is still needed for the Pro components that stay.

## Alternatives

- **Stay on HeroUI and HeroUI Pro.** No new dependency, but two design systems in the company drift apart and the
  console keeps hand-wrapping what Stackra already contracts (icon-only names, shortcut hints, drawer stacks).
- **Move by hand, screen by screen.** Rejected by the owner's request for a script that replaces and validates;
  by hand, a silent prop change (`isPending` to `isLoading`) is easy to miss in 300 buttons.
- **Load Stackra's own theme.** Two themes on one page; an academy's accent and the brand's motion would lose.
