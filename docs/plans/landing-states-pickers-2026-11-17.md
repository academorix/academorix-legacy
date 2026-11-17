# Landing states and pickers, 17 Nov 2026

Two guards from `apps/web/AGENTS.md` ran over all of `apps/web/components/land`.

## check-states (interaction states): wired into lint

`node scripts/check-states.mjs components/land`: 72 findings before, 0 after, 0.2 s, now in the `lint` script.

Most of the 72 were false: the script only knew a short list of class names and did not read the
stylesheets, did not follow a `cn(...)` that spans lines, and read `<a>` inside doc comments. It now
reads every `styles/land.css` and `styles/land/*.css` rule (a class counts when some rule for it has
`:hover` or `data-hovered`, and `:focus-visible`, `data-focus-visible` or `:focus-within`), reads the
whole opening tag, ignores comments and resolves a same-file helper such as `btnCls(...)`.

Real gaps fixed with the existing tokens and the file's own pattern: `.kb-tab` (hover and focus ring),
`.lk-ovs-card` (hover), the last-resort home button (hover). Links styled by a descendant rule
(`.rs-crumb a`, `.rs-plist a`, `.rs-toc .fs-toc-list a`, `.rs-ent-t h3 a`) and two deliberate cases
(the invisible player card overlay, the screen-reader-only search submit) carry a `states:` comment.

## check-pickers (searchable picker rule): not wired, 7 findings left

`node ../console/scripts/check-pickers.mjs --root components/land --allow none` (run from `apps/web`).
It is the console's script, built for the console's `EnumCombobox` family. The landing has no such
component and the swap is not trivial, so none were changed. Each needs a design decision: either the
landing rule allows a short plain list (HeroUI `Select`, or the application form's own `Picker` in
`sections/founding/picker.tsx`, which is a plain list in a popover and a bottom sheet on a phone, per ui.md
"Choosing a value"), or every list becomes a searchable combobox.

| File:line | Finding | Note |
| --- | --- | --- |
| `components/land/sections/apps/beta-form.tsx:10` | HeroUI `Select` import | short fixed list |
| `components/land/sections/company/contact-form.tsx:12` | HeroUI `Select` import | topic list |
| `components/land/sections/orgs/contact-form.tsx:14` | HeroUI `Select` import | short fixed list |
| `components/land/sections/oversight/briefing-form.tsx:14` | HeroUI `Select` import | short fixed list |
| `components/land/sections/trust/dpa-form.tsx:10` | HeroUI `Select` import | short fixed list |
| `components/land/util/preferences/picker.tsx:4` | HeroUI `Select` import | footer language and currency pill, React Aria listbox |
| `components/land/sections/integrations/directory-filter.tsx:89` | native `<select>` | category filter beside the `ig-cats` buttons and `ig-seg` status group; styled by `.ig-sel` in `styles/land/integrations.css` |

Decision wanted: allow HeroUI `Select` for lists under about eight options on the public site and
add `--allow` entries to the script run for this app, or move these to one shared searchable picker
(a new component, not a swap). The native `<select>` in the integrations directory is the one to move
first, since the same filter already exists as buttons.
