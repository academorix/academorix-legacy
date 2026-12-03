# UI standard — one look across every surface

**Every agent and every person building UI reads this first.** It is the entry point; the documents it
links hold the detail. If two sources disagree, the order below wins (brand → this file → spec 051 →
component docs). A screen that invents its own style is a review BLOCK, even if it looks good.

**Strict, for every session and every agent (owner, 14 Nov 2026).** This file is mandatory, not advice:
- Every brief for UI work (console, Ops, mobile, website, academy sites, widgets, command centre, desktop,
  emails, PDFs, design boards) names this file and the sections that apply, and the work follows it.
- Every review checks the work against it; a breach is a BLOCK, never a "nice to have".
- A pattern that is not here is added here first (in its own commit), then built. No session invents one.
- When the owner decides something about how things look or behave, it is written here the same day, and
  every running session is told.
- Design boards follow the same rules as code; where a board and this file disagree, this file wins and the
  board is redrawn.

## Rules index

Every rule in this file on one line, grouped by topic. **MUST**: missing it is a defect and a review BLOCK.
**SHOULD**: the default; a PR that differs says why. **MAY**: an allowed option. The link opens the section that
holds the detail; the section wins if a line here reads differently.

**Sources and stack**

| Tag | Rule | See |
| --- | --- | --- |
| MUST | Brand, then this file, then spec 051, then component docs; look a component up before using it | [§1](#1-sources-of-truth-in-order) |
| MUST | One component stack per surface (HeroUI / Pro on web, HeroUI Native / Native Pro on mobile, emails and PDFs from their packages) | [§2](#2-one-stack-per-surface) |
| MUST | Help Centre articles: the help figure (a real capture at scale 1 on the stage), the Night code panel and light well, neutral method tags with DELETE alone in the danger tint, the "STEP n" eyebrow, reading progress in "On this page" | [Help centre visuals](#help-centre-visuals) |
| MUST | The console never depends on `@stackra/*`: a Stackra component we want is copied one at a time into our own package with a `NOTICE` (ADR 0052 decision 3) and themed by our tokens; everything else is HeroUI v3 / HeroUI Pro | [§2](#base-components-copied-one-at-a-time-console-adr-0052-decision-3) |
| MUST | Choose a component in order: platform primitive, (console) a base component already copied under ADR 0052, HeroUI Pro, HeroUI, a composition, then a new primitive used by two screens | [§3](#3-choosing-a-component-stop-at-the-first-that-fits) |
| MUST | Fixed choices: `ResourceTable`, `SummaryTable`, `CreateFlow` and route drawers, `SuccessState`, `notify`, `Notice`, status chips, `DashboardStudio`, `EmptyState` / `ErrorState`, `KpiGroup`, `ShortcutKbd`, `ContextMenu`, colour and date pickers, dropzone, `ChoiceCards`, `MultiChoiceCards`, `DisclosureSection` | [§3](#3-choosing-a-component-stop-at-the-first-that-fits) |
| MUST | A pattern not in this file is added here first, then built | [top](#ui-standard--one-look-across-every-surface), [§7](#7-how-it-is-enforced) |
| MUST | Every product app on a path of the academy host (Venue `apps/venue`, the Website editor `apps/website-editor`) uses the console's brand package, tokens, HeroUI / Pro, rail and states; shared parts come from `@academorix/web-ui`, `@academorix/console-kit` or a named shared package, never copied; one rich-text editor (the platform `RichTextEditor`); the console links out with "Open <product> →" entries | [5k](#5k-product-apps-on-a-path) |
| MUST | A redesign (a full page, a new section, a new visual style, new motion) is designed in the Academorix product artifact first, linked on the issue and labelled `needs-design` until the design is there; pure fixes build directly | [Design first](#redesigns-design-first-aca-2324) |

**Foundations**

| Tag | Rule | See |
| --- | --- | --- |
| MUST | Tokens only: no hex, rgb or arbitrary colour outside token files and charts | [§4](#4-visual-rules) |
| MUST | Colour roles: page `background`, cards `surface`, nested `surface-secondary` / `-tertiary`, overlays `overlay`; never `surface` inside `surface` | [5g.1](#5g1-foundations), [§4](#4-visual-rules) |
| MUST | The surface ladder: one ground; every data container (table, list, card, form, panel) on the white `surface` with one fine edge and no shadow; a table is always inside a surface, header muted and small on the same surface, hairline rows, tinted hover and selected rows; floating = surface + one soft shadow; website frames have no grey bezel; no grey band anywhere | [Surfaces](#surfaces) |
| MUST | Volt is a fill; on a light ground use `mark`, `link`, `text-warning-text`; never Volt text, icon, border or ring there | [§4](#4-visual-rules) |
| MUST | Warning is never small text in light; danger text on a dark solid fill is `ink` | [5g.1](#5g1-foundations) |
| MUST | A count for you is filled, an overdue count is an outline | [5g.1](#5g1-foundations) |
| MUST | Programme colours only on tags, stripes, dots, calendar blocks, chart series (mobile also: poster, tone pool, face ring, media ground, 5i); a tag under 3:1 takes a keyline | [Accent and sport](#accent-and-sport), [5g.1](#5g1-foundations), [5i](#5i-mobile-the-look) |
| MUST | The accent follows the academy's brand (lime when none), never the sport; the logo, illustrations and AI mark stay Academorix lime | [Accent and sport](#accent-and-sport), [§4](#4-visual-rules) |
| MUST | A colliding status colour moves, never the academy's brand colour; the owner is told as information | [§4](#4-visual-rules) |
| MUST | No gradient on a UI surface (artwork exceptions: AI edge, card tier frame, soft3d avatars, the mobile poster and tone pool) | [5g.1](#5g1-foundations), [5i](#5i-mobile-the-look) |
| MUST | Type from the type classes only; Barlow Condensed italic capitals only name a place (page title, dialog title, stage heading, big-number caption) | [5g.1](#5g1-foundations), [§4](#4-visual-rules) |
| MUST | Sentence case; forms 16 px, tables 14 px; tabular figures for numbers | [5g.1](#5g1-foundations) |
| MUST | Arabic is Changa / Tajawal, upright, never capitals; Latin digits by default | [5g.1](#5g1-foundations), [5g.9](#5g9-content) |
| MUST | The lean only on the title, the current-page tick, the speed bar and the slash; illustrations and the highlight marker lean 10 degrees | [5g.1](#5g1-foundations) |
| MUST | Highlight marker: one per headline, only its own word (0.08em above cap height to 0.12em below baseline, 0.12em ends), never over another line, mirrors in RTL, never on body text, buttons or links | [5g.1](#5g1-foundations) |
| SHOULD | One title and at most two heading levels below it per page | [5g.1](#5g1-foundations) |
| MUST | Gaps from the scale 4 to 48 and the gap table; marketing-only `space-16` to `space-20` | [Spacing scale](#spacing-scale) |
| MUST | Landing: one control height. Fields and buttons that sit side by side share one height from `--ld-control-sm` / `-md` / `-lg` (36 / 40 / 48 px, `apps/academorix/landing/src/styles/land/states-forms.css`); the label sits above the row, never inside it, in English and Arabic | [§4](#4-visual-rules) |
| MUST | Corners by role: mark 2, control 4, surface 6, pill full; screens write only `rounded-control`, `rounded-surface`, `rounded-full` | [Radius roles](#radius-roles) |
| MUST | Tags (kind) are 4 px, chips (state) are pills; they never swap | [Radius roles](#radius-roles) |
| MUST | Depth from surface levels and one hairline; `surface-shadow` on cards, `overlay-shadow` on overlays; no other shadow | [5g.1](#5g1-foundations) |
| MUST | Web: glass on the floating tier only (the sticky top stack, the command bar and shell popovers, the floating bulk and phone foot bars, Coach Studio's floating tools, the scrim), drawn by the one `glass` utility; solid under reduced transparency, opaque with an edge under more contrast. Mobile MAY use `GlassSurface` on floating chrome, the tab bar included | [Glass](#glass-on-the-floating-tier-only) |
| MUST | Landing: one top stack in a fixed order (banner, header, sub-nav), driven by one controller; the header hides only on a downward scroll past the hero and returns on any upward one, with a 10 px hysteresis; transforms only, no layout shift | [Top stack](#the-landings-top-stack-and-its-adaptive-glass) |
| MUST | Landing: the top stack's glass is the `--ld-glass-*` recipe picked by the tone of the section under the stack (`data-tone`: light, dark or media); solid without `backdrop-filter`, under reduced transparency and more contrast | [Top stack](#the-landings-top-stack-and-its-adaptive-glass) |
| MUST | Landing: the header is one glass bar with one bottom hairline (dark glass in dark mode); the sub-nav is a centred floating glass pill under it in the one sticky stack (a chip row with the switcher pinned on phones); never a second full-width band, never below the hero or any other section | [Sub-nav pill](#floating-sub-nav-pill-landing) |
| MUST | Landing: one lime action in view; while the page's primary CTA is on screen the header's Book a demo is ghost, and it turns lime once that CTA scrolls out, on every landing page | [Sub-nav pill](#floating-sub-nav-pill-landing) |
| MUST | Landing mega menus: neutral `surface-tertiary` tiles with a hairline and a `mark` pictogram; only the current page is lime (Ink pictogram); one hover look, one current look, one tile size per column; no black bands in dark | [Mega-menu tiles](#mega-menu-tiles-landing-both-themes) |
| MUST | Landing Contact map: the night-flight map marks only our office (Dubai) and academy data (Doha); the route starts from the device's time zone and is never sent; Night screen in both themes; the map in words and the instruments as terms and values; motion once on first view, at rest under reduced motion; no lime button | [Contact night-flight map](#contact-where-we-are-the-night-flight-map-landing-aca-2941) |
| MUST | Landing: two hero types, standard (contained, on the ground) and immersive (full bleed under the glass header and sub-nav, tone `media`, moving layers below the bars); immersive only on home, AI, Studio, Sites and Enterprise | [Landing layout](#landing-layout-sub-nav-hero-types-and-inset-bands-owner-28-nov-2026-aca-2610) |
| MUST | Landing: a Night or Volt band is always inset, with equal gaps on both sides and to its neighbours, one gap value per page; never edge to edge, never mixed | [Landing layout](#landing-layout-sub-nav-hero-types-and-inset-bands-owner-28-nov-2026-aca-2610) |
| MUST | Landing: standard section rhythm, no large gap between a section title and its content | [Landing layout](#landing-layout-sub-nav-hero-types-and-inset-bands-owner-28-nov-2026-aca-2610) |
| MUST | Icons: Gravity on web, Lucide on mobile, brand pictograms, `country-flag-icons`; no emoji or new icon sets | [§4](#4-visual-rules) |
| MUST | An icon and its words share one line; icon-only buttons have a name and a matching tooltip | [5g.1](#5g1-foundations) |
| MUST | Directional icons mirror in RTL, non-directional never | [5g.1](#5g1-foundations) |
| MUST | Illustrations only from the brand set, in its grammar; none drawn in a screen | [§4](#4-visual-rules) |
| MUST | Full-page states always carry a brand illustration: the app's shared state page (heading, one line, actions) with a drawing from the brand set, decorative, light + dark + RTL; no new art (`check-state-illustrations`) | [Full-page states](#full-page-states-always-carry-a-brand-illustration-owner-28-nov-2026) |
| MUST | Brand patterns from `brand-pattern-*`, faded; the slash field on stages only | [5g.1](#5g1-foundations) |
| MUST | People show `PersonAvatar` (photo where consented and chosen, else their cast character from their public id); never initials; letters only for a team, branch, academy or venue | [§4](#4-visual-rules) |
| MUST | Staff show the approved official photo with a verified mark; families and athletes keep drawn avatars | [5f](#5f-owner-decisions-on-every-surface-13-14-and-15-nov-2026) |
| MUST | No stand-in people anywhere: never a grey bar, grey circle, generic person glyph or "Lorem" line for a person or their words, in product, boards, shots, decks or emails | [Frames](#frames-how-a-screen-is-presented-owner-14-nov) |
| MUST | Three or more people in one place: `AvatarGroup` with "+N" and every name in the label | [Avatar group](#avatar-group) |
| MUST | A country name has its flag, except the hosting/processing location line, which uses the map pin (CTO ruling 29 Nov, FIG-88); a language never does | [Flags](#flags) |
| MUST | A child's photo only with photo consent, from the derived variant on a signed URL | [5g.1](#5g1-foundations) |
| MUST | Marketing and boards use realistic photos of a fictional cast; no real child, academy or sportswear brand | [5f](#5f-owner-decisions-on-every-surface-13-14-and-15-nov-2026) |
| MUST | A child on a public page is the drawn 3D cast (`/cast/char-*`), never a realistic generated child face; one character per name, through one rule (`LandPerson`, the player card's `castPortrait`, the live shots' `faceFor`); no character: the sport's pictogram, never another child's face (ACA-2814) | [5g.1](#5g1-foundations) |

**Layout and responsive**

| Tag | Rule | See |
| --- | --- | --- |
| MUST | Layouts change only at the listed breakpoints (640, 768, 900, 1024, 1100, 1180, 1280; mobile 600, 900) | [5g.2](#5g2-layout-and-responsive) |
| MUST | Mobile keys on the window width class, never the device type | [5g.2](#5g2-layout-and-responsive) |
| MUST | No sideways page scroll down to 320 px; check 375 and 1440 | [5g.2](#5g2-layout-and-responsive) |
| MUST | Page widths: document 720, list and canvas up to 1600, drawer fields 560, tooltip 320, public 1200 / 960 / 680 | [5g.2](#5g2-layout-and-responsive) |
| MUST | One `PageShell` frame per page, matching its nav item's kind; one `PageHeader` | [5g.2](#5g2-layout-and-responsive), [§4](#4-visual-rules) |
| SHOULD | Reading text at most about 70 characters a line | [5g.2](#5g2-layout-and-responsive) |
| MUST | Dashboards on the `DashboardStudio` grid, never a fixed per-role layout | [§3](#3-choosing-a-component-stop-at-the-first-that-fits) |
| MUST | Phones get their own layout: one column, card lists, sheets, the primary at the bottom, 44 px targets | [5g.2](#5g2-layout-and-responsive), [§5](#5-behaviour-every-screen-has) |
| MUST | A phone hero is its own composition in the first screen (eyebrow, two-line headline, one sentence, CTAs in a row, one visual) | [5g.2](#5g2-layout-and-responsive) |
| SHOULD | No autoplay video in a phone hero; MAY a muted loop under 1 MB with a poster, never under reduced motion or data saver | [5g.2](#5g2-layout-and-responsive) |
| MUST | Density (comfortable, compact, dense) is the person's preference and every screen works in all three | [§4](#4-visual-rules), [5g.2](#5g2-layout-and-responsive) |
| MUST | Settings pages use the centred settings column; editors with a live result are two panes | [§4](#4-visual-rules), [Editors](#editors-with-a-live-result-brand-editor) |

**Navigation**

| Tag | Rule | See |
| --- | --- | --- |
| MUST | A sidebar group only opens or closes; only a page navigates; the collapsed rail opens a flyout | [§4](#4-visual-rules) |
| MUST | Sidebar "Automatic": full at 1280 and up, the rail below, hover expands it | [§4](#4-visual-rules) |
| MUST | Three rail styles (Grouped default, Two-level, Workspace) with the same pages, chosen per person | [Navigation style](#navigation-style) |
| MUST | Rail head: academy switcher and compose pencil, then search with ⌘K; `/` focuses search; C composes | [5g.3](#5g3-navigation), [5f](#5f-owner-decisions-on-every-surface-13-14-and-15-nov-2026) |
| MUST | Back and Forward (⌘[ ⌘]): before the breadcrumb in the web top bar; in the desktop app in the title bar beside History, never twice; history is never in the rail | [5g.3](#5g3-navigation) |
| MUST | The rail ends with Pinned (pages, saved views and records, each a typed id and never a name, up to 12, on every device) and Recent (the ⌘K Recent list, five shown), on the web and in the desktop app; a short window folds Recent first, then Pinned, then the group labels | [5g.3](#5g3-navigation) |
| MUST | The sidebar toggle is ⌘B (Ctrl+B elsewhere), and `[` outside a field, on the web and in the desktop app: one key everywhere | [5g.3](#5g3-navigation), [Desktop window chrome](#desktop-window-chrome-owner-29-nov-2026-aca-2858) |
| MUST | Desktop app: one 44 px title bar (window buttons, sidebar toggle, Back, Forward, History, tabs, New tab); Windows draws its own caption buttons, which we do not mirror; Arabic mirrors all but them and the macOS window buttons | [Desktop window chrome](#desktop-window-chrome-owner-29-nov-2026-aca-2858) |
| MUST | Desktop tabs, desktop only (the web keeps the browser's): ⌘T, ⌘W, ⇧⌘T, ⌃⇥; drag to reorder or out to a new window; ⇧⌘N moves a tab to a new window; 200 px narrowing to 132 px, then a scrolling strip with All tabs | [Desktop window chrome](#desktop-window-chrome-owner-29-nov-2026-aca-2858) |
| MUST | Desktop History, desktop only (the clock, ⌘Y on macOS and Ctrl+H on Windows and Linux, the History menu): Today, Yesterday, Recently closed; "Clear history" runs at once with an Undo toast; in memory only, cleared on quit and sign-out | [Desktop window chrome](#desktop-window-chrome-owner-29-nov-2026-aca-2858) |
| MUST | Breadcrumbs from 1024 px, from the nav registry only | [5g.3](#5g3-navigation) |
| MUST | The current page, tab or step has `aria-current` and a visible mark | [5g.3](#5g3-navigation) |
| MUST | Tabs move between parts and change the address; segments choose a view of the same content (2 to 4); never both at one level, never tabs in tabs | [Tabs or segments](#tabs-or-segments) |
| MUST | One segmented control everywhere, Stackra's (owner, 2 Dec 2026): `SegmentedControl` (web: `@academorix/ui` on HeroUI Pro, ACA-3098; phone: HeroUI Native, ACA-3099); a borderless tinted track, one raised thumb that slides 0.22 s (none under reduced motion), labels 14 px medium, the chosen one in ink; a count is a small badge and only an actionable count is brand green; no lime, no outline, no box in a box; a radio group with arrow keys; mirrors in Arabic. Every older segmented, tab-pill and theme-segment look is replaced | [5g.17](#5g17-segmented-control-owner-2-dec-2026) |
| MUST | A page with no sidebar place opens with `SubPageHeader` | [Sub-pages](#sub-pages-the-back-header) |
| MUST | A record drawer from a list steps through it with `RecordPager` (J / K) | [Record drawers](#record-drawers-previous-and-next) |
| MUST | One command menu (Recent, Navigation, Create, Commands, Help, `?` shortcuts) | [5g.3](#5g3-navigation) |
| MUST | Every page, tab, view, filter, drawer, step and layer has an address; addresses carry ids only, never names or values | [5g.3](#5g3-navigation) |
| MUST | The Apps store installs nothing: Install links to the console's app drawer with the app id only; price, plan and permission are the server's | [App install hand-off](#app-install-hand-off-apps-store-aca-2606) |
| MUST | Every first-party app shows its tile from the one app icon family (`AppTile`, `@academorix/brand/app-icons`); a partner app shows only its own mark, or its name | [App icon tile](#app-icon-tile) |
| MUST | "Works with" names partners with their marks from `provider-marks.ts` only, never a drawn or derived mark; "Works with, not endorsed by" on every store page | [Works-with item](#works-with-item) |
| MUST | A store app card says name, maker, one line and one fact chip from the catalogue; no rating, "popular" label, install count or ranking; a Coming app has no price and no Install | [Store app card and spotlight](#store-app-card-and-spotlight) |
| MUST | A store category page filters by the catalogue's partners and the chosen plan's price kind and sorts A to Z or free first only; filtering hides cards, never ranks them | [Category page](#category-page) |
| MUST | A spotlight shows a Live app (catalogue status), an adult cast photograph from the photo library and a product fragment with sample data | [Store app card and spotlight](#store-app-card-and-spotlight) |
| MUST | An app page is the same parts in the same order: head with the price card, gallery, what it does, reads and changes, if you remove it, questions, reviews, related apps | [App page parts](#app-page-parts) |
| MUST | An app page's price card shows the price book's amount for the chosen plan and hands off with the app id only; a Coming app has no price card and no price anywhere on its page; the first partial month is never computed in the store | [App page parts](#app-page-parts) |
| MUST | The store never offers what the console refuses: while paid apps can't be charged (`ADD_ON_BILLING_READY` off) no Install and no invoice line shows for a paid app; its page says plainly that paid apps are coming and offers Ask for it (the request dialog, the app's name filled in) | [App page parts](#app-page-parts) |
| MUST | Every plan of an app page's price card offers exactly one primary action: Ask for it on a priced plan while paid apps can't be charged, Add to your academy everywhere else (free connections, included plans and plans that need a higher one among them); a Coming app has no card and neither | [App page parts](#app-page-parts) |
| MUST | A deep link to something not allowed shows the no-access state | [5g.3](#5g3-navigation) |
| MUST | Console navigation never opens a new tab by itself (only the person's Open in a new tab or ⌘ click does); leaving carries the new-tab mark and "(opens in a new tab)" | [Action links](#action-links-and-the-new-tab-mark), [5g.3](#5g3-navigation) |
| MUST | Language shown in its own script, never a flag | [§4](#4-visual-rules) |
| MUST | Every language choice is the one shared Language switcher (`@academorix/i18n/web`, the phone sheet); no flags, no regions, no "Beta" tag | [Language switcher](#language-switcher) |

**Actions**

| Tag | Rule | See |
| --- | --- | --- |
| MUST | One accent (primary) button per view, with a shortcut in its tooltip | [5g.4](#5g4-actions), [Keyboard keys](#keyboard-keys) |
| MUST | Button hierarchy: primary, secondary, quiet, danger at rest (outlined, last, apart), danger solid only to confirm, `AiAction` never filled | [5g.4](#5g4-actions), [Danger actions](#danger-actions) |
| MUST | A button starts with a verb and says what happens; never "OK" or "Submit" | [5g.4](#5g4-actions), [§6](#6-copy) |
| MUST | A button label never wraps or truncates | [Spacing scale](#spacing-scale) |
| MUST | Footer order: Back at the start, quiet actions, the primary at the end | [5g.4](#5g4-actions) |
| MUST | A pressed button shows loading and ignores repeat presses; writes carry an idempotency key | [5g.4](#5g4-actions) |
| MUST | Hide what the person may not do (server answer); disable only with a reason | [5g.4](#5g4-actions) |
| MUST | Confirm by cost: dialog for irreversible, press-again for cheap discards, inline confirm for leaving dirty, Undo for reversible | [Confirming](#confirming-one-rule) |
| MUST | Major changes ask for step-up confirmation | [5f](#5f-owner-decisions-on-every-surface-13-14-and-15-nov-2026) |
| MUST | A locked session shows one lock screen that never prompts by itself; the page behind unmounts | [Lock screen](#lock-screen-console-and-ops) |
| MUST | Every second step (the lock screen, every "Confirm it's you") lists exactly the factors the account has and the server will accept for that action (from the server), naming each; the code by email only on the server's answer (on the lock screen always for a passkey-only member, never for an operator); "Use another way" only when there is another way (`canUseCode`); a passkey ends back on that choice; a failed passkey says why in plain words from the one shared map and is reported value-free; **Sign out** is always on the lock screen | [Lock screen](#lock-screen-console-and-ops) |
| MUST | Reversible actions offer Undo in the toast; Undo names what it undoes | [5g.4](#5g4-actions) |
| SHOULD | A toast with Undo pauses while hovered or focused | [5g.4](#5g4-actions) |
| MUST | Key caps in menus, tooltips, search and the shortcuts sheet only, never on a button face | [Keyboard keys](#keyboard-keys) |
| MUST | Single-letter shortcuts never fire in a field; the innermost ⌘↵ wins | [5g.4](#5g4-actions) |
| MUST | One menu per thing: right-click (Control-click), Shift+F10, the menu key and long press open its `•••` list from the one command registry, which ⌘K, the desktop app's menus and the shortcuts sheet read too (same words, icons, keys and order) | [Context menus](#context-menus-owner-29-nov-2026-aca-2857) |
| MUST | Context menu order: Open, Open in a new tab, Open in a new window (desktop only), Copy link; the thing's own actions; danger last after a line; a disabled item keeps its reason as its second line | [Context menus](#context-menus-owner-29-nov-2026-aca-2857) |
| MUST | No context menu on fields, selected text, empty page or chrome, or public pages; never the only way to an action | [Context menus](#context-menus-owner-29-nov-2026-aca-2857) |
| MUST | Phone: a long press with a light haptic opens the platform's own menu; its confirmations are the system alert | [Context menus](#context-menus-owner-29-nov-2026-aca-2857) |
| MUST | The web and desktop context menu is Stackra's web menu copied into our UI package under ADR 0052 (source named in the `NOTICE`), not a wrap of `@stackra/ui` (ADR 0071 is only Proposed) | [Context menus](#context-menus-owner-29-nov-2026-aca-2857) |
| MUST | Row swipe on phones only | [5f](#5f-owner-decisions-on-every-surface-13-14-and-15-nov-2026) |
| MUST | A standalone link is a quiet action link, never underlined text; three or more action cards put the icon above | [Action links](#action-links-and-the-new-tab-mark) |

**Interaction states**

| Tag | Rule | See |
| --- | --- | --- |
| MUST | Every interactive element has rest, hover, pressed, focus visible, selected, disabled, loading, invalid and dragging | [States](#every-interactive-element-has-every-state-owner-14-nov) |
| MUST | Built from the kit or the shared React Aria pressable; a clickable `div` is a BLOCK | [States](#every-interactive-element-has-every-state-owner-14-nov) |
| MUST | Selected never looks like hover (mark plus tint versus lighter surface) | [States](#every-interactive-element-has-every-state-owner-14-nov), [Stacked items](#stacked-items-never-touch) |
| MUST | Hover only on hover devices; transitions on `motion-quick` (140 ms), colour, background and shadow only; on press the main action travels down its ledge (C1, `@academorix/theming/controls.css`), no library control scales; `--press-scale` (0.97) is for pressable cards only | [States](#every-interactive-element-has-every-state-owner-14-nov) |
| MUST | The hand cursor means a click does something; disabled never shows it | [§4](#4-visual-rules) |
| MUST | Toggles, checkboxes and radio cards use the shared control (one click, one toggle) | [§5](#5-behaviour-every-screen-has) |
| MUST | Stacked items in menus, lists and the rail keep 4 px gaps and 6 px panel padding | [Stacked items](#stacked-items-never-touch) |
| MUST | Boards define every state for every interactive class | [States](#every-interactive-element-has-every-state-owner-14-nov) |

**Overlays and layering**

| Tag | Rule | See |
| --- | --- | --- |
| MUST | Pick the overlay by need: page, route drawer, focus modal, dialog (yes or no only), popover, menu, tooltip, side panel, phone sheet | [5g.5](#5g5-overlays-and-layering) |
| MUST | Every drawer, dialog and focus modal dims the page (scrim) and makes it inert; side panels that work with the page do not | [Overlays](#overlays-every-drawer-dialog-and-sheet-dims-the-page-owner-14-nov) |
| MUST | Create and edit open as route drawers: 560, 760, 1040 or full; resizable, remembered; standard below 1100 px | [5f](#5f-owner-decisions-on-every-surface-13-14-and-15-nov-2026), [5g.5](#5g5-overlays-and-layering) |
| MUST | Drawer anatomy: head, step strip, one notice slot, one field column, sticky foot | [5g.5](#5g5-overlays-and-layering) |
| MUST | Stacks: at most three layers, two visible; results return chosen and marked "Added"; Escape closes the top | [5g.5](#5g5-overlays-and-layering), [Overlays](#overlays-every-drawer-dialog-and-sheet-dims-the-page-owner-14-nov) |
| MUST | Flows with drafts never ask on close; forms without drafts ask inside the overlay | [5g.5](#5g5-overlays-and-layering), [Confirming](#confirming-one-rule) |
| MUST | Each layer is a named modal dialog; focus in, back to the opener on close; ⌘↵ and ⌘[ act on the top layer | [5g.5](#5g5-overlays-and-layering) |
| MUST | Drawers open from the inline end (left in Arabic); on phones they are full-height sheets and stacks push | [5g.5](#5g5-overlays-and-layering) |
| MUST | Anything with a visible result opens a live preview beside the drawer, no scrim over it | [5g.5](#5g5-overlays-and-layering) |
| MUST | Builders open as focus modals | [5g.5](#5g5-overlays-and-layering) |
| MUST | Menus open in one placement per kind, never over their button; phones get bottom sheets | [Where a menu opens](#where-a-menu-opens) |
| MUST | Tooltips hold names, hints and shortcuts only; never the only place information lives | [5g.5](#5g5-overlays-and-layering) |
| MUST | The info icon is `InlineHelp` beside its label; a lock is `LockedReason` | [5a](#5a-inline-help-the-info-icon) |
| MUST | The Assistant, Activity and Help share one docked slot; one open at a time | [The Assistant's fixed places](#the-assistants-fixed-places), [§4](#4-visual-rules) |
| MUST | Z-order: page, sticky bars, docked panels, drawers, dialogs, popovers and tooltips, toasts; screens never write `z-index` | [5g.5](#5g5-overlays-and-layering) |
| MUST | One modal layer takes input at a time; never open an overlay while another closes | [5g.5](#5g5-overlays-and-layering) |
| SHOULD | No overlay opens on page load unless the address asks for it, a blocking decision needs it (Update required) or it is the day's one What's New | [5g.5](#5g5-overlays-and-layering), [What's New](#whats-new-owner-29-nov-2026-aca-2859) |

**Forms**

| Tag | Rule | See |
| --- | --- | --- |
| MUST | One field look: 1 px edge, field fill, 4 px corners, 2 px focus ring; no raw `<input>` | [One field look](#one-field-look) |
| MUST | A visible label above every field; the placeholder is never the label; the hint under the field | [5g.6](#5g6-forms) |
| MUST | Required fields pass `isRequired` and carry no mark (no asterisk); an optional field says "(optional)" after its label | [5g.6](#5g6-forms) |
| MUST | Validate on blur and on Continue or Save, never on the first keystroke; re-check while fixing | [5g.6](#5g6-forms) |
| MUST | Errors under the field with icon and words, saying how to fix; form errors in a `Notice` under the header; focus the first field; never clear input | [5g.6](#5g6-forms) |
| MUST | Saving by kind: Your settings as you go with Undo; Academy settings on Save; editors autosave; drafts; plain forms on the primary | [5g.6](#5g6-forms) |
| MUST | Leaving a dirty page or drawer asks first | [Confirming](#confirming-one-rule) |
| MUST | One Picker, chosen by case: segments (2 to 4, the `SegmentedControl` of 5g.17), radio cards, plain list (up to 7), search (more than 7 or server), multiple, custom value | [Picker](#choosing-a-value-one-picker-chosen-by-case) |
| MUST | Picker rules: check at the end, start-aligned, 4 px gaps, icons only when all have one, no flag for a language, virtualised long lists, bottom sheet on phones | [Picker](#choosing-a-value-one-picker-chosen-by-case) |
| MUST | Picker states: counts, skeleton, search spinner, loading more, end of list, empty, no matches, error, offline, scroll fades, multiple mode, field states | [Picker](#choosing-a-value-one-picker-chosen-by-case) |
| MUST | No raw `<select>`, HeroUI `Select` or `NativeSelect` (lint) | [Picker](#choosing-a-value-one-picker-chosen-by-case) |
| MUST | A choice whose result can be seen is picture choice cards (2 to 4 options) | [Picture choices](#choosing-how-something-looks-picture-choices) |
| MUST | Dates and times from HeroUI date and time fields; never a browser input; display in the person's formats and the academy's zone | [5g.6](#5g6-forms), [§3](#3-choosing-a-component-stop-at-the-first-that-fits) |
| MUST | Money in minor units through `formatMoney` with the currency code; currencies never added | [5g.6](#5g6-forms) |
| MUST | Phone numbers and emails left to right and isolated; masked where the PII table says | [5g.6](#5g6-forms) |
| MUST | Uploads through the Pro dropzone with types, size, progress, scan state and retry; private files only | [5g.6](#5g6-forms), [§3](#3-choosing-a-component-stop-at-the-first-that-fits) |
| MUST | One rich text editor for more than a line in every product app: the platform `RichTextEditor`, never another editor library (TipTap, ProseMirror …); text messages and push stay plain with a counter | [5g.6](#5g6-forms), [5f](#5f-owner-decisions-on-every-surface-13-and-14-nov-2026) |
| MUST | Inputs 16 px on phones; the keyboard never hides the field or the primary | [5g.6](#5g6-forms) |
| SHOULD | About 8 fields a step; correct `autocomplete` and keyboard types | [5g.6](#5g6-forms) |
| MUST | Settings show the result, never a provider dropdown | [5f](#5f-owner-decisions-on-every-surface-13-14-and-15-nov-2026) |
| MUST | Settings rows from the settings registry; a default with a personal twin shows `AudienceNote` | [§3](#3-choosing-a-component-stop-at-the-first-that-fits) |

**Data display**

| Tag | Rule | See |
| --- | --- | --- |
| MUST | Record lists are `ResourceTable` (card list on phones, `ListScreen` on mobile); fixed tables are `SummaryTable` | [5g.7](#5g7-data-display), [§3](#3-choosing-a-component-stop-at-the-first-that-fits) |
| MUST | A sheet typed row by row is a data-entry table: HeroUI `Table`, one labelled input per row, Enter and arrow-down move down the column, a totals row, light and dark | [5g.7](#5g7-data-display) |
| MUST | Page sizes 10 / 20 / 50 / 100; widths, order, page, search, filters and sort remembered | [5g.7](#5g7-data-display) |
| MUST | Record lists page; feeds load more on scroll with a "Load more" button | [5g.7](#5g7-data-display) |
| MUST | Sortable headers show direction with an arrow and `aria-sort` | [5g.7](#5g7-data-display) |
| MUST | One Filters control with a count, removable chips, "Clear all" | [5g.7](#5g7-data-display) |
| MUST | Search filters as you type (250 ms) and says what it searched | [5g.7](#5g7-data-display) |
| MUST | Bulk bar with the count, "Select all N", actions, "Ask about these N"; destructive bulk confirms with the count | [5g.7](#5g7-data-display) |
| MUST | Export as a menu item under permission; large exports run as jobs | [5g.7](#5g7-data-display) |
| MUST | Names truncate at their end with the full text available; numbers, money, dates and buttons never truncate | [5g.7](#5g7-data-display) |
| MUST | Cards: one target when the card is a link, no button inside it, equal heights in a row | [5g.7](#5g7-data-display) |
| MUST | Stat tiles are `Kpi` / `KpiGroup`; change chips name their comparison; "No figures yet", never 0; whole units; one spoken sentence | [5g.7](#5g7-data-display) |
| MUST | Charts from HeroUI Pro with token colours, a worded legend, time left to right, and "Show as table" | [5g.7](#5g7-data-display) |
| MUST | Maps through `LazyVenueMap`, pins are places never homes, attribution, a list beside the map | [5g.7](#5g7-data-display) |
| MUST | Loading skeleton, refreshing keeps data, empty (what, why, action), filtered empty, error with next step, no access, partial, offline, module off | [5g.7](#5g7-data-display), [§5](#5-behaviour-every-screen-has) |
| MUST | Status as `LifecycleChip` / `EligibilityChip` / `AttentionChip`: icon and word, never colour alone | [§3](#3-choosing-a-component-stop-at-the-first-that-fits), [§4](#4-visual-rules) |
| MUST | Every record page has the same `ActivityTimeline` with the staff comment box | [The record timeline](#the-record-timeline) |
| MUST | Instant writes patch the cache with `optimisticUpdate` | [§5](#5-behaviour-every-screen-has) |
| MUST | Message bubbles: derived pictures, voice on Play, link cards, ticks with words, queued and refused states | [§5](#5-behaviour-every-screen-has) |

**Feedback**

| Tag | Rule | See |
| --- | --- | --- |
| MUST | Toasts through `notify`: 4 s success and info, 6 s warning, danger until dismissed; bottom centre; results only, except the new-version toast | [5g.8](#5g8-feedback), [Notices](#where-a-notice-may-appear), [App updates](#app-updates-owner-29-nov-2026-aca-2860) |
| MUST | A toast's close sits inside it: an "Esc" keycap (an X on touch) named "Dismiss"; Esc closes the newest toast before the dialog under it | [Feedback](#feedback-toasts-alerts-and-notices-owner-ok-19-nov-2026) |
| MUST | One notice per level (app strip, page, section, overlay, field, toast, Activity); the more severe stays | [Notices](#where-a-notice-may-appear) |
| MUST | One app-strip slot: the most severe true banner, decided once per page visit, painted at once from the kept answer | [App strip](#the-app-strip-one-slot-most-severe-first) |
| MUST | System status: one banner from the edge's status file, second in the strip order; the localised line for the report's stage first, the posted title only as secondary text; icon, state word and line, never colour alone; closable per report and state | [System status banner](#system-status-banner-aca-2938) |
| MUST | Video analysis output the server marks `sample` shows the "Sample result" notice (`SampleResultNotice`, console and mobile): neutral, the flask, title and one line, never colour alone; a screen never works the mark out itself | [Sample results](#sample-results) |
| MUST | Every video analysis output processed outside Qatar (Doha), assistant answers built from it included, shows "Analysed on secure servers in the EU" (or "in the US") from the server's `processedIn` (`ProcessedInNotice`, console and mobile): neutral, the map pin then the place in words (the processing-location rule, see Flags), title and one line; Doha, the demo engine and a run that has not succeeded show nothing | [Processing location](#processing-location-video-analysis) |
| MUST | Notices are `Notice`: icon and soft tint, one sentence and one action; blocking notices cannot be dismissed | [§3](#3-choosing-a-component-stop-at-the-first-that-fits), [Notices](#where-a-notice-may-appear) |
| MUST | Progress is the speed bar with its value as text; long work says where it is in words | [5g.8](#5g8-feedback) |
| MUST | The last step of a drawer or wizard is `SuccessState`; it closes itself only when nothing failed | [Success state](#the-last-step-one-success-state) |
| MUST | Guided journeys show done, to finish, current, upcoming from `stepState` | [Guided journeys](#guided-journeys-four-step-states) |
| MUST | Confetti once, at the end of a guided journey only | [5c](#5c-celebration-confetti-once) |
| MUST | No sound except the desktop app's first-run welcome | [§4](#4-visual-rules) |
| MUST | Set-up mode is one app strip; the set-up guide floats from the rail footer | [5f](#5f-owner-decisions-on-every-surface-13-14-and-15-nov-2026) |
| MUST | What's New: one source in Ops; only what is true for the person (role, products, add-ons, flags); once per release after any other dialog, at most one a day; never on the kiosk, the check-in station or in a live session; closing it any way marks the release seen on every device | [What's New](#whats-new-owner-29-nov-2026-aca-2859) |
| MUST | What's New: one update is a dialog (words at the start, media at the end, a deep link and "Read the guide"); several are cards ("2 of 3", Skip all); steps are a slider; the history is under Help; the phone swipes cards in a sheet; never words inside a picture | [What's New](#whats-new-owner-29-nov-2026-aca-2859) |
| MUST | App updates: one Ops control per app and platform; a soft prompt for a newer version (web toast, desktop "Restart to update", phone banner); "Update required" only below the minimum supported version, drafts saved first | [App updates](#app-updates-owner-29-nov-2026-aca-2860) |
| MUST | An update never interrupts a payment, a check-in, a register, a live session or a form being sent; the prompt waits and the screen says so | [App updates](#app-updates-owner-29-nov-2026-aca-2860) |

**Content**

| Tag | Rule | See |
| --- | --- | --- |
| MUST | Plain, short, sentence case; you and your; one sentence then one action | [§6](#6-copy) |
| MUST | Errors say what is wrong and how to fix it; switches read true when on; one word, one meaning | [§6](#6-copy) |
| MUST | No emoji, exclamation marks, em dashes, filler or lorem ipsum; fictional sample data | [§6](#6-copy) |
| MUST | Sport and level words from `sport(key)`, `terminology()` and the scope tree; never hard-coded | [§6](#6-copy) |
| MUST | Latin digits, thousands separators, tabular figures; "14 Nov 2026", "16:40", "AED 1,250" | [5g.9](#5g9-content), [5g.6](#5g6-forms) |
| MUST | Plurals through the i18n plural rules; never glued sentences | [5g.9](#5g9-content) |
| MUST | Every string in en, ar and ru; room for 30 % longer text | [5g.9](#5g9-content) |
| MUST | Logical properties only; mixed content isolated; physical only with a reason | [5g.9](#5g9-content) |
| MUST | A listed legal or consent key in the approved English is drawn through `useTn` / `<T>`, marked `lang="en" dir="ltr"`; never bidi characters in a string | [5g.9](#5g9-content) |
| MUST | No annotations on product screens or screen boards | [5f](#5f-owner-decisions-on-every-surface-13-14-and-15-nov-2026) |
| SHOULD | Assistant wording per the AI voice guide; Arabic terms per the glossary | [§6](#6-copy) |

**Accessibility**

| Tag | Rule | See |
| --- | --- | --- |
| MUST | WCAG 2.2 AA everywhere; text 4.5:1, large text, icons, edges and rings 3:1, in both themes and every academy | [5g.10](#5g10-accessibility) |
| MUST | Visible 2 px focus ring, never removed; focus order follows the visual order; focus moves predictably | [5g.10](#5g10-accessibility) |
| MUST | Everything works by keyboard; nothing depends on dragging | [5g.10](#5g10-accessibility) |
| MUST | Accessible names on every pressable; decorative art hidden; landmarks; headings in order; polite live regions | [5g.10](#5g10-accessibility), [§5](#5-behaviour-every-screen-has) |
| MUST | Targets 44 px on touch, 24 px on desktop | [5g.10](#5g10-accessibility) |
| MUST | Reduced motion, reduced transparency and more contrast honoured | [5g.10](#5g10-accessibility), [5g.11](#5g11-motion) |
| MUST | 200 % zoom on the web; largest text size on mobile with nothing clipped | [5g.10](#5g10-accessibility) |
| MUST | Time limits pause and stop; nothing flashes | [5g.10](#5g10-accessibility) |
| MUST | AI changes are announced, focus moves predictably, AI content carries the mark and words | [AI accessibility](#accessibility-of-ai-content-plan-10-item-10) |
| MUST | An AI line that states a fact shows its source numbers; a line with none shows the "No source" marker (icon and words); the Sources list sits under the answer; numbers only from the server's citations | [Sources in AI answers](#sources-in-ai-answers-aca-1399) |
| MUST | An AI key is write-only (never shown, no reveal); the key screen and the Ops switch show results and the server's reasons, a Test is one small call on a press with its cost | [AI provider screens](#ai-provider-screens-the-ops-switch-and-an-academys-own-key-aca-1399) |
| MUST | An answer in a chat app comes from the one channel kit (WhatsApp buttons or a list, Telegram keyboard, Apple list picker, the email kit) within the provider limits and with first names only; the Settings > AI preview is drawn from the same kit with no controls | [Channel previews](#channel-previews-aca-2731) |
| MUST | The Help Centre Assistant lives in the search dialog, answers from the public help pages only, shows no answer without its cited pages, and has no entry point while it is off | [Help Centre Assistant](#help-centre-assistant-aca-2732) |

**Motion**

| Tag | Rule | See |
| --- | --- | --- |
| MUST | Durations and easing from the motion tokens only; transform and opacity only, no layout animation | [5g.11](#5g11-motion), [§4](#4-visual-rules) |
| MUST | Mobile uses interruptible springs, except linear progress | [§4](#4-visual-rules) |
| MUST | Under reduced motion everything is 0 ms except sprint and sweep at 120 ms; nothing counts, slides, tilts or loops | [5g.11](#5g11-motion) |
| MUST | Nothing loops except real progress, the AI streak, a landing product demo while on screen and a What's New clip while its dialog is open, with its pause button (the loop rule; mobile also: live pulse, story or clip progress); motion never carries meaning alone | [5g.11](#5g11-motion), [5i](#5i-mobile-the-look), [What's New](#whats-new-owner-29-nov-2026-aca-2859) |
| MUST | Landing demos and reveals start by the one in-view rule (`useDemoInView`: 25 % of the element or 200 px, never on mount); a looped demo shows its first change within 1.5 s and pauses on hover, focus, a hidden tab and off screen | [5g.11](#5g11-motion) |
| MUST | Landing motion comes from the one kit (`components/land/kit/motion-kit.tsx`); no private `IntersectionObserver`, `setInterval` loop or motion-library import (the oxlint guard) | [5g.11](#5g11-motion) |
| MUST | AI motion: only the streak and one edge sweep | [§4](#4-visual-rules) |
| MUST | Carousels reserve a fixed box, change every 5 to 7 s with progress tied to tabs, pause on hover, focus and off screen, at most 6 slides; reduced motion shows slide one with manual tabs | [5g.11](#5g11-motion) |
| MUST | The logo handover plays once per academy per device and never blocks | [5b](#5b-logo-handover) |

**Theming**

| Tag | Rule | See |
| --- | --- | --- |
| MUST | Light, dark and "Match device"; every screen works in both and inside any academy's colours | [5g.12](#5g12-theming-and-platforms) |
| MUST | Academy theming comes from `packages/figentra/theming`; never compute a colour in a screen | [§1](#1-sources-of-truth-in-order) |
| MUST | The academy's look loads before the first paint | [5f](#5f-owner-decisions-on-every-surface-13-14-and-15-nov-2026) |
| MUST | Presets never change status colours, the AI lime, keylines, corners or fonts; academies never choose corners | [5g.12](#5g12-theming-and-platforms) |
| MUST | AI is shown by one mark and one edge in brand lime; never a sparkle, purple or a glow | [§4](#4-visual-rules), [5f](#5f-owner-decisions-on-every-surface-13-14-and-15-nov-2026) |
| MUST | The Assistant has fixed places per page type; what it would send or change is a draft | [The Assistant's fixed places](#the-assistants-fixed-places) |
| MUST | One shared Assistant widget on every host: one launcher in the host's fixed place, one panel, seven states (closed, open, page context, streaming, approve in the app, error, offline); signed out it answers from public pages only | [The shared Assistant widget](#the-shared-assistant-widget-aca-2942) |
| MUST | AI-made text carries the AI draft label until a person edits or approves it | [§4](#4-visual-rules) |
| MUST | Assistant answers render only the fixed block catalogue, never model markup | [Assistant answers](#assistant-answers-blocks-questions-approvals) |
| MUST | A card inside an outside assistant (MCP Apps) is a Stackra-parts bundle that draws only the tool's own result, never a control that approves | [Cards inside outside assistants](#cards-inside-outside-assistants-mcp-apps-aca-2727) |
| MUST | AI moves around the app only through catalogued UI actions and guide anchors | [AI-driven changes](#ai-driven-changes-and-guides-adr-0037-plan-ai-full-scope-6-15) |
| SHOULD | New design work uses the approved dark, lifted surfaces | [5g.12](#5g12-theming-and-platforms) |

**Media**

| Tag | Rule | See |
| --- | --- | --- |
| MUST | One set of frames by what is shown (browser, desktop window, iPhone, generic Android, tablet, email, stage, none) | [Frames](#frames-how-a-screen-is-presented-owner-14-nov) |
| MUST | Frames are shared components with real screens inside; the hardware never mirrors | [Frames](#frames-how-a-screen-is-presented-owner-14-nov) |
| MUST | iPhone frames show the iOS 26 chrome: floating liquid glass tab bar, collapsing large title, system glass sheets; plain under reduced transparency; Android uses Material 3 bars, no glass | [Frames](#frames-how-a-screen-is-presented-owner-14-nov) |
| MUST | Every product picture on the landing, captured or hand-built, answers a press (segments and tabs switch, switches flip, rows open their detail, other pressables show the example note); local state only; resets after 20 s idle; a picture that cannot answer is drawn without controls | [Frames](#frames-how-a-screen-is-presented-owner-14-nov) |
| MUST | Frame polish: true proportions and screen radius, thin titanium bezel, slim side buttons, true Dynamic Island, home indicator or gesture bar, 9:41 status bar, one two-layer shadow, no glare, content clipped to the corners | [Frames](#frames-how-a-screen-is-presented-owner-14-nov) |
| MUST | Images and video reserve their box (no layout shift) | [5g.13](#5g13-performance-that-the-person-feels) |
| SHOULD | Images sized for their slot, WebP, lazy below the fold | [5g.13](#5g13-performance-that-the-person-feels) |
| MUST | The player card is a real flip card (a crossfade under reduced motion) | [5f](#5f-owner-decisions-on-every-surface-13-14-and-15-nov-2026) |
| MUST | Coach Studio v2 frame: header, tool rail, context bar, the to-scale board, session strip, side panel | [Coach Studio v2](#coach-studio-v2-studiolayoutv2) |

**Platforms**

| Tag | Rule | See |
| --- | --- | --- |
| MUST | Web: one lazy chunk per route behind a skeleton; links out with `noopener` and the new-tab mark | [5g.12](#5g12-theming-and-platforms) |
| MUST | Desktop app: app feel under `html[data-desktop]`, no white flash, one title-bar row (window buttons, sidebar toggle, Back, Forward, History, tabs), links out in the system browser | [Desktop shell feel](#desktop-shell-feel), [Desktop window chrome](#desktop-window-chrome-owner-29-nov-2026-aca-2858) |
| MUST | Desktop first-run welcome: one pattern, opening at most three seconds, skippable, permissions asked only with a reason | [§4](#4-visual-rules) |
| MUST | Email: one surface edge to edge below 600 px, one centred card from 600 px, never a card on a band; phone layout is the inline default | [5g.12](#5g12-theming-and-platforms) |
| MUST | Email: compact header (mark and name in one row, at most 56 px) on the same surface; no dark block in the light scheme | [5g.12](#5g12-theming-and-platforms) |
| MUST | Email: the button fallback is one small line with the host and path as the link text, never the button's words again | [5g.12](#5g12-theming-and-platforms) |
| MUST | Mobile: native stack headers, `NativeTabs`, `formSheet`, pull to refresh | [5g.12](#5g12-theming-and-platforms) |
| MUST | Haptics through `@/lib/haptics`, always with a visible change | [5g.12](#5g12-theming-and-platforms) |
| MUST | Safe areas on every edge; platform menus drawn by the platform | [5g.12](#5g12-theming-and-platforms) |
| MUST | Safe areas measured: top 59 pt, bottom 34 pt with the tab bar 8 pt above and the last row clear of it; Android 24 dp / 16 dp; boards draw them | [5g.12](#5g12-theming-and-platforms) |
| MUST | Scroll edge effect: a glass blur with a fade under the status bar, the collapsed title and behind the tab bar only while content scrolls under them; solid under reduced transparency; one scrolled board per flow | [5g.12](#5g12-theming-and-platforms), [Frames](#frames-how-a-screen-is-presented-owner-14-nov) |
| MUST | Privacy cover on special-category screens; the app-switcher snapshot hides them | [5g.12](#5g12-theming-and-platforms) |
| MUST | Mobile offers "Open in console" for what it does not handle | [5g.12](#5g12-theming-and-platforms) |
| MUST | Full-screen editors (Website editor) reuse the 5d frame | [5d](#5d-full-screen-editors-with-a-live-preview-the-website-editor) |

**Performance**

| Tag | Rule | See |
| --- | --- | --- |
| MUST | The console first load stays inside its locked gzip budget; heavy parts load lazily | [5g.13](#5g13-performance-that-the-person-feels) |
| MUST | Until 16 Dec 2026 a train that grows the console's deploy-like total cuts as much in the same train (no-growth rule) | [5g.13](#5g13-performance-that-the-person-feels) |
| MUST | The landing keeps its Lighthouse budgets | [5g.13](#5g13-performance-that-the-person-feels) |
| MUST | No layout shift; a press answers within a frame; long lists virtualise | [5g.13](#5g13-performance-that-the-person-feels) |

**Privacy in the interface**

| Tag | Rule | See |
| --- | --- | --- |
| MUST | Masked values stay masked; a reveal asks a reason and says it is logged | [5g.14](#5g14-privacy-in-the-interface) |
| MUST | Special-category data never in notifications, previews, other families' lists, AI answers, URLs or analytics; not cached | [5g.14](#5g14-privacy-in-the-interface) |
| MUST | No access is a plain state that says who can see it | [5g.14](#5g14-privacy-in-the-interface) |
| MUST | No child's name or person-linked amount in a push, URL, analytics event or promotion | [5g.14](#5g14-privacy-in-the-interface) |
| MUST | Avatars are never a likeness and never derived from personal data | [§4](#4-visual-rules) |
| MUST | Replays and analytics masked and off on medical and safeguarding routes | [5g.14](#5g14-privacy-in-the-interface) |
| MUST | Desktop Names hidden (View › Hide names, the title-bar chip, on by itself while locked): the window's chrome shows a record's kind, never a person's name; the page is unchanged | [Desktop window chrome](#desktop-window-chrome-owner-29-nov-2026-aca-2858), [5g.14](#5g14-privacy-in-the-interface) |
| MUST | A context menu on a special-category record: today's allowed actions only; no copy, new tab or window, bulk, Assistant, export or print; Open says the read is logged | [Context menus](#context-menus-owner-29-nov-2026-aca-2857), [5g.14](#5g14-privacy-in-the-interface) |
| MUST | Link previews: absolute `og:image` and `twitter:image` per host; our cards are 1200 x 630 PNG with size and alt, `summary_large_image`, one per language, smoke-checked | [5g.15](#5g15-link-preview-cards) |
| MUST | Public links through our short-link engine (tracked, QR, no personal data in a slug or parameter); secret or personal links (invites, sign-in, recovery, pay, messages about a child) as untracked expiring codes on our own host; files as signed URLs | [5g.16](#5g16-links-one-rule-adr-owner-23-nov-2026) |
| MUST | No outside shortener; no click or open tracking or tracking parameter on a transactional, auth or child message link (`check-links`) | [5g.16](#5g16-links-one-rule-adr-owner-23-nov-2026) |

**Enforcement**

| Tag | Rule | See |
| --- | --- | --- |
| MUST | Lints: `check-platform`, `check-info-icons`, `check-pickers`, `check-cursors`, `check-rtl`, `check-illustrations`, `check-state-illustrations`, `check-ai-mark`, `check-links`, the corner ratchet | [§7](#7-how-it-is-enforced) |
| MUST | Tests: contrast pairs, field edges, density tokens, axe and RTL projects; budgets on every build | [§7](#7-how-it-is-enforced) |
| MUST | Every UI PR carries its checklist and passes `platform-reviewer`; a MUST breach is a BLOCK | [§7](#7-how-it-is-enforced) |
| MUST | Briefs name this file; owner decisions are written here the same day; boards follow it | [top](#ui-standard--one-look-across-every-surface) |

## 1. Sources of truth (in order)

1. **Brand** — `packages/academorix/brand` (`README.md`, `LOGO.md`, `tokens.css`, `native.css`,
   `patterns.css`, `assets/logos`, `illustrations.ts`, `illustrations.css`, `ai-mark.ts`, `ai.css`, `pictograms.ts`,
   `sport-patterns`, `card-frames`). Generated from the brand kit; never hand-edit the token files.
2. **Academy theming** — `packages/figentra/theming` turns an academy's colour into the full token set
   (oklch scales, light + dark, AA contrast gate). Never compute colours in a screen.
   How the theme is built, who owns which variable and how to add one: `apps/academorix/docs/src/internal/standards/theming.md`. The
   theme file generated here is what the apps load, and it overrides the brand file's roles.
3. **This file.**
4. **Console UX decisions** — `apps/academorix/docs/src/internal/specs/051-console-canonical-ux-ia/design.md` (D1–D17) and
   `apps/academorix/docs/src/internal/standards/console-pr-checklist.md` (copy into every console PR). Console patterns: `apps/academorix/docs/src/internal/standards/console-conventions.md`.
5. **Mobile** — `apps/academorix/docs/src/internal/specs/054-mobile-staff-mode/design.md`, AGENTS.md rules 6–7.
6. **Component docs** — the `heroui-pro` and `heroui-native-pro` MCP servers (`get_component_docs`)
   and the skills `heroui-react`, `heroui-react-pro`, `heroui-native`, `heroui-native-pro`,
   `heroui-pro-design-taste`. Look the component up before using it; never guess its API. For a console base
   component copied from Stackra, the `NOTICE` of the package that holds the copy names its source path and commit;
   read the source there, never through an `@stackra/*` import.

### Redesigns: design first (ACA-2324)

CTO decision on the owner's "for all revamp or redesign we need to sync with the artifacts first" (26 Nov 2026).

- **MUST** Every redesign is designed before it is built. A redesign is a full page, a new section or band, a new
  visual style or new motion, on the landing or any other surface.
- **MUST** The design is made in the Academorix product artifact by the design lane (on Opus), following this file.
  Its link goes on the issue.
- **MUST** Until that link is there, the issue carries the label `needs-design`, and no build lane picks it up. The
  build follows the agreed design; where the design and this file disagree, this file wins and the design is redrawn.
- **MAY** Pure fixes build directly without a design: a broken or misplaced element, wording, a state, an
  accessibility fix, and decisions already written here (for example the landing's phone menu and phone footer).

## 2. One stack per surface

| Surface | Components | Styling | Never |
| --- | --- | --- | --- |
| Console + desktop (`apps/academorix/console`, `apps/academorix/ops`) | Console: `@heroui/react` v3 + `@heroui-pro/react`, wrapped by `components/platform/*`, plus the base components copied from Stackra one at a time under ADR 0052 (see "Base components" below); Ops: `@heroui/react` v3 + `@heroui-pro/react` | Tailwind v4, tokens from `styles.css` / brand `tokens.css` | another UI kit, raw `<table>`/HeroUI `Table` for lists, inline styles for colour, Stackra's own theme (`@stackra/tokens/themes/*`) |
| Shared console parts (`packages/platform/console-kit`, `@academorix/console-kit`) | the product-neutral parts every web console uses (console, Oversight, Ops): the list order and the record pager, the media queries, icon buttons, empty states, status chips, inline help, the page frame and headers today (their words through `ConsoleKitProvider`), then the table, filter and state parts as they move one at a time (ACA-1292); an app keeps only a thin wrapper for routing or its own API | HeroUI v3 + HeroUI Pro, tokens from `@academorix/theming`; text through props or `@academorix/i18n` keys | Refine or routing, `@academorix/domain` / `@academorix/api`, product words, a second copy of a kit part in an app |
| Academorix parts of the console and Ops (`packages/platform/web-ui`, `@academorix/web-ui`) | the parts both apps draw, written once: the lockup today, then the auth frame, boot splash, tone chip, password and code fields and the Ops parts that do a console part's job, one per commit (ACA-1252; list in its `AGENTS.md`) | HeroUI v3 + HeroUI Pro, `@academorix/brand` tokens; the console's behaviour kept, a prop added where Ops needs one | `@stackra/ui`, a local twin left in either app |
| Product apps on a path of the academy host (`apps/venue` at `/venue/*`, `apps/website-editor` at `/website/*`; ADR 0079 and its amendment; section 5k) | the console's stack: `@stackra/ui` base components themed by the same bridge, `@heroui/react` v3 + `@heroui-pro/react`, shared parts from `@academorix/web-ui` and `@academorix/console-kit` | Tailwind v4, `@academorix/brand` tokens and the academy theme from `@academorix/theming`, the console's fonts | a local copy of a console part, an import from `apps/academorix/console`, a look of its own |
| Landing (`apps/academorix/landing`) | `@heroui/react` + `@heroui-pro/react` | brand `tokens.css`, `patterns.css` | a different type scale or palette from the console |
| Academy sites (`apps/sites/sites`, the v3 renderer, `<slug>.academorix.com`) | none: library-free, server-rendered plain markup (page weight, no extra hydration; CTO 27 Nov 2026, ACA-972 closed as superseded) | the look comes from `@academorix/theming/site`: its tokens and compound CSS (`css/site/*.css`, imported in place by `styles/v3` and inlined by `scripts/build-css.mjs`; ACA-989, ACA-991), which is how the sites meet rule 11 ("brand package and theming tokens only") | HeroUI or HeroUI Pro, Tailwind, any other UI kit or client component library, a sites-local copy of a part the theming package has |
| Help Centre (`apps/academorix/docs`, help.academorix.com) | Fumadocs UI (layout, search, sidebar, callouts, cards) + MDX articles | every `--color-fd-*` mapped to brand `tokens.css` + theming `theme.css` in `styles/globals.css`; brand fonts from `@fontsource`; brand wordmark and illustration set | Fumadocs' own colour presets (`neutral.css` …), hex values, another icon or illustration set, analytics or cookies |
| Mobile (`apps/academorix/mobile`) | `heroui-native` + `heroui-native-pro` | Uniwind, tokens from `global.css` / brand `native.css` | web components, hard-coded colours, custom pickers when Pro has one |
| Screen embedded in Shopify's admin (`packages/integrations/shopify/academorix-app`) | Shopify's own kit (Polaris web components with App Bridge), never a hand-made set (written exception, section 5j) | Shopify's own tokens; our words come from the catalogue | HeroUI or our tokens redrawing Shopify's parts, a hand-made button or card |
| Email + PDF | `@academorix/emails`, `packages/figentra/pdf` | `@academorix/theming/email` hex palette, brand fonts; email in a light and a dark scheme (`apps/academorix/docs/src/internal/standards/emails.md` "Light and dark"), one surface on phones (5g.12 "Email") | live web fonts in email, a colour without a scheme hook, text on a locked (gradient) ground, a text colour on a brand ground that is not picked by contrast, a card inside a band, a dark block in the light scheme |

### Help centre visuals

Help Centre style v2 (owner approved 29 Nov 2026; `STYLE-PROPOSAL.md` of the help v2 boards). These five
rules replace the 26 Nov guide-frame rule for articles; the build is `apps/academorix/docs` (Fumadocs notebook layout,
stock parts restyled through theme tokens and one help stylesheet, `src/styles/globals.css`).

- **MUST Help figure.** Every picture in a help article is a real capture on the stage: the `surface` panel
  with one `border` edge, 16 px corners and the faint dot grid, padded 24 px at the top and the inline start.
  Inside it the fragment wears the calm frame (14 px corners, a hairline ring, soft stacked shadows) at scale
  1, starts at its own first line and bleeds off the stage's bottom and inline-end edges, cut straight there.
  Under it the caption: the three slanted bars, a bold line, then a muted line, in the reader's language. No
  illustration or pictogram stands in for a capture, no browser bar (unless the address is the point), never a
  picture of another product. Captures come from the screenshot pipeline (ACA-2688), one per language and
  theme, from the sample academy only; a region crop is named in `apps/academorix/docs/src/constants/shots.catalogue.json`. The MDX
  part is `<Figure>`; cards, search thumbnails and the 404 keep the 16:9 guide frame, and the Popular and New
  lists stay in `apps/academorix/docs/src/functions/guides.function.ts` ("Popular" is an editor's list: the Help Centre keeps no analytics).
- **MUST Code panel.** A developer page shows request and response in one Night panel, in both themes (in dark
  it is the raised dark surface): a file-tab head (curl, JavaScript), a flat Copy with its icon, muted line
  numbers, the method or command in `volt` bold, strings in a soft lime, comments muted italic, and "RESPONSE"
  as a small tracked mono label over a hairline with the status chip (icon and word, "200 OK"). Inline code in
  an article sits in a light well: `surface-secondary` inside the surface, Geist Mono 14 px, a flat Copy.
- **MUST API method tag and endpoint bar.** A method tag is a mono tag with 4 px corners, neutral for every
  method (the word carries the method); only DELETE takes the danger tint, because it destroys. Never a colour
  per method, never lime (lime means chosen). The endpoint bar is one line on the surface: the method tag, the
  path in mono, then "Needs" and the permission key at the inline end.
- **MUST Numbered step.** A step opens with the eyebrow "STEP n" in `mark` (the accent in dark), Barlow
  Condensed italic 800 capitals after the slanted tick, over an H3 and the step's text. No circles, no numbered
  discs, no vertical rail. In Arabic the eyebrow follows the Arabic display rule (Changa, upright, no
  capitals, Latin digits) and the tick mirrors.
- **MUST Reading progress in "On this page".** The list is muted; the current heading is bold foreground with
  no tint and no line. Under the list a 2 px track (filled in `mark`, the accent in dark) and "n % read", the
  number in Latin digits. On a phone the list folds into one card with "n of m" and the same progress line.

### Help Centre Assistant (ACA-2732)

An Assistant on help.academorix.com that answers from the public Help Centre articles only, never from records,
with no sign-in. Board: `help-canvas` "HelpSearch" frame 4 ("Ask the Assistant, help pages only"), with the top
bar's "Ask the Assistant" on the article boards. Code: `apps/academorix/docs/src/components/search-dialog/search-dialog.tsx`,
`assistant-answer.tsx`, `assistant-button.tsx`; backend `services/academorix/assistant/src/modules/ai_consent/functions/docs-help.ts`.

- **MUST** It shows only while the backend has it on (`ai.publicHelp` and `ai.publicHelp.docs`, read through
  `GET /api/assistant`); off, there is no button, no row and no Assistant view: the search is exactly the search.
- **MUST** One place: the search dialog. A typed search offers "Ask the Assistant, help pages only" with the typed
  words, after the results (first when the dialog was opened from the top bar's "Ask the Assistant", which opens
  it on the Assistant with a line saying what to type). Only choosing that row sends anything; the search itself
  stays in the browser. The answer replaces the list in the same dialog; typing again goes back to the results;
  Back does the same.
- **MUST** The answer view, top to bottom: the AI mark and "Ask the Assistant" as its heading; "Asking about" and
  the question (isolated with `bdi`); while it works, the mark streaks and "Looking through the help pages…" is a
  polite status; then "Written by Academorix AI from the Help Centre" with the mark, the answer, "From these pages
  · n" and its rows, the privacy line ("Answers come from the public help pages only, never from your academy's
  records. Don't type a child's name, contact details or health details."), Back and "Contact support instead"
  (quiet `.help-button`s, never the lime action).
- **MUST** The answer is plain text drawn as React elements: no markup, link or picture the model wrote. Its source
  numbers follow "Sources in AI answers": numbered by the server in the order first cited, drawn right after the
  words they support (`.help-cite`: 18 px, the 4 px control corner, the secondary surface with one border edge,
  Geist Mono 11 px tabular, a 24 px hit area, hover / pressed / focus states), named "Source {n}: Help Centre page,
  {title}" (Arabic with the Arabic comma). Pressing a number takes the selected look and lights and focuses its row.
- **MUST** "From these pages" rows are the server's cited pages, each a `.help-row` link at 44 px to the page in the
  reader's language (an untranslated page shows the English one there, as everywhere on the site): the number, the
  page title and an arrow that mirrors right to left; following one closes the dialog. No new-tab mark: the pages
  are on this site.
- **MUST** An answer that cites no page is never shown: the view says the help pages don't answer yet and offers
  search and support. A declined question (health, injuries, safeguarding, an email address or a phone number)
  shows the server's fixed line in the reader's language; over the hourly limit and unavailable each have their
  own line. None of these show "Written by Academorix AI".
- **MUST NOT** Helpful / Not helpful buttons: the board draws them, but the Help Centre keeps no analytics and no
  store, so a vote would go nowhere. They wait for a place that keeps them (counts only).
- **Our own assistant, not the kit.** The Help Centre view stays on `@academorix/assistant` and the Help Centre's own
  parts (Fumadocs, section 2) with the shared rules above, per ADR 0083: one answer in the search dialog, numbered
  citations, Turnstile. It does not move onto the Stackra chat kit's renderers (`@stackra/ai` is not pinned in the
  docs Worker; ACA-2732, closed 1 Dec 2026).

### Base components: copied one at a time (console; ADR 0052 decision 3)

The console never depends on `@stackra/*`. When Stackra's design system has a base component we want, we copy that one
component into our own package and own it from then on (CTO, 29 Nov 2026, ACA-2857). ADR 0052 decision 2 allows no
`package.json` entry, private registry or generated output for `@stackra/*`; decision 3 lets a copied file stand when its
source path, commit and licence are named in the receiving package's `NOTICE`; decision 4 means we never take Stackra's UI
library as a whole. ADR 0071 (base components from `@stackra/ui`) is only Proposed and nothing here relies on it. Taking
Stackra as a dependency (path B) is the owner's call, not a build lane's.

- **One component at a time.** A component is copied only when a screen needs it and no platform primitive, HeroUI Pro
  or HeroUI component fits (§3). One component per commit, with its tests; never the library, a folder of it or a
  bulk replacement of the console's buttons and fields.
- **Where the copy lives.** In our UI package (`@academorix/web-ui` for a part both web apps draw; the console's
  `components/platform/*` for a console-only part). That package's `NOTICE` names each copy's source path, commit and
  licence. The context menu is the first (5g.4, "Context menus").
- **The look is ours.** A copy is edited to read our theme tokens (brand `tokens.css`, `@academorix/theming`), so no
  bridge stylesheet (`stackra-bridge.css`) stands between it and our theme, and Stackra's own theme
  (`@stackra/tokens/themes/*`) is never loaded. Stackra-only variants (`core`, `glass`) and the glass materials are not
  used (see "Glass, on the floating tier only").
- **HeroUI and HeroUI Pro stay the default.** Buttons, links, fields, checkboxes, switches and radios are HeroUI v3 until
  a copy replaces one by its own decision; charts, data grid, kanban, timeline, prompt input, stepper, KPI, sheet,
  drop zone and empty state stay HeroUI Pro.
- **Same rules as before.** Every rule in this file holds for a copy exactly as for the component it sits beside:
  accessible names (an icon-only button is `IconButton` with its `label`), states, RTL, light and dark.
- **No import, no dependency.** The console has no `@stackra/*` dependency and imports nothing from one (ACA-2863): the
  cards inside outside assistants took the few parts they drew (heading, text, chip, notice, figure, bar chart, table)
  as copies, with a `NOTICE`, and the bridge stylesheet and the catalogue pins are gone. `scripts/check-no-stackra.mjs`
  (part of the console's `lint`) fails on a `@stackra/*` entry in `package.json`, a `@stackra/*` import or a CSS
  `@import` / `@source` of one. A new need is copied the same way, one component at a time.
- **The mobile app is out of scope** (HeroUI Native stays).

## 3. Choosing a component (stop at the first that fits)

1. A platform primitive already in the app (`components/platform`, `components/dashboard/{crud,drawer,layout,flows}`; mobile `components/`).
2. In the console, a base component already copied from Stackra under ADR 0052 (see "Base components" in §2); never a new `@stackra/*` import.
3. A HeroUI Pro component (date/colour pickers, dropzone, stepper, KPI, charts, empty state, sheet, command).
4. A HeroUI component.
5. A composition of the above.
6. Only then a new primitive — in `components/platform/`, used by ≥ 2 screens, named in the PR body.

Fixed choices: lists → `ResourceTable` (mobile: a list that grows with the academy — roster, register,
schedule, messages, notifications, orders — is a virtualised `ListScreen` from `components/ui/screen`,
not `Screen` + `.map()`); fixed small tables → `SummaryTable`; a sheet typed row by row (a stocktake
count) → the data-entry table (5g.7); create/edit → `CreateFlow`
+ route drawers (narrow 560, standard 760, wide 1040, full: 5g.5; the old `sm` 440 goes with the revamp); the last step of a drawer or wizard → `SuccessState` (§5); toasts → `notify`; tips, inline notices and shell banners → `Notice` (a HeroUI `Alert` in the shared feedback look; kind `tip · info · success · warning · danger · ai · loading`, icon + word + soft tint and one fine edge, never a bar, optional dismiss; `info`, the light-bulb `tip`, `ai` (the sparkle) and `loading` (a spinner) are the neutral
surface with an icon, never a colour of its own (owner decision 14 Nov, on recommendation); never a hand-styled `bg-*-soft` strip); status → `LifecycleChip` / `EligibilityChip` /
`AttentionChip`; dashboards → `DashboardStudio` (widget registry + grid + customiser, per-widget data `settings` such as a period, layouts in the
`dashboard.layouts` setting), never a fixed per-role layout; empty/error → `EmptyState` / `ErrorState`; confirm → by cost, see "Confirming" in §5 (`ConfirmDialog` for irreversible, `ConfirmPressButton` for cheap discards); KPI rows (figures over a list, usage, a log) → `KpiGroup` + `Kpi` or `ResourceKpis` (HeroUI Pro KPI), never hand-made tiles; an academy-default page with a personal twin (notifications, appearance and language) → `AudienceNote` on both; wall-screen / TV view of a page → `FocusModeShell` (roster, registers, fixture day only); shortcuts →
`ShortcutKbd` from one shortcut table (`SHORTCUTS`, global ones bound once by `useShortcuts` in the shell; ⌘↵ on a page / drawer / dialog primary by `useShortcut`, innermost wins); right-click
/ Shift+F10 / long-press → `ContextMenu` with the visible `•••` menu's actions, read from the one command registry
(5g.4 "Context menus"); colour input → HeroUI Pro colour picker
(suggested colours beside it → `SwatchPicker`, HeroUI `ColorSwatchPicker`, `components/platform/swatch-picker`); a time of day → HeroUI v3 `TimeField`, a date range →
HeroUI v3 `DateRangePicker` (from `@heroui/react`: the installed HeroUI Pro has neither; owner
decision 2026-11-11), never a browser `<input type="time">` or two loose date fields; files → HeroUI Pro dropzone via
`useFileUpload`; settings rows → the settings registry row components (title, description, control,
inherited/override badge); an on / off setting (Your settings, the settings framework, "Override the
default") → `SettingSwitch` (`components/platform/setting-switch`: the label and description at the start, one
switch size at the end of the row; never a switch under its label or a small one beside it); visual choices (theme, density, layout, sidebar) → `ChoiceCards` with a
token-drawn preview (`components/platform/choice-cards`), never a bare segmented control.
Inviting people to the apps → `AppLinks` (store buttons with QR codes + the desktop download),
`GetAppsCard` (dashboard, dismissed per person) and `AppBanner` (a phone's browser, 30 days) from
`components/dashboard/apps/get-apps`; links only from `lib/landing` (`phoneAppUrl`,
`desktopDownloadUrl`), never a hand-written store or installer URL. The installer links themselves
have one source, the landing's `APP_LINKS` (`apps/academorix/landing/src/functions/marketing/site.function.ts`).
Several choices from a short fixed set (sports, age groups) → `MultiChoiceCards` (HeroUI Pro
`CheckboxButtonGroup`, `components/platform/multi-choice-cards`; `card` or `chip` size), never
hand-made `aria-pressed` buttons.
A section that opens and closes under a header, with actions beside it → `DisclosureSection`
(HeroUI `Disclosure`, `components/platform/disclosure-section`), never a hand-made `aria-expanded`
button.

Emoji picker (community reactions): built from HeroUI components (search field + grid) over the domain list
(`COMMUNITY_EMOJI_GROUPS`, `searchCommunityEmoji`); no third-party picker. Console: a popover; mobile: a bottom sheet
(`app/community/emoji.tsx`).

## 4. Visual rules

- **Tokens only.** `bg-surface`, `text-muted`, `bg-accent`, `border-default` … No hex, rgb or arbitrary
  Tailwind colours outside token files and charts (`check-platform` enforces it in the console).
  One written exception: colour DATA that a library control needs in a fixed notation, such as the
  swatches a visitor tries on a sample academy (`apps/academorix/landing/src/components/land/sections/white-label/try-colour.tsx`,
  `ColorSwatchPicker` reads hex while the programme tokens are oklch). Each literal is its token converted to
  sRGB, the screen paints from the tokens, and a node test (`apps/academorix/landing/scripts/__tests__/try-colour.test.mjs`) holds
  every literal within one step of its token. A hex that only styles is never allowed.
- **Readable accent.** Volt (`--accent`) is a fill with `accent-foreground` on it; on a light surface it is 1.2:1, so it
  is never text, an icon, a border or a ring there. Use `text-mark` / `border-mark` / `ring-mark` (the readable accent,
  AA-gated), `text-link` for links and `text-warning-text` for amber text. Fields carry a 1px edge in both modes
  (`packages/figentra/theming/assets/css/roles.css`, gated by the theming package's `field-contrast.test.ts`). The `status-contrast` test gates every pair.
- **Navigation.** Pressing a group in the sidebar only opens or closes it (accordion, one open); only a page navigates.
  The collapsed rail opens a flyout of links. Language is shown in its own script, never as a flag (a flag is a country).
- **Brand identity.** Volt accent on Paper (light) / Night (dark), Graphite/Chalk text, Amber for signal.
  Academy accent replaces Volt inside an academy; **the Academorix logo never takes the academy colour**
  (rules in `LOGO.md`).
- **Brand colour and status colours (theming).** An academy's brand colour is never refused for being
  close to a status colour (warning, danger, success, info). It is refused only when it cannot be parsed
  or cannot be made readable, which the generated palette (tints, shades, contrast gate) makes effectively
  never. When the brand hue collides with a status colour (hue within 25 degrees and lightness within 0.10
  of it, in light or dark), the **status colour moves, not the brand**: for that academy the colliding
  status is rotated in OKLCH to the nearest hue at least 27 degrees from the brand, keeping its lightness
  and chroma targets (chroma only eases to stay in sRGB) and its contrast, and staying inside its own
  family where possible (warning gold to orange, danger red to crimson, success green to teal-green). There is
  no info colour, so nothing rotates to indigo: info is the neutral surface with an icon (owner decision 14 Nov, on recommendation); the info
  case in `status.ts` goes when the code follows. `adjustStatusColours` in `packages/figentra/theming/src/core/status.ts` is the one
  pure, deterministic function; `computeTheme` applies it, so web, mobile, email and PDF agree. The shift
  is derived on every surface and never stored: only the brand colour is saved. The UI tells the owner as
  information, never as an error ("Your gold is close to our warning colour, so warnings in your academy
  show in orange.") with swatches of the brand and the adjusted status colour (`BrandStatusNote`). A
  palette row says "Readable in light and dark" with a tick; the contrast numbers live in the tooltip.
  Status is never colour alone: every status chip, alert and toast carries an icon and a word.
- **Type.** Barlow Condensed 800/900 for display and page titles, Barlow for UI and body, Changa/Tajawal
  for Arabic, Latin digits by default. Use the type tokens/classes; never set a font family in a screen.
- **Radius** `--radius` (4px, tight) and the token scale; **spacing** from the token scale; **elevation**
  from tokens. Density (`comfortable · compact · dense`) comes from the preference, never per page. It is
  one token set (`DENSITY_TOKENS` in `components/platform/density-tokens.ts`, mirrored as `--density-*` in
  `styles.css`; a unit test keeps them equal): spacing (`stack`), control height, row height, card padding
  and type step. Cards, forms, lists, menus, tables and settings pages read the tokens, so a screen never
  hard-codes padding that density should own (use `px-(--density-card-p)` and friends).
- **Surface levels (dark mode).** Page `bg-background`, cards and grouped rows `bg-surface`, anything nested
  inside a card (chips, toggles, pads, badges) `bg-surface-secondary`, a third level `bg-surface-tertiary`;
  never `bg-surface` inside `bg-surface`. **Motion (mobile):** Reanimated springs (interruptible), not timing
  curves, except linear progress that tracks real time; honour reduced motion.
- **Account drawer.** The account menu is a drawer (a bottom sheet on phones), not a popover: identity
  block, then My profile, Sign-in and security, Preferences, My notifications, Privacy choices and Get
  the apps (all views inside the drawer, each with a back control; the wide views use the `lg` width),
  Switch academy, Help, Keyboard shortcuts, Sign out (danger colour). Light/dark and language live in
  Preferences only. `/me`, `/me/security` and `/apps` stay as pages for deep links and show the same
  panels; `/me/notifications` and the preferences shortcut are deep links that open the drawer on that
  view. The header keeps the bell and shows the assistant as icon plus word; it carries no language
  switch.
- **Sidebar "Automatic".** Full sidebar at 1280px and wider, the icon rail below it; while the rail shows,
  hovering or focusing it expands it until pointer and focus leave. Expanded and Icons only never react
  to hover (`resolveSidebarShown`).
- **Illustrations** (owner decision, 2026-11-11; replaces the thin-outline spot drawings). One set, in
  `@academorix/brand/illustrations` (`ILLUSTRATION_ART`, the only source), drawn inline by
  `SpotIllustration` (console, web) and `Illustration` (mobile). No screen, email or PDF draws its own;
  a missing subject is added to the set first, in this grammar:
  1. **Solid filled shapes, no outlines.** Weight comes from filled forms. The only strokes are thick
     cut-outs inside a shape (a tick, a line of text, a seam): stroke 10–16 on the 240 px-high canvas
     (14–16 for a tick), miter joins, butt caps, ending inside the shape or flush with its edge.
  2. **Everything leans forward.** The whole drawing sits in one group with `skewX(-10)`, the logo's
     slant (`ILLUSTRATION_LEAN`). In right-to-left layouts the illustration is mirrored.
  3. **Two colours: brand lime on near-black, plus darker limes for depth.** Colours come only from the
     illustration tokens in `@academorix/brand/illustrations.css` (`--illustration-primary`,
     `--illustration-shade-1`, `--illustration-shade-2`, `--illustration-backdrop`,
     `--illustration-cutout`, and `--illustration-panel` for a panel behind it): ink shapes on a pale
     lime panel in the light theme, lime on near-black in the dark theme. Never a hex in a screen or a
     drawing; the brand lime stays lime inside an academy (it does not take the academy colour).
  4. **One motif: slanted bars.** Three short horizontal speed bars of unequal length trail the object
     on its left; four tall thin backdrop bars sit behind in the backdrop colour. Same bars, same place,
     in every illustration (`ILLUSTRATION_MOTIF`).
  5. **One clear object, not a scene.** No people as stick figures, no text inside, readable at 120 px,
     same optical size across the set (object inside x 78–206, y 44–206 of the 280 × 240 canvas).
     Decorative by default (`aria-hidden`); pass a label only when the picture alone carries meaning.

  Use: empty states, first-run, onboarding steps and error pages. The tokens file, the static SVGs
  (`assets/illustrations`, for design, docs and email) and the contact sheet
  (`docs/generated/illustrations.html`) are generated from `illustrations.ts`, never hand-edited;
  redraw with `UPDATE_ILLUSTRATION_SET=1` (brand README, "Illustrations"). Diagrams that explain a mechanism (the
  Engine on the AI page) and UI snippets in walkthrough stories are not illustrations.
  A sport's drawing and the drawing of where it is played come from `sport(key).illustration` in
  `@academorix/domain` (`sport-*`, `surface-*`), never from comparing a sport key. Academorix AI has its
  own subjects (`ai-sidekick`, `ai-credits`, `ai-paused`): the mark is a plain ball with three speed
  bars, in the brand lime like every drawing. `packages/academorix/cli/src/core/scripts/check/check-illustrations.script.mjs` (part of each app's
  `lint`; `pnpm academorix check illustrations` for the shared packages' `src`, run by CI with the `tools/ci`
  tests) fails when a file writes its own `<svg>` (or `<svg/>`), makes one with `createElement("svg")`,
  imports a `.svg` file or imports `react-native-svg` (any deep path) unless
  `packages/academorix/cli/src/config/check/illustration-allowlist.json` lists it with the reason it is not an illustration (the set's
  renderer, a logo, a pictogram, a chart, a QR code, a signature, a board, a UI preview, a small UI
  glyph). On a short phone (under 700 pt tall) mobile `Illustration` draws heroes at 70 % (never below
  96 pt), so a hero above a form never crowds it once the keyboard is up.
- **Academorix AI** (owner design, 2026-11-12; preview canvas artboard "AI mark"). AI is shown by one
  mark and one edge, from `@academorix/brand/ai-mark` and `@academorix/brand/ai.css` (brand README,
  "Academorix AI"). Never a stock sparkle, star, robot, wand, glow or gradient wash. Each app wraps the
  mark and the edge once (console and mobile); a screen never draws them itself.
  - **Wrappers.** Console: `AiMark` and `AiAction` in `apps/academorix/console/src/components/platform`
    (`ai-mark.tsx`, `ai-action.tsx`, exported from `@/components/platform`); the console imports
    `ai.css` once in `styles.css`. Mobile: `AiMark` and `AiAction` in `apps/academorix/mobile/src/components/ui`
    (react-native-svg, Reanimated, `useAiColours()` for the theme's resolved colours). Same props on
    both. `AiMark`: `size` (16 by default), `working` (the streak), `alone` (names it "Academorix
    AI"; otherwise decorative). `AiAction`: `action` (the words; the label adds "with Academorix
    AI"), `onPress` (console: or `to` for a router link), `used` (the caller says the person has used
    it; the edge then stays still), `working`, `isDisabled`; console only, `keyshortcuts` (the keys
    that also press it, as `aria-keyshortcuts`; a phone has none). `compact` (the mark alone) is at
    least 44 px on a phone. Mobile adds a selection haptic and a
    small press spring; both read reduced motion (console: `ai.css`; mobile: `useReducedMotion` from
    `@/lib/motion`).
  - **State wrappers** (same props on both apps; console `components/platform`, mobile
    `components/ui`): `AiStatus` (`state`, `seconds`, `credits`; point 7), `AiDraftLabel`
    (`credits`; point 6), `AiThinking` (`label`; point 4) and `AiNotForRole` (point 10). The states,
    their tones and icons, and every motion decision (`aiStateMotion`, `aiThinkingMotion`,
    `aiEdgeMotion`) come from `@academorix/brand/ai-states`, so console and mobile never differ.
  - **Gate.** `node scripts/check-ai-mark.mjs` (console and mobile, part of each app's `lint`) fails
    on a stock sparkle in an AI component: a lucide / gravity `Sparkles` import, the SF Symbol
    `sparkles` or the Material `auto_awesome`.
  1. **The mark.** Three slanted speed bars trailing a ball, 24 × 24 (`AI_MARK_BARS`, `AI_MARK_BALL`).
     The bars lean with the brand (`skewX(-12)`); the ball does not. Mirrored in right-to-left layouts
     (`AI_MARK_MIRROR`). At least 16 px on its own; 12 px only inline beside caption text. Beside the
     word "AI" or an action's words it is decorative (`aria-hidden`); alone it is an image named
     "Academorix AI".
  2. **Colour.** Volt on Night; the readable grass-volt on Paper (Volt is never a line on a light
     ground); graphite on a Volt ground (marketing only). Colours come only from the `--ai-*` tokens
     (web) or `aiColours(theme)` (mobile, email). The mark stays Academorix lime inside an academy,
     like the logo: never the academy accent.
  3. **`AiAction`.** A surface-coloured control inside a 1.5 px edge (`.ai-edge`): the mark, the
     action in words and a small "AI" tag in `--ai-ink`. Its accessible name says what it does and
     that AI does it ("Draft session notes with Academorix AI"). Never a filled button: it sits beside
     the one Volt action of the area and never replaces it. One slanted highlight sweeps along the
     edge on first appearance and on hover or focus, then the edge is still (`--ai-edge`); after the
     person has used it, it stays still. Under reduced motion it is always still, in the full ink
     (`--ai-edge-still`). It sits on the page or a card, never on a nested surface (the edge's 3:1 is
     measured there).
  4. **Thinking.** While a request runs, the mark's bars streak towards the ball one after another
     (`.ai-thinking` on web, `AI_MOTION.streak` with Reanimated on mobile) beside words that say what
     is happening ("Working…", "Reading attendance…", then "Worked for 6s"). The ball stays. The
     words carry the state, so under reduced motion the mark is simply still. The streak stops when
     the turn ends. `AiThinking` is the one way to show it ("Thinking…" by default, a polite live
     region).
  5. **Hint link.** "Let AI draft this" (rules in `cbc6fc6270:docs/plans/ai-full-scope-2026-11-11.md`, section 5):
     a link, not a button, in `--ai-ink` with the mark in front, on the card of the task it helps
     with, plus a muted "Don't suggest this". Opens the assistant prefilled; never acts on its own.
     Never on safeguarding, medical or emergency items, never in push text.
  6. **AI draft label.** Under any text AI wrote that a person will send or keep: the mark at 12 px in
     `--ai-ink` and a muted caption ("AI draft · check before sending", `ai.draftLabel.text`), with
     the credits used at the end of the line (`ai.draftLabel.credits`). It stays until a person edits
     or approves the text. `AiDraftLabel` draws it; never a warning colour (a reminder, not an error).
  7. **AI states** (`AiStatus`, a soft status chip; words `ai.status.*`). Each has words and an icon,
     never only a colour; only "working" moves.

     | State | Words | Icon | Tone |
     | --- | --- | --- | --- |
     | `working` | "Working · 6s" (seconds count up, `aiWorkingSeconds`) | the AI mark, bars sprinting | neutral |
     | `done` | "Done" | check | success |
     | `needsApproval` | "Needs your approval" | hand | Amber |
     | `paused` | "Paused · 150 credits used" (credits ran out) | pause | Amber |
     | `notAllowed` | "Not allowed for this child" (consent off, the minors rule) | lock | muted |
  8. **Contrast pairs** (gated in `packages/figentra/theming/__tests__/status-contrast.test.ts`):

     | Pair | Light (Paper) | Dark (Night) | Needs |
     | --- | --- | --- | --- |
     | `--ai-ink` on the page, the card, a nested surface (mark, "AI" tag, hint link) | 5.5 · 5.7 · 5.0 | 16.4 · 15.3 · 14.0 | 4.5:1 |
     | `--ai-edge` on the page and the card (edge at rest) | 3.0 · 3.2 | 7.4 · 6.9 | 3:1 |
     | `--ai-edge-still` and `--ai-glint` on the page and the card | 5.5 · 5.7 and 3.3 · 3.5 | 16.4 · 15.3 and 18.7 · 17.4 | 3:1 |
     | `--ai-on-volt` on Volt | 15.0 | 15.0 | 4.5:1 |
     | Each AI state's words on its soft chip (`aiStatusPair`, the status chip pairs) | gated | gated | 4.5:1 |
     | `--ai-ink` (the mark) on the neutral "working" chip | gated | gated | 3:1 |

     Volt on Paper is 1.2:1: never use it for the mark, the edge or the words.
  9. **Motion limits.** Only two motions: the streak while a request runs and the edge sweep (once per
     appearance, hover or focus). No looping sweep, pulsing, glow or shimmer on AI controls, and no
     motion at all under reduced motion. Timings come from the tokens (`--ai-streak-*`,
     `--ai-sweep-*`, both on `--ease-burst`) or `AI_MOTION` on mobile, never typed into a screen.

  10. **Not for this role.** Where the server's availability answer says AI is not for the person
      (`reason` `role_excluded`: medical or safeguarding staff only; `minor_athlete`: an athlete under
      18), the AI entry point is replaced by one muted line with the mark at 12 px: "Academorix AI is
      not available for this role" (`ai.notForRole`, `AiNotForRole`). Never a client role check, and
      never an empty gap that looks like a bug.

  Use: AI entry points (the assistant button, an AI action on a record), the assistant panel, hints
  and AI drafts. Not on features that do not use AI, and not on surfaces where AI is off
  (safeguarding, medical, emergency, an under-18 athlete's own views).
- **Icons.** `@gravity-ui/icons` on web/console, `lucide-react-native` on mobile, plus brand pictograms;
  flags from `country-flag-icons`. No new icon libraries, no emoji as icons, no stock illustration packs.
  AI is never a sparkle icon: use the Academorix AI mark.
- **Avatars** (owner decisions, 2026-11-11: characters drawn by us, no third-party avatar library, so no
  licence or attribution; two looks, and each person builds their own; 2026-11-14: staff official
  photos). A real photo, where one exists and is allowed, always wins: an athlete's only where the
  screen already shows one (photo consent, 7.8), a staff member's approved official photo wherever
  they are shown in a staff role ("Staff official photos" below). Otherwise their **character**,
  never a grey circle, a stock silhouette or a one-off tile. Console: `RoleAvatar` (`components/dashboard/role-avatar`), with `AvatarDefs` mounted
  once in the shell; mobile: `Avatar` / `RoleAvatar` (`components/ui`); same props on both (`name`,
  `role`, `seed`, `sportKey`, `avatar`, `initials`, `shape`, `decorative`, `season`, `badge`).
  `defaultAvatar()` in `@academorix/domain` decides who wears what; `@academorix/brand/avatars` is the
  only drawing source (web inline SVG with gradients defined once per page, mobile react-native-svg
  with its own prefixed gradients). `avatars.css`, the static SVGs and the contact sheet
  (`docs/generated/avatars.html`) are generated, never hand-edited (brand README, "Avatars"). No
  screen, email or PDF draws its own; a new part is added to the set first, in this grammar:
  1. **Two looks, one geometry.** `soft3d` (radial-gradient shading, forehead highlight, rosy cheeks,
     soft ground shadow) and `flat` (the same shapes in solid fills, a slight forward lean). A part is
     drawn once, in materials (`skin`, `hair`, `kit` …), so it exists in both looks; a test fails if
     it does not.
  2. **Friendly, never a likeness.** A real neck and collar, eyes with a glint, light brows, a smile,
     grin, calm face or wink. Nothing that reads as a photo or as a particular person, ever: athletes
     are children. A character is never generated from, traced over or matched to a photo, a name, a
     date of birth, a gender field or any other personal data. (Stylised player avatars made from a
     consented photo, 12.25, are a different feature and stay on the player card.)
  3. **Built from parts, all allow-listed.** Head (4), skin (6), hair and headwear (18: short, crop,
     fade, curly, afro, side part, long straight, long wavy, bob, bun, ponytail, braids, bald, cap,
     hijab in two colours, headband, swim cap), hair colour (6), expression (4), background (6).
     Facial hair (3) and glasses (2) are adult parts. **No part implies a gender**; every hair and
     outfit option is offered to everyone. A default never assigns a head covering, a shaved head or
     sports headwear: those are only chosen.
  4. **The role is the outfit, never a choice.** Coach: track top and whistle. Guardian: polo collar.
     Front desk and office staff (`admin`): lanyard. Medical: tunic with a cross badge. Owner: jacket
     with a crest pin. Athlete: the kit of their sport, `sport(key).card.avatarKit` (football,
     swimming, tennis, basketball, a gi with the belt colour, volleyball, handball, padel, athletics,
     gymnastics; the training top without a sport), never `if (sportKey === …)`; an athlete may wear
     the generic training or fitness top instead. The kit colour is the academy's brand colour.
  5. **Small sizes simplify.** Under 40 px the cheeks, highlights, brows and buttons go, the eyes and
     mouth are drawn bolder and the bust is enlarged. Check every new part at 32 px on the contact
     sheet in both looks.
  - **Who changes what.** Everyone gets a character from their stable id (`seed`: athlete id for
    athletes, user id for everyone else; never a name, an email or a phone number). A **member**
    (guardian, coach, staff, owner) may change the look, face, skin, hair (and colour), expression,
    facial hair and glasses: console "My profile", mobile Me › "Your avatar". An **athlete** may change
    all of that except the adult parts, plus the kit colourway or a generic top, the belt colour, the
    background and whether their badge shows; their guardians edit it in the family app (child profile
    › "Avatar"), and an athlete with their own login edits their own. Presets only: no free text, no
    upload (a staff member's official photo is a separate slot, below; it never changes the
    character). The server checks every value against the allow-list (`parseAvatarConfig`) and refuses
    the rest; reads ignore anything unknown. The builder has steps for look, face, hair, outfit and
    extras, a large live preview and "Surprise me".
  - **Everywhere they appear.** Read models other people see carry the avatar (staff lists, rosters,
    family views, message threads); pass it as `avatar`. Without it the person's default shows.
  - **Staff official photos** (owner decision 2026-11-14). Everyone with a staff role in an academy
    (owner, admin, branch manager, coach, front desk, finance, medical, DSL, viewer, custom staff
    roles) has one official photo there. They add it themselves (console "My profile" › "Official
    photo", mobile Me › "Official photo"), and a holder of `staff.photos.review` (owners, admins)
    approves it or rejects it with a reason (a reviewer may also add one on their behalf, from
    Users and access › Photos; it is approved at once). It belongs to the staff record in that academy, never to
    the account: another academy never sees it, and someone who works at two academies adds one in
    each. It shows only once approved, through `StaffAvatar` (console
    `components/dashboard/staff-avatar`, mobile `components/ui/staff-avatar`), which reads
    `useStaffPhoto(userId)` (one batched request per screen; a 5-minute signed link to the EXIF-free
    256 / 1024 px copy, never a public URL) and draws the character while there is none or the image
    fails. Round mask; a small verified mark at the bottom end corner (console `CircleCheckFill`,
    mobile `BadgeCheck`, `text-success` on a `background` ring, 12 px under 40 px, 16 px above); the
    accessible name becomes "<name>, official photo", so the mark is never the only signal. A new
    photo waits for approval while the approved one keeps showing; the waiting one is shown only to
    its owner and the reviewers. Without an approved photo the character shows as today, and staff
    lists add a "Photo needed" warning chip beside the avatar (a chip, not a badge). Only where the
    person appears in a staff role: a guardian who is also staff keeps their character in family
    views (household, child profile, guardians list). Families and athletes never get a photo slot or
    an upload; their avatar stays the character described here. Never in the avatar builder preview,
    the contact sheet, an email, a PDF, a notification, analytics or a model prompt; never generated
    from, compared with or matched to anything (no face detection or recognition).
  - **Seasonal themes** (`activeAvatarSeason`): a background, a small prop in a top corner and a ring,
    inside a date window. The academy turns them on or off and picks which apply (settings
    `avatars.seasonal.*`; default New Year, its country's national day, season kick-off; Ramadan,
    Eid, the anniversary, Halloween and winter holidays are opt-in). A person may switch them off for
    themself. Never a flag, emblem, script or religious text.
  - **Badges**: a ring frame and a corner ribbon, one at a time, never more. Birthday (from a date of
    birth the viewer may already see) and new joiner (first 14 days) are awarded; captain, player of
    the week, perfect attendance and champion are drawn and wait for the awards system.
  - **Initials** only for a thing that is not one person (CTO, 27 Nov): a team, a branch, an academy or
    a venue without a crest, the tenant mark, the mobile brand crest. A person never gets initials, a
    household's row included (it shows the paying guardian): they get `PersonAvatar` (entry J).
    The lettered tile is the tinted ground, the sport's surface lines and the letters, nothing else: no
    slash or other mark beside the letters, which reads as punctuation ("RH,"; owner screenshot, 27 Nov
    2026). Letters from a name come from `initialsOf` (letters only, never a comma or the article "ال").
  - **Sizes and masks:** 24, 32, 40 and 64 px (console `size-6 · 8 · 10 · 16`; mobile `sm · md · lg ·
    xl`), larger in the builder. Rounded square by default; `shape="circle"` where the row's photos
    are round. Status that is not a badge goes beside the avatar as a chip.
  - **Never:** a flag, a crest or the academy colour on a member's outfit; a part, tone or theme outside
    the set; a face or colours derived from a name. The accessible name is the person's name; the art
    is decorative.
  - Teams (`TeamAvatar`) keep their own tile. Live collaborators (`PresenceAvatars`, the website
    editor's section markers in the console) are `PersonAvatar` inside a ring of their presence
    colour. Coach Studio's board tokens keep their shirt number or up to three letters of the token's
    label: a position on a tactics board, not an avatar (`@academorix/ui/names` header).
- **Layout.** `PageShell` + one `PageHeader` per page; settings pages use the centred settings column;
  wide two-column steps (form + context panel) for onboarding and focus flows.
- **First-run welcome (desktop app; its opening also on the web).** `components/onboarding/desktop-welcome` is the one welcome
  pattern, shown once per install before sign-in, in the app's own default window (sized from the screen: 1050 × 656 on a small laptop up to
  1440 × 900; the pages compose at both). The web gets its opening only (below). Both desktop shells (Tauri,
  Electron) show it; "seen" is a marker in the app's data folder, never web storage.
  - **Opening:** at most three seconds in the desktop app (ACA-2835; its own pace) and on the web (the shared
    timeline with a shorter rest); the sport pictograms cut quickly, then gather into the
    Academorix mark. Any key or click skips it; under reduced motion it is the mark alone, faded. CSS /
    SVG / `motion` only, never a video file. Screen readers hear "Welcome to Academorix", and Skip (quiet text at the
    top end, as on the pages) is the first focus.
  - **Where:** never on a shared or special surface (the check-in station, a device held as a station, the Ops page,
    a support session). A link always wins: an app opened at a task, or a link that arrives while the welcome shows,
    goes straight to the task and the welcome counts as seen. Measured only by the catalogued `welcome_seen` /
    `welcome_skipped` events.
  - **On the phone too:** the phone app plays this opening on its first open, before its own welcome
    slides, on the same timeline (`@academorix/ui/opening`), silent, with haptics on the beats (section
    5g.12, "Mobile native feel", First-open opening (phone)).
  - **Every page:** two columns. Start side: a small `Chip`, a two-line `type-display` heading, one or
    two `text-muted` sentences. End side: a bento of cards that show the real thing with small samples
    built from console components and the brand illustrations (a sample is `inert` and `aria-hidden`,
    carries no real name, and prints numbers through `formatMoney`).
  - **Chrome:** Back is a round icon button at the top start from page two; Skip is quiet text at the top
    end; progress is short dashes at the bottom centre, the active one longer; the primary action sits at
    the bottom end with a Return hint (`ShortcutKbd`), a secondary action to its start side.
  - **Timing:** a page that only tells may move on by itself after six seconds while the active dash
    fills; hover or focus pauses it and reduced motion turns it off. A page that asks for a decision
    never moves by itself.
  - **Motion:** restrained and purposeful, transform and opacity only, 200 to 400 ms, staggered,
    interruptible, none under reduced motion. A page slides in the reading direction (mirrored in RTL);
    its start column and its cards enter in sequence; each sample does the one thing it shows (a figure
    counts up, an alert arrives, a badge appears, a preview follows its switch).
  - **Samples look like the platform:** an alert is drawn as that system draws one (macOS: rounded
    translucent card, app icon, app name, time; Windows: a toast), never with a name.
  - **Live state:** a page that shows a system permission reads it on entry and whenever the window
    regains the focus, and shows what the system says now (on / not decided / refused), never what it
    remembers having asked.
  - **Hand-over:** the app boots under the welcome (inert, its dialogs and toasts hidden), so the next
    screen is there when the welcome ends: no loader in between.
  - **Sound:** with the opening, on the first run only, at a modest level: a quiet tick on each
    pictogram cut and one strike the instant the mark lands, scheduled on the same timeline as the
    picture (Web Audio), so they cannot drift. It follows the computer's volume, never plays under reduced motion, and
    "Play sounds" in Preferences (on by default) turns it off. No other screen makes a sound.
  - **Web first open (ACA-2835):** the web console plays the same opening (`components/onboarding/opening`),
    silent, the first time a member opens it (`web-welcome-gate`): once per member (a Seen Record in the
    user-scope `tours.seen`, this device's copy as the fallback), at most three seconds (a shorter rest on the
    mark), over the console already booted underneath, never holding sign-in. A link always wins (an invite,
    a handoff, a sign-in with a destination, any address but home): no opening, recorded as skipped. Never on
    the check-in station, the reception desk, the venue wall, the operator page or a support session. Skip is
    the first focus and the dialog is named "Welcome to Academorix"; any key or click skips; reduced motion
    shows the mark alone. The hint reads "Tap to skip" on a touch screen (`(hover: none) and (pointer: coarse)`),
    "Press any key to skip" elsewhere. When it closes, focus moves to the page's main heading (`h1`,
    `tabindex="-1"`) so a screen reader says where the member landed; focus the member already moved is left
    alone. Events: `welcome_seen`, `welcome_skipped`. No pages, no sound.
  - **Asking:** a permission is asked only by a button on a page that explains why, with "Not now"
    beside it; when the OS will not show its prompt the page says so (and offers the OS's settings only
    where the app is listed there). A consent choice is two selectable cards of equal weight, none
    preselected, and Continue is disabled until one is chosen. Camera, microphone and location are never
    asked up front: a feature asks at the moment it first needs one.
- **Motion** from tokens; respect reduced motion (the full rules: 5g.11). The console sets the reduced-motion, fallback
  focus-ring and tabular-figure baseline once in `apps/academorix/console/src/styles/styles.css` (audit:
  `cbc6fc6270:docs/history/audits/console-ui-polish.md`); screens never re-implement it.
- **Cursors.** The hand means "click does something". Every control shows it: buttons and icon
  buttons, toggles, switches, checkboxes, radios, tabs, segmented controls, menu rows and options,
  filter chips and tags, accordion and disclosure headers, links and cards that are links, and table
  or grid rows that open or select something. Text fields show the text cursor; a disabled control
  never shows the hand (HeroUI's disabled controls take no pointer events, so the surface's arrow
  shows; anything else gets `not-allowed`); drag handles show grab, then grabbing while held; resize
  handles show the resize cursor for their axis; nothing that does nothing shows the hand. HeroUI v3
  and Pro set this on their own components (`--cursor-interactive`, `--cursor-disabled`); the gap
  Tailwind v4's preflight leaves (a plain `<button>`, `<summary>`, a role-only control, a hoverable
  row) is filled once per app at zero specificity — the `Cursors` block in
  `apps/academorix/console/src/styles/styles.css`, mirrored in `apps/academorix/ops/src/styles/styles.css` and
  `apps/academorix/landing/src/styles/globals.css` (`apps/sites/sites/src/styles/site.css` for the plain academy site). Screens
  never hand-write `cursor-pointer`; a drag handle writes only `cursor-grab` (the global rule closes
  the hand while it is held). `check-cursors` fails on `onClick` or `cursor-pointer` on a plain
  `<div>` / `<span>` / `<li>` without a role.

### Desktop shell feel

Inside the desktop app the console behaves like an app, not a web page. All of it hangs off
`html[data-desktop]` (set by `lib/desktop-feel.ts` in the app only), so the web console is untouched;
a screen never re-implements any of it.

- No rubber-band overscroll of the page, no pinch-zoom (View → Zoom in / out / Actual size stay).
- Chrome (navigation, buttons, tabs, table headers, menus) cannot be selected or dragged; content text
  and fields stay selectable. Images and links are not dragged out of the window.
- A right-click shows the system's Cut / Copy / Paste only on a field or on selected text, the thing's context
  menu on anything that has one, links, sidebar pages and tabs included (5g.4 "Context menus"), and nothing
  elsewhere (Inspect in development builds only).
- Cursors are the console's own: the hand on buttons, switches, tabs, menu rows and every other
  clickable control, as on the web. Focus rings for keyboard focus only (the console's baseline).
- The window: minimum size enforced, size and position remembered, and its own background is the
  theme's ground (Night / Paper) before the page paints, so there is no white flash.
- Any link that is not the console's opens in the system browser; the window only ever shows console
  routes (the shell's navigation guard, not each screen).
- macOS title bar: see "Desktop window chrome" (below), the one rule for the title bar: one 44 px row with the
  window buttons at its start, the sidebar toggle, Back, Forward, History and the tabs; the rail and the top bar
  start under it. The window buttons stay on the left in every language and are hidden in native full screen, so
  the inset is physical and conditional; a screen never writes it itself.
  - **Today's mechanism is being replaced.** The code still marks what drags the window with
    `data-tauri-drag-region`, still switches the overlay with `OVERLAY_TITLE_BAR` in
    `apps/academorix/console/src-tauri/src/shell.rs`, and still places the window's top-left corner with the `titlebar-pad-top`,
    `titlebar-pad-lights` and `titlebar-nav` classes in `styles.css`. The desktop app is Electron (CTO, 27 Nov
    2026), so the ACA-2858 build rewrites this mechanism for Electron and then rewrites this bullet. Until then no
    screen adds a new use of these names, and nothing in this file is a rule about them.

### Desktop window chrome (owner, 29 Nov 2026; ACA-2858)

The desktop app's window: one title bar like Linear's, tabs, History and a Names hidden mode, in the app only
(`html[data-desktop]`). On the web the browser keeps its own tabs, back button and history; the rail's Pinned and
Recent are the same on both (5g.3). Boards: `DesktopWindow`, `DesktopTabStates`, `DesktopHistory`,
`DesktopHistoryMenu`, `DesktopOnWindows`, `DesktopWindowAr` (each with its `Light…` twin) and `RailPinnedRecents`.
DH-0090 ("app tabs after launch", and history in the desktop header only) is superseded by ACA-2858: tabs ship with
the desktop app, Back and Forward stay in every web top bar (5g.3) and only History is desktop-only. The DH-0090
record lives in the hub, outside this repository, and is marked superseded there. Built after the Window B merge and
the command registry (ACA-2856); it holds from the PR that builds it.

**Title bar.**

- **MUST** One row, 44 px, across the whole window: the window buttons (macOS), the sidebar toggle (⌘B, and `[`
  outside a field: the one key on the web and in the app, 5g.3), Back, Forward, History, then the tab strip with
  New tab at its end, and the "Names hidden" chip at the end while that mode is on. Every button in it is named,
  with its key in its tooltip. The rail and the page start under the row, and the top bar under it starts at the
  breadcrumb: Back and Forward are never drawn twice (5g.3).
- **MUST** The row is solid on the ground with one hairline under it: nothing scrolls under it, so it is not glass
  (5e "Glass, on the floating tier only"). Its empty part drags the window; its controls never do.
- **MUST** Windows: the same row, the app icon at its start and the system's own caption buttons (Minimise,
  Maximise, Close) at the right, where Windows draws them. They are Windows' own, never ours to draw or restyle.
- **MUST** Right to left: the row mirrors (tabs run from the right; Back, Forward and the strip's arrows mirror),
  except the window buttons. The macOS traffic lights never move: they stay at the top left in every language
  (section 4 "Desktop shell feel"). On Windows the caption buttons are drawn by Windows, so we do not mirror them
  and the row only leaves them room.

**Tabs.**

- **MUST** A tab is one console page with its own address. ⌘T opens a tab, ⌘W closes the current one, ⇧⌘T reopens
  the last one closed, ⌃⇥ and ⌃⇧⇥ move to the next and the previous, ⌘1 to ⌘8 jump to a tab and ⌘9 to the last;
  ⌘ click or a menu's Open in a new tab opens a link in a new tab. Keys come from the one shortcut table.
- **MUST** A tab shows its section's icon (a person's `PersonAvatar` at 16 px) and its title, and a close button
  ("Close <title>") on the current tab and the one pointed at. It has every state of 5e plus Locked and Name hidden;
  the current tab takes the selected look (C2).
- **MUST** Tabs are 200 px and narrow together to 132 px; past that the strip scrolls sideways, its cut edge fades
  and shows its arrow, and the current tab is always in view. "All tabs" (with the count) then appears: a popover
  that lists the window's tabs with a search, closes one from its row and ticks the current one. The full title is
  in the tab's tooltip and in All tabs.
- **MUST** Drag a tab to reorder it, drop it outside the strip to make it a new window, or on another window's strip
  to move it there; Escape puts it back. The page keeps its place and its unsaved draft. Without dragging, the
  tab's context menu does the same (5g.4 "Context menus"): Move to a new window ⇧⌘N, Duplicate tab, Copy link,
  Pin <name> (to the rail's Pinned); Close tab ⌘W, Close other tabs; Reopen closed tab ⇧⌘T.
- **MUST** ⇧⌘N is "Move to a new window" and nothing else: one key, one command. The File menu's "Open schedule in a
  new window" has no key; ⌘K and the File menu reach it.

**History.**

- **MUST** History is desktop-only and its key is ⌘Y on macOS and Ctrl+H on Windows and Linux (Ctrl+Y is Redo
  there), shown by the one key formatter. The clock in the title bar opens History below it, lined up with its start
  edge: a search field (`/`), the pages opened in this app newest first under Today and Yesterday, each with its
  icon, title, kind and time, then Recently closed. A page open in a tab says "In a tab", and choosing it goes to
  that tab, never a second copy. ↑ ↓ move, Return opens in this tab, ⌘↵ in a new tab (here, in the popover, and
  nowhere else: on a rail item it is ⌘ click, because ⌘↵ is a view's primary), Escape closes and focus goes back to
  the clock; a new window says "Nothing here yet". It is read, so it is never glass.
- **MUST** The History menu in the macOS menu bar holds the same, from the one command registry: Back ⌘[, Forward
  ⌘], Home ⇧⌘H, Reopen closed tab ⇧⌘T, Recently closed (with Reopen all), Today's and Yesterday's pages, Show all
  history (⌘Y) and Clear history.
- **MUST** "Clear history" is the one label in both places (the popover and the History menu): no ellipsis and no
  confirmation. It empties both lists at once and shows an Undo toast ("History cleared", Undo), because History
  is in memory only and a mistaken clear costs little; Undo puts both lists back, and the toast is the result of
  what the person just did (5g.8).
- **MUST** History is kept in memory only, for this run of the app: no name is written to the device (AGENTS.md PII
  table, desktop row). Quitting or signing out clears it. It is not the rail's Recent, the shorter ⌘K list (5g.3).

**Names hidden.**

- **MUST** Turned on from View › Hide names and off from the same item or the "Names hidden" chip in the title bar.
  While on, the window's chrome shows a record's kind ("Athlete", "Invoice", "Medical card") wherever a title would
  name a person or something tied to one: tab titles, the window title (Mission Control, the Window menu, the
  Dock), History, All tabs, the rail's Pinned and Recent and menu labels ("Pin Athlete"). Pages, teams, venues and
  saved views keep their names. The page itself never changes: what the person shows on it is their choice.
- **MUST** While the app is locked it applies by itself: every tab shows the lock screen, and the tab strip, Back,
  Forward, History and New tab do nothing until unlock ("Lock screen").

## 5. Behaviour every screen has

Loading skeleton, empty state (what · why · action), error state with a next step; one primary action per
area; destructive actions confirmed and set apart; keyboard path with visible focus; accessible names on
every pressable; colour never the only signal; works in light + dark, LTR + RTL (logical `ms-`/`pe-`
classes), phone width (sheet nav, card lists, full-screen drawers); every string through i18n (en, ar,
ru). Toggles, checkboxes and radio cards use the shared control so one click always toggles once.
A write that should answer at once (mark read, a toggle, an appearance change) patches the cache with
`optimisticUpdate` from `@academorix/api/react`, which rolls back on error; never hand-roll `onMutate`.

**Message bubbles** (row 2.70; console `care/message-parts.tsx`, mobile `components/messages/`):
pictures from the files service's WebP variant (`1024` in a bubble, `256` for a thumbnail), never the
original and never cached; a voice message is a Play button + length that signs its URL only on Play
(the console uses the browser's own `<audio controls>`); a link preview is a bordered card (title,
description, site with a globe icon, the server-copied thumbnail) that opens the link in a new tab /
the in-app browser; my messages end with ticks and the word (one tick Sent, two Delivered, two in
`text-link` Read); presence is a small success dot plus the words "Online" / "Online now: …"; a
message waiting in the offline queue shows a clock and "Waiting to send", a refused one a danger icon,
the reason, and Discard / Try again.

### The last step: one success state

The completion step of every drawer and wizard (an import, a bulk change, a stepped create) is
`SuccessState` (`apps/academorix/console/src/components/platform/success-state.tsx`), never a hand-made "Done"
line. Top to bottom: an icon with a heading that says what was done ("12 athletes imported"); the
counts as a `KpiGroup` (created · updated · skipped · failed, only the ones the action has); what
happens next in one or two plain sentences; links to the new records where there are a few; then the
step's own actions or follow-ups (for example `HeldInvitesCard`). Failures stay on screen with their
reasons and turn the heading's icon to warning (some failed) or danger (none done); the icon is never
the only signal.

Finish is the footer primary. When nothing failed, the step closes itself after a countdown
(10 s by default): the remaining time is shown as text beside a "Keep open" button, a screen reader
hears it once through a polite live region (never a per-second announcement), the countdown pauses
while the tab is hidden and stops for good as soon as the person presses or types anywhere in the step.
No animation carries meaning, so reduced motion changes nothing. A step with failures never closes
itself.

### Full-page states always carry a brand illustration (owner, 28 Nov 2026)

A full-page state is one that takes the place of a whole page or screen: not found (a route, a
record, an academy host), something went wrong (a route error boundary, a page that failed to load),
no access, module off or not in the plan, coming soon, update required (in the desktop app and the phone app;
the web console asks in a dialog, "App updates"), maintenance, outage, offline
(when it replaces the page), suspended, a link, invite or code that is gone, and the end of a public
flow that replaces its page (paid, booked).

- **MUST** It is drawn by the app's shared state page: the drawing, a heading, one line, then the
  actions (at most one primary). Console `StatePage` (`components/platform/state-page.tsx`); Ops
  `StatePage` (`src/components/state-page.tsx`); mobile `MessageScreen` and `QueryState` (both draw
  through `IllustrationPanel`); landing the state screens (`ErrorScreen`, `LastResort`,
  `SectionFailure`, `PayNotice`, `FlowHero`); academy sites `NotFoundView`, the `.st-state` block and
  the Worker's own pages (outage, unknown host). A full-page state is never hand-made markup beside them.
- **MUST** It carries a brand illustration from `@academorix/brand/illustrations`, through the app's
  renderer (`SpotIllustration`, `Illustration`, `BrandIllustration`, or `illustrationSvg()` inline
  where React cannot run: the Worker's pages, the landing's last resort). The illustration is a
  required prop of the state page; there is no icon-only or text-only variant.
- **MUST** Decorative: `aria-hidden` (an image has `alt=""`), no pointer events, never focusable. The
  heading and the line carry the meaning, so neither colour nor the drawing is ever the only signal.
- **MUST** Light, dark and right-to-left: the drawing takes the `--illustration-*` tokens of the theme
  it sits in and mirrors in right-to-left layouts (the renderers do both).
- **MUST** No new art: only drawings already in the set. Where the set has no subject, the state takes
  the nearest drawing from the table below and the CTO decides before any new subject is drawn
  (section 4, "Illustrations": a new subject goes into the set first, never into a screen).
- **MUST** `packages/academorix/cli/src/core/scripts/check/check-state-illustrations.script.mjs`, part of each app's `lint`, fails when a state
  page is used without an illustration, when a state page component can render without one, and when a
  route-level state (a `not-found`, `error` or `global-error` file, an Expo `+not-found` route, an
  exported `ErrorBoundary`, a router `errorElement`) renders neither a state page nor an illustration.
  It has no allow-list: a state that cannot carry one goes to the owner, never into an exception.
- Not full-page states: a state inside a card, a list or a drawer (an empty table, a failed widget)
  keeps `EmptyState` / `ErrorState` / `Empty` with its pictogram; banners and notices (the offline
  strip, the past-due notice) and toasts. Auth-canvas pages on `auth.academorix.com` (signed out,
  session expired, a sign-in, reset or invite link that is gone) follow this rule inside the auth frame;
  the realm-auth build adds their drawings.

| State with no subject of its own | Nearest drawing |
| --- | --- |
| Offline (replacing the page), not available in this build | `error` (no cloud-off drawing) |
| Maintenance, outage | `error` (no wrench or cone) |
| Update required (desktop and phone) | `onboarding` (no download or refresh drawing; the desktop page's progress is a bar and words beside it) |
| A link, invite or code that is gone | `error` (no broken link) |
| Module off, coming soon | `onboarding` (a stopwatch about to start) |
| No access, a private or locked page | `primer-biometric` (a padlock) |

### Record drawers: previous and next

A record drawer opened from a list (view or edit) steps through that list as it is filtered and sorted
right now: `RecordPager` (`apps/academorix/console/src/components/dashboard/drawer/record-pager.tsx`) in the
drawer header shows "5 of 7" with previous / next buttons (up and down chevrons, named, with their
shortcut in the tooltip) and binds the list's own `K` / `J` while the drawer is open. A `ResourceTable`
publishes its order under its `tableId`; a list built another way calls `usePublishListOrder`. Moving
asks first when the drawer has unsaved changes (the drawer's own `InlineConfirm`). An edit drawer with
a next record makes "Save and next" the primary and keeps Save beside it. Nothing shows when the
record is not in the list's current view.

### Sub-pages: the back header

A page with no place in the sidebar, reached from a menu, a panel or a link (Apps, for example), opens
with `SubPageHeader` (`apps/academorix/console/src/components/platform/sub-page-header.tsx`) instead of a
`PageHeader`: one slim bar with a back arrow, the page title and, at the end, optional actions. The
arrow is a named icon button ("Back") pointing to the start side, so it flips in right-to-left layouts.
It returns to where the person came from: history back when the previous entry is a console page,
otherwise the dashboard (or the page's own fallback), so a link opened in a new tab never leaves the
console. One per page, at the very top; the content below keeps its own layout. Settings pages keep
their own back link and drawers keep their own back control; neither uses this bar.

### Confirming (one rule)

Ask by what the mistake costs, not by how the button looks.

| The action | Confirm with | Examples |
| --- | --- | --- |
| **Irreversible or affecting other people:** deletes data, revokes a key, link, session or passkey, cancels or refunds, sends, publishes | `ConfirmDialog` (danger tone). The title names the thing; the body says what is lost and who is affected; the button repeats the verb ("Revoke link", not "OK") | remove a passkey, revoke a calendar feed link, delete a comment, archive a form |
| **Discard-style, cheap to redo:** throws away your own unsaved edits on the page you are looking at, or a scan or draft you can redo in seconds | The inline press-again button, `ConfirmPressButton` (first press says "Press again to discard", disarms after 4 s or on blur). No dialog | Discard in the settings save bar, discard an OCR scan |
| **Leaving a dirty page or drawer** (link, Back, Esc, backdrop) | In a drawer or sheet: `InlineConfirm`, asked inside the overlay that owns the form (the drawer dims and goes inert behind it; Escape or Cancel returns to the form), never a centred dialog over the drawer. On a page: the `ContextualSaveBar` prompt ("Discard unsaved changes?") | any form with edits |
| **Reversible with Undo** | Neither: do it and offer Undo in the toast | archive a row, mark read |

If you cannot say what a mistake costs, it is not cheap: use the dialog. Never use press-again for
anything the other tiers list, and never stack a dialog on a press-again.

An action declared through the action system (`components/platform/actions`) names its cost, and the
cost picks the confirmation, inside the rule above (it never weakens a row of it):

| The action's cost | Confirm with |
| --- | --- |
| **Free** or **reversible** (nothing lost, or put back by Undo or another action) | Nothing. Do it; offer Undo where there is one. An action that opens its own form (a reason dialog, a composer) lets that form be the confirmation and adds no dialog of its own |
| **Reaches people** (a message, a notice, an invite, a publish) | The `ConfirmDialog` of row 1 of the table above, whose title names the action and whose body says who is reached ("Message guardians · 12 people"). Never press-again (line above the table). An action that opens its own form (a composer, a review step that names the audience) lets that form be the confirmation |
| **Money** (a refund, a charge, a payout) | `ConfirmDialog` whose title and body name the amount (through `formatMoney`) and the person |
| **Cannot be undone** (delete for good, purge, revoke with no way back) | **Type the name, then hold.** The dialog asks for the name of the thing (the count for a selection); typing unlocks a danger button, and pressing and holding it (Space or Enter held works the same) fills it from the start edge before it runs. Letting go early empties it |

An explicit confirmation spec on an action can only add a dialog to a cheap cost; it never weakens a dearer one.
The state of an action is drawn in place without changing the control's size, in this order: ready, working
(spinner), done (check, then back to ready), failed ("Try again" and the error toast), not now (disabled, the
reason in a tooltip and as the item's second line), long ("Still working. You can keep using the page.").

A confirmation that needs the person to state something about each item first (ACA-2251: close an
emergency alert only after ticking "Reached another way" for everyone it could not reach) is the same
`ConfirmDialog`: its body lists the items with the shared `Checkbox` (`Checkbox.Content` wrapping
`Checkbox.Control`), says how many are ticked (`aria-live`), and `confirmDisabled` keeps the verb button
disabled, with its own label and no spinner, until every item is ticked. Never a "tick all" shortcut
when each tick is a statement of fact; the server refuses the action anyway if one is missing.

The rule is applied once, in the shared drawer and dialog primitives (`OverlaySheet`, `ConfirmDialog`,
`ConfirmPressButton`); a screen does not build its own discard prompt.

### Lock screen (console and Ops)

One lock screen for the console and Ops (CTO, 27 Nov 2026), drawn once in `@academorix/web-ui`
(`src/lock`). The session stays signed in; the server refuses the locked session everything but
unlocking, signing out and reading the session (stable code `session_locked`). The check-in station's
PIN lock (5f) is a different lock and keeps its own screen.

- **MUST** The lock screen comes first and never starts an authentication prompt by itself: no passkey
  sheet, no code sent, on show, on focus or on a refused request. A prompt starts only from the person's
  press of **Unlock** (the browser's own passkey sheet times out and says "Something went wrong", which
  reads as our error).
- **MUST** Nothing of the page behind: the routes unmount (not a blur or an overlay over the page) and the
  query caches of sensitive reads (`gcTime: 0`, `persist: false`) are removed. Theme and language stay as
  they were; the lock screen fetches no settings.
- **MUST** What it shows, in this order: the member's `PersonAvatar` (size `xl`), their name, their role
  and the academy (Ops: "Academorix Ops"), the time (the locale's own clock), one primary **Unlock**
  button and a quiet **Sign out**. No navigation, no search, no notifications, no count of anything.
- **MUST** Unlock is passkey first when the member has one, and the passkey still starts only from the
  press (ACA-2901). **The choice lists exactly the factors the account HAS and the server WILL ACCEPT for
  this action** (CTO ruling 30 Nov, ACA-2901 vs ACA-2765): "Use another way" opens it, one button per way
  with its icon and its name in words, never a count ("2 other ways"): **Passkey** (the account has one
  and this browser can run it; never for someone without one), **Authenticator app**, **Backup code**
  (only with unused codes, made with either factor, a passkey too; ACA-2707) and **Code by email** only
  when the server's answer for this action says it may confirm. The server answers per action on
  `GET /identity/me/security`: the lock screen reads `emailCodeUnlock`, a "Confirm it's you" reads
  `emailCode`; the client never decides it, never from a role, and never lists a "Code by email" the
  server would refuse. On the lock screen (unlocking a session that is already signed in) a member whose
  only factor is a passkey always has **Code by email**, whatever the flag (audited, rate-limited, always
  told; see the email-unlock rule below). A step-up for a sensitive action offers it to a member with a
  passkey or an app only while `identity.emailStepUpForEnrolled` is on (off in production). An operator
  never gets it (f3). With no way but the passkey (an operator with no authenticator and no backup codes)
  the choice shows one muted line instead of an empty list: "No other way is set up on this account. Ask
  another operator for help." A passkey this browser can't run opens on the choice with one line saying
  so. **Sign out** is always on the lock screen. Switching way, leaving the screen or unmounting aborts an
  open passkey prompt (`AbortController`); the code field is never disabled while a prompt is open. One
  shared piece draws it for the console and Ops: `SecondFactorPanel` in `@academorix/web-ui/lock` (the
  lock screen and every "Confirm it's you"). The sign-in code step (console, realm hosts and Ops, before
  any session) uses the same naming switch, `OtherWays`, with the ways the sign-in offers (ACA-2707).
- **MUST** A code is offered only when the account has one (`canUseCode`: the server's list of ways after
  the first factor holds a way other than the passkey). No line, button, hint or server message says "use a
  code", "or use a code" or "use another way" to an account whose only way is its passkey: the lock screen,
  every "Confirm it's you" step-up and the sign-in second step all follow it, and the server's own refusal
  words for a passkey never offer a code (the page adds "…or use another way." itself, only with one)
  (ACA-2765).
- **MUST** A failed passkey says why in plain words, from ONE shared map (`passkeyFailure` in
  `@academorix/identity`, used by Ops, the console, the realm pages, Oversight and the app; the app maps
  `react-native-passkey`'s codes onto the same names first). Never an error name, a code or brackets:

  | The browser's error | What the person reads |
  | --- | --- |
  | `NotAllowedError`, `AbortError`, `TimeoutError` (closed, cancelled, timed out) | "The passkey prompt was closed or timed out. Try again." ("…or use another way." only with one) |
  | `SecurityError` (the relying party ID does not match the address) | "This passkey belongs to another Academorix address." |
  | `InvalidStateError` while ADDING a passkey | "This device already has a passkey for you." |
  | `NotSupportedError` | "This browser can't use passkeys." ("Use another way." only with one; the app says "This device") |
  | No matching credential (`NotFoundError`, `InvalidStateError` while signing in, an empty allow list) | "No passkey for this account on this device." |
  | Anything else, and the server refusing the assertion | "The passkey didn't work. Try again." ("…or use another way." only with one) |

  A closed, cancelled or timed-out prompt is not an error: the muted line, announced politely
  (`role="status"`). Every other failure is the danger line, announced at once (`role="alert"`). Either
  way the person is back on the choice, never on a dead end (ACA-2901). Until the error-line set is drawn (ACA-2786 item 5) the lines keep
  today's styles (the muted and danger text lines). Only a real server answer that is not about the
  passkey uses the error state, with the `ApiError` message; too many wrong codes says when to try again
  and keeps **Sign out**.
- **MUST** Every browser failure (not the page's own quiet abort when the person moves on) is reported,
  value-free: `POST /identity/passkey/client-failed` with the ceremony (sign-in, step-up or adding a
  passkey), the error name read strictly against the server's list, and the app; the server adds the host
  it was called from and records `passkey.client_failed` in the security events. It needs a session or the
  challenge of a ceremony the server issued (single use), is rate-limited, and never carries a credential
  id, an email, a message or an origin the page chose. The same value-free facts go to Sentry as one
  breadcrumb (category `passkey`) where the app reports errors. A report never changes what the page
  shows.
- **MUST** Ops's sign-in gate adds **"Can't use any of these?"** under the ways: it opens operator recovery
  (a request another operator with `platform_config` approves after the waiting period shown to the
  requester; the email link alone never restores access). Backup codes are shown once at every operator
  enrolment (authenticator or passkey) behind "I saved these codes" before the gate opens.
- **MUST** Backup codes for every account with a second step (ACA-2764): Sign-in and security shows a
  "Backup codes" row (board Account: "6 of 10 left. Each works once if you lose your device.") with
  **Make new codes**, a warning chip and a warning notice at 2 or fewer (`backupCodesView`), a confirm dialog
  before a new set (the old one stops working), then the codes once behind "I saved these codes" (console:
  copy and download; mobile: save or share). A passkey added there shows the codes it brought, once.
- **MUST** Ops's gate, when the server says the operator's enrolment is not finished (state `enrol`: one
  factor, or no unused codes): board AuthSetup, the factors the account has as "Added" rows (success chip with
  icon and word) and tiles for what is missing (the authenticator app; another passkey "on a security key or
  another device"; new backup codes when both factors exist). The set-up stays on screen until its codes are
  saved, even if the server's answer already opens Ops.
- **MUST** It locks by hand (the account menu's "Lock" item, ⌘L / Ctrl+L where the shell owns the key;
  the browser keeps Ctrl+L for its address bar, so the web console adds ⌘⇧L / Ctrl+Shift+L), after idle
  (Ops 10 minutes; the console 15 by default, the academy setting `security.idleLock.minutes`, 5 to 60),
  and in every open tab of the app together (`BroadcastChannel`). Activity in any tab keeps every tab
  awake. Unlocking in one tab unlocks them all.
- **MUST** Focus starts on **Unlock**; the screen announces "Locked" once (a polite live region); the time
  is not announced. Light, dark and right to left as every screen; the screen is a single column at every
  width.
- **MUST** A sensitive write's step-up ("Confirm it's you") follows the same press-to-start rule: the
  passkey prompt opens only from its button.
- **MUST** In the desktop app every tab shows the lock screen, Names hidden applies to the window's chrome, and the
  tab strip, Back, Forward, History and New tab do nothing until unlock
  ([Desktop window chrome](#desktop-window-chrome-owner-29-nov-2026-aca-2858)).
- **MUST** An unlock or step-up with the emailed code by a member who has a passkey or an authenticator app
  (while `identity.emailStepUpForEnrolled` is on, and always for the lock screen's escape of a passkey-only
  member, CTO ruling 30 Nov) is audited and tells the member by email and in the inbox: "Your console was
  unlocked with an email code", with **This wasn't me** only while the flag is on (ACA-2901 f4). The link opens the
  console's `/security/wasnt-me`, a full page in the sign-in frame: signed out it goes to sign-in and comes
  back; signed in it says what happened and offers **End every session** (an outlined danger button, last)
  and **It was me** (ghost). Nothing ends on load. The server's `step_up_required` opens the same "Confirm
  it's you", then the request runs once more; when it is done the page stays on its confirmation ("Every
  session has ended", **Sign in**). A used, expired or invalid link is one line from the server's answer.

### Choosing a value: one picker, chosen by case

Every "choose from a list" control is the same Picker (owner, 14 Nov 2026; it replaces the 2026-11-11 rule that
every list showed a search field however short). It is built on HeroUI / HeroUI Pro `ComboBox`, `ListBox` and
`Autocomplete`, with React Aria's async list (`useAsyncList`, `onLoadMore`, `loadingState`) for lists the server
serves; on mobile it is a bottom sheet list. Never a raw `<select>` and never a second dropdown look. Its behaviour
follows the list:

| Case | Control |
| --- | --- |
| 2 to 4 options, all visible, one choice, changes something at once (theme, view, period) | `SegmentedControl` (no picker; [5g.17](#5g17-segmented-control-owner-2-dec-2026)) |
| Choices that need a sentence each (a plan, a role, a payment model) | Radio cards |
| One choice from up to 7 short options (language, currency, a status) | Picker without the search field (a plain list in the same popover) |
| One choice from more than 7 options, or options that load from the server (people, teams, sessions, countries) | Picker with the search field at the top of the popover; results filter as you type; keyboard first |
| Several choices | the same Picker in multiple mode: chips in the field, a check per option, "Select all / Clear" when the list is long, a count when chips overflow |
| Free text with suggestions (a tag, an email) | the Picker in "allow custom value" mode |

Rules for every case:

- The selected option shows a check at the END of the row and the accent tint; the label is start-aligned (mirrors
  in right-to-left layouts).
- 4 px gaps between options (5e "Stacked items never touch").
- Options carry an icon only when every option has one of the same kind. A language is shown in its own script with
  no flag or icon; currencies may show their code and the country's flag.
- A language is NEVER tagged "Beta" (owner, 19 Nov: the tag and its flag are gone everywhere). Choosing a
  language is not this picker at all: it is the one [Language switcher](#language-switcher).
- An empty search shows "No matches" with the typed text. A long list is virtualised.
- The search input is 16 px on narrow screens so the page never zooms, and the popover stays above the on-screen
  keyboard. Search is case and diacritic insensitive, Arabic and Russian included.
- On phones the picker opens as a bottom sheet, with the search field pinned at the top when searching applies.
- An optional field has a clear button; the chosen value shows when the control is closed.

**Picker: every state.**

| State | What it shows |
| --- | --- |
| Counts | "Showing 50 of 214" in the popover while scrolling a long list (the server's total when known); "3 selected" in multiple mode |
| First load | 5 skeleton rows |
| Search in flight | a small spinner in the search field; the current results stay until new ones arrive (no flash of empty) |
| Loading more | a spinner row "Loading more" at the bottom (`loadingState = loadingMore`), asked for about 5 rows before the end |
| End of list | a quiet last row "That's all 214"; never an endless spinner |
| No options at all | the list's empty text with its action where the person may act ("No teams yet · Create a team") |
| No matches | "No matches for "…"" with a Clear search action |
| Error | a "Couldn't load. Try again" row with a retry; never "No matches" for a list that has not arrived |
| Offline | the offline line; options already loaded stay selectable |
| Search | pinned at the top of the popover, debounced 250 ms, a server search for server lists (from 1 character), the match highlighted in each option; type to search, arrows move, Enter selects, Escape closes, Home and End jump |
| Scroll | the list scrolls inside the popover (at most about 320 px tall on desktop, the sheet height on phones), with a fade at the top and bottom edges while more content exists; in multiple mode the selected options are pinned at the top; long lists virtualised |
| Options | one or two lines (label and a muted detail); an avatar or icon only when every option has one; a disabled option says why on hover and focus; groups have sticky group headings |
| Multiple mode | chips in the field, removed with their cross or Backspace; "+4 more" when chips overflow; Select all and Clear for long lists; the popover stays open while choosing |
| Field states | every state of the states table (5e "Every interactive element has every state"): rest, hover, focus, open, disabled, read-only, invalid with its message, and loading the saved value |
| Phones | a bottom sheet with the search pinned at the top, the list filling the sheet, and a Done button in multiple mode |

A chosen value missing from the current options is kept, never dropped by the next change.

Where it lives:

- Console: `EnumCombobox` / `EntityCombobox` / `ScopeCombobox` / `TeamCombobox` from
  `components/dashboard/pickers` (all render `SelectField`); `defineForm` selects render the same picker in
  `@academorix/forms`.
- Ops console: `Picker` from `apps/academorix/ops/src/components/picker/picker.tsx`.
- Not value pickers, so they stay menus: action menus (row `•••`, bulk actions, account menu, share and export
  menus).
- A raw `<select>`, HeroUI `Select` or Pro `NativeSelect` fails lint (`apps/academorix/console/scripts/check-pickers.mjs`,
  run by the console and operator `lint` scripts).
- Mobile (`apps/academorix/mobile`): `SearchableSelect` from `components/ui/searchable-select.tsx` (HeroUI Native Pro
  `ComboBox`). New screens use it; existing chip rows that pick from an unbounded list (rosters, teams, orders)
  move to it as they are touched (`cbc6fc6270:docs/plans/ui-component-map-2026-11-11.md` §3a). Two to four fixed options
  with one choice are the `SegmentedControl` ([5g.17](#5g17-segmented-control-owner-2-dec-2026)); `FilterChip` stays for filters that combine. Several people from a list the server searches (message recipients) use
  `SearchableMultiSelect` from `components/ui/searchable-multi-select.tsx` (Native Pro `Autocomplete`, chosen
  values as a `TagGroup` with remove buttons). Both take the options' query state (`optionsQueryState(query)`
  from `components/ui/searchable-state.ts` gives `isLoading` / `isError`) for the loading and error rows above.
- Mobile view switches (two to four mutually exclusive views or modes, such as People / Whole team in a new
  message): the phone `SegmentedControl` on HeroUI Native (ACA-3099, [5g.17](#5g17-segmented-control-owner-2-dec-2026)), with the selection haptic. It
  replaced `ViewSegment` (`components/ui/view-segment.tsx`, Native Pro `Segment`) on 3 Dec 2026: every phone
  switch is `components/ui/segmented-control.tsx` and no screen renders `Segment` directly.

### Language switcher

One switcher in every app (console, Ops, Oversight, sites, landing, help; the phone as a sheet). Lead decision
19 Nov 2026, full spec `LANGUAGE-SWITCHER-SPEC.md`. It replaces every other language picker. Code: the model
`packages/figentra/i18n/src/core/language-switcher.ts` (rows, groups, search, speech) and the web component
`LanguageSwitcher` of `@academorix/i18n/web`; the phone draws the same model as a full-height sheet. An app
passes its own words and the choice (`value`, `onChange`); it never draws its own language list.

- **Trigger.** A quiet secondary control: a globe icon and the current language in its own name ("English",
  "العربية"). Never lime: lime is the one main action of a view. On the phone it is a settings row; in the website
  footer it is a link-style trigger. Both open the same list.
- **List.** A search field first. Search matches the native name, the translated name, the English name and the
  code ("ar", "عربي" and "Arabic" all find Arabic), case and accent blind. A **Suggested** group (the current
  language, the academy's, the device's, no duplicates), then **All languages** (all fifteen, sorted for the
  reader). While a query is typed there is one flat result list. An empty search says "No matches", never a
  blank list.
- **Row.** The native name first, in the body font, with its own `lang` and `dir`; the name in the reader's
  language second, muted and smaller, left out when it is the same. 40 px rows, 1 px separators on the surface,
  never cards. At most 8 rows show, then the list scrolls inside; 300 px wide on a computer; on the phone a
  full-height sheet with the search field fixed at the top.
- **Current row.** A lime check at the inline-end edge and the brand's lime slanted bar at the inline-start edge:
  the only lime in the list. Group labels use the section label (a lime slash, then small uppercase tracked
  text: "/ SUGGESTED"). The heading font is not used in the list.
- **No flags, no regions, no "Beta".** A language is not a country; with fifteen languages one searchable list is
  faster than region tabs; a listed language is a read language, so it carries no tag, and no flag drives one.
- **Switching** is immediate. The document `dir` flips for ar, fa and ur. The choice is saved on the MEMBER and
  follows them to every device (before sign-in it is saved per device).
- **Formats are separate.** Dates, numbers and currency follow the academy's country (Settings, "Region and
  formats"), not the switcher.
- **Keyboard and screen readers.** Arrow keys move, Enter selects, Esc closes. A screen reader hears the native
  name, then the translated name, then "selected".

### Shared parts (owner feedback, 19 Nov 2026)

One set of parts for the landing AND the console, in `packages/platform/ui` (`@academorix/ui/web`, styles
`@academorix/ui/parts.css`, imported after the HeroUI styles and the theming layer). Fix a cause here, never page
by page. The words always come from the app.

- **B1 Header over a hero.** A hero declares its tone (`data-hero-tone`, `HeaderToneProvider`, `ImmersiveHero`).
  At the top, both bars (the main bar and the product sub-bar) are transparent over the hero and use its text
  colours; once the hero has scrolled away they both become the solid header of the page theme. There is never a
  grey sub-bar: the sub-bar follows the main bar. The app's header reads `useHeaderMode()` and sets
  `data-header-mode` (`over-hero` | `solid`) and `data-header-tone` (`dark` | `light`) on its root.
- **C1 Segmented controls and radio groups.** A segmented control is the one `SegmentedControl` of [5g.17](#5g17-segmented-control-owner-2-dec-2026)
  (owner, 2 Dec 2026). It replaces the 19 Nov pill group (`--seg-inset` 3 px, `data-segmented`, the Pro `Segment`
  parts). Its thumb sits 4 px inside the track, with the track's corners minus 4 px. A radio group we draw keeps
  concentric corners: the inner radius is the outer radius minus the inset.
- **C2 Select-like triggers** (select, dropdown, language, date, combo, autocomplete): the default is the white
  `surface` with ONE edge. Hover: the edge strengthens, the fill stays white. Pressed or open: the accent focus
  ring, and the chevron turns. Disabled: muted text, the edge does not change.
- **C3 `ArrowLink`.** The one text link with an arrow. Hover and focus: the arrow moves 4 px in the reading
  direction (150 ms ease-out; mirrored in Arabic) and the text gains an underline with a 4 px offset. The colour does
  not change (colour is never the only signal). Reduced motion: the underline only.
- **C4 `Callout`.** One family for info, warning, danger and success: the same radius, padding, icon slot, tint and
  edge rule; the tone changes two variables only. A warning in a frame and a callout in the text are the same part;
  "The pain" is one of them, never a red-edged box of its own.
- **G `ImmersiveHero`** (approved by the lead; the page wiring waits for the concept board). Full bleed, starting under
  the header, which is transparent on it (B1); the copy stays on the page grid and the picture uses the whole width.
  Motion with meaning: its pieces arrive in reading order (`heroStep(n)`), it replays when it scrolls into view,
  rests after about 6 s (never an endless loop), and under reduced motion, and with no script, the final still frame
  shows.
- **I1 `LogoMarquee`** ("Works with"). One row, a continuous slow scroll of about 40 s a loop, paused on hover and
  focus, faded edges; real logos at one height on the ground in monochrome, each vendor's own mark under its brand
  terms, no boxes and no letter avatars, accessible text on every logo; a logo that is not available yet carries a
  small "Coming" chip inline; reduced motion shows a still, wrapped row; Arabic scrolls the other way. Limits: only
  providers we really integrate with in code (the services inventory is the source), and NEVER a customer's or an
  academy's logo (no customer logos or figures).
- **I2 `FeatureThumb`.** A composed miniature, not a crop of a full screen: ONE focal element of the screen (a card,
  a list or a chart), whole and centred, at the section-card scale (type 13 px, never larger than the page's body
  text); at most one edge fades, and nothing is cut mid-word or mid-button (text ends in an ellipsis); a white surface
  with one edge on the ground ("Surfaces"); "Coming" chips sit inside the padding, never on the frame edge. A
  placeholder (a dashed poster box, grey bars) is never a thumbnail: it gets real demo-world content or goes. Each
  thumbnail is rendered per language.
- **M2 `ProofPoints`.** The one row of short facts ("One owner and one due date per case"). It replaces every
  tiny-check row on the site and in the product pages: a 20 px icon (the check unless the point brings its own) in
  a 32 px tile tinted with the brand colour, then the sentence at body size, 16 px, never a caption and never under
  15 px, left-aligned (start in Arabic). Two or four columns on a desktop, two on a tablet, one on a phone. The
  icon is decoration (`aria-hidden`); the sentence is the content; the row is a list. A fact that needs more than
  two lines is a card, not a point. The words come from the page.
- **J `PersonAvatar`** (owner, 19 Nov: every avatar changes to the cast; lead ruling; CTO, 27 Nov: a person never
  gets an initials tile). The one picture of a person: web `@academorix/ui/web`, phone
  `apps/academorix/mobile/src/components/ui/person-avatar.tsx`, email `PersonAvatar` in `@academorix/emails` (`components/parts.tsx`);
  the rules once, in `@academorix/ui/person`. Every people list (athletes, families, guardians, staff, the People 360
  header, pickers, presence) draws it. What it shows, first that applies: a photo the person consented to and chose
  (an athlete's where the screen may show one; a staff member's approved official photo, a signed URL never built from
  a name or an id, with the verified mark); the cast character they picked; else their **default cast character**,
  `defaultCastId(publicId)` (FNV-1a over the PUBLIC id, `ath_…` / `usr_…`, onto `CAST_IDS`), so one person has one
  face on every screen, in every app and after every reload. Never seeded by a name. A guardian never has a photo. A
  picture that fails falls back to the default head; if that fails, the plain ground, named by the person, with no
  letters. The cast heads ship with each app (`apps/academorix/landing/public/cast`, `apps/academorix/console/public/cast`,
  `apps/academorix/mobile/src/assets/cast`, byte-equal, checked by the apps' tests) and as PNG for email (`apps/academorix/landing/public/cast/email`,
  absolute URLs). `castImageUrl(id, size, base)` builds a web address and refuses anything that is not a lowercase id.
  Round, one edge, five sizes: xs 24, sm 32, md 40, lg 56, xl 80 (or a px size, or `auto` from the class). The name is
  the accessible name (`alt` on the image). Letters exist only for things that are not one person, from the one
  `initialsOf` (`@academorix/ui/names`). Where this conflicts with the older "Avatars" rules in 5f (drawn avatars for
  athletes and families), this entry wins; the drawn character stays for the avatar builder and its previews.

### Feedback: toasts, alerts and notices (owner OK, 19 Nov 2026)

One look for every message a screen gives back, on the web in `@academorix/ui` (`@academorix/ui/feedback.css`,
imported after the HeroUI styles; `notify` and `NotifyRegion` from `@academorix/ui/web`) and on the phone through
HeroUI Native `Alert` and `useToast` with the same words and durations. It is HeroUI `Toast`, `Alert` and
`AlertDialog` themed once; no app writes its own toast, banner or notice box. The proposal and its boards:
`FEEDBACK-PATTERNS-PROPOSAL.md`.

- **The recipe.** A soft tint of the status, ONE 1 px edge all the way round, the Surface corner (6 px), no bar on
  any side, an icon at the start (20 px in an alert, 16 px in a toast), the title (14 px, 600), one line of body
  (14 px, 13 px in a toast), at most one action, then close (inside the card; see "Close" below). An alert in the page is flat; only a floating toast and
  a dialog carry the one soft shadow. The same recipe in dark: the dark soft token as the fill, the icon in the base
  status colour, the title in the normal text colour. The academy's brand colour never changes it.
- **Six statuses.** Neutral (this is `info`; it is not lime and not blue), success, warning, danger, Academorix AI
  (the AI mark and the AI edge on a neutral fill, no colour of its own) and loading (a spinner that tracks real
  work). A status is never colour alone: icon and words. The tip is neutral with a light bulb (the sparkle belongs to
  AI only).
- **Time.** `notify`: success and info 4 s, warning 6 s, a toast with an action 8 s, danger and loading until they
  are done or dismissed; a danger toast is never pushed out by a newer success. "Keep messages on screen longer"
  multiplies the times (`scale`) and never shortens them.
- **Hover or focus pauses the timer (ACA-2470).** While the pointer is over a toast, or the focus is anywhere inside
  one (Tab to its action or its close), every toast's countdown stops; when the pointer leaves and the focus moves
  out, each resumes with the time it had left, never restarting and never cut short. A touch is not a hover: on a
  touch screen only the focus pauses. `NotifyRegion` gets this from HeroUI's toast queue (the region's pointer and
  focus-within listeners); the tests in `@academorix/ui` hold it with fake timers.
- **Place.** Web: bottom centre, 460 px wide (the screen minus 2 rem when narrower), at most three visible, older
  ones wait. Phone: at the top under the status bar, two visible, swipe away.
- **Loading, then the result.** `notify.promise(promise, { loading, success, error })`, our own: the loading toast
  closes and the result is a new toast, success for 4 s or a danger that STAYS. The library's own `toast.promise`
  lets an error leave after 4 s and is not used.
- **Action.** One flat secondary small button ("View", "Undo", "Reload"). The ledge key belongs to the main action of
  a view and to the confirm of a dangerous dialog (the red key on its ledge on the web, solid red with no ledge on
  the phone). Undo's accessible name says what it undoes ("Undo notification change").
- **Undo is named by type (ACA-2470).** `notify`'s `undo: { label, onUndo }` requires `label`, the accessible name
  in the person's language ("Undo cell change"); there is no default, so an unnamed Undo does not compile.
- **Close: the Esc key, inside the toast (owner request 27 Nov; ACA-2470).** The close control sits INSIDE the card,
  at the inline end of the first row, after the one action, on the toast's own padding; nothing hangs over an edge
  or a corner. Where there is a keyboard (a fine pointer) it is a small keycap reading "Esc" (the key's printed name
  in the person's language: "Échap" in French, "Esc" elsewhere), drawn from the recipe: the surface fill, the
  status's 1 px edge, the small corner, 11 px muted text, the same focus ring as every control. On a touch screen
  (`(pointer: coarse)` or `(hover: none)`, a media query, never a user-agent check) the same button shows the X
  icon, 32 px square, still inside. A loading toast shows the X too (Esc does not close it). The button is always
  visible on the front toast (no hover reveal), its accessible name is "Dismiss" in the person's language, the
  keycap and the icon are hidden from assistive tech, and it carries `aria-keyshortcuts="Escape"`. Words come from
  the app (`NotifyRegion labels`). The phone app is unchanged: swipe away.
- **Esc closes the top layer first (owner request 27 Nov).** Toasts are the top layer (5g.5 z-order), so the Esc key
  dismisses the NEWEST open toast; the next Esc the one before it; only when no toast is open does Esc reach the
  dialog, drawer or popover under it. One Esc closes one layer: `NotifyRegion` listens in the capture phase, and
  while a dismissible toast is open it closes the newest, prevents the default and stops the event, so a HeroUI or
  React Aria dialog under it stays open. Esc never dismisses a loading toast, ignores modifier keys and IME
  composition, and does nothing when no toast is open. A toast that must stay (danger, an action with Undo) keeps
  its timing rules; Esc and the close button are the deliberate ways to dismiss it.
- **Spacing and alignment (owner request 27 Nov).** One gap (12 px) between icon, text, action and close; the icon,
  the action and the close are vertically centred with the title's line. Light and dark come from the theme tokens
  only (no colour literal in the toast row). Arabic: the row uses logical properties only, so the icon is at the
  start and the keycap at the inline end. Reduced motion keeps the final state with no slide.
- **460 px screens (ACA-2470).** The toast never overflows a 460 px viewport: the card is at most the screen minus
  2 rem (`max-inline-size: min(460px, 100vw - 2rem)`, border-box); the text column is the part that gives (it
  shrinks and wraps, and a long word, address or number breaks), while the icon, the action and the close keep
  their size and stay inside the card.
- **Announced.** Only danger is `role="alert"` (an inline danger alert also moves focus to the first wrong field);
  warning, success and info are `role="status"`. The web toast keeps the library's assertive announcement.
- **Field messages** are text under the field, not a box: a hint in muted, an error in danger with its icon and words
  that say how to fix it (12 px, `.field-error`); the field takes the danger edge.
- **The story callout.** A sentence in website copy ("Saturday, 18:05. The drawer is short...") is content, not a
  status: neutral fill, the one edge, no bar, no red; the time sits above as a small muted eyebrow. Red is for errors.
- **One per level.** App strip, page, section, overlay, field, toast: Notices ("Where a notice may appear") stays the
  rule; this section only changes how each one looks.

### What's New (owner, 29 Nov 2026; ACA-2859)

One way to say what changed, in the console, the desktop app and the phone app. Boards: `WhatsNewDialog`,
`WhatsNewSeveral`, `WhatsNewVideo` and `WhatsNewHistory` (each also dark, Arabic and Arabic dark) and the phone's
`WhatsNewPhone` (the same four). It replaces today's console dialog (`components/platform/whats-new.tsx`) from the PR
that builds it.

- **MUST** One source: the release notes kept in Ops per app and platform (board `OpsReleases`), each update with
  its product, version, words, media and two links. The dialog, the phone sheet, the history page and the help
  centre's and landing's changelogs all read it; nothing is typed into a screen. All 15 languages, Arabic right to
  left.
- **MUST** Only what is true for the person, from the server: their role, the academy's products, add-ons and
  modules, and feature flags; a note behind a flag stays hidden while the flag is off, in the dialog and in the
  history alike. The console and the desktop app show console and desktop news; the phone app shows phone-app news
  only and never a card that sends the person to the console. A release from before the person's account was made
  is not news.
- **MUST** When: once per release, only after any other dialog, drawer or sheet has closed, at most one a day.
  Never on the kiosk or the check-in station and never during a live session.
- **MUST** Closing it in any way (Close, Escape, Skip all, Done, a swipe down) marks the release as seen for that
  person on every device; it never comes back by itself.
- **MUST** One update is a dialog (940 × 540, never a focus modal): the words on the start side, the media on the
  end side on the illustration panel. The words: a "New" chip,
  the product and version, the title, one line and at most one muted line; then "Read the guide" (its help
  article) and the primary, which deep-links to the feature ("Open the command centre"; a link that leaves
  carries the new-tab mark). Close ("Close What's new") sits at the top end. Below 900 px it is a sheet with the
  media on top.
- **MUST** Several updates are cards, one at a time: "2 of 3", Back and Next (Done on the last) and Skip all, which
  closes them and marks the release as seen.
- **MUST** An update with steps (at most six) shows them as a slider inside its card ("Step 2 of 3", named
  previous and next buttons): each step moves on after 6 s while its bar fills, pauses on hover and focus, and waits for a press
  under reduced motion (the carousel rules, 5g.11).
- **MUST** Media is a picture, a live mock of the product or a short clip, made from the product with the sample
  academy and the fictional cast, and named for what it shows. No words inside a picture: captions in the reader's
  language, one clip per language. A clip has no sound, loops while the dialog is open, and has a pause button and
  a captions switch; under reduced motion it shows its still frame and plays only when pressed; a clip that cannot
  play shows the still and "This video can't play right now." with Read the guide.
- **MUST** History: Help › What's new (the Help panel lists it; on the phone Me › Help and support): every release
  newest first with its version, date and a "New" chip until seen; a product filter (one choice, each with its
  count); each update with its picture, product, title, line and the same two actions; "Full changelog" with the
  new-tab mark; a skeleton while it loads.
- **MUST** Phone: a bottom sheet of cards that swipe sideways, the next one peeking, a light haptic as each settles
  (`@/lib/haptics`); Skip all at the top and Done on the last card; a swipe down closes it.
- **MUST** The dialog and the sheet are named "What's new"; the card count and the step are said ("2 of 3"); swipes,
  arrows, Back and Next follow the reading direction in Arabic.

### App updates (owner, 29 Nov 2026; ACA-2860)

How every app moves to a new version: quietly by default. Updates download in the background and apply at the next
start; the person is asked only when a reload or a restart helps, and stopped only below the minimum supported
version. Boards: `AppUpdateConsole` and `AppUpdateDesktop` (each also dark, Arabic and Arabic dark) and the phone's
`AppUpdatePhone` (the same four).

- **MUST** One control in Ops per app and platform (web console; desktop on macOS, Windows and Linux; iOS; Android):
  the latest version, the minimum supported version, the rollout share and the release notes (they feed What's
  New). The apps read it from one public config endpoint; a screen never works a version out itself.
- **MUST** In Ops a raised minimum takes effect only after a second person confirms it, and it can never be set
  above the latest released version.
- **MUST** Two levels only, named in ACA-2860's words: a soft prompt when the running version is below the latest
  version, and "Update required" only when it is below the minimum supported version. No other threshold name is
  used in a screen, a board or a note. The new-version toast (web and desktop) is the
  one toast that is not the result of the person's own action (5g.8).
- **MUST** Version numbers are semantic: `1.0.0`, then `1.1.0` and on (`apps/academorix/docs/src/internal/release/`); the minimum supported
  version and the latest version are compared as such, and the minimum can never be above the latest.
- **MUST** An update never interrupts a payment, a check-in (the station and the kiosk), a register, a live session
  or a form being sent: the prompt waits until it is done, and the screen says so in its notice slot ("The console
  needs an update. It reloads when this payment is done, and your drafts are saved first."; on the phone "Finish
  this register first, then update the app."). The check-in station shows nothing; a register shows one warning
  banner. Drafts are saved first on every surface. Before sign-in the full-page update state stays as it is.
- **MUST** Web console, soft: a neutral toast "A new version is ready" with "Reload", at most once a day; reloading
  keeps drafts. Dismissed, it waits in Activity › Updates ("A new version of the console is ready", Reload), kept
  30 days and never counted.
- **MUST** Web console, required: a dialog that cannot be dismissed, "Update required" with "This version of the
  console is no longer supported. Reload to get the latest one."; it lists the open drafts with their state
  (Saving…, Saved), saves them, then reloads ("Reloading…").
- **MUST** Desktop app: the update downloads in the background and installs at quit or the next start. Once it is
  ready a toast says "Version <version> is ready to install." with "Restart to update"; it stays until pressed or
  dismissed, and the app menu keeps "Restart to update", in place of "Check for updates…", until the app restarts.
  Below the minimum supported version the app shows its own Update required page, a full-page state ("Full-page
  states"), with the `onboarding` brand drawing, the download in words and a speed bar ("Downloading version 1.1.0,
  87%, 83 MB of 96 MB"; a percentage is written "87%", no space, 5g.9), "Your drafts are saved before the app
  restarts." and Restart to update, disabled until the download is done. The updater is Electron's
  (`electron-updater`).
- **MUST** Phone: an over-the-air update applies at the next open with no prompt; an urgent one may apply at once,
  only on a screen with nothing in progress. A store update shows the soft "Update available" notice at the top of
  the first screen ("A newer version of Academorix is available.", Update and Later), at most once a day; Later
  hides it until tomorrow and Me › Version keeps its Update button. Below the minimum: the full-page Update
  required ("This version of Academorix is no longer supported. Update the app to keep going.") with Update, which
  opens the App Store or Google Play.
- **MUST** Every prompt in all 15 languages, Arabic right to left; progress said in words; nothing moves under
  reduced motion.

### Choosing how something looks: picture choices

A choice that changes how something looks or is laid out is offered as picture choice cards (owner
decision, 2026-11-13): one card per option with a small drawn preview of the result, a radio, a name and
one line. The model is the Navigation choice in Your settings, Appearance (Grouped / Two-level / Workspace).

- Use it for two to four options whose difference can be seen: layout, theme, list density, calendar view,
  register style, check-in mode (desk, kiosk, coach's phone), receipt, certificate and message templates,
  dashboard defaults, chart type, page section style.
- The preview is drawn from the theme tokens (bars, blocks, the accent for the selected part). Never a
  screenshot and never a decorative illustration. It shows only what differs between the options.
- A setting on a scale (text size, row height, contrast) keeps its segmented control and gains one live
  preview strip that changes with the choice.
- Not for yes / no (a switch), not for names, numbers or dates, and not for a choice with no visible result
  (a segmented control or the picker above). One row of cards per setting; five or more options
  are a list.
- The one line states the consequence when there is one ("Families see this on every invoice").
- The radio and the name carry the selection. The picture and the accent outline are never the only signal;
  the group is a radio group with a label, each card is one radio, arrow keys move between cards.
- Console: a HeroUI `RadioGroup` with card-style radios; the preview is an `aria-hidden` element inside the
  card. Mobile: the same pattern with HeroUI Native `RadioGroup`, cards stacked in one column.
- The picker rule above still applies to picking a value from a list; this rule is only for choices the
  person can see.

### Editors with a live result (brand editor)

A settings page whose controls change something the person needs to see (Settings → Branding) is
two panes: grouped controls on the left, a sticky preview on the right under the header, with its
own scroll when taller than the window. The preview is drawn from the unsaved draft, so a change
shows at once and nothing needs a scroll up. Tabs in the preview switch the surface (console,
parent app, coach app, email). Below 1180 px the preview becomes a collapsible section above the
controls. Use `SettingsPage wide` for such a page; ordinary settings pages keep the normal width.

### Guided journeys: four step states

A guided journey (onboarding) shows each step as one of four states, decided by `stepState` in
`@academorix/domain`, never from "is it before the current step": **done** (a tick), **to finish**
(a hollow ring and the words "to finish", visible and not only for screen readers: the step was put
off, or finished with nothing done), **current** (`aria-current="step"`), and **upcoming**. Colour is
never the only signal. "Skip for now" and "I'll do it later" both record a skip; nothing that was not
done is recorded as complete. The progress bar, the resume card ("3 done, 2 to finish") and the
finish pages read the same function. The named steps are `StepProgress` (HeroUI Pro `Stepper`,
`components/platform/step-progress`), fed each step's state; its "to finish" step shows a ring glyph and
the words under the name. The journey frame wears the theme runtime's colours (Academorix's
until the academy has saved its branding). Quiet-hours style times use the HeroUI `TimeField`
(the installed HeroUI Pro has none), never a browser `<input type="time">`.

### Apps store patterns (apps.academorix.com, ACA-2603 to ACA-2609)

The store is a public site of the landing (`apps/academorix/landing`, route group `(apps-store)`), drawn with the landing's kit and
tokens, light and dark, left to right and right to left. Boards: the `AppsStore*` set of the landing canvas (v94):
AppsStoreIcons, AppsStoreHome, AppsStoreCategory, AppsStoreApp, AppsStoreInstall, AppsStoreRequest,
AppsStoreLanding and AppsStoreHub, each light, dark, Arabic and phone. Every fact on a store page (status, price,
category, partners, what an app reads and changes) comes from the catalogue (`lib/apps-store/catalogue.ts`, the price
book, the one status source the landing's "Coming" badges use); content holds words only. Nothing ranks an app: no
rating, review count, "popular" label, install count or "most used" order exists in the model or on a page.

#### App icon tile

- **One family for our own apps.** Every first-party app (an add-on, or a service of ours such as Payments or Text
  messages) has one tile from `@academorix/brand/app-icons` (`APP_ICON_NAMES`, 25 tiles, board AppsStoreIcons), drawn
  by `AppTile` (`apps/academorix/landing/src/components/land/kit/app-tile.tsx`). A new app gets its tile in that file first; no screen
  draws one.
- **Anatomy.** The dark illustration panel in light and in dark pages (the tile wears the dark illustration tokens,
  `--illustration-*` under `.dark`); four thin backdrop bars and three unequal speed bars trailing the object on the
  start side, all on the brand lean (10 degrees); one object in brand lime, about half the tile: a unit pictogram or
  an illustration object of the brand set, never a new drawing. Colours only from the illustration tokens: never a
  colour per app, never a word inside, never a partner mark inside.
- **Corner** the app tile role, `--radius-app-tile` (22.5 %, see Radius roles), the same corner as the console's
  install drawer tile (`DrawerAppTile`). On a dark page the tile carries a 1 px inner ring of the
  primary at 34 %, so it does not sink into the page.
- **Sizes** 128, 96, 72, 56, 48 and 40 px show the bars; at 32 px and below the bars drop and the object fills the
  tile. In use: store card 56, landing Apps page shelf 48, app page head 104, spotlight and price lines 40, console lists
  and category rows 32.
- **Right to left** the art mirrors, as the illustrations and the product lock-ups do.
- **Coming** apps keep their tile; the status chip beside the name carries the word, never a greyed tile.
- **Partner apps never get a tile.** A partner's app shows the partner's own mark from `provider-marks.ts`
  (`ProviderTile`), unaltered, or, with no approved file, its name alone (UAE PASS until the official kit file is in
  the repository, Zendesk, Freshdesk, Tawk.to). The Academorix app keeps its own icon (the A on volt).
- **Accessibility.** Beside the app's written name the tile is decorative (`aria-hidden`); a tile standing alone is
  `role="img"` named "<app> app icon".

#### Works-with item

- **The line.** "Works with" in muted 13 px, then each partner in the catalogue's order: its mark (`ProviderTile`
  size `xs`) and its product name in the body face, semibold. Our own option is written as words ("Academorix's
  account"). A partner with no approved mark is its name alone. A Coming partner carries the Coming chip (`Status`).
- **The strip** ("Works with the services you already use"): one outlined chip per partner, 48 px high, the mark and
  the name, the Coming chip inside it; the strip's link opens the full directory. Partners come from the catalogue
  (`worksWith` and the connections), never a hand-written list.
- **Marks** only from `provider-marks.ts` (Simple Icons and the official files). One-colour marks take the brand colour
  on light and the foreground on dark (logos README); file marks (Unifonic, Footbar) are shown unaltered. Never a
  drawn, traced, recoloured or derived mark; a board's stand-in is replaced by the official file or by the name.
- **Never an endorsement.** Every store page carries "Works with, not endorsed by. Marks belong to their owners." in its
  fine print, and the strip's lede says the same.

#### Store app card and spotlight

- **Card** (board AppsStoreHome, AppsStoreCategory): one surface (`rounded-surface`, 1 px separator edge, no shadow),
  24 px padding (20 on phones). Top row: the tile (56) or the partner's mark, the name (17 px semibold) and the maker
  under it ("By Academorix" for our own apps); a status chip at the inline end only when the app is not Live (Coming,
  Beta). Then one muted line (the catalogue's tagline, two lines at most), one **fact chip** and the works-with line.
- **The fact chip** is the catalogue's answer for the chosen plan, never typed: the price line from the price book
  (tag icon, AED with two decimals, "AED 29.00 a month"), "Free to connect" (link icon), "Included on every plan"
  (check icon), or "Needs <plan>" (lock icon). A plan agreed in a contract shows no amount. **A Coming app shows no
  price and no Install**, only its status, line and partners.
- **Grids**: three columns from 900 px, two from 600 px, one on phones; 16 px gaps (12 on phones). Shelves are built on
  facts (free on every plan, add-ons on your invoice for the chosen plan, coming next), never on popularity.
- **The chosen plan** is one control in the store's header ("Prices for <plan>", the shared picker, ui.md "Choosing
  a value"); every price on the page follows it at once; Pro is the first choice.
- **Link**: when the app page exists the whole card is one link (`MoreLabel` "See <app>" inside, no nested link);
  until then the card is not a link. A card that carries an Install (the add-ons shelf) keeps the Install as its own
  link and its **name** is the link to the page instead, so no link sits inside another. An Install is a hand-off to
  the console (below), never a store action. While paid apps can't be charged (`ADD_ON_BILLING_READY` off) the
  add-ons shelf shows no Install at all (`storeShowsInstall` says no), so the console never refuses what the store
  offered; the card keeps its price line and links to its page where one exists.
- **Spotlight**: two wide cards (one column on phones). A photo band of a named **adult** cast member from the photo
  library (`PHOTOS[id].person` set; never a child on a public page), with a product fragment at the inline end (one
  ring, sample academy data, the fragment's words in the page's language). Under it: the eyebrow "In the spotlight", a
  title (24 px bold), one paragraph, the app line (tile 40, name, its fact chip as words), works-with, and "See <app>"
  (`More`). Only a **Live** app (catalogue status, Ops record first) may be spotlighted; any other is left out.
- **Category card**: the category's brand illustration on the illustration panel (16:9 top), the name, the number of
  apps the store lists there (a count of apps, never of installs; the same number the category page shows) and a row
  of up to four tiles at 28 px. The whole card is one link to its category page. "All apps" closes the grid with the
  3D A.
- **Motion**: checklist C1. Cards rise into place on entry, 60 ms apart (`Stagger`), and prices roll (`Roll`), once
  per page view; under reduced motion everything is settled at once.

#### Category page

The category page (board AppsStoreCategory, ACA-2604; `/category/<slug>` on the store host, the slug from the shared
list in `@academorix/domain`) is the same parts in the same order for every category:

1. **The store's header** with the category menu ("Categories", a menu of the seven category pages, the current one
   marked) and the store's search field (the home's search, results under the header, the page's parts step aside
   while a search shows); the plan picker, the language, Sign in and Book a demo as on the home. On phones the
   search takes its own row under the bar and the category menu stays in the footer and the breadcrumb.
2. **Breadcrumb** (HeroUI `Breadcrumbs`): Apps › the category.
3. **Banner**: one soft panel (`--accent-soft` light, the illustration panel dark; a 24 px corner, 24 px from the
   page edges, 16 px and 12 px on phones) with the eyebrow "Category", the category's name as the page's one `h1`,
   its lede and three fact chips: how many apps the page lists, the services they work with ("Works with 5
   services", or "Works with <name>" for one; none when no app has a partner) and the price mix on the chosen plan
   ("Free", "Paid", "Free and paid"). The category's brand illustration (the same one as its category card) fills
   the inline end, mirrored in right to left; on phones it sits under the words.
4. **Filter row**: "Works with" and one single-choice chip row (HeroUI `TagGroup`, 36 px chips): All, then
   "Academorix's account" when an app of ours is listed, then each partner of the listed apps with its own mark
   (`ProviderTile`, the works-with rules) in the catalogue's order. "Price" is a segmented control (Any, Free, Paid)
   read for the chosen plan; "Sorted" is the shared picker (A to Z, Free first), never by popularity or installs.
   Below the wide layout (under 1024 px), where the header leaves the plan out, the row's trailing group opens with
   the same "Prices for" picker, as the home's add-ons head does, so the prices can be read for any plan on tablets
   and phones. Filtering only hides cards, so the first paint is the whole list (no layout shift without script); a screen reader
   hears "<n> apps shown" after a change, and no match shows the empty line with "Show every app".
5. **Grid** of store app cards (the store app card above; three columns from 900 px, one on phones, 20 px gaps). A
   card may carry a **stage** on top: a soft panel (the banner's colour) with one product fragment of sample words
   (an email, a text or a chat message from the sample academy), one ring, cut at the card's edge, hidden from
   assistive technology. A card without a stage is the plain card. A Coming app keeps its status chip and shows no
   price; an add-on no plan prices (a contract) is not listed.
6. **Also useful**: "Also useful for <the category's words>" with "From other categories", up to four row cards
   (tile 48, name, one line, the fact chip, works-with) of apps filed elsewhere, two columns, one on phones.
7. **Rules panel**: "How these apps treat <people>", three cards (36 px soft icon square, a bold line, one muted
   line), each a fact the product enforces (from the catalogue's disclosures and the PII rules), never a promise the
   code does not keep.
8. The lime **request slab** and the store's **footer**, whose category names are links to their pages.

#### App page parts

The app page (boards AppsStoreApp, Dark, Ar and Phone P1-P3, ACA-2605; `/app/<id>` on the store host, the id the
catalogue's) is the same parts in the same order for every app. An app has a page only when the page document
carries its words (`appPage.items`, what it does, if you remove it, its questions); every fact on it is the
catalogue's. An add-on no plan prices (a contract on every plan) has no page, as it has no card.

1. **Header** as on the category page (the category menu and the store's search), then the **breadcrumb**
   (HeroUI `Breadcrumbs`: Apps › the category › the app).
2. **Head**: tile 104 (the partner's mark at `lg` for a partner app), the name in the display face as the page's one
   `h1`, the maker ("By Academorix" for our own apps) and the works-with line (or, with no partner, the app's own
   line: "Works with the domain provider you already use"), the lede, and three fact chips: where it works and what
   renews (the app's words) and its category (the shared list's name). Phones stack the tile over the words.
3. **Price card** at the inline end of the head (below 1024 px right after the head, with the "Prices for"
   picker above it, since the header leaves the plan out there), one surface: the amount
   in the display face (the price book's `addon.<id>.<plan>` through the landing's one money function, AED with two
   decimals) and "a month, on <plan>" (the price-line pattern without its amount), drawn once per plan and shown for
   the chosen plan (`data-plan`). Then **Add to your academy** (lime, block, external mark), the hand-off of
   "App install hand-off" with the app id only (`storeInstallHref`), shown only where `storeShowsInstall` says so
   (Live or Beta, priced on that plan, and paid apps can be charged: `ADD_ON_BILLING_READY`). Under it "Opens your console." in bold with who may add it ("An owner adds
   it; staff ask an owner, with the price.") and one muted line: the plans that include it and "On the invoice of
   the 1st, with the first partial month." The store never prints a partial-month amount: the console's quote is
   the server's. **Exactly one primary action on every plan** (CTO ruling, 30 Nov; r5): on a plan with no price
   (a free connection, a plan that includes the app, one it needs a higher plan for) the card shows that fact and
   the same **Add to your academy**, with "Opens your console." in bold and "It shows what your plan gives you and
   how to set it up." (`setUp`) in place of who pays; a connection's hand-off opens its own console page
   (`storeConnectionTarget`: the connector page, or UAE PASS on the member's security page). The one exception
   is the next sentence. **While paid apps can't be charged** (`ADD_ON_BILLING_READY` off, so the console's drawer refuses
   them as `billing_pending`) a priced plan keeps its amount and its "a month, on <plan>", and in place of the
   button, "Opens your console." and the invoice line the card says plainly "Paid apps are coming soon. You can't
   add this one to your academy yet." (info icon, 14 px, the foreground colour) and offers **Ask for it** (lime,
   block, a button, named "Ask for <app>" for a screen reader), which opens the page's request dialog ("Request an
   app") with the app's name in "Which tool?". The store never offers what the console refuses: Ask for it and
   Add to your academy never show together, and every other plan, a free connection and an included plan among
   them, keeps its Add. **A Coming app has no price card** and nothing to add or ask for: its status chip stands
   in the card's place, and no amount shows anywhere on its page (no price by plan either).
4. **Gallery**: a scroller of frames (`scroll-snap`, one frame and a part of the next visible), each with a lime-bar
   caption under it, then "1 of 3 · drawn from the product, sample academy" and the previous and next buttons
   (`aria-label`, disabled at the ends, mirrored in right to left). Frame one may be the **poster**: an adult cast
   photograph of the photo library (`PHOTOS[id].person`; never a child), with the round play pill only when the
   content gives a video file (no video, no play pill). Then the app's **fragments** (sample words drawn as a small
   piece of the product, the spotlight fragment kinds, hidden from assistive technology; the caption says what it
   shows), then the catalogue's **screenshots** (the docs pipeline's captures in the page's language, light and dark
   drawn both and shown by the theme, the caption and alt text the catalogue's), each only once captured. Never
   another company's screenshot.
5. **What it does**: three cards (soft 36 px icon square, a bold line, one muted line), three columns, one on phones.
6. **What it reads and changes**: one surface, three rows, Reads (eye) / Changes (pencil) / Never (no-entry), each a
   soft chip with its icon and word, then the catalogue's words (`DATA_KINDS`), the same words the install drawer
   shows. A Coming app whose access is not built yet says so in one row.
7. **If you remove it**: one notice row (info icon) that says what goes back to how it was.
8. **Questions** (the landing's `Faq`, the first one open).
9. **Reviews**: one notice row that says there are no reviews yet. No score, star, count or "be the first" prompt is
   drawn before real reviews exist (the catalogue holds none).
10. **Related apps**: up to three store app cards of the same category ("More from <category>."), "See the category"
    at the inline end of the head; a card links to its page when it has one.
11. **The side column** under the price card: **Price by plan** (each plan's line from the price book: the price
    line, "Included", "Free to connect", "Agreed in your contract" for a contract (never an amount), or "Not on this
    plan"; the chosen plan's row on the soft accent; the app's own line under the title; "From the price book, in
    AED, excluding VAT." per the owner's VAT ruling of 29 Nov 2026), **Works with** (the partners with their marks,
    or the app's own words and "No partner account to connect."), **Who processes its data** (each outside service
    of the catalogue's `processing` and where
    it processes, `ProcessorWhere` said in words; "Not confirmed yet" stays so), and **Before you add it** (the app's
    requirements with icons, then who may add it from the catalogue's permission and, when priced and paid apps can
    be charged, the invoice line).
    Below 1024 px the side column follows the main column (after the reviews row), and the related apps close the
    page. Nothing on the page is sticky: the side column is often taller than the screen.
12. The lime **request slab** and the store's **footer**.

#### Request an app

The request (boards AppsStoreRequest, AppsStoreRequestDark, AppsStoreRequestPhone and Dark, ACA-2607) is the store's
one way to ask for a tool it does not list. It replaces the old email to the team: what the person sends goes to the
support service, never to a mail link.

- **Where it opens.** From an **empty search** (option 1 of the brief): under "Results for <query>" one surface (the
  card surface, `rounded-surface`, 1 px separator edge, 40 px padding, 24 on phones) with the store's **apps and
  plans tile** at 200 px (the "Apps and plans" unit pictogram of the brand set on the app tile frame, decorative; 96
  px over the words on phones), "No app works with <query> yet" as the result's heading, one muted line, then
  **Request an app** (secondary, paper-plane icon) and "See all <n> apps" (ghost, arrow). Under the surface "Or
  browse by category": the seven categories as outlined chips, each a link to its page. The same dialog opens from
  the header's and the footer's "Request an app" and from the lime **request slab** that closes every store page,
  and from any address ending in `#request` (the landing's Apps page and the integrations hub link there). The
  empty search fills the tool with what was typed, and an app page's **Ask for it** (while paid apps can't be
  charged, "App page parts" item 3) fills it with the app's name; the other ways open it empty. Only the empty
  search files the request as from a search; an Ask, like every other way in, is from the store.
- **The dialog.** A centred dialog, 560 wide, over the scrim (the landing's `Modal`, as the add-on "Tell me when it is
  ready" dialog: a public form of three fields on the website; signed-in apps keep "never a form in a modal", 5g.5).
  On phones (below 640 px) it is a bottom sheet with a 20 px top corner, full width. Head: "Request an app" in the
  display face (upright, no capitals, in Arabic), one muted line ("We read every request and write back when it is
  planned."), Close. Body, one column, 16 px apart: **Which tool?** (one line, filled from the search), **What should
  it do?** (three lines), **Your email, to answer** (`type="email"`, left to right in Arabic) with its hint "Used
  only to answer this request." All three are required, so no label carries a mark (5g.6).
- **The academy row.** Only for a signed-in member with an active academy: a soft row (`--surface-secondary`, the
  field corner) with the home icon, "Academy, from your session: **<academy>**" and **Remove** (a quiet small
  button). The name is the session's (`GET /identity/me` through the store's own route); the request never carries a
  tenant id: the server takes the academy from the session, and Remove only sends "without the academy". Signed out,
  the row is not drawn and nothing about a session is asked. A signed-in member's email field starts with their
  account's address, which they may change.
- **Foot.** Cancel (secondary) and **Send the request** (the lime primary, paper-plane icon, 44 px), at the inline end.
  Sending keeps the button's size with the spinner in its place; the fields are checked when they lose focus and all
  together on Send, each error under its field (5g.6). A refusal from the server is one danger line under the fields
  ("Too many requests from this network. Try again in a few minutes.", "Your request did not go through. Try
  again."), the button then reads "Try again"; what was typed is kept.
- **Sent.** The dialog's body becomes the landing's thank-you line (`StateTile` ok, the same height): "Request sent"
  and "We will write to <email> when it is planned." with Close as the only action. Nothing counts down.
- **What is never there.** No child's name, birth date or health detail is asked; no partner mark is drawn; the typed
  words never reach analytics (the open is counted as `cta.store.request`, without a property).

#### Landing Apps page

The landing's Apps page (`academorix.com/product/apps`, boards AppsStoreLanding, AppsStoreLandingDark and
AppsStoreLandingPhone P1-P2 light and dark, ACA-2608) is a short overview that sends people to the store. It is a
landing page (the landing's header, product bar and footer; the landing header is not changed here) with four parts in
this order and nothing else: no price table (every add-on price stays on the pricing page, `/pricing/add-ons`), no
governance list, no developer cards.

1. **Intro**: two columns from 1024 px (words at the start, the shelf at the end), one column below it with the
   shelf under the words. Words: the eyebrow, the page's one `h1` in the display face with its marked words on the
   lime highlighter, the lede, then the actions: **Book a demo** (the page's one lime primary) and **Open the Apps
   store** (secondary, the external mark: it leaves the landing for the store host), then two notes in 13 px
   semibold, each with its icon (tag: "Priced once, in AED"; persons: "Staff ask, an owner decides").
2. **The app shelf** (a product fragment on a soft panel: `--accent-soft` in light, the illustration panel in dark;
   a 24 px corner, 24 px padding, 16 px on phones): a grid of app tiles, three columns from 600 px and two on phones
   (where it shows the first four and every tile switched on, so each amount of the total keeps its tile). Each
   tile is one surface (`rounded-surface`, a 1 px separator edge) with the app's icon tile at 48 (ours from the icon
   family, a partner's own mark otherwise), its name, its fact for the shelf's plan (the price line from the price
   book, "Free to connect", "Included") and a switch drawn on or off. A tile switched on has the 2 px mark edge and
   the switch on; **colour is never the only signal**: the switch's knob moves, and the shelf's one sentence (below)
   names the apps switched on. A **Coming** app keeps its tile, shows the Coming chip in the fact's place, its switch
   is drawn off, and it never shows a price. Under the grid one surface lists each
   app switched on with its amount, a separator, then "Your add-ons, a month on <plan>" and **the total** in the
   display face. Every amount is the price book's (`addon.<id>.<plan>` in the price table, integer minor units),
   the total is the sum of those minor units in one currency, and each is printed by the landing's one money
   function (AED with two decimals): nothing is typed. Only a Live or Beta app priced at a flat monthly price on that
   plan is summed; with none, the total surface is not drawn. The shelf is a picture of the console, so it is
   hidden from assistive technology except for one sentence of its own (`role="img"` with "<n> apps on the shelf,
   <names> switched on, <total> a month on <plan>", built from the same facts).
3. **How Apps works** (anchor `marketplace`, the product bar's "Marketplace"): the section title and lede, then
   three cards in a row (one column below 900 px). A card is one surface with a soft top stage (the shelf's
   panel colour) holding one product fragment cut at the stage's foot, then a bold title (20 px) and one muted
   line. The fragments, each built on the catalogue and hidden from assistive technology:
   - **Search**: the store's search field with the content's sample query, then the first two results of the
     store's own search (`searchStore` over the catalogue index) with tile, name, line and status chip, then the
     result line ("Apps found: <n>") and "Search knows the services inside each app".
   - **Price by plan**: the head with the app's name and its tile, then one row per plan of the price book (the
     price line, "Included", "Free to connect"; "Agreed in your contract" never shows an amount; a plan that does
     not sell it is left out). A Coming app is never used here: with one, the fragment is not drawn.
   - **The request**: a named adult of the photo library at 32 px (`PHOTOS[id].person`, never a child), "<name>
     asks for <app>", the sample line under it, the "Waiting for you" chip, "Price on <plan>" with the price book's
     amount, then "Review and add" (lime, part of the frame) and "Decline" (outlined). Drawn only for a Live or Beta
     app priced on that plan.
4. **Works with the services you already use**: the title, the lede "Works with, not endorsed by. Marks belong to
   their owners." and, at the inline end of the head, "All <n> connections" (`More`, the integrations directory;
   `<n>` is the directory's count). Then the works-with strip (the "Works-with item" strip above) with every Live
   connection of the catalogue that has an approved mark, in the catalogue's order; never a hand-written list.
5. **The store band**: the landing's lime closing slab ("THE APPS STORE", the display title, one line with the
   number of apps the store lists and its number of categories, both counted from the catalogue and the shared
   list), and at the inline end the ink **Open the Apps store** button (block, external mark) with the store's
   host name under it (from the build's store origin; none when the build has no store host).

- **The store's switch.** Every link to the store (the intro's secondary action, the band, the Product menu's
  "Apps store") is drawn only where the store serves (`storeOpen`, `APPS_STORE_IN_PRODUCTION`): in production while
  the store is closed none of them is drawn and the band is left out, so the page never links to an address that
  answers 404. The address is the store's own (`storeUrl`, the language prefix kept), never typed in content:
  content links to the store are written `store:/<path>` and resolved with the build's store origin.
- **The Product menu** carries the same link as an item after "Apps and integrations" (title "Apps store", the
  layers glyph), under the same switch.
- **Motion** (checklist C1): the shelf's tiles and the three cards rise into place on entry (`Stagger`) and the
  amounts and the total roll (`Roll`), once per page view; under reduced motion everything is settled at once.
- **Words** are content (the page document and its Studio mirror; Arabic and Russian through the dictionaries); the
  apps' names, status words, plan names and price-line patterns are the store home's own words, so the page and
  the store never name an app or a price two ways. The shelf's apps and which are switched on are content (catalogue
  ids); an id the catalogue does not list is left out.

### App install hand-off (Apps store, ACA-2606)

The Apps store (apps.academorix.com) never installs anything itself. Its **Install** is a plain link to
the console, `<console>/apps/<appId>`, and the console opens that app's **install drawer** (boards
AppsStoreInstall, AppsStoreInstallPhone, light and dark):

- **The link carries the app id only.** No tenant, price, plan, permission, query string or fragment;
  `storeInstallHref` refuses anything else. Signed out, the console signs the person in first and comes
  back to the same address. On the store's shelves an Install shows only on a Live or Beta app priced on the
  chosen plan, and only while paid apps can be charged (`storeShowsInstall` with `ADD_ON_BILLING_READY`, the
  switch the drawer reads: off, the drawer refuses a paid app as `billing_pending`, so the store shows no Install
  and the app page offers Ask for it instead); a Coming app has neither an Install nor a price. The app page hands
  off on every other plan too (r5, "App page parts" item 3): the drawer then says why it has no Add (included,
  needs a higher plan), and a connection's id opens its own console page (`storeConnectionTarget` in
  `@academorix/domain`: the connector of the same id, the console's own id for it such as `calendar` or
  `webhooks`, or UAE PASS on `/me/security`).
- **A route drawer, 560 wide** (`RouteDrawer size="md"`) over the dimmed Apps page; a full-height sheet
  on phones. Header: the app's tile (`DrawerAppTile`: 44 px, the dark illustration panel with one inset ring,
  the category's glyph in the illustration primary, the app tile corner), "Add <app>", the category under it,
  Close. One `Notice` (info):
  "Opened from apps.academorix.com. The price and what it reads are the same as in the store."
- **Three steps, Academy, Access, On** (`ProgressTabs`): Academy is the academy from the session (its
  mark, name, "You are an owner · Pro plan · active now") with **Switch academy**, which opens THE
  academy switcher (`switchTenant`: the id is a hint the server checks against memberships); Access
  repeats that academy as **Installs into** (the same row and Switch academy), then shows "What it
  reads and changes" as three rows, Reads / Changes / Never, each a soft chip with its
  icon and the store's own words, then **Price**: the amount in the display face (`formatMoney`, AED
  with two decimals) with "a month, on <plan>", and one muted line: the invoice of the 1st, the first
  partial month the server computed, and the plans that include it. On is the last step's
  `SuccessState`.
- **Every figure is the server's.** The drawer reads one quote (`GET /tenancy/add-ons/:addOn/install`):
  status, price, first partial month, plan, academy, and whether the person may install (`canManage`)
  or only ask. It never computes a price or a permission. A refused app (Coming, included, not sold,
  unpriced, already on, or a paid app while add-on billing is not ready) shows the reason in the
  notice slot, stays on Academy and has no primary: Access and the price line are never reached, so
  the drawer never promises an invoice nothing would charge. The step is in the address (`?step=`,
  `useDrawerStep`); an address can't jump to On before this drawer added or asked for the app.
- **Foot**: Back (secondary, from step 2), Cancel, and one primary: **Continue** on Academy; on Access
  **Add for <price> a month** for whoever may manage billing, **Send request** for staff who may not
  (the request carries the price and lands in the owners' Requests tab). The board's sample shows
  Continue on Access; the console names the charge on the button that makes it, because that press
  adds a paid line to the invoice. Writes go through the `use*`
  hooks with an idempotency key; an `ApiError` is a toast.
- **After install**: the On step says what happens next: **Ask for consent** for every app (the line
  says why when its data is about families' children), and a link to where it is set up.
- **Production**: the drawer's route, the Requests tab and the install endpoints follow the store's
  one switch (`APPS_STORE_IN_PRODUCTION`): closed in production until the owner opens the store.

**The integrations hub** (boards AppsStoreHub, AppsStoreHubDark, AppsStoreHubPhone P1-P2 and Dark; the landing's
Integrations page `/integrations`, ACA-2609) is the other way in. Every connection lives inside an app of the store,
and the hub says which one. The page is four sections, in this order, then the footer:

- **Hero** (`integrationsHub`): at the start the eyebrow with the count ("Integrations · 18 connections", the
  directory's count), the page's one `h1` with its marked words, the lede, **Book a demo** (the page's lime action)
  and **Open the Apps store** (secondary, the store's home). Where the store does not serve (production while
  `APPS_STORE_IN_PRODUCTION` is off) the second action is **How Apps works** (`/product/apps`) instead, never a link
  that answers 404. Under the actions the legend: a solid key "Live today: <n>", a dashed key "Coming: <n>" (counts
  of connections from the catalogue, never of installs) and "Works with, not endorsed by".
- **Drift and connect** (the hero's other half, 700 x 740 on wide screens): the 3D A (the square crop, its light and
  dark files) in a 176 px disc in the middle, and every connection of the catalogue (all 18, each at the board's
  place) on a **solid** tile: 64 px, `--surface`, a 16 px corner, a 1 px surface edge and the floating shadow, tilted
  by a few degrees as drawn; a wordmark file or a typed name takes a 92 px tile. In the tile the partner's mark from
  `provider-marks.ts`, our own app's tile (`AppTile`, Webhooks and API) or, with no approved file, the partner's name
  typed in the body face (UAE PASS until the official kit file is in the repository, Zendesk, Freshdesk, Tawk.to).
  Under the tile its name (13 px semibold) and, for a Coming one, the small Coming chip. A **Live** connection hangs
  on a solid line with a lime dot; a **Coming** one on a dashed line, no dot. Lines and dots are one SVG behind the
  tiles. The drawing is decorative (`aria-hidden`): the directory below is its text. Each tile with its name is a
  link to the connection's own page (`/integrations/<slug>`, `hubDetailHref`) for a pointer, out of the tab order
  (`tabIndex -1`): the directory's card is the same link for a keyboard and a screen reader.
- **Motion** (transform only): each tile drifts a few pixels on its own slow loop and each lime dot runs along its
  line and back. It moves only while the drawing is in view (the landing's one in-view rule, `useDemoInView`), and
  stops while the pointer or keyboard focus is on it, while the tab is hidden, and once the visitor presses **Pause
  animation** (a ghost button under the drawing, the Pause or Play icon and the words; the name says what pressing
  does, so it is a plain button, never `aria-pressed`, and it never holds the motion itself, `data-demo-free`). Under
  reduced motion nothing moves and the button is not drawn: the settled drawing is the board.
- **Right to left** the drawing mirrors (tiles placed from the inline start, the SVG flipped); the words do not.
- **Phones and tablets** (below 900 px): the disc at 120 px centred over a grid of the tiles, three columns, no lines;
  the motion and its button follow the same rule.
- **Status** comes from the one status source the landing's Coming badges use: a connection is **Live** only when its
  own status (`storeAppStatus`, the integrations directory) and the app it lives in both read Live. An app sold as an
  add-on reads the store's status of that add-on (Wearables, Ads connector, Developer API: the Ops record first, which
  the production pilot flags feed); Payments reads its page's chip (`/product/payments`). Beta by invitation is not
  "Live today": the hub shows it as Coming. Never a hand-written list.
- **Directory** (`integrationsApps`, "Every connection, by what it does"): the title and lede at the start of the head
  and **Open the Apps store** (`More`, external) at its end, or "How Apps works" where the store does not serve. Then
  one card per connection in the directory's order (category by category), three columns from 900 px, one on phones,
  16 px gaps: one surface (`--radius-lg`, 1 px surface edge, no shadow, 18 px padding); a row with the 48 px tile (as
  above), the name (16 px semibold) with its category under it (13 px muted, the directory's category words) and the
  status chip at the inline end (Live or Coming, icon and word); then one muted line "In the app: <app>." with the
  app's name. The whole card is the link to the connection's own page (`/integrations/<slug>`), so no provider page
  loses its internal link (CTO ruling, 30 Nov); its name says the provider and its status ("Stripe, Live today")
  and its description (`aria-describedby`) the card's category and "In the app" line, so a screen reader hears all
  the card shows, never only its name. States: the focus ring, a `--border` edge on hover, `--surface-secondary` and
  a 0.98 press that eases with the background (no press under reduced motion).
- **Not in the list** (`integrationsReach`, the LandIntegrations boxes: eyebrow, title with its marked words, then up
  to three surface boxes in a row, one on phones, each a pictogram, a title, a muted line, the status chip where it
  has a connection and a `More` link): **Zapier and webhooks**, **The developer API** and **Tell us which tool**.
  Each box is drawn only where it is true when the page renders (`hubReachItems`): a box tied to a connection
  (Zapier, Webhooks and API) only while that connection reads Live by the hub's status above; the writing box
  (mailto) only where the store's request slab is not served, so the page offers one way to ask, never two. With
  no box true, the section is left out. Its words claim only what the product does today (the webhook events, their
  retries and delivery log, the API's keys and requests meter with its plan from the price book).
- **Request slab** (`integrationsRequest`): the store's own lime closing slab with the store's words (eyebrow, title,
  body, "Request an app" as the block button), whose action is the store's home with `#request`, so the store opens
  its request dialog (ACA-2607). Where the store does not serve, the slab is left out.
- Nothing on the hub installs or prices anything: the app's card in the store and the console's drawer do.

**Partner tiles** (the hub's tile, reused): wherever a page lists the services an area works with in a band of its
own (Marketing's "Works with"), each partner is the hub's solid tile at 64 px with the name under it and the Coming
chip for a Coming one, in a wrapping row, 16 px apart. The status of a partner that is a connection of the catalogue
is the hub's status (above), never the content's own flag. "Works with, not endorsed by" stays in the band's lede or
the page's fine print.

### Assistant answers (blocks, questions, approvals)

The assistant panel (console `components/dashboard/assistant`, mobile `components/ai/chat`) shows what
the server sends and never anything the model wrote as markup. One local wrapper per piece; a screen
outside the assistant never renders these.

- **Text** — `AnswerText`: plain paragraphs, bullet and numbered lists and bold only, built as React
  elements (no HTML, no links or images from the model). It moves onto HeroUI Pro `Markdown` once its
  peers (`react-markdown`, `remark-gfm`, `remark-breaks`, `streamdown`) are approved for the bundle.
- **Steps** — `StepProgress`: HeroUI Pro `ChainOfThought`, trigger "Working…" (shimmer) then "Worked for
  Ns"; one step per model step with the tools' localised names (`assistant.tool.<name>`), never arguments.
- **Blocks** — `AnswerBlocks` maps the fixed catalogue: `kpi` → `KpiStrip` + `MetricKpi` (money through
  the i18n money formatter, minor units; a change as a trend chip with an arrow and a sign, neutral
  colour because the model does not know which way is good); `trend` → the analytics `TrendChart`
  (line / area) or `BarsChart`, time left → right in every language; `record_list` → HeroUI Pro
  `ItemCard`s, each a link through `recordHref` (an unknown kind shows without a link); `timeline` →
  `ActivityTimeline`; `action` → a button that opens the app's own screen (pay an invoice opens the
  invoice; a Coach Studio proposal opens the board with the instruction filled into the Studio AI
  box, with a muted line saying the assistant suggested it, and is never sent until the coach
  presses Send; nothing is written from the panel); `source` → HeroUI Pro `ChatSource` chips naming the
  tools used; `message_draft` → a surface card with the AI-written title and body, the suggested audience
  and channels as soft chips, `AiDraftLabel` until the person edits, Edit (in place) and Use, which opens
  the announcement composer prefilled (in memory, never in the URL) with the same label; nothing is sent
  until the person sends it there (ACA-2434). Numbers only ever come from the block, never from the answer text.
- **Question** — `AskCard`: one question, `RadioGroup` (single), `CheckboxGroup` (multiple), two
  labelled buttons (yes / no), or a `TextField` with the free-text guard line (text). Send and Skip;
  keyboard first; the server's refusal shows under the field and the card stays open.
- **Approval** — `ApprovalCard`: the server-built title, lines and amount (money formatter), the
  expiry, Approve (primary) and Cancel. Only the person's press approves; nothing else in the panel
  can. An `ApiError` from the server shows as a toast and under the card.
- **Controls** — Stop on the prompt input while a turn runs; Copy, Regenerate and thumbs up / down
  (pressed state, `aria-pressed`) under an answer that has a draft; saved conversations behind a
  "Conversations" menu with "+ New chat", and a title menu (Rename inline, Delete with `ConfirmDialog`).
- **Stopped answer** (ACA-2616) — when the server's stream stops on an error after some text, that text
  stays (`partialAnswer` in `@academorix/api` assistant-turns), drawn by `AnswerText` like a finished
  answer but read-only: no Copy, Edit, Share or thumbs. Under it a danger `Notice` titled "The answer
  stopped." with the reason as its line and, where asking again can help, Try again as its one action
  (console: generic failure or rate limit; mobile: the last turn, never after a budget stop). Never a
  silent cut; with no text the failure line shows as before; a refusal of the files keeps its own notice.
- **Web search** (`WebToggle`, only while `GET /assistant/availability` says `features.webSearch`) —
  console: a HeroUI `ToggleButton` ("Search the web", globe icon that becomes a tick when pressed,
  `aria-pressed`) at the start of the prompt input's toolbar, with a line under the input saying only
  the question goes to the web and nothing is saved; mobile: a `Button` with `accessibilityRole`
  "switch" above the composer, same icon swap and line. A web question's bubble carries an "Asked on
  the web" marker; its `source` items of kind `web` render as links (console `ChatSource`
  `sourceType="url"`, own globe icon, no favicon fetch, new tab with `rel="noopener noreferrer"`;
  mobile a pressable `Chip` opening the browser). A web answer is never sent back as history.
- **Attachments** (only while `GET /assistant/availability` says `features.attachments`; ACA-1513) —
  the limits are the server's (`@academorix/api` assistant-attachments: JPEG, PNG, WebP or PDF, 10 MB,
  five per question) and the composer never decides wider. Console: HeroUI Pro `ChatAttachmentInput`
  around the prompt input (the paperclip `PromptInput.Action` at the toolbar's start, named and with
  its tooltip, plus drag-and-drop on the shell); each file is a `ChatAttachment` file card in
  `PromptInput.Attachments` (the type icon, never a local thumbnail), its name, size and state line
  (Uploading… n% · Checking for viruses… · Ready to send · Not attached) and a remove button named
  "Remove <name>". Mobile: a `Button` (image icon) beside the composer opens the photo library (photos
  only), and the chips are bordered pill rows above the composer with the same words and a 44 px
  remove. A refused chip says why under the chips as danger text with its icon (field-message style,
  never a box) and Send waits until it is removed; while a file uploads or is checked, and while
  "Search the web" is on with files, the line beside Send says so. The server's typed refusal of a
  sent question (type, size, scan, restricted, consent, plan) shows under that answer as a danger
  `Notice` ("Academorix AI didn't read these files") with the notice's own words and no retry; a
  credit stop keeps the paused state. The sent bubble lists its files (name and size, no preview);
  names live in memory only, never in a saved conversation or session storage.
- **Mobile** (`apps/academorix/mobile/src/components/ai/chat`, the same catalogue on heroui-native / Native Pro; one
  file per piece): `AnswerText` (native Text from the shared parser in `@academorix/api`
  assistant-turns); `StepProgress` on `Accordion` (spinner + "Working…", then "Worked for Ns");
  `AnswerBlocks` — `kpi` → `Card` + `DataNum` with a neutral Pro `TrendChip` (arrow + printed sign),
  `trend` → Pro `LineChart` / `AreaChart` / `BarChart` (no axes, a spoken summary, left → right),
  `record_list` → pressable rows opening the app's own screen (`blocks-model.ts` `blockRoute`),
  `timeline` → Pro `Timeline`, `action` → a `Button` that opens the screen, `source` → `Chip`s;
  `AskCard` → `RadioGroup` / `ControlField` + `Checkbox` / two labelled buttons / `TextField` with the
  guard line; `ApprovalCard` with an impact haptic on Approve. The sheet scrolls (snap 92%), Send
  turns into Stop while a turn runs, and saved conversations open from a header button (a list with
  "+ New chat"; the open conversation's title has Rename inline and Delete behind a native
  destructive confirm). Only with `ai.agent` on; off, the sheet is unchanged.

### Sources in AI answers (ACA-1399)

Every AI text a person reads that states something about the academy's records (an Assistant answer, a brief,
a summary, a draft) shows where each line came from (`apps/academorix/docs/src/internal/standards/ai.md` §2.6: every claim cites a record, verified
mechanically). Boards: `apps/academorix/docs/src/internal/product/design/ai-sources` (console and phone, Paper and Night, English and Arabic).

- **Numbers come from the server.** The answer's items carry their citations; the client numbers the sources
  1 to n in the order they are first cited, per answer, and never guesses a source from the text. A line has one
  to three numbers. Digits are Latin in every language.
- **The source number `[n]`.** Console: HeroUI Pro `ChatSource` composed (`ChatSource.Trigger` holding the
  number, `ChatSource.Preview` for the card). Phone: a pressable from the kit (`PressableScale`) that opens a
  sheet. It sits right after the words it supports, inline, 18 px high and at least 18 px wide, the control
  corner (4 px; it is a control, not a status), the `surface-secondary` fill with one `border` edge, Geist Mono
  11 px tabular. Hit area at least 24 x 24 px on the web and 44 x 44 pt on the phone, larger than what is drawn.
  Every state of 5e: hover the row tint, pressed one step further, the focus ring, and open (its preview shown,
  `aria-expanded`) in the selected look (accent tint, 1 px `--lit-edge` ring, strong weight). Accessible name
  "Source {n}: {kind}, {label}"; the visible number is the start of it. In Arabic the separator is the Arabic
  comma ("المصدر {n}: {kind}، {label}").
- **Its preview.** Console: hover or focus shows the card, a press pins it and lights the matching row in the
  Sources list. Phone: a press opens a form sheet with the same card. The card names the kind and the record
  with its date or time and one way in: "Open the …" inside the product (no new-tab mark), "Play from mm:ss" for a
  clip, and the new-tab mark only for a web page.
- **The Sources list.** Under the answer, above Copy and the thumbs: console HeroUI Pro `ChatSources` ("Sources ·
  n", folded until a number is pressed or the person opens it), phone an `Accordion` with the same title. One row
  per number, in order: the number, the kind's icon, the label and a muted detail line (date, count, time
  range), then the way in (a chevron that mirrors right to left, or the new-tab mark). A row opens the app's own
  screen through the same registry as the record list (`recordHref`, `blockRoute`).
- **A clip source.** A row with the clip's poster frame (16:9, 96 x 54 on the console, the row height on the
  phone; a picture without words, the play glyph never mirrored), the label in words and the time range as text
  ("34:12 to 34:20 · 8 s"). It plays in the app's moment player from its start. Only clips the reader may watch
  (consent and role, `cbc6fc6270:docs/plans/ai-full-scope-2026-11-11.md`, video privacy) are ever cited; a clip removed since keeps its number and shows "Clip
  removed" with no picture and no way in, so the numbers never shift.
- **The uncited marker.** A line the server marks as having no source ends with a pill status chip: a dashed
  circle icon and the words "No source", on the warning tint with the text in the foreground colour, never
  colour alone. Its accessible name starts with those words (WCAG 2.5.3): "No source for this line. Check it
  before you use it.", in Arabic "بلا مصدر، تحقّق من هذا السطر قبل أن تستخدمه." Its press shows one sentence:
  "Academorix AI wrote this line without a record behind it. Check it before you use it." An answer with such a
  line says how many above its Sources list ("1 line has no source. Check it before you use it."). It appears
  only to staff and adult athletes; a draft that goes to a family is held instead of marked (`apps/academorix/docs/src/internal/standards/ai.md` §2.6).
- **Privacy.** A source never names a medical or safeguarding record (`assistant.test.ts`), the preview shows
  only what the reader may open, and a record the reader can no longer open shows "No longer available" with no
  way in.
- **Right to left.** Numbers stay Latin and follow the sentence's end in reading order; rows, chevrons, the
  new-tab mark and the AI mark mirror; times and scores are isolated (`bdi`) so they read left to right.

### AI provider screens: the Ops switch and an academy's own key (ACA-1399)

Ops > AI providers (`apps/academorix/ops`, `ai-provider-switch.tsx`) and Academy settings > AI (console,
`ai-own-key-card.tsx`; the phone shows the result). Shapes and rules: `@academorix/domain` `ai-providers.ts`.
Boards: `apps/academorix/docs/src/internal/product/design/ai-sources`.

- **Ops switch.** Three surfaces on the page ground: Primary (the provider as a segment, the model as the
  picker), Fallback (No fallback or a provider, its model, and what starts it as checkboxes; a refusal or a
  safety block is never a choice), and the providers academies may choose (checkbox cards). Each chosen model
  shows its status chip, where the data goes (pin, then the place), the price per 1,000 tokens with the date it
  was read, and the addendum note as a neutral chip that informs and never blocks. A model that is not available
  yet stays in the list, disabled, with its icon, "Not available yet" and the server's reason under it. Recent
  changes sit beside the form. Saving is one confirm: the changes as "from … to …" lines, what moves, a reason
  of at least 10 characters and the step-up line; a stale write offers Reload.
- **An academy's key is write-only.** One password field per provider on Ops' list, with no reveal and no copy:
  it is sent once and never returned. Once set the row shows "Set on {date} by {name}" and the status chip of the
  key in use, then Test connection, Replace key and Remove key (outlined danger, last; its confirm is the solid
  danger key). The academy's choice of provider is shown as a result ("Your academy uses: the platform's choice ·
  Change", 5f), never a provider dropdown on the page.
- **A Test is one small real call**, only on a person's press, and its result says the tokens and the cost.
  Recheck is read-only and says so.
- **Phone.** Academy settings > AI shows the choice and each provider's key as a result (status chip, "Set on
  …") with Test connection; setting, replacing or removing a key is done on the console, reached by an action
  link with the new-tab mark.

### AI-driven changes and guides (ADR 0037, plan ai-full-scope §§6, 15)

Academorix AI may move around the app for the person only through the catalogued UI actions in
`@academorix/domain` `ui-actions.ts`, and show the way only through guide anchors. Behind
`ai.uiTools` and `ai.guides` (each on from launch).

- **Registry, not URLs** — route ids, drawer kinds (record types + named sheets) and list ids live in
  `ui-routes.ts`; the console maps them in `components/platform/ui-tools/registry.ts` (records through
  `recordHref`), mobile in `lib/ui-tools/registry.ts` (persona tabs, record screens). A new screen that
  wants AI help registers its route id there first; `ui-actions.test.ts` fails when an app misses one.
- **Tiers** — automatic (navigate, open / close a drawer, open a record, set a list filter or search,
  spotlight, open a create form unsubmitted) runs and is listed in the reply ("Opened Invoices");
  undo (light / dark / system, density, sidebar) runs and the reply carries **Undo**, which puts the
  previous value back; ask first (language, academy, scope, signing in on another device) runs only
  after the person's yes to a server-built question in the same turn, and opens the picker so the
  person chooses. The never tier (submit, pay, delete, send, permissions, settings that affect others)
  is not in the catalogue: spotlight shows **Press here** on the control and the person presses it.
- **The runner checks too** — each app looks the tier up again (`checkUiFrame`) and refuses a
  mismatch, an action the screen didn't register (`useRegisterUiActions`; a list's table registers
  filter / search while it owns the address bar) or bad arguments; the answer is a status word
  (done / undone / declined / unavailable), never page content.
- **Guide anchors** — key controls carry `guideId="area.control"` through the shared wrappers: the
  page header's primary action, `ResourceDrawer` header, tabs, `ResourceTable` (`rowGuideId`,
  `filtersGuideId`), form `Field`, `CoachMark`, or `<GuideAnchor>` (console, `data-guide-id`) /
  `<GuideTarget>` (mobile, `nativeID` + `testID`). Sidebar entries for registered routes are
  `nav.<route id>`. Define each anchor in `guide-anchors.ts` (route, label key, drawer / tab,
  permission, write) and run `pnpm academorix gen guides`; the console lint fails on drift or an undefined anchor.
  Playwright and Maestro use the same names.
- **One guide player** — `walkthroughs/guide-player.tsx` (console) and `components/guides/guide-player.tsx`
  (mobile) for the welcome tour, coach marks (its bubble, inline), the story dialog's dots and arrow
  keys, AI guides and saved guides: spotlight ring (brand accent, solid outline, never colour alone),
  bubble with title, line, dots and "Step n of N", Back / Next / Later, route changes through the
  router, waiting for an anchor (a centred bubble when it never shows), press steps that go on only
  when the person presses the control themself. The bubble is a non-modal dialog; Escape is Later.

#### Accessibility of AI content (plan §10 item 10)

- Every AI-driven change is announced: a polite live region on the web (`UiToolsProvider`), and
  `AccessibilityInfo.announceForAccessibility` on mobile; refusals are announced too.
- Focus moves predictably: to the new page's heading after a page change; an opened drawer takes
  focus itself; spotlight never moves focus and announces the control's name; a guide step is
  announced with its title and place ("Step 2 of 4").
- AI-made content carries the AI mark (`AiMark`, brand lime, slanted bars) and words ("Academorix AI
  opened …"), never colour alone; Undo has an accessible name naming what it undoes.
- Reduced motion: no smooth scrolling, no pulse on the ring, no fade on the mobile bubble.
- RTL: arrow keys follow reading order, the bubble aligns to the control's start edge, rows mirror.
- Guides and UI actions never read the page's markup, text or screenshots: names and route ids only.

### Coach Studio v2 (`studio.layout.v2`)

The board editor's v2 frame (plan §13; the old `CoachStudioShell` stays while the flag is off).
Console `components/studio/v2`, mobile `components/studio`.

- **Header** — `StudioShellV2`: title, the mode tabs Board · Plan · Lineup · Replay (a `nav`, the
  current one `aria-current="page"`, the others links), presence avatars (people, then each
  "Academorix AI for <name>" as a lime-edged avatar with the AI mark and the words working / drafts
  waiting), Undo / Redo (icon buttons with names), Share, Export, More (Shortcuts, Presentation),
  Save. Presentation keeps the old full-screen frame.
- **Tool rail** — `ToolRail` on the start edge, tools grouped by kind (select, people and ball,
  equipment from `sport(key).studio.equipment`, arrows and lines, areas, notes and measure), each group
  a vertical HeroUI `ToggleButtonGroup` (single selection, the current tool selected) of icon
  `ToggleButton`s with their name and shortcut in a Tooltip. Things that sit at a point drag onto the board (HTML drag
  and drop); the keyboard alternative is Enter / Space on the tool, which places it at the board's
  focus (the selection, else the last pointer, else mid-field) and announces it. The AI tool is a
  compact `AiAction` at the bottom (mark only, its words in the name). `tool-rail-model.ts` holds the
  inventory test: every tool of the old layout must stay reachable.
- **Context bar** — the pitch type from the sport's Studio surfaces as a Pro `InlineSelect` (each option
  with its size in metres, the size shown beside it), up to four shapes as a segment (two to four
  options; one shape alone is not a segment) and More shapes (the full picker in the Inspector), the
  step being edited, the AI status chip.
- **Board** — the realistic pitch (`pitch/realistic-surface.tsx`, from the domain's `pitchGeometry`):
  to-scale regulation lines, goals with nets, mowing stripes, grain, floodlight shading. Its colours
  are content (`pitch/realistic-paint.ts`, fixed hexes, the same in light and dark) so PNG / PDF /
  video exports match the screen. A single selection shows a live metres readout; zoom / Fit and a
  legend (each swatch with words) sit on the board.
- **Session strip** — under the board: the AI session draft's blocks as steps (focus or hover
  previews a drill's board draft), then the board's own Timeline (steps, play through).
- **Side panel** — HeroUI `Tabs`: Inspector · Roster · AI · Comments; from `lg` a Pro `Resizable`
  split beside the board, below `lg` a bar of the tab names (each with its count) under the board that
  opens the panel in a bottom sheet (`OverlaySheet`). Set (swimming, athletics) and sequence (karate, gymnastics) boards use the same frame
  without the rail and context bar.
- **AI tab** — `StudioAiPanel`: the prompt input, Draft a session (`AiAction`, only with
  `ai.studio.sessionDraft`), `AiThinking` while it works then "Worked for Ns" with a step list (counts,
  never names), one card per draft with Keep / Preview / Discard, Keep all and Stop, and
  `AiDraftLabel` with the credits so far. A draft someone else changed underneath shows "Changed by
  <name>, check again" (icon + words, warning tone) and its Keep is disabled. Keep commits one batch
  with source `ai` (`keepAiDraft`).
- **AI on the board** (`ai.studio.liveParticipant`) — the AI's cursor is a lime pointer with the
  AI mark's slanted bars and the label "Academorix AI for <name>"; elements it drafts on get a dashed
  lime ring. Never generic AI purple or sparkles. The phone draws the same pointer and label over
  its own field and keeps its own toolbar; its AI drafts card has Keep / Preview / Discard / Stop and
  the same conflict mark.

#### Coach Studio on the approved canvas (CoachStudioMap, StudioMap2, CoachStudioBoard, 28 Nov 2026)

The approved Studio canvases (`CoachStudioMap`, `StudioMap2`, `CoachStudioBoard`, `CoachStudioLive`,
`StudioSessionPlan`, `StudioDrills`, `StudioComments`) add these patterns to the frame above.

- **MUST** Studio lives under Teams. Its pages share one hub frame, `StudioPage`
  (`components/studio/studio-page.tsx`): the one `PageHeader` (title, one line, the page's actions) and
  the Studio section tabs under it, HeroUI `Tabs` used as links (each changes the address, the current
  one `aria-current="page"`): Boards and plans `/studio`, Drill library `/studio/drills`, Curricula
  `/studio/curricula`, Season plan `/studio/season/:team`, Formations `/studio/formations`, Event maps
  `/studio/event-map`. A hand-made pill bar of links is not used. The old `/development/drills` and
  `/development/curricula` addresses redirect to the Studio ones.
- **MUST** A person the server refuses Studio to (a viewer) sees the Studio no-access state in the hub
  frame: "Coach Studio is for coaches and academy staff" and "Ask an owner or admin of <academy> for
  Studio access", never an empty list. It reads the server's refusal, never a role name.
- **MUST** The editors (board, session plan, lineup) open as a focus modal over Coach Studio
  (`StudioEditorSheet`: a full-size HeroUI Modal, screen less 12 px), a child route of `/studio` with its
  own address that behaves as a route focus sheet: Close, Escape and a press on the scrim leave it with
  `replace`, back to the Studio page it was opened from (Studio home for a shared link), so Back never
  reopens what was just closed and a shared link rebuilds the hub, then the editor. Escape goes to the
  editor first while it has something to clear (a selection, a tool, following someone) and closes the
  modal only when it has nothing left; an open menu, picker or text field keeps its own Escape. The header starts
  with an icon button named "Close the editor. The board is saved" (or "… The plan is saved"); with
  unsaved changes outside a live board it asks first, as every editor does.
- **MUST** The header's mode tabs are HeroUI `Tabs` used as links (`StudioModeTabs`), never a hand-made
  list. A mode the board has no record for yet links to where that record is made (Studio home's plans
  or lineups); a board never guesses another record's id.
- **MUST** Header actions, in this order: Present (secondary button, ⇧P), Share, Export, More, Save. More
  holds Duplicate board, Preview as a player, Version history, Print (⌘P), Focus (F), Shortcuts and
  Archive board (danger, last, after a separator). An item whose server action does not exist yet is
  left out, never shown disabled without a reason. The save chip on a live board reads "Live · changes
  saved automatically"; offline it reads "Offline · N changes" (warning tone, icon and words) and a
  page-level notice names the time the connection dropped; a reader sees "Read-only · live" and a rail
  cut down to Select and Pan.
- **MUST** Zoom on the board is one HeroUI `ButtonGroup`: Zoom out, the percentage (a button that goes
  back to 100 %), Zoom in, Fit (key 0). One key belongs to one control. The legend stays beside it.
- **MUST** The side panel's tab names carry their count where there is one ("Comments 2") as words plus
  a count chip, never a dot alone.
- **MUST** The session plan uses the same frame: Plan tab current, Undo / Redo, Export, Save plan (⌘S),
  More (Archive plan, Shortcuts); the plan timeline bar is proportional segments with each block's
  phase in words and the total "75 of 75 min · Fits the session" (or "runs 10 min over", warning tone);
  minutes are a Pro `NumberStepper`; intensity is a HeroUI `Slider` of five steps, its value said in
  words. Phase and intensity words, drill categories and durations are always said in the reader's
  language (`studio-words.ts`), never the domain's English constants. A phase is marked with a chart
  series token (`--chart-*`) as an edge or stripe beside foreground text, never a status tone. Below
  768 px the drills column is reached through "Add a drill", which opens it in a sheet. Typing in a
  field is one Undo step per pause, never one per key. The lineup uses the same frame with the Lineup
  tab current.
- **MUST** The drill library is a hub page: a `SegmentedControl` (5g.17; All · Mine · Academy · Starter set; "Template"
  is called Starter set), filters beside it, a count line, drill cards with a drawn preview (field
  boards draw the board; set and sequence boards say what they hold in words) and a detail pane.
- **MUST** Board comments say "Only staff can see comments" in the panel head and filter with a
  `SegmentedControl` Open · Resolved · All (5g.17).
- **MUST** People on a live board are one HeroUI `AvatarGroup` (names in its name), the Assistants
  beside it; pressing it lists each person with Follow. Following keeps the leader's step and view
  (awareness `view`: a step and metres, never content) and shows "Following <name> · Stop following
  (Esc)"; Esc stops following before anything else. A person who shared no view yet cannot be
  followed and says so; a leader who leaves ends it with a notice naming them.
- **MUST** A note can be "Staff only" (a `SettingSwitch` in the Inspector): athletes and guardians
  never see it in any form. Share lists what athletes won't see ("2 staff-only notes and 3 comment
  threads"); a board opened from a match video moment cannot be shared and its switch says why.
- **MUST** The session strip shows the plan a drill's board belongs to (phase · minutes, title, the
  block drawn here marked "On this board" in words) with a link to the plan, then the board's steps
  as Pro `ItemCard`s ("2 · Press · starts at 1.5 s", the current one `aria-current="step"`), Play
  (Enter) and a HeroUI `Slider` scrubber said as "4.0 of 12.0 s"; a step's length is a Pro
  `NumberStepper`. The Plan tab links to that plan.
- **MUST** Formations: views as a segment without counts and a count line, a search (`/` focuses it),
  a format filter, New formation (a board to arrange, then Save as formation), cards with the drawn
  shape and "Your academy · 7 v 7 · In possession · version 1 · Used in 6 lineups", and Archive
  (danger) whose confirm says the lineups that use it keep their version. Phase words are Any phase,
  In possession, Out of possession and Rotations.
- **MUST** The drill library filters by age group, shows the first 12 cards then "Show N more", and its
  detail names who edited it last, its age groups and "In N session plans"; Add to a session plan
  opens the chosen plan with the drill added as an unsaved block; archiving says the plans that use
  it keep their blocks.

## 5a. Inline help (the info icon)

An info icon that explains a field or a section is rendered only by `InlineHelp` / `LabelWithHelp`
(`apps/academorix/console/src/components/platform/inline-help.tsx`). It is a 16px muted icon button placed
immediately after the label text, on the same line (after it in RTL reading order too), named
"About <label>". It opens a Popover card (keyboard and touch friendly, Escape closes, focus returns)
with a lime accent bar and the heading font: a small tinted tile with the `ui-info` brand pictogram
beside the title (decorative), the title (the label), then the optional **what it is**
(one or two sentences), **what it changes**, **example / recommended**, and **Learn more**. Never put
the icon on a line of its own or below the field; for a label another control renders, wrap the field
in `LabelAdornment`. Section titles use the same primitive beside the title. Text comes from the
existing description (what it is) and hint (what it changes); do not invent facts. A bare Tooltip
with an info icon is not allowed. Enforced by `apps/academorix/console/scripts/check-info-icons.mjs`.

**Why is this locked?** A lock on a row or value that the person cannot change (an always-on
notification, a setting the academy enforces) is `LockedReason` from the same file, never a bare lock
glyph. It is the same 16px muted icon button and the same Popover card, with a lock icon, named "Why
<label> is locked"; the card's title says the state ("Always on") and its body gives the reason the
server sends (fall back to the catalogue's general reason). Put it right after the label, like
`InlineHelp`. A lock inside a pressable row (a notification in the bell, a clickable table row) stays a
labelled glyph, because a button cannot sit inside another button; the row's own detail explains it.

## 5b. Logo handover

`LogoHandover` (`apps/academorix/console/src/components/platform/logo-handover.tsx`, mounted once in the console
shell) plays when a person first enters an academy's workspace: the Academorix mark appears centred,
then settles into the small "by Academorix" lockup while the academy crest takes the lead with the
academy name beneath it, then the overlay fades out (about 1.6 s, transform and opacity only). It plays
once per academy per device (`localStorage`, key includes the tenant id; without storage, once per page
load) and never for an academy on the Academorix baseline with no logo. It is decorative (`aria-hidden`),
takes no focus, is skipped by a click, tap or Escape, removes itself, and the console underneath is
already loading, so it never blocks. Under reduced motion there is no scale or movement: a plain
0.8 s opacity fade of the final lockup. The lockup is drawn in the fixed Academorix colours (as
`PoweredBy`). Web console only; the decision logic is `src/lib/logo-handover.ts`.

## 5c. Celebration (confetti, once)

The end of a guided journey ("Your academy is ready", "You're all set") celebrates once: a single
confetti burst of brand-palette pieces (theme tokens `accent`, `success`, `warning`, `foreground`
only, never hex; half of them `accent` on each side of the burst), each piece the brand's slanted speed bar (the mark's bars and the
slash pattern, leaning the brand's 12 degrees, `SPEED_BAR_CLIP`), never a generic dot or square (ACA-2333), thrown from the top centre, falling and fading within about 1.8 s (transform and
opacity only), drawn as a decorative `aria-hidden` layer that takes no pointer events and no focus,
and removes itself. It plays only when the run completed in this session (the person pressed the last
step's Continue or Skip), never when the finish page is opened again, and never twice for one run.
Under reduced motion nothing moves: the pennant sits still and a static tick shows beside the title. The
page leads with the academy's logo and name in the academy's colour and the small "by Academorix"
lockup (as 5b, drawn in the pinned Academorix colours); "What's ready" lists done steps with a tick and
steps "to finish" with a hollow ring, the words and a "Finish now" button that reopens the step inside
the journey; next steps are cards with one primary. Component: `Celebration` with `burst`
(`apps/academorix/console/src/components/onboarding/celebration.tsx`); the decision is `shouldBurst`. The mobile finish
page (`apps/academorix/mobile/src/app/onboarding.tsx`, the family arrival and the personal journey) has no burst yet: owed to the
mobile lane (ACA-2333), which reuses the piece model rather than copying it.

## 5d. Full-screen editors with a live preview (the Website editor)

The academy Website editor (`/website`, behind `sites.builder`; `apps/academorix/console/src/components/website/`,
moving to its own app `apps/website-editor` on the same path, 5k; plan `cbc6fc6270:docs/plans/sites-builder-2026-11-12.md` §3)
is the pattern for any editor whose result is a
whole surface (a site, later an email or a form). It reuses the primitives above; these are the
parts it adds, and the next editor of the kind reuses them rather than drawing its own.

- **Editor frame.** Full screen over the console shell (no sidebar, no shell header), one top bar
  and three columns: a 300 px start panel, the preview in the centre, a 340 px end panel with the
  settings of what is selected. Top bar, in order: Back (to where the person came from), the
  academy name, a status chip (`LifecycleChip`: "Draft · N unpublished changes", "Published",
  "Not published yet") with the autosave state beside it in words ("Saving…", "Saved", "Couldn't
  save"), the preview switcher, the device switcher, the content language, the presence avatars,
  Undo, Redo, Settings, and the one primary action, Publish. Below 1024 px the end panel becomes a
  drawer opened by selecting; at phone width the editor is a read-only preview plus Publish, with a
  `Notice` saying editing needs a larger screen. Undo / Redo are ⌘Z / ⇧⌘Z, never browser history.
- **Autosave, not Save.** Changes save themselves after 800 ms of quiet against an optimistic
  version; the status words say where it is. A version conflict reloads the latest copy and says
  so in a `Notice` ("Someone else changed the website; you're now seeing their version"); nothing
  is merged silently. A limit the server enforces (the 256 KB draft) is shown before the save,
  as a `Notice`, with what to do.
- **Section list with drag handles.** A list (`<ul>`) of rows: a drag handle button (`Bars`
  icon, named "Move <section>"), the section's kind word and its first heading in the editing
  language, a "Live data" `StatusChip` for sections filled from the academy's records, a "Hidden"
  chip (icon and word) for hidden ones, the presence marker slot, and a `•••` menu with Move up,
  Move down, Duplicate, Hide / Show and Remove (danger, last). The same list is the
  `ContextMenu` (right-click / long-press). Reordering uses `@dnd-kit/sortable` with the
  `PointerSensor` and the `KeyboardSensor` (space to lift, arrows to move, space to drop, Escape to
  cancel) and translated live-region announcements; Move up / down are always there for anyone
  who does not drag. Selecting a row selects the section in the preview and opens its settings.
  The header and footer are fixed rows above and below the list (no handle).
- **Section library.** "+ Add section" opens a dialog of cards, one per section kind that exists
  (never "coming soon"): a brand pictogram, the kind's name and one line of what it shows, grouped
  "Text and images" and "From your academy". Choosing one inserts it after the selection (or at
  the end) and selects it.
- **Device-width preview.** The preview is the real page in an `iframe` drawn at the device width
  (Desktop fills the column, Tablet 820 px, Phone 390 px), centred on a `bg-surface-secondary`
  ground with a 1 px `border-separator` frame, scaled down (never cropped) when the column is
  narrower. It has a title naming the page and device for screen readers. The iframe's origin is
  checked on every message, both ways, against the one expected origin; messages carry ids only.
- **Preview switcher.** A `SegmentedControl` ([5g.17](#5g17-segmented-control-owner-2-dec-2026)) over the preview: Website, Mobile app, Email, Invoice. The
  last three are samples of the brand, labelled "Sample"; the device switcher shows only for
  Website.
- **Presence markers.** Who else has the editor open shows as `PresenceAvatars` in the top bar. A
  section someone is editing carries a small avatar and "Editing" (never colour alone) on its row;
  no cursors, no other person's selection drawn in the preview. While a Presence Event can't say
  which section (it carries identity and state only), the top bar says who is editing in words
  ("Sara is editing", with a pencil icon) beside the avatars instead.
- **Shared live draft (editing together).** Where an editor binds to a shared document instead of
  autosave (the Website editor with `sites.coedit`, plan sites-builder §18), the frame stays the
  same and these change:
  - The status words say where **this member's** work stands: "Connecting…", "Saving…" (their edits
    are not in the stored draft yet), "Saved", "Reconnecting…", "Not connected". There is no
    conflict reload: edits merge.
  - Each section row's marker slot shows a 20 px `PersonAvatar` per other member on that section
    (their cast character from their public id, never initials: CTO, 27 Nov) and the word
    "Editing", with a screen-reader sentence ("Sara is editing this section"). Only a section id
    travels; no carets or cursors anywhere. The preview's co-edit mark carries the first member's
    cast id (never letters, a name or the member's id) and draws that head.
  - Undo / Redo undo only this member's own steps.
  - While the connection is down, editing pauses behind a warning `Notice` ("Reconnecting…, editing
    is paused") and the editor rejoins with the latest copy. When the server ends the session (the
    permission or the flag is gone), a warning `Notice` says so with a Reload action.
  - A refused save of the shared draft shows its reason in the same `Notice` as a refused autosave,
    without "Try again" (the next edit retries).
- **"Shown on the website".** A screen that owns a record a published surface names (a team, a
  trial session, a branch) shows a `StatusChip` (`Globe`, accent tone, "Shown on the website")
  beside the record's name, so staff know a change there changes the public page. It renders
  nothing at all while the editor's flag is off.
- **Publish.** A `ConfirmDialog` (default tone) that lists what changes in words: pages and
  sections added, changed and removed, then site settings; brand changes listed apart under
  "Applies to the app, emails and invoices" and only for someone who may change the brand. The
  answer reports the site and the brand separately; a half result says which half went through.

## 5e. Console and Ops: the revamp rules (owner decisions, 2026-11-13)

For `apps/academorix/console` and `apps/academorix/ops`. Canvas: <https://claude.ai/artifact/AnrfxMbgEabEWW8Hu4YKfN>. Build
order: `cbc6fc6270:docs/plans/console-revamp-2026-11-13.md`; the radius and field mechanism:
`cbc6fc6270:docs/plans/radius-and-field-unification.md`. Each rule applies from the PR that builds it. Until then the
text above stands; where a rule below replaces one above, the last table of this section says which.

### Radius roles

Four values, by role, set once in `packages/figentra/theming` (`css/roles.css`,
generated). No screen and no component sets its own.

| Role | Size | What takes it |
| --- | --- | --- |
| Mark | 2 px | speed bars, programme dots, row stripes, checkboxes, skeleton lines, progress tracks |
| Control | 4 px | buttons, every field, selects, programme tags, menu and list rows, tooltips, key caps |
| Surface | 6 px | cards, sheets, tables, menus, popovers, dialogs, drawers, alerts, toasts, illustration panels |
| Pill | full | status chips, filter chips, switches, counts, radios. Nothing else |

- A HeroUI or HeroUI Pro part gets its corner from the theme's component layer, never from a class.
- A screen may write only `rounded-control`, `rounded-surface` or `rounded-full` (and their side forms);
  the console's app tile component alone also writes `rounded-app-tile` (the app tile role, below).
  `rounded-none` and `rounded-inherit` pick no value and stay allowed. Any other corner class is counted by
  the console's ratchet test, and the count may only go down.
- Tags say what kind (programme, sport, role) and are 4 px. Chips say what state and are pills. They never
  swap shapes.
- Avatars keep their own shape. A part nested in a padded parent takes the parent's radius less the padding.
- The segmented control's track and thumb follow [5g.17](#5g17-segmented-control-owner-2-dec-2026): the thumb's corners are the track's minus the 4 px inset.
- An academy does not choose corners in the console or Ops.
- **One corner outside the four roles: the app tile.** `--radius-app-tile` (22.5 %, `@academorix/brand/tokens.css`,
  the boards' squircle) rounds the app icon tile and nothing else. It is a share of the tile, so a 128 px and a
  32 px tile keep one shape; a fixed corner would turn a small tile into a circle and leave a large one square.
  - **When.** Only on a tile that stands for an app: the Apps store's icon tile at every size (`AppTile`), our own
    app's tile in a partner band, and in the console the install drawer's head tile (`DrawerAppTile`,
    `components/dashboard/apps/app-tile.tsx`). A later console list or request row that shows an app's tile
    reuses that component, so it takes the same corner.
  - **Never** on a card, a button, a field, a photo, an avatar, a logo or crest tile, an illustration panel
    (surface, 6 px) or a partner's mark (`ProviderTile` keeps the mark's own shape), even when it is square.
  - **How.** No screen writes the value. The landing and the store read it in the tile's own CSS
    (`border-radius: var(--radius-app-tile)`). The console writes `rounded-app-tile`, declared once in
    `apps/academorix/console/src/styles/styles.css` from the token, and only inside its tile component: the corner ratchet
    (`scripts/radius-codemod.mjs`) keeps the bare class uncounted, and `scripts/app-tile-corner.test.mjs` fails
    when any other file writes it.

### Surfaces

The surface ladder (owner request, lead approved, 19 Nov 2026; source `SURFACE-LADDER.md`). One rule for the
console, Ops, Oversight, mobile, sites, the landing's frames, the help centre, the boards and the artifacts: a
screen is a ground with surfaces on it, in that order, in light and dark.

1. **Ground.** A page has ONE ground (`background`: grounds B, the warm off-white in light, the dark ground in
   dark). Nothing data-like sits directly on it.
2. **Surface.** Every data container sits on the `surface` token (white in light, the raised dark tone in dark)
   with ONE fine edge (`border`) and NO shadow: tables, lists, cards, forms, panels, kanban cards, detail panes,
   settings groups. A table is ALWAYS inside a surface.
3. **Tables.** The header text is muted and small (11 px, tracked, upper case) on the SAME surface, with a
   hairline (`separator`) below it: no grey header band, no pill. Row dividers are hairlines. Hovered and
   selected rows are a TINT of the surface (the accent's soft tone mixed into it: `--surface-row-hover`,
   `--surface-selected`), never grey. An academy's own accent uses a reduced selected mix: the largest share
   (at most the baseline's 28 % light / 24 % dark, at least 10 %) that keeps body and muted text at 4.5:1 on
   the row (CN-1d, `rowSelectedMix` in `@academorix/theming`; the run time writes it inline).
4. **Floating.** Dialogs, popovers, toasts and menus are the same white surface plus ONE soft shadow
   (`--overlay-shadow`), never clipped.
5. **Website frames.** No grey bezel. A product frame (browser, window) is the app's own window: a white surface
   with one ring and no shadow; the floating tier carries the one shadow (`--overlay-shadow`: a lifted card, a
   toast, a floating panel). The screen's real ground sits inside it, so a table or card inside is white on
   that ground exactly as in the app. The `tray` option stays for callers and draws nothing extra. A phone or
   tablet keeps its device hardware edge (titanium or black) and its soft two-layer hardware shadow ("Frames"),
   which is hardware, not interface. (Owner, 28 Nov 2026: mockup system, option A.)
6. **No grey bands.** Section, header-row and toolbar backgrounds use the ground or the surface, never a third
   grey. A "secondary" or "tertiary" card or table is the same surface. (`surface-secondary` stays for a chip,
   a toggle or a pad INSIDE a surface, "Colour roles" above.)
7. **L14 holds.** A compound part (an input with an add-on) has one edge and one ring. A segmented control has no
   edge at all ([5g.17](#5g17-segmented-control-owner-2-dec-2026)).
8. **Dark mode.** The surface is the raised dark tone with the same single edge, and the ground and the surface
   differ by a visible step in both modes.

**The measured step** (baseline theme; `packages/figentra/theming/__tests__/surface-ladder.test.ts` holds these as
floors, and a theme change that lowers one must be argued here first):

| Mode | Ground (`background`) | Surface | Step in lightness | Contrast ground to surface | Edge (`border`) on the surface | Hairline (`separator`) on the surface |
| --- | --- | --- | --- | --- | --- | --- |
| Light | oklch(0.985 0.008 120) | oklch(1 0 0) | 0.015 | 1.04:1 | 1.48:1 | 1.26:1 |
| Dark | oklch(0.145 0.006 125) | oklch(0.215 0.008 125) | 0.070 | 1.13:1 (over the 1.1:1 dark ladder gate) | 1.83:1 | 1.29:1 |

The dark step reads on its own. The LIGHT step is the quiet one (1.04:1): the edge carries it, which is why a
surface ALWAYS has its edge and never relies on the step alone. If the owner wants the light step stronger the
ground gets darker (for example oklch(0.97)), never the surface: that is a theme change and goes through the
theme verdict.

**By default.** Card and Table need no class on the screen. `@academorix/theming/surfaces.css` (imported by the
console and Ops after the C look, `controls.css` and `controls-rows.css`, so the ladder wins by order) gives every
`.card` variant and every `.table-root` variant the surface, the edge and no shadow, the muted header and the
hairline rows, and the tinted rows. The landing's frames (`apps/academorix/landing/src/styles/land.css`) follow item 5: no grey tray,
the address bar on the surface, the stage a surface with one edge. HeroUI Native (the phone) draws the same ladder
with its own tokens: `surface` on `background`, one `border`, no shadow. The phone's tokens
(`packages/figentra/theming/assets/css/native.css`) carry the same lightness values, measured by mobile-revamp: ground to
surface 0.015 (1.04:1) in light and 0.070 (1.13:1) in dark; the edge (`--color-border`) on the surface 1.48:1 in
light and 1.83:1 in dark (light edge on the ground 1.42:1); the chosen and pressed row tint (`--color-accent-soft`,
oklch 0.95 0.08 130 in light, 0.30 0.07 130 in dark) is 1.13:1 against the light surface. On the phone the edge
carries the light-mode separation, as on the web; grey notice boxes are the surface with one edge, and a Pro Table
header sits on the surface with a hairline.

### One field look

Every field of every kind has a 1 px edge in `--field-border`, the field fill, 4 px
corners and a 2 px focus ring in the focus colour, in both themes and inside an academy's own look. The
values live in the theme, not in an app stylesheet. A mistake turns the edge to the danger colour with the
message under the field. No raw `<input>`, `<textarea>` or look-alike `<button>` in a screen: use the HeroUI
part or the shared wrapper.

#### Compound parts draw one edge and one focus ring (L14)

**MUST** on every surface and every board (owner, 18 Nov 2026). A compound field is an input with an
icon, a prefix or suffix, a key hint or a button inside one frame. It has ONE 1 px edge and ONE 2 px focus
ring, both on the outer frame, shown while anything inside has focus (`:focus-within`, or the component's own
group state). The parts inside draw no edge and no ring of their own: the input is borderless and ringless
inside the frame, and an icon, a prefix, a hint or a button sits in the frame without a frame of its own.

A segmented control is not a compound field: it draws no edge on the track or the thumb, and the chosen item
shows by the raised thumb and the ink label ([5g.17](#5g17-segmented-control-owner-2-dec-2026)).

Use the library's own grouped field (HeroUI on the web, HeroUI Native on the phone) rather than one field
nested in another. Review BLOCK: two edges or two rings on one field, a ring on the inner input while the
frame shows none, a resting segment drawn with its own edge.

### Spacing scale

Gaps come from this scale only: 4, 6, 8, 12, 16, 20, 24, 32, 40, 48 px (Tailwind steps
`1`, `1.5`, `2`, `3`, `4`, `5`, `6`, `8`, `10`, `12`). Where density owns a size, the density token wins.

| Between | Gap |
| --- | --- |
| Label and field; field and its hint | 6 |
| Field and the next field | 16 |
| Section and section | 24 |
| Title and its sentence | 8 |
| Sentence and the first field; last field and the main button | 24 |
| Main button and secondary buttons | 12 |
| Buttons in a row | 8 |
| Page edge and content | 24 |
| Page head and content | 16 |
| Card padding | 16 or 20 |
| Card and card | 12 or 16 |
| Two stacked items in a menu, dropdown, select, listbox, command palette or sidebar (and its sub-items) | 4 |
| Edge of such a panel and its first or last item | 6 |

### Stacked items never touch

In any vertical list of pressable items (dropdown and context menus, the
language and branch switchers, select and combobox options, command palette results, the rail and its
sub-menus, settings navigation, vertical tabs) each item keeps a 4 px gap to the next and the panel keeps
6 px of padding round its items, so two highlighted states (the selected item and the one under the pointer
or keyboard focus) always read as two separate shapes with their own rounded corners. The rule holds at
every density, on phone and desktop, in light and dark and right to left; native menus that the platform
draws (iOS and Android action sheets, context menus) are left as the platform draws them. Selected and
hovered never look the same: the selected item carries its mark (a check or the accent tint) and the
hovered one only the lighter surface. Put the gap on the list (`gap-1`, `p-1.5`), never as a margin on the
items.

- A button label never wraps and never truncates. Give the button its width or stack the buttons.
- On desktop (768 px up, fine pointer) a control is 32 px tall at every density: the search group, text
  fields, select triggers and buttons that sit side by side share `--control-h` (the standard step; the
  library's 36 is not a step; THEME-H, lead 19 Nov, `controls-rows.css`). Small and large buttons keep
  their size, an icon-only button stays square, touch keeps 44 px. A table row is 44, a list row 40;
  compact and dense rows and type follow `DENSITY_TOKENS`.

### Where a menu opens

One placement per kind, everywhere (web, console, sites, Ops, desktop).

| Kind | Opens | Lines up with | Width |
| --- | --- | --- | --- |
| Small menu from a button (language, account on web, branch switcher, row actions, "More") | below the button, 8 px gap; above it only when there is no room below | the button's start edge; a button in the end half of the bar lines up with its end edge, so the menu never runs off the screen | fits its items, at least the button's width |
| Select, combobox, date picker | below the field, 4 px gap; flips above near the bottom of the screen | the field's start edge | the field's width or wider, never narrower |
| Mega menu (the website header's Product, Solutions, Sports, Resources, Company) | a full-width panel docked to the bottom edge of the header, no gap, over the page; the trigger shows its open state | its content sits on the page grid (the header's container), not under the trigger | the container width; the page behind dims slightly |
| Sub-menu of a menu item | to the side of the item (end side; start side in Arabic), its first item level with the parent | the parent item's top | fits its items |
| Rail and settings navigation | expands in place, indented, inside the rail; the collapsed rail opens a flyout beside the item | the item's top | fits its items |
| Context menu (right-click or Control-click; Shift+F10 or the menu key) | at the pointer, kept inside the window, shifting or flipping near an edge; from the keyboard, below the focused thing | the pointer; from the keyboard, the thing's start edge | fits its items, at least 228 px |
| Tooltip and info popover | above the element, 6 px gap; below when there is no room | centred on the element | at most 320 px |

- A menu never covers the button that opened it and never opens "on the line" of the header: it floats
  below (small menus) or docks to the header's bottom edge (mega menus).
- Phone width: no floating menus. Small menus, selects and the account menu become bottom sheets; the
  website's mega menus become the full-screen phone menu with sections.
- Open on click or tap (keyboard: Enter, Space, arrow down). A mega menu may also open on hover after a
  short delay on a pointer device, and stays open while the pointer travels to it. Escape and a click
  outside close it, and focus returns to the button.

### Every interactive element has every state (owner, 14 Nov)

Anything a person can press, pick, type
into or drag shows that it can be used, that it is being used and what it is now. No exceptions for custom
parts, footers, marketing pages, widgets or boards.

- **Built from the kit, never from a div.** Web: a HeroUI or HeroUI Pro component (Button, Link, Tabs,
  ToggleButtonGroup, RadioGroup, ListBox, Menu, Switch, Checkbox, Card with `isPressable` ...). When no
  component fits, the shared pressable primitive built on React Aria (`usePress`, `useHover`,
  `useFocusRing`), which sets `data-hovered`, `data-pressed`, `data-focus-visible`, `data-selected`,
  `data-disabled`; styles key off those attributes. Mobile: HeroUI Native or the app's `Pressable` wrapper
  with its pressed style and haptic. A clickable `div`, `span` or `li`, or an `onClick` on a non-control,
  is a BLOCK. On the phone `apps/academorix/mobile/scripts/check-pressed-state.mjs` (in `lint`) fails on a new bare
  `Pressable` with no pressed state: use `PressableScale`, an `active:` class or a style function, or say
  why with a `// pressed-ok: <why>` comment; older sites sit in `pressed-state-baseline.json`, which may
  only shrink.
- **The states and what they look like** (tokens only, both themes, inside an academy's look):

| State | When | Looks like |
| --- | --- | --- |
| Rest | always | the component's own look |
| Hover | pointer over it, on devices that hover only (`@media (hover: hover)`) | one step of tint (on a row or a list item: the surface with the accent's soft tone, `--surface-row-hover`, never a grey; the button's hover token on a filled one); text links go from muted to the foreground colour and may show an underline offset 3 px; the pointer cursor (`--cursor-interactive`) |
| Pressed | pointer down, finger down, Enter or Space held | one step further than hover; the main action (a key with a ledge, C1) travels down its 2 to 4 px ledge, every other control only darkens or lightens (`controls.css`); pressable cards scale to `--press-scale` (0.97) (owner, 17 Nov, replacing the 14 Nov scale on buttons); no travel and no scale under reduced motion; phones add the press haptic where ui.md says so |
| Focus visible | keyboard focus | the 2 px focus ring in the focus colour with a 2 px offset, never removed, never the only change on hover |
| Selected / current | the chosen tab, radio card, menu item, page in the navigation (a segmented control's chosen segment is its raised thumb, [5g.17](#5g17-segmented-control-owner-2-dec-2026)) | the accent-soft fill with a full 1 px inset ring in `--lit-edge` and its mark (check, filled dot), and the strong text weight; never a bar on one side; never the same as hover. `--lit-edge` is an accent TINT (owner test, 27 Nov 2026): the accent at low strength mixed into the fill it rings, the same family as accent-soft and a little stronger than the fill, in light and dark; never dark, never a grey or neutral line. The segmented control is the one exception: its chosen segment is the raised thumb with the label in ink, no tint and no ring, so a colour preset never touches it ([5g.17](#5g17-segmented-control-owner-2-dec-2026); it replaces the `--segment-lit-edge` thumb ring). The ring is on tabs, on the rail's current item open or folded, on radio cards and on selected tags; the weight and foreground still mark the choice, so it is never colour alone, and the keyboard focus ring stays the separate, stronger focus style (K1: never hidden). The tint is never the only signal (ACA-2521 verify, 28 Nov 2026): the chosen words take the strong weight and it must win (a `type-*` role or an important `font-*!` beats a plain chosen weight, so the chosen weight is important or a state variant), or, where words cannot carry it (an icon, a picture, a row or card whose words keep their own weight), the item shows the shared mark `SelectedMark` (console `components/platform/selected-mark.tsx`): a tick at the end of a row or card, a filled dot on an icon toggle, a tick disc on a picture; `check-selected-ring` fails a chosen item that is the tint alone |
| Disabled | cannot be used now | 50 % opacity, `--cursor-disabled`, no hover or press, and a reason nearby when the reason is not obvious |
| Loading | after press while waiting | the component's spinner in place of its icon or label, the size unchanged, presses ignored |
| Invalid | a field or choice with a mistake | the danger edge and the message under it |
| Dragging | a row, card or board item being moved | lifted (elevation step), the drop place outlined |

- **Groups get the same treatment as single controls:** tabs show hover on each unselected option and
  pressed on the one being pressed; the selected option keeps its tint while hovered. A segmented control,
  the Light / Dark / System theme switch included, is [5g.17](#5g17-segmented-control-owner-2-dec-2026): hover and press change the label, and the
  chosen segment keeps its thumb.
- **Transitions** on `motion-quick` (140 ms) (owner decision 14 Nov, on recommendation), on colour, background and shadow only; no transition on
  layout; reduced motion removes the scale.
- **Text links in footers, menus and lists** are pressable too: hover and focus as above, current page
  marked. A link that leaves the site carries the new-tab mark.
- **Boards show the states:** every canvas stylesheet defines hover, pressed, focus-visible, selected and
  disabled for every interactive class, so a board reacts when the owner points at it, and the Foundations
  page has a states board that shows every component in every state.
- **Checked automatically where it can be:** the lint that already checks cursors and pressables also
  refuses a clickable non-control and a pressable without hover and focus styles.

### Overlays: every drawer, dialog and sheet dims the page (owner, 14 Nov)

One behaviour on every surface
(console, Ops, Oversight / Command Centre, website, academy sites, desktop, mobile):

| Overlay | Behind it | Closes with | Notes |
| --- | --- | --- | --- |
| Route drawer (create, edit, a record: 560 / 760 / 1040 / full) | the scrim: the page dims (the scrim of "Glass, on the floating tier only", `color-mix` of the page colour at 55 % plus a 6 px blur; solid under reduced transparency) and goes inert | Escape, the close button, a click on the scrim (a dirty form asks first, inside the drawer) | focus moves into the drawer and returns to what opened it; the address changes |
| Stacked drawer | one scrim only; the drawer underneath steps back (slightly narrower and dimmed) | as above, one level at a time | never more than two visible levels |
| Dialog, confirm, focus modal, search | the scrim | Escape, Cancel, the scrim (not for a destructive confirm in progress) | centred; focus trapped |
| Phone sheet (bottom sheet, form sheet) | the platform's dim | swipe down, the close button | native presentation on mobile |
| Side panels that work WITH the page (the Assistant, the live preview beside a drawer, the rail's flyout) | no scrim; they push the content or sit beside it | their own close | not modal; the page stays usable |

A drawer that opens over the page without the scrim is a review BLOCK: the person must always see that
the page behind is not where they are working.

The page behind an overlay does not move (owner test, 27 Nov 2026): opening a dialog, a drawer or the settings
window over a page keeps the page's width, centring and padding exactly as they were, and the scroll lock never
shifts it sideways (the console's scroll root reserves the scrollbar's gutter: `scrollbar-gutter: stable`). A
window that is a route of its own (settings) opens over the CURRENT page, drawn in the same frame the shell
gives it, with no route skeleton first: while the window's code loads, the page behind stays as it is.

### Frames: how a screen is presented (owner, 14 Nov)

Wherever we SHOW our product (the website, academy
sites, app store pages, decks, the 360, emails, demos and showcase boards), one set of frames, chosen by what
is shown. A design board of a screen has no frame: the board is the screen.

| What is shown | Frame | Rules |
| --- | --- | --- |
| A console, Ops, Oversight or academy-site page (desktop web) | **Browser frame** | rounded 12 px; a 36 px toolbar with three neutral grey dots and an address pill (lock + the real host: `console.academorix.com`, `<slug>.academorix.com`, `<slug>.sites.academorix.com`); chrome follows the screenshot's theme (dark page, dark chrome); one ring and no shadow ("Surfaces" item 5: the floating tier carries the one shadow); the page inside is a real screen at 1440 wide, scaled, never cropped mid-element |
| The desktop app (Mac, Windows) | **Desktop window frame** | macOS window chrome with the real title; Windows only when the text is about Windows |
| The Academorix app on a phone | **Phone frame: iPhone** (default) | one frame everywhere: current iPhone proportions, Dynamic Island, neutral titanium edge, status bar 9:41 with full signal, Wi-Fi and battery; the screen inside is a real 390 x 844 screen, scaled |
| Something only Android has (a Play Store page, an Android widget or notification), or "iPhone and Android" side by side | **Phone frame: Android** | a generic modern Android phone (punch-hole camera, thin even bezel), never a maker's logo or a named model (no Samsung, Pixel or other marks); same status bar values |
| The front-desk station or a check-in kiosk | **Tablet frame** (iPad, landscape) | same rules as the phone |
| A lock-screen notification, a widget, a Wallet pass | inside the **phone frame** | the real platform look |
| An email | **Email frame** | a quiet card with the sender, subject and preheader above the message; no fake mail-app chrome |
| An academy-site widget | **Browser frame** around a plausible host page | the widget at its real size in the host page |
| A component or a fragment (a card, a chart, a KPI, a menu, a table slice, the player card) | **No device frame: the stage** | a surface panel (radius 16, padding 24, the page's own theme, optional faint dot grid), never a dark box pretending to be a screen; the component at real size or 2x |
| Logic, flows, data, architecture | **No frame** | a diagram in the diagram style |

- One of each: never two different phone or browser frames on one site; build them once as shared
  components (web: `BrowserFrame`, `PhoneFrame` with `platform="ios" | "android"`, `TabletFrame`,
  `WindowFrame`, `EmailFrame`, `Stage`) and reuse them.
- Real content only: the screen inside a frame is the real product screen with the fictional cast, never
  grey bars standing in for names. Captions sit under the frame with the speed-bar mark.
- Right to left: the content mirrors; the device hardware does not.
- **MUST** In Arabic, Urdu and Persian the phone status bar mirrors, as iOS and Android do: the time on the right,
  signal, Wi-Fi and battery on the left. The device never mirrors: Dynamic Island, notch, camera and buttons stay
  where they are (CTO, 1 Dec).
- **Every product picture answers a press** (owner, 19 and 26 Nov; ACA-2302). Every product picture on the landing
  site, captured (LiveShot) or hand-built, answers a press: segments and tabs switch, switches flip, rows open their
  detail, other pressables show the example note ("Example screen: nothing here is saved or sent."); local state only;
  resets after 20 s idle. A picture that cannot answer is drawn without controls. Captured screens get this from the
  frame layer (`components/land/kit/live-frame-client.ts`); a hand-built picture uses the kit's pieces
  (`components/land/kit/example-press.tsx`: `ExamplePress`, `useExampleNote`, `ExampleNote`, `useIdleReset`) and React
  Aria or HeroUI controls, never a clickable `div`, with every state of 5e. It holds while the pointer or the focus is on
  it and starts nothing on mount (5g.11); its labels and the note come in every copy language.
- Motion inside a frame (auto-scrolling screen, a tap sequence) is allowed, stops on hover or focus, and
  is still under reduced motion.
- Sizes: a phone frame shows at 260 to 360 px wide on desktop pages; a browser frame fills its column; on
  phones the browser frame drops its toolbar to a thin bar and the phone frame keeps its proportions.
- **Screens inside the iPhone frame show the app's iOS 26 chrome** (owner, 14 Nov). The tab bar is the floating
  liquid glass bar: a rounded capsule inset from the screen edges, translucent with background blur and a light
  edge highlight, content scrolling under it, the selected tab in the accent tint with its label. The navigation
  bar uses the large title that collapses into a glass bar on scroll; sheets use the system glass. Under reduced
  transparency all glass becomes the plain surface. Android screens use the Material 3 navigation bar and top app
  bar instead, with no glass.
- **Frame polish, every phone and tablet frame** (owner, 14 Nov): true device proportions (the iPhone screen
  corner radius about 55 pt at 390 wide, scaled with the frame); a thin even bezel in neutral titanium with a
  subtle inner edge; side buttons drawn as slim raised strokes (volume and power on the iPhone; power and volume
  on the Android right edge); the Dynamic Island at its true size and position; the home indicator (iOS) or the
  gesture bar (Android) at the bottom; the status bar at 9:41 in an SF-style weight with signal, Wi-Fi and
  battery; one soft two-layer shadow (ambient and key), no glare or reflections; the screen content always
  clipped to the screen corner radius; on dark pages the bezel lightens one step so it stays visible.
- **Safe areas and the scroll edge, in frames and on boards** (owner, 14 Nov): every phone board draws the insets of
  5g.12 "Safe areas, measured", shows the status bar on its own layer above the content, and at least one board per
  flow shows the scrolled state with the edge blur.
- **Real people, never stand-ins** (owner, 14 Nov). Everything we show or design (product screens, design boards,
  captured shots, frames, decks, emails, the 360, demos) draws each person as the product would: staff with
  their approved official photo, families and athletes with their drawn cast avatar, a household with its paying
  guardian's `PersonAvatar` (never initials, CTO 27 Nov),
  every name and line of text real-looking fixture copy. A grey bar, grey circle, generic person glyph or
  "Lorem" line standing in for a person or their words is a defect, wherever it is. The only grey shapes allowed
  are a loading skeleton shown as the loading state. A board that still has stand-ins is fixed in the next sweep.

### Where a notice may appear

One notice per level. If two compete, the more severe stays and the other
goes to Activity. All of them are `Notice`.

| Level | Place | For |
| --- | --- | --- |
| App strip | above the top bar, full width | the whole app only: offline, a support session, a non-production environment, sample data, a billing lock. Stays while true |
| Page notice | under the page head, above the content | something true of this page, now, with one action |
| Section notice | first thing in a card or section body | something true of that section |
| Drawer, dialog, sheet | under the header, above the body | never above the header, in the footer or floating |
| Field | the hint or error line under the field | that field |
| Toast | bottom centre (owner decision 14 Nov, on recommendation); the console's `Toast.Provider` moves from bottom end when R1-10 lands | the result of what the person just did; never something to read later, except the new-version toast (section 5 "App updates") |
| Activity | the Activity panel | anything that arrives while the person is elsewhere |

- Tips and news go in the page info card and "What's new", never on the page. Unfinished set-up is one
  "Setup" chip for owners and admins. A page that needs attention shows a count on its section, never a banner.
- A page's "Get started" tips (its first three how-to steps and "Hide all tips") sit in the info card beside the
  page title. Until the person opens that card on a page, its "i" carries a small `mark` dot and its name adds
  "Get started" (colour is never the only signal); opening it counts as seen on every device. Nothing above or
  under the title moves.
- One sentence, then one action. Dismissed means dismissed for that person on every device. A blocking
  notice cannot be dismissed.

#### The app strip: one slot, most severe first

The console has one app-strip slot above the top bar (CTO 27 Nov). Every app-wide banner competes for it and
only the most severe one that is true is drawn; the rest wait for the next page. The order, most severe first
(the console's `STRIP_ORDER` in `platform/shell/strip-model.ts` is tested against this list):

<!-- strip-order:start -->
1. `impersonation`: a support session is acting as the person (cannot be dismissed).
2. `billing`: the academy is read-only after its trial, or a renewal failed (past due).
3. `factor`: the academy requires a second factor and the person's grace period is running.
4. `sandbox`: the academy is a sandbox (a non-production environment).
5. `supportAccess`: a support grant on the whole academy is active (owners and admins).
6. `sample`: the academy holds sample data, or is loading it.
7. `setup`: set-up mode, nothing reaches families yet (people who manage the academy).
8. `trial`: the trial or founding countdown (people who manage billing).
9. `openInApp`: "Open in the app", a nudge for people who use the desktop app.
<!-- strip-order:end -->

- **`status` goes second (ACA-2938, board on signin-canvas).** System status sits after `impersonation` and
  before `billing`: an incident or maintenance says why the app may fail for everyone right now and leaves by
  itself when the report closes, while `billing` and every banner below it are still true on the next page.
  `impersonation` stays first because the person must always know a support session acts as them. `status`
  enters `STRIP_ORDER` and the numbered list above in the console build's change, because
  `strip-model.test.ts` keeps the two equal; until that build lands the list stays at nine. The banner itself:
  [System status banner](#system-status-banner-aca-2938).

- **Decided once per page visit, before it paints.** No strip pops in or swaps after paint. A new page takes
  the reads' answer in the same render as the page; a read that is still out keeps the strip the last page had.
- **Painted at once on repeat visits.** The last answer is kept on the device per member and academy (ids and
  enums only, never text) and the strip paints from it straight away. If the reads disagree within the boot
  wait, the strip is corrected in place (rare); past the wait nothing changes until the next page.
- **Every banner keeps its box from the first paint.** The slot paints the kept banner before the banner's own
  read answers, so each banner the slot can hold has a pending shape at its final size: the same frame,
  controls and lines, its words under a skeleton, nothing in it reachable (`platform/shell/strip-pending.tsx`).
  If the read then says the banner should not show, the box stays, empty, for the rest of the visit; the kept
  answer is corrected for the next one. A count that answers after paint (held invites) shows on the next
  page. The role home's set-up card holds its rows the same way while readiness is out.
- **The pending shape is the variant that will show.** Where a banner has more than one look, the kept answer
  holds which one (an enum, never text) and the pending shape paints it: billing manager or not from the
  server's `canManageBilling` and past due or read-only from `billingStatus` (never a client role check), the
  trial or the founding countdown, a sandbox with or without a live academy to go to, sample data loaded
  (warning) or loading (info) with its progress row when the load is the person's. A first visit decides the
  variant with the strip, so the sample strip waits for the job read while a load runs.
- **Only the first visit on a device waits**, at most the boot wait (1.2 s, behind the loading screen). After
  an academy switch the strip uses that academy's kept answer, or waits the same way when there is none.
- A strip leaves when what it says stops being true (the person dismissed it, left the support session,
  removed the sample data); the next one shows on the next page.

#### System status banner (ACA-2938)

One banner for the open report on `status.academorix.com`: on the console it is the app strip's `status` kind (second
in the order above), on the phone app the `BannerBar` at the top of the screen. The edge's status file
(`/_status.json`, `@academorix/domain` `parseStatusFile`) is its only source, so it works while the API is down;
Better Stack stays the one place incidents live. Boards: signin-canvas `StatusStripNightEn`, `StatusStripPaperEn`,
`StatusStripNightAr`, `StatusStripPaperAr`, `StatusPhoneNightEn`, `StatusPhonePaperEn`, `StatusPhoneNightAr`,
`StatusPhonePaperAr` and the catalogue board `StatusLines` (design repository, branch
`design/aca-2938-status-banner-2026-11-30`).

| State | Tone | Icon (phone Lucide; web the Gravity icon of the same subject) | Word (`status.banner.impact.*`) | First line (`status.banner.line.*`) |
| --- | --- | --- | --- | --- |
| Operational | none | none | none | no banner; the slot goes to the next true banner |
| Degraded | warning | `Gauge` | `degraded` | the report's stage: `investigating`, `identified` or `monitoring` |
| Partial outage | danger | `TriangleAlert` | `partialOutage` | the report's stage |
| Major outage | danger | `OctagonX` | `majorOutage` | the report's stage |
| Maintenance planned | neutral | `CalendarClock` | `maintenanceScheduled` | `maintenanceSoon` (date, start and end in the person's time zone) |
| Maintenance under way, part of the product | warning | `Wrench` | `maintenanceRunning` | `maintenanceRunning` (until the end time) |
| Resolved | success (teal) | `CircleCheck` | `resolved` | `resolved`, or `maintenanceComplete` after maintenance |

- **MUST** The first line is the localised line for the report's stage, in the person's language, from
  `status.banner.line.*`, with the service from `status.banner.affected.*`: the status page names approved with the
  templates (`apps/academorix/docs/src/internal/runbooks/incident-annex-academorix.md` section 2), word for word in English and Arabic. Other
  languages put the service first ("{affected}: ...") so no language has to inflect it.
- **MUST** The report's posted title shows only as secondary text: after "On the status page", muted, one line, cut
  with an ellipsis, and only when the post carries the screen's language, so an Arabic screen never shows a Latin
  title (the templates post English and Arabic; the Arabic title writes the product أكاديموريكس, like all Arabic
  running text). A post without that language drops its title, and "Details on the status page" links to the post.
  It is never the first line and never the only words (CTO ruling, 1 Dec 2026).
- **MUST** Colour is never the only signal: every state has its icon, its word in the state chip and its line.
- **MUST** Console anatomy: full width above the top bar, 40 px high on one line; icon, state chip, the line, the
  secondary title, then "System status" with the outward arrow (opens the report on `status.academorix.com` in a new
  tab) and Close (an X named "Close the status banner"). In a 390 px browser it takes two rows: icon, chip, link and
  Close on the first, the line under them, the secondary title dropped. Right to left mirrors by logical properties;
  the outward arrow mirrors, the times keep Latin digits.
- **MUST** Phone anatomy: `BannerBar` at the screen's top edge (safe area plus 8), the same tone, icon and state word,
  the line in `text-sm`, the posted title as a second muted line (one line, ellipsis), "System status" as the
  underlined text action (the in-app browser) and the 44 pt close.
- **MUST** Maintenance under way of the whole product keeps its full-page state (the phone's `MaintenanceScreen`, the
  edge's maintenance page on the web, ACA-2928); the banner shows maintenance under way only when other parts keep
  working.
- **MUST** Close remembers the report and its state on that device (domain `statusDismissKey`, ids only). It is the
  one banner whose close is per device, because it must work while the API is down. A new state of the same report
  (maintenance planned to under way, investigating to identified) or a new report shows it again. Every state can be
  closed; none blocks the page.
- **MUST** Resolved shows once, on the next page visit (console) or the next read (phone) after the report closes,
  and only on a device that showed that report; it leaves after 30 minutes, on Close, or on the next page.
- **MUST** Decided once per page visit like every strip (above). On the phone a change shows on the next read
  (once a minute in the foreground); the phone's offline banner wins over it (the file cannot be read offline).
- **SHOULD** Until the status file names the stage, the impact and the service (version 1 carries state, phase and
  title only), an incident shows Partial outage, the `investigating` line and `all Academorix services`, the
  status page name for a whole-product failure.
- Copy: en and ar are written first-hand (ar from the approved templates' Arabic, native read owed); the other
  thirteen languages are machine drafts with native review pending, like the rest of their catalogues.

### Sample results

Results made by the demo engine (the video analysis fake runner, before a real one exists) look exactly like
real ones, so they are always labelled (vision engine G-15, 27 Nov 2026).

- **MUST** Every read that returns analysis output carries the server's `sample` mark; a screen shows the label
  when it is true and never works it out from a runner name (AGENTS.md rule 5).
- **MUST** The label is `SampleResultNotice` (console `components/dashboard/video/sample-result-notice.tsx`,
  mobile `components/video/sample-result-notice.tsx`): the neutral `Notice` (info) with the flask the sandbox
  uses for test data, the title "Sample result" and one line "Made by the demo engine, not from your video."
  It cannot be dismissed while the mark stands.
- **MUST** It follows "one notice per level": a page notice when the whole page is one result (match review,
  a skills challenge), a section notice first in each card when a page lists several (highlight reels, the
  family's per-child cards), the drawer or sheet notice under its header. Coach, family and athlete screens alike.
- **MUST** An assistant answer that used a sample shows the same notice first in the answer, from the server's
  `sample` block (never the model's words); the model is told in the facts to say the numbers are a sample.
- **MUST** A sample never leaves the video screens: it is not added to progress, readings, PlayerCard suggestions
  or skills progress, and it does not open as a Coach Studio board. The action says so where it happens: the share
  toast and a line under "Review and share", the accept toast of a skills score, and a line under a disabled "Open
  in Coach Studio" (the server refuses the open too).

### Processing location (video analysis)

The owner allows GPU processing of video in the EU, with a US fallback, as long as it is always disclosed; the
stored video stays in Qatar (Doha) (ADR 0073 EU GPU addendum, 27 Nov 2026).

- **MUST** Every video analysis output carries the server's `processedIn` (`eu`, `us`, or null): every read of
  every kind the runner flags can send to the GPU job — a match (its identities, events, moments, the Ask read
  and the family summary), a highlight reel, a skills attempt and board, a trial day's session, trialist and
  clips. The server takes it only from the succeeded run whose result the read shows, and names a place only
  when that run was in the EU or the US: a run in Doha, a queued, running or failed run, the demo engine and no
  run at all answer null (the wire type still lists `doha` for older builds; the server never sends it). A screen shows the disclosure when it is
  `eu` or `us` and never works the place out from a runner name (AGENTS.md rule 5); a screen that shows several
  results folds their answers with `processedAbroadOf` (the US before the EU), as it folds `sample` with
  `anySampleResult`.
- **MUST** The disclosure is `ProcessedInNotice` (console `components/dashboard/video/processed-in-notice.tsx`,
  mobile `components/video/processed-in-notice.tsx`): the neutral `Notice` (info) with the map pin from the
  platform icon set (Gravity on web, Lucide on mobile), decorative (`aria-hidden`), then the place in words:
  the title "Analysed on secure servers in the EU" (or "… in the US") and one line saying the video stays
  stored in Qatar (Doha) and only a temporary copy is sent for analysis, then deleted. The place is never left
  to the icon, and it is never a flag (see Flags). It cannot be dismissed. Served copy names Qatar (Doha),
  never a vague region word (CTO, 28 Nov 2026).
- **MUST** The globe is reserved for the language switcher (section 5, [Language switcher](#language-switcher),
  Trigger: a globe icon and the current language), which keeps it. No line that says where data is hosted or
  processed uses the globe; that line uses the map pin, then the place in words (CTO ruling 30 Nov 2026, ui.md
  r3). The other globes in this file (a link preview's site icon, "Search the web" and its url source, the
  "Shown on the website" chip) are not locations and stay.
- **MUST** It sits where the "Sample result" notice sits, beside every video analysis output: a page notice on
  match review only while it shows results (review or approved), a section notice on each highlight reel (the
  coach's queue, the family's reels), on the skills board and the score after recording, on the trial day's
  drawer and each trialist, on who is who, and first in each card of the family's summary. The two notices meet
  only on a reel the demo engine cut from a real analysis. Doha draws nothing: that is where the video is
  stored.
- **MUST** Assistant answers built from video output are video analysis output too, wherever they appear (the
  console's assistant panel, the phone's AI chat, "Ask about this match"): an answer whose tools read a result
  processed in the EU or the US shows the same `ProcessedInNotice`, beside the "Sample result" notice, from the
  server's `processed_in` block (the insights tools carry `processedIn` from the video read into the block;
  never the model's words, never worked out by the app). The match summary draft carries the server's
  `processedIn` the same way and shows the notice with the draft. A page notice above never stands in for it.

### Tabs or segments

- Tabs (`PageTabs`) move between parts of a page or record, change the address and may carry counts.
- Segments (`SegmentedControl`, [5g.17](#5g17-segmented-control-owner-2-dec-2026)) choose one option for the same content: a layout, a range, a yes or
  no pair. Two to four short options (owner, 14 Nov: section 5 "Choosing a value"; it was five). A count is a
  small badge (owner, 2 Dec 2026). It replaces `ViewSegment` and the Pro `Segment`.
- Never both at the same level of a page. Never tabs inside tabs.
- A visual choice on a settings page stays `ChoiceCards` (section 3). A `SegmentedControl` may carry the same
  choice in a menu, such as the theme in the account menu.

### Action links and the new-tab mark

- A standalone link is an action link: quiet, with an icon, and an arrow when it navigates. It is never
  underlined text. Underlines are for a link inside a sentence.
- Three or more action cards in a row put the icon above the words.
- Anything that opens a new browser tab, another app, a provider's site, an email client or a download ends
  with the new-tab mark, and its accessible name ends "(opens in a new tab)". Navigation inside the console
  never carries the mark, except the person's own Open in a new tab on the web, which opens a browser tab (5g.4
  "Context menus"); in the desktop app that opens an app tab, with no mark.
- A product app on a path of the same host (5k: "Open Venue →", "Open Website editor →") is not "another app"
  here: it opens in the same tab with the arrow and no new-tab mark. In the desktop app, where it opens the system
  browser, it carries the mark.

### Danger actions

A destructive or far-reaching action (remove, archive, disconnect, end session, sign out
everywhere) is an outlined danger button at rest, set apart and last in its group. The solid danger button
appears only as the confirm button inside the confirmation. How to confirm follows "Confirming (one rule)" in
section 5. Never two accent buttons side by side: one accent button per view.

### Avatar group

One or two people: avatar and name. Three or more in one place: HeroUI `AvatarGroup`, the
rest as a count ("+4"), with every name in the accessible label.

### Flags

A country or region name shown as a country is preceded by its flag, from `country-flag-icons`,
decorative (`aria-hidden`): a phone code, a nationality, the country of a currency. **MUST** The one
exception is a line that says where data is hosted or processed (CTO ruling 29 Nov, FIG-88): it uses
the map pin from the platform icon set (Gravity on web, Lucide on mobile), never a flag, followed by
the place written in words. The pin is decorative (`aria-hidden`); the place is never left to the icon.
A language is never shown with a flag (section 5, [Language switcher](#language-switcher)). The globe is
reserved for the language switcher (it keeps it) and is never the mark of a hosting or processing location
(CTO ruling 30 Nov 2026).

### Verification marks (ACA-2323)

One slanted shield with four meanings (board VerifiedMarks), on the landing drawn by `VerifyMark`
(`apps/academorix/landing/src/components/land/sections/verification/mark.tsx`): **Verified academy** (the solid shield
with a crest band), **Verified coach** (solid), **Identity checked** and **Guardian verified** (the
hollow shield), and the **certificate seal** (solid, a star and two ribbon tails). Grass green with a
white check on light, lime with an ink check on dark, a ring in the colour of the surface under it.

- **MUST** A mark always shows with its name beside it (the shield alone never carries the meaning);
  the shield itself is decorative (`aria-hidden`).
- **MUST** The shield never mirrors in right to left (its lean is the brand's, drawn with a clip path,
  not a transform).
- **MUST** A mark never shows a document, a number or a method; it says what was checked, who
  confirmed it and when.

### Mark lifecycle (ACA-2323)

A mark is checked, shown with its date, checked again (yearly and on each expiry) and taken down the
day a check stops being true; it returns with its new date once fixed.

- **MUST** A lapsed or expired mark is **removed, never greyed out**: families see no mark and no
  reason; staff see that it is off and why, in words (a status chip with an icon), never colour alone.
- **MUST** "Off" is never red or an alarm: an empty outline plus words.

### Glass, on the floating tier only

Glass is the material of chrome that floats over moving content. It tells the person "this stays while the page
moves under it". Nothing else is translucent or blurred. The brand kit says no glass; this is the one exception.
(Owner liked the header glass, board 334; mockup system approved by the owner 28 Nov 2026, relayed by the CTO,
FIG-88. Replaces "Glass, in three places only".)

This rule is for the web (console, Ops, Oversight, website, academy sites, desktop). On mobile the platform
material does this (`NativeTabs`, `GlassSurface`, iOS 26 liquid glass, a plain surface elsewhere), unchanged
(owner decision 14 Nov, on recommendation).

**MUST be glass** (one recipe, the `--glass-*` tokens below):

1. The sticky top stack: the banner, the header and the pinned sub-nav (landing, academy Sites), and the top bar
   of the console, Ops and Oversight, with any bar pinned directly under it (one band, one blur).
2. The command bar (the command centre panel) and the shell's own popovers: academy switch
   (`workspace-switcher.tsx`), account (`rail/rail-foot.tsx`), language (Ops `preferences.tsx`), wherever the
   shell opens them (top bar or rail). Notifications open the Activity side panel, which works with the page and
   is NOT glass.
3. The floating bulk action bar and any fixed action bar at the foot of a phone screen.
4. Coach Studio's tools, zoom and legend while they float over the canvas (solid during a replay).
5. The scrim behind every overlay: the backdrop recipe of "Overlays", unchanged, the page colour at 55 % plus a
   6 px blur (`land.css` `.ld-scrim`, console `overlay-sheet.tsx`), solid under reduced transparency. A drawer
   inside a product picture uses the same scrim; there is no second recipe.

**MUST NOT be glass:** cards, tables, panels, drawers, dialog and sheet bodies, sticky page headers (a second or
third blurred band blurs twice), menus and context menus (they are read), side panels (Activity, the
Assistant), toasts (they keep the "Feedback" recipe: a soft status tint, one 1 px edge, a 16 px icon, the close
inside, the one floating shadow; this holds inside a product picture too), fields, buttons over a photo (a
solid chip), and anything over a playing video, a redrawing canvas or a replay: there a scrim dense enough to
read, never `backdrop-filter` (ACA-2449, below).

**Tokens** (`packages/figentra/theming`, generated into `css/theme.css` and `css/native.css`; light / dark):

| Token | Light | Dark |
| --- | --- | --- |
| `--glass-ground` | `var(--background)` | Night |
| `--glass-mix` | `72%` | `88%` |
| `--glass-blur` | `20px` | `24px` |
| `--glass-saturate` | `1.6` | `1.5` |
| `--glass-hi` | Chalk at 70 % (`color-mix(in oklab, …, transparent)`) | Chalk at 5 % |
| `--glass-edge` | `var(--separator)` | Chalk 8 % in Night (`color-mix(in oklab, …)`) |
| `--glass-muted` | `var(--muted)` at 70 % in `var(--foreground)` (`color-mix(in oklab, …)`) | `var(--muted)` |
| `--glass-danger` | `var(--danger)` at 60 % in `var(--foreground)` (`color-mix(in oklab, …)`) | `var(--danger)` |
| `--glass-link` | `var(--link)` at 60 % in `var(--foreground)` (`color-mix(in oklab, …)`) | `var(--link)` |

**One utility draws it:** `glass` (a Tailwind v4 `@utility` in `@academorix/theming/roles.css`, so the class in
markup and `@apply glass` in a stylesheet; Uniwind gets the same name in `native.css`). No screen and no
stylesheet writes `backdrop-blur` or `backdrop-filter` itself.

```css
.glass {
  --muted: var(--glass-muted); /* text inside reads the glass's own muted, danger and link */
  --danger: var(--glass-danger);
  --link: var(--glass-link);
  background-color: color-mix(in oklab, var(--glass-ground) var(--glass-mix), transparent);
  backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate)); /* unprefixed only */
  box-shadow: inset 0 1px 0 var(--glass-hi);
  border-color: var(--glass-edge);
}
.glass.is-floating { box-shadow: inset 0 1px 0 var(--glass-hi), var(--overlay-shadow); }
```

- **MUST** A bar has no drop shadow; a floating glass part (a popover, the command bar, canvas tools, a floating
  bar) adds the one `--overlay-shadow` (`is-floating`; in a stylesheet, the same two shadows written out).
- **MUST** Fallbacks, in the utility: no `backdrop-filter` support, or `prefers-reduced-transparency: reduce` →
  `--glass-ground`, opaque; `prefers-contrast: more` → opaque plus a `--border` edge.
- **MUST** Every text colour on glass stays at 4.5:1 over the darkest and lightest content that can pass under
  it (white, black, Ink, Volt) and over the page's ground and card, in both modes. The foreground does on its
  own. On light glass over black the page's muted falls to 3.4:1, danger to 2.8:1 (a danger menu row such as
  Sign out, a failure alert) and link to 2.8:1 (the current breadcrumb), so the utility puts `--glass-muted`,
  `--glass-danger` and `--glass-link` in place of `--muted`, `--danger` and `--link`: `text-muted`,
  `text-danger`, `text-link` and any component that reads them inside a glass part get the glass's colour with
  no class of their own. A glass part draws no other text colour (text on its own solid fill, such as
  `bg-accent text-accent-foreground`, is not on the glass); a new one gets its `--glass-*` token here first.
  Danger is never colour alone: the row or alert keeps its words and its icon. Held by
  `packages/figentra/theming/__tests__/glass.test.ts`.
- The landing keeps its tone-aware recipe (`--ld-glass-*`, `styles/land/glass.css`, `data-tone` light / dark /
  media; "The landing's top stack" below): the same rule, tuned per section tone.
- A phone frame's drawn iOS 26 chrome (the liquid glass tab bar and its buttons, "Frames") is the platform's
  material inside a picture and keeps its own recipe (14 px blur, saturate 1.8, plain under reduced
  transparency). A product picture that shows the app's own glass bar draws it with `@apply glass`.
- **BLOCK** A review blocks glass on any surface outside the MUST list, and any `backdrop-blur` /
  `backdrop-filter` written outside the shared utility, the landing's `glass.css`, the scrim and a phone
  frame's drawn iOS chrome. `packages/academorix/cli/src/core/scripts/check/check-glass.script.mjs` (`pnpm academorix check glass`) fails the build on one.

A landing demo's chips, labels and play bar over a drawn or filmed frame (a canvas, a video) are not glass
either: a scrim dense enough to read (`--aisv-scrim`, Ink at 84 %), never `backdrop-filter`. A blur over a
frame that redraws re-blurs on every frame, and the header's glass passing over it does the same; with the
Vision demo playing, the dark Sidekick band dropped 57 % of frames while scrolling in Chromium at 2x
(ACA-2449, 26 Nov). A drawn "video" also draws its still layers (ground, markings, vignette) once per size
and plays at 30 frames a second, the rate of match footage.

### The landing's top stack and its adaptive glass

The landing's "sticky top bar" (place 1 above) is a stack of up to three bars, always in this order:
the announcement banner, the site header, and the page's sub-nav (the product bar on product, solution,
sport and resource pages; the add-on navigation on add-on pages). Owner round 2, 26 Nov, ACA-2449.

Where the sub-nav sits against the hero, the two hero types and the inset bands are in 5g.2 "Landing
layout: sub-nav, hero types and inset bands".

**One stack, one controller** (`apps/academorix/landing/src/components/land/shell/top-stack.tsx`, `top-stack-state.ts`).

- **MUST** The banner and the header sit in one sticky wrapper (`.ld-stack`); the sub-nav pins directly
  under it. No bar sets its own `top` or reacts to scroll by itself; the controller writes
  `<html data-head="show|hide">` and the measured stack height (`--ld-stack-h`) and everything else
  follows from CSS.
- **MUST** The header (with the banner) hides only on a downward scroll past the hero (the first section
  of the page, never less than 96 px), and comes back on any upward scroll. Both need 10 px of travel in
  one direction (hysteresis), so a small scroll never flips it. It stays while a menu is open or focus is
  inside it, and a sub-nav's own scroll to a section never moves it.
- **MUST** Hiding is a transform: the stack slides up by its height and the pinned sub-nav slides up into
  its place by the same amount, on `--motion-sweep` / `--ease-press`. No `top`, `height` or margin
  changes, so nothing under the stack moves. Under reduced motion the change is instant.
- **MUST** The header and the floating sub-nav pill keep one fixed gap (`--ld-pill-gap`), shown, hidden
  and in the middle of a slide, in every tone: the stack travels exactly its own height (`-100%`, nothing
  extra), the pill the same distance and curve, and `--ld-stack-h` is the stack's real height snapped
  _down_ to a device pixel. The only line is the header's own bottom edge; the pill draws none ("Floating
  sub-nav pill (landing)", ACA-2939, 30 Nov; replaces the attached bar of ACA-2449, 26 Nov).
- **MUST** No `:has()` whose subject is a bare tag or a broad attribute (`div:not(:has(ul))`,
  `span[aria-hidden]:has(+ h2)`) and no sibling `:has()` inside `:is()`: Chromium then re-styles the
  whole page on every DOM change a reel, an entrance or a count-up makes, about 30 full-page restyles
  (5 s of main thread) per scroll of the home page. Name the state with an attribute instead
  (`data-view`). The one such rule HeroUI ships (the range calendar's
  `td:has(+ [aria-disabled])`) is dropped at build by `apps/academorix/landing/scripts/postcss-lean-has.cjs`.
- **MUST** The stack reserves its height in the flow (it is sticky, not fixed); anchors land under the
  visible bars (`scroll-margin-top` from `--ld-stack-h` plus the sub-nav), and a sub-nav press scrolls
  to just under the bars that will show when it arrives.
- **MUST** The banner leaves only through its close button (remembered, hidden before first paint
  next time). A page's own answer from the website endpoint may change its words, never remove a bar
  that has painted.
- **MUST** The sub-nav's current topic is the last section whose top has passed under the visible bars
  (an `IntersectionObserver` line at the stack's foot, moved when the header hides or shows). A press
  lights its topic at once.
- **MUST** Keyboard and focus order stay banner, header, sub-nav, page; RTL mirrors by logical
  properties only.

**Glass** (`apps/academorix/landing/src/styles/land/glass.css`, tokens `--ld-glass-*`).

- **MUST** One recipe per tone, picked by the section under the stack: a section declares
  `data-tone="light"`, `"dark"` or `"media"` (a photo or video behind); without it, its `.dark` /
  `.light` scope or the page theme decides. The controller watches the band the glass bars cover (the
  header's top, or the pinned sub-nav's when the header is hidden, to 1 px below the visible bars) and
  sets `<html data-stack-tone>`; where two tones share the band the darker wins, so the light glass never
  sits over a Night section while it arrives or leaves. The header and sub-nav take that tone's text
  tokens (`.dark` / `.light`), so text stays AA over any section. Exactly one background per bar per
  tone; no bar reads its own tone; no colour transition between tones (a fade passes through grey).
- **MUST** The recipe: `backdrop-filter: blur() saturate() brightness()` (light 20 px / 1.6 / 1.04,
  dark 24 px / 1.5 / 0.6, media 28 px / 1.4 / 0.5), a tint of the tone's ground mixed in oklab
  (light 72 % Paper; dark 94 % and media 95 % `--night`, by name: over a Night section the bar is
  Night, one surface with it, with no grey cast from the Paper gutters around an inset panel or a white
  shot behind, and Chalk text far above 4.5:1), a 1 px inner highlight (inset shadow), a hairline edge
  (light: `--separator`; dark and media: a dark one, Chalk 6 % in Night, never a light line), and on
  the light recipe only a faint noise layer (3 % opacity) so the blur never bands (grey grain on Night
  lifts it). Owner, 26 Nov, ACA-2449: "still muddy between them".
- **MUST** Solid fallbacks: no `backdrop-filter` support, `prefers-reduced-transparency: reduce` →
  the tone's ground, opaque; `prefers-contrast: more` → opaque plus a `--border` edge.
- **MAY** A refraction (`backdrop-filter: url(#…)` with `feDisplacementMap`) is not used: it is Chromium
  only and blurred small text. Add it only behind `@supports` and only if text stays AA.
- At rest at the top of a page the header has the hero's ground (header and hero are one surface); the
  glass starts once the page scrolls.

### Floating sub-nav pill (landing)

The product sub-nav is a detached, centred floating pill under a one-bar header. CTO decision with the owner,
30 Nov 2026 (ACA-2939): the sub-nav as a second full-width band drew a double line and a gap under the header
("there is a small space between the header and the nav. Remove it, or detach the nav from the header and make it a
centred pill"). Boards: `LandSubnavPillDark`, `LandSubnavPillLight`, `LandSubnavPillPhone`, `LandSubnavPillFallback`
and `LandMegaTiles` on the website canvas (`academorix-site-canvas`). The owner approves the board before the build
(w11 of the landing-fix lane); if he picks the fallback, this section is rewritten to the merged block first. At
the top of a page the header keeps the hero's ground with no line ("The landing's top stack"); the glass and its
hairline start once the page scrolls, while the pill floats from the start. Until
that build lands, the attached bar in `apps/academorix/landing` is the known gap.

**The header: one glass bar.**

- **MUST** The site header is one glass bar with one hairline at its bottom edge only. No second band is attached
  under it, there is no gap band, and no line other than its own edge.
- **MUST** In dark mode the header (and the pill) take the dark recipe of "The landing's top stack" (94 % `--night`
  tint in oklab, blur 24 px, saturate 1.5, brightness 0.6, a Chalk 6 % in Night hairline). A light section or a white
  product shot scrolled under it never shows as a bright patch. Light mode keeps the light recipe unchanged.
- **MUST** One lime action in view (DH-0003), on every landing page. While the page's primary CTA (the hero's, marked
  `data-primary-cta`) is on screen, the header's Book a demo is the ghost button; once that CTA has scrolled out of view,
  the header's turns lime (the primary button). Scrolling back brings the ghost back. One `IntersectionObserver` on the
  primary CTA drives it, with no layout shift (the two buttons have the same size). The swap runs on `--motion-quick` / `--ease-press`;
  under reduced motion it is instant. A page with no primary CTA in its hero keeps the header button lime from the start.
  The phone header has no Book a demo, so the hero's is the page's one action. CTO, 1 Dec 2026 (ACA-2940); boards
  `LandSubnavPillDark` and `LandSubnavPillLight` show both header states.

**The pill.**

- **MUST** On product, solution, sport, resource and add-on pages the sub-nav is one pill, centred on the page column,
  `--ld-pill-gap` (12 px) under the header's hairline. It is a floating part of the one sticky stack: the same glass
  recipe as the header for the tone under it, plus the one floating shadow (`--overlay-shadow`, `is-floating` in
  "Glass, on the floating tier only"), full radius (`--radius-full`), 48 px high with a 4 px inner padding. It is
  never a full-width bar, and it draws no hairline band of its own.
- **MUST** Order, in reading direction: the product switcher (the slanted mark, the product name, a chevron) first, a
  1 px separator, the section links, a separator, then Help with the new-tab mark. In Arabic the order mirrors by
  logical properties only: the switcher stays at the start (the right), the new-tab arrow mirrors, the chevron does not.
- **MUST** The current section is a filled chip: `--default` fill, `--foreground` text at weight 600, a 4 × 10 px
  slanted `--mark` bar at its start and `aria-current="location"`. Never lime text on grey, never a lime fill (the one
  lime action stays "Book a demo"), never colour alone. Hover is the row tint (`--surface-row-hover`); focus is the
  shared ring.
- **MUST** The pill hugs its content up to the page column (1200 px). Links that do not fit go into a More item before
  Help; the pill never wraps to two lines and never scrolls on desktop.
- **MUST** It stays in view on scroll. When the header slides away (the controller of "The landing's top stack"), the
  pill slides up by the same distance and curve and rests `--ld-pill-gap` under the top edge; transforms only. Anchor
  targets get `scroll-margin-top: calc(var(--ld-stack-h) + var(--ld-pill-h) + 2 * var(--ld-pill-gap))`, so the pill
  never covers a section title.
- **MUST** Phones (768 px and narrower): the pill becomes a full-width chip row of the page column (the screen less the
  gutters), the same glass and radius. The switcher chip is pinned at the start and never scrolls; the section chips
  scroll sideways under a fade at the end edge, 36 px high with 44 px targets; the current chip is filled as above. The
  switcher opens the sibling pages as a bottom sheet.
- **MUST** Text on the pill holds 4.5:1 over the darkest and lightest content that can pass under it (white, black,
  Ink, Volt) in both modes; the glass tokens of "Glass, on the floating tier only" do this. Fallbacks as the header:
  no `backdrop-filter` or reduced transparency → the tone's ground, opaque; more contrast → opaque plus a `--border`
  edge.
- **MUST** Keyboard and focus order stay banner, header, pill, page. The switcher is a menu button; the links are a
  `nav` landmark named after the product.

**Fallback (only if the owner picks it at the board).** Header and sub-nav are one glass block: one surface, one
hairline at the block's foot, no line or gap between the two rows. The sub-nav row (48 px) sits inside the block on the
page column, with the same order and the same filled chip. On phones the row is the same pinned-switcher chip row inside
the block.

#### Mega-menu tiles (landing, both themes)

Owner, 30 Nov 2026 ("color issues on dark", ACA-2939): in dark the olive `--accent-soft` tile reads khaki, twenty
tinted tiles compete with the one lime action, hover and current had two looks each, and tiles of two sizes made
ragged columns.

- **MUST** Every item's pictogram sits on a neutral tile: `--surface-tertiary` with a 1 px `--border` hairline inside
  it, the pictogram in `--mark` (lime in dark, `--volt-700` in light). Never `--accent-soft` in a mega menu.
- **MUST** Only the current page is lime: its tile is `--accent` with the pictogram in `--accent-foreground` (Ink; Volt
  is a fill with Ink on it), its title at weight 600 and `aria-current="page"`. The row itself has no fill.
- **MUST** One hover look and one current look. Hover and focus give the row the row tint (`--surface-row-hover`;
  focus adds the shared ring); current is the lime tile above. Hover on the current row shows both.
- **MUST** One tile size per column: 40 px tiles with a 20 px pictogram in every column of the panel. A named product
  (Pay, Sites, Shop, Studio) keeps its own glyph, not a bigger tile.
- **MUST** No black band in dark: the strip above an open menu is the header's glass, and a band inside the panel (the
  Oversight band) is the lifted `--surface-tertiary` with a hairline, never Night on the panel.
- **MUST** The panel fits the page column at 1280 and 1440 px with no horizontal scroll: four item columns on the page
  grid, no title wrapping (board `LandMegaTiles`).
- **MUST** The featured card shows only when every title fits on one line at 1280; otherwise it drops and its product
  keeps a normal tile. Today the Product panel drops it: Studio keeps its normal tile in "Coaching and the app" (CTO, 1 Dec
  2026, ACA-2939).

#### About fact cards (landing, ACA-2945)

About's "Where Academorix stands today" (boards `LandAboutTodayDark`, `LandAboutTodayLight`, `LandAboutTodayPhone`;
`companyFacts` layout `grid`).

- **MUST** Each fact is a data container (the surface, one fine edge, no shadow) with a thumbnail of the brand
  illustration set (`BrandIllustration` `thumb`: the panel behind the drawing, cropped to the object), decorative;
  the title says the fact. No lime action in the section.
- **MUST** From 1,200 px six in one row, each card a subgrid of four rows (picture, title, text, link) so they line
  up across the row; three from 900, two from 640; below, one a row with the thumbnail at the start.
- **MUST** Right to left mirrors the row, the text and the drawings, except a drawing whose object is a symbol: the
  shield's tick never mirrors (`upright`). A Latin name after an Arabic "و" is its own isolated run
  (`<bdi lang="en">`, a hair of space on its right), so the "و" stays an Arabic letter.
- **MUST** The registered company name is one isolated Latin run (`bdi`) in every language and never breaks inside
  its legal form (`LEGAL_FORM`).
- **SHOULD** Once, when the row first comes into view, the cards rise 12 px and fade in, 60 ms apart in reading
  order, and a number in a title rolls into place; nothing loops; at rest with reduced motion.
#### Contact "Where we are": the night-flight map (landing, ACA-2941)

Owner, 1 Dec 2026 (board ContactMap B "Night flight": LandContactMapBDark, BLight, BPhone, BStill on
academorix-site-canvas; CTO go). The Contact page's "Where we are" is a seat-back moving map from the visitor's time
zone to our office in Dubai (`companyFacts` layout `flight`, `components/land/sections/company/flight*.tsx`).

- **MUST** Places are facts only: the map marks our office (Dubai) and where academy data is stored (Doha), each with
  its words beside the mark; no country is drawn as where academies are, and no street address. The UAE and Saudi
  Arabia appear only as the local-options line under "Where we work".
- **MUST** The route starts from the device's time zone (`Intl`, a zone → place table), read in the browser and never
  sent; the line under the screen says so. A Gulf zone or one the table does not know: no route, the plane rests at
  Dubai and the map frames the Gulf (the server render).
- **MUST** The screen stays Night in both page themes (a `.dark` stage); the mark is lime, the route ahead a dotted
  chalk line, city lights decorative and hidden from readers. The map is the Trust kit's dotted land; geography never
  mirrors in Arabic.
- **MUST** The map box is `role="img"` with the route in words, and every instrument is a term and a value (a
  description list: destination, time in Dubai, your time, the difference, the distance, our reply), so the meaning
  never rests on the picture. The working-day status is an icon and words, never colour alone.
- **MUST** Motion runs once, on first view: the route draws (900 ms), then the plane flies to 62 % of the way (1.6 s,
  `--ease-burst`) and stops. Nothing loops. Scrolled away or hidden mid-flight, it shows the resting state on return,
  never a replay. Reduced motion: the resting state from the first frame. The clock changes once a minute while the
  screen is in view and the tab visible, minutes only, never a live region.
- **MUST** No lime button in the section: the form above keeps the page's one lime action; "Write to us" here is a
  ghost button.

### The record timeline

Every record page, in the console and in Ops, has the same timeline
(`ActivityTimeline`): a comment box for staff at the top with the line "Only staff can see comments", then
events by day, newest first. Each event says who, what and when, and offers a way to open the thing. System
events are quiet. Comments carry the avatar. The special-category rules of the PII table still decide what an
event may say.

### The Assistant's fixed places

One place per page type, and nowhere else.

| Page type | Place |
| --- | --- |
| Record | a brief card at the top of the overview: two or three lines and up to three suggested actions |
| List | "Ask about these N" in the bulk bar |
| Widget | "Explain this number" in the widget's menu |
| Message box | "Draft" beside the box |
| Any page | the docked panel, opened from the top bar or Search, with a "Looking at" chip naming the page |

Always the Academorix AI mark (the lime ball with three speed bars), never a sparkle and never purple.
Anything it would send or change is a draft the person confirms. The docked panel shares one slot with
Activity and Help, so one is open at a time. The first time a person opens it, they choose what it may do.
On desktop the slot opens 460 px wide at the inline end and pushes the page, never covering it; the person
resizes it by its inner edge (a separator with its value: drag, the arrow keys, Home for the default, End for
the widest, double-click to reset) between 360 and 720 px, never leaving the page under 600 px, and the width
is remembered per person on the device (ACA-2434). On a phone it is a sheet.

- **The opener (`AssistantPill`, ACA-906).** The top bar's Assistant control, and the only one: there is no
  floating pill, bar or button over the page (the board's floating "Ask about …" bar is not built). It is an
  `AiAction` (one mark, one edge, no glow, no fill, no looping motion): from 1024 px it says "Ask about
  <page>" with the page's name from the nav; below, the mark alone inside its edge, with the words in its
  accessible name and tooltip, at least 44 px on a phone. `aria-pressed` while the panel is open, ⌘J /
  Ctrl+J (`aria-keyshortcuts`). On a page the context sanitizer closes (medical, safeguarding, incidents,
  the access log) it never names the page and says "Ask the Assistant". Search opens the same panel ("Ask
  the assistant: …" in the command center).
- **"Looking at".** The chip names the record the page registered ("Athlete · Omar"); on a page without one
  it names the page ("Athletes", the screen icon); on a closed page it names nothing. Removing it sends the
  next question with no page at all.

### The shared Assistant widget (ACA-2942)

Owner, 30 Nov 2026: Academorix AI is one widget on the landing, every app and the academy sites, answering by the
person's role and permissions. One widget replaces the separate builds (console panel, phone sheet, landing help
chat, Ops screen, Oversight panel): one launcher, one panel, one way to show the page, sources, consent and
approvals. A web build (React, HeroUI and HeroUI Pro) and a native build (HeroUI Native and Native Pro); the
package names and the page-context contract are in ADR 0083. Boards: `apps/academorix/docs/src/internal/product/design/ai-widget` (landing,
the Help Centre signed in, console, Ops, the phone app and the landing at 390 px; Paper and Night; English and
Arabic; and the states matrices in all four of those combinations).
Until a host moves onto the widget, its rules above stay as they are.

- **MUST** One launcher per host, in the host's fixed place, never a second one on the same page:

  | Host | Launcher | Panel |
  | --- | --- | --- |
  | Landing (`apps/web`) and academy sites | floating at the bottom end corner (bottom right; bottom left in Arabic), 24 px from the edges (16 px below 768 px); from 1024 px the mark and "Ask Academorix AI" inside the AI edge on the surface with one soft shadow; below, the mark alone in a 48 px square with the 6 px panel corner, the words in its name and tooltip | floating over the page's end corner above the launcher, 400 px wide and up to 700 px high, no scrim (the page stays usable); below 768 px a full-height sheet that dims the page and makes it inert |
  | Console, Ops (`apps/console`, `apps/operator`) | `AssistantPill` in the top bar ("The Assistant's fixed places"); never floating | the docked slot, 460 px, pushing the page |
  | Phone app (`apps/mobile`) | the header's AI button on the tab screens (the mark in its edge, 44 px) | a native `formSheet`, detents 60 % and 92 %, the page dimmed by the system |

- **MUST** One panel anatomy everywhere, top to bottom: the header (the mark at 20 px and "Academorix AI";
  "Conversations" only when signed in; Close), the "Looking at" chip row, the conversation log, the composer (field,
  Send that becomes Stop while a turn runs) and, when signed out, the privacy line under the composer. Answers draw
  only the block catalogue ("Assistant answers") and cite their sources ("Sources in AI answers").
- **MUST** Send is the default button, never lime: the page keeps its one lime action. Stop takes its place while a turn
  runs.
- **MUST** Seven states, each drawn on every host, light and dark, English and Arabic:

  | State | What the person sees |
  | --- | --- |
  | Closed | the launcher at rest; the edge sweeps once when it first appears, then is still |
  | Open | the panel with the `ai-sidekick` illustration (120 px), one line saying what it answers from, and up to three suggestions from the host as chips; focus in the composer |
  | Page context | the "Looking at" chip: the record or page the host registered, with its icon and Remove ("Remove page from question"); a closed page (medical, safeguarding, incidents, the access log) names nothing and the chip is absent |
  | Streaming | the mark streaks, the words say what it does in a polite live region ("Reading attendance…"), the text arrives under "Academorix AI" with a caret; Stop replaces Send; nothing else in the panel moves |
  | Approve in the app | a change proposed on a signed-in host that does not make it (an academy site or the Help Centre, signed in on the academy host; never the public landing): the server-built title, lines and amount, `AiStatus` "Needs your approval", the expiry, and one action, "Approve in the console" (web, opens the approval in the console in a new tab with the new-tab mark) or "Open the app to approve" (phone); never an Approve button there. On the console and the phone app the in-panel `ApprovalCard` stays |
  | Error | the stopped answer keeps its text with the danger `Notice` ("The answer stopped.", the reason, Try again); with no text yet, the `error` illustration (120 px), the reason and Try again; over the limit and switched off keep their own fixed lines and Contact us |
  | Offline | a warning `Notice` above the composer ("You're offline", "Your question stays here. Send it when you're back online."); the typed words stay, Send is disabled with the reason as its description; earlier answers stay readable; nothing is queued or sent later on its own |

- **MUST** Signed out (landing, academy sites; `ai.publicHelp` on) it answers from public pages only: no
  "Conversations", attachments, web search or approvals; the privacy line "Answers come from our public pages only.
  Don't share personal details. For anything about a child, contact the academy." is always under the composer.
  Above the composer, from the first view, the notice line (ACA-3153, owner decision 2 Dec 2026: lawful basis
  legitimate interest): "Please don't share personal details. Answered by Academorix AI, processed in the US or EU,
  not used to train models." It is the small-print style with the info icon, the panel's and the field's
  description (a screen reader says it on opening), always the repository's words, and the approved English in a
  language with no native review recorded (a hosting claim). The Help Centre Assistant shows the same line under its
  heading on the prompt and the answer view, and inside the "Ask the Assistant" row.
  Before the first answer a bot check runs (Turnstile); it stays invisible unless it needs the visitor, and then
  shows inside the panel above the composer. Off, there is no launcher at all.
- **MUST** The public landing (`apps/web`) is never signed in (CTO, 1 Dec 2026): its header stays public (language,
  Sign in, Book a demo; never "Open the console", an academy's name or a card on file) and it carries only the public
  widget (the bot check and public answers). When a question needs the person's academy, the furthest the widget goes
  is a fixed line and a plain "Sign in to continue" link to the sign-in host; it never prepares a purchase, a change
  or an approval there.
- **MUST** The Help Centre has both (CTO ruling, 1 Dec 2026; ADR 0083): help.academorix.com shows the public widget
  (signed out, the bot check, public answers), and the signed-in assistant lives in the Help Centre on the academy
  host (`<slug>.academorix.com`) and in the console.
- **MUST** The page context is the host's registration, never the URL or the screen read by the widget: a route id
  and public ids only, never a name, contact detail, medical or safeguarding fact. The server re-checks scope before
  any tool reads (ADR 0083).
- **MUST** AI look: one mark and one edge in brand lime (`--ai-*`), the mark mirrored right to left; never a sparkle,
  purple or a pulse. The landing's floating launcher may carry the soft lime glow (Academorix's own marketing pages
  only, 5f); academy sites, the console, Ops and the phone never glow.
- **MUST** Keyboard and screen readers: the launcher is a button named "Ask Academorix AI" with `aria-expanded`
  (floating) or `aria-pressed` (top bar), ⌘J / Ctrl+J in the console and Ops; the panel is a labelled region beside
  the page (`role="complementary"`) and a modal dialog only as a sheet below 768 px; Escape closes and focus returns
  to the launcher; the log is a polite live region.
- **MUST** Motion: the panel slides 12 px from the end edge with a fade (200 ms, `--ease-enter`); the sheet uses the
  platform's own motion; under reduced motion the panel appears in place and the mark is still.
- **MUST** Words: "Academorix" stays in Latin script in every language; Arabic follows the glossary; the launcher,
  states and lines come from the shared catalogue (`ai.widget.*`), never a host's own copy.

### Sign-in by realm (ADR 0056, 27 Nov 2026)

The sign-in host (`auth.<apex>`) draws one page per realm; the HOST decides which, never what the person types
(`apps/academorix/console/src/functions/sign-in-realm.ts`, boards `AuthRealmSignIn`, `AuthRealmStates`, `AuthRecovery`).

- **Which realm.** The page's own `<slug>.<apex>` or custom domain; on the sign-in host, the `return` host of a realm
  host's hand-off (`/custom-host?…`, also inside `next`), else `?workspace=`. The public sign-in context of that host
  draws the page; the academy's bootstrap branding fills a logo or colour the context leaves empty, and stands in
  while the context loads only on that academy's own `<slug>.<apex>`. While the realm is still unknown no way in is
  drawn (a spinner line, "Sign in" with no kind, a quiet art panel), so an official never sees a password field first.
  **MUST** A context that could not be read (offline, rate-limited, a server error, after two retries) is "We couldn't
  open this sign-in page" with "Try again" (busy while it asks again) and no way in: never the platform's sign-in with
  every way.
- **The art panel.** **MUST** The realm's lock-up (logo, name, and "Organization" under it; an authority's short name
  over its full name, else its name over "Officials"), its own heading and welcome line (else ours for its kind), and
  "Powered by Academorix" at the foot ("Powered by Academorix Oversight" for an authority, its host beside it). An
  organization's and an authority's panel is a band of its colour mixed into Night. **MUST** The share is at most 36 %
  (organization) and 45 % (authority), reduced one point at a time to the largest that keeps the foreground and muted
  text at 4.5:1 on the band (`realmBandMix` / `realmBandColour` in `@academorix/theming`, gated for light and dark
  realm colours in both modes); the screen only writes the computed colour inline, and a colour that allows no share
  keeps the Night stage. A light colour (lime, yellow, white) gets about 28 to 33 %. An academy keeps the Night stage
  with its colour as the accent bar. An authority's heading is in the endorse face, upright. The form column's top bar
  shows an academy's logo and name, an organization's "<name> members" and an authority's host, each after a lock
  (below 1024 px, with no panel, an organization and an authority keep their logo and name there), and "Powered by"
  stays under the form. Logos are https only; a colour is `#rrggbb` or nothing.
- **Ways in per realm.** An academy keeps every way. An organization offers what its policy allows and, after the
  email, its single sign-on when the address's domain has one ("We found your company", the address read-only with
  "Change", one accent button, then "Can't sign in?", "Use a different email" and "Use another way" only when it is
  not required; "Change" is named "Change email" for a screen reader). Its email step says "If your company uses single
  sign-on, we take you to it next." under Continue and whom the passkey is for directly under the passkey button,
  wherever that button sits. "Get the desktop app" sits beside "Can't sign in?" on the email step. **MUST** An authority's officials get its single sign-on (required when
  connected) or, for invited reviewers, the invitation's email and a passkey: never a password, a social sign-in or
  an email link, whatever a context says. "For authorised users only. Every sign-in is recorded." closes the card.
- **An unknown host.** One plain page, the same for a host that never existed, a paused academy and a removed one:
  "This address isn't set up", a way to Academorix's own sign-in, and help. Nothing about what exists.
- **The way back.** A finished sign-in returns to the person's own address only: this console, a `<slug>.<apex>`, or
  a host the server answered `found` for (a custom domain or realm host goes through its hand-off). Never a host the
  page did not verify. The emailed link and the providers keep `?workspace=` so the return still knows the realm.
- **Single sign-on failed.** What went wrong in one sentence, "What to do" in numbered steps (ask the IT
  administrator; give the reference, which holds the time and the kind of error and no personal details), then
  "Try again" and "Back to sign-in". A cancelled passkey on any realm page follows 5g.8 (one neutral line).
- **The hand-off.** On the sign-in host for a custom domain or realm host: "Signing you in through Academorix", where
  the person returns, the checks (where the sign-in was opened from; that Academorix knows the address, only when the
  server answered for it; who is being signed in, when known), that nothing is asked here, and "Cancel and go back",
  which leads only to a host `safeReturnOrigin` accepts.
- **The return** (board `AuthRealmStates` C). Back on a custom domain after the hand-off (`/auth/return`): a "Signed
  in" chip (icon and word), "Welcome back, <first name>", "Opening <academy>." with an indeterminate bar, then the
  address, how the person signed in and when, and "Your session lives on this address only. It does not carry over to
  <slug>.<apex>." "Not you? Sign out" ends this host's session before anything opens; otherwise the academy opens
  after a short hold. **MUST** No place or IP is shown or stored: the time stands where the board draws a city.
- **An organization's academies** (board `AuthRealmSignIn` B). The panel lists the organization's live academies
  (at most 12: crest or initial, name, the country's flag beside its name in the reader's language, never a flag
  alone) and its lock-up says "Organization · 3 academies". Academies in set-up, sandboxes and closing ones are never
  named. Presentation only: signing in still checks every membership.
- **Single sign-on only** (CTO ruling, 28 Nov, board D). **MUST** When an organization requires its single sign-on the
  server refuses every other way in for its members (`ORGANIZATION_SSO_REQUIRED`, identity `org-sso-sign-in.ts`); the
  page says, in the person's language, "<organization> signs in with <label> only. Continue with its single sign-on
  instead." Its page still offers a passkey, with "Owners keep a passkey for when single sign-on is down." under it:
  the owners' one break-glass way in, audited and alerted to the organization's admins. Hiding a way in is never the
  enforcement.
- **Guests** (owner decision, option A, FIG-88). In an organization that requires single sign-on the rule binds the
  addresses on its verified domains; anyone else it added is a guest, who signs in with a passkey or an email code and
  is a viewer only. A guest holding owner or admin is refused (`ORGANIZATION_GUEST_ROLE_REFUSED`): "<organization>
  doesn't let a guest hold an owner or admin role. Ask its owners to change your role."
- **Sign everyone out now** (CTO ruling b, 28 Nov 2026). Server-side only: no console button.
  `POST /organizations/:id/sessions/end` (owners and admins) ends the members' sessions of that organization's realms
  only (its host, its academies' hosts, platform sessions); an authority's session and another organization's or
  academy's host's session survive. Existing sessions otherwise end by policy B.
- **Owner lockout** (CTO ruling, 28 Nov 2026). Turning "single sign-on required" on, or verifying or removing a domain
  while it is on, is refused while any owner or admin would become a guest. The refusal names them (or counts them for
  a caller who can't see members) and says what to do; show the server's words as they come.
- **Password when single sign-on is required.** A member of such an organization can't set, change or reset a
  password: the page shows `auth.password.orgSso`, "Your organisation signs you in with SSO".
- **One account, several realms** (board `AuthRealmStates` E, `/realms`). After the platform's own sign-in, a person
  with places of more than one kind sees "Choose where to go": the signed-in address, one radio card per place
  (crest or initial, name, the role word in a soft chip, the host in mono), "Open this one first next time" (this
  device only) and one accent "Open <name>". Each place opens on its own address and is never mixed; a place with no
  address is shown disabled with "No address yet". One place, or academies only, go straight to the console. Only the
  server's places (`GET /me/realms`, the caller's own); an authority place shows its public facts and the role only.
- **A named record in the authority realm** (board `AuthRealmStates` F, Oversight). **MUST** A record that names a
  person opens only within the authority's confirmation window (`stepUp.minutes`: 5, 10 or 30; ten by default) of a
  confirmation through the authority's own single sign-on, where the provider signs the person in again (never a
  bounce on its live session); the server
  refuses it before (`sso_reauth_required`), so the record is never loaded behind the dialog. "Confirm it's you to
  open this record", "This record names a person", the authority's words and window, the last confirmation as an
  info notice, "Confirm with your <provider> account" with the new-tab mark (the provider opens in a new tab and
  comes back to `/sso-confirmed`, which tells the asking tab), and Cancel. An authenticator code is not enough.

### Connecting an outside app (OAuth consent, ACA-2714)

The consent screen of the OAuth authorization server on the sign-in host (`/oauth/authorize`,
`apps/academorix/console/src/routes/oauth-authorize.tsx`, board `AppConsent` on `console-direction`) is the connector grant
screen. An outside assistant (Claude, ChatGPT, Cursor, Codex) opens it; nothing is granted until the person presses
Allow.

- **MUST** Inside the auth frame, one card: the client's initial tile and "<client> wants to work for you", then the
  address it returns to (its proved host, `dir="ltr"` inside `bdi`) or "the app on this device"; a registered client the
  server can't vouch for carries the warning `Notice` "Not reviewed by Academorix".
- **MUST** "Where it will act": the academy from the session. With more than one academy it is the picker, which switches
  the session's academy (`useSwitchTenant`); never a request field.
- **MUST** "What it may do": each scope the server offered is a labelled `Switch`, all on; Allow is disabled when none is
  kept. Under them the info `Notice` with the shield: what it can never do (medical, safeguarding, messages, money, bank
  details, documents, permissions).
- **MUST** How long it lasts, "replaces" when a grant for this app and academy exists, the account, then Cancel
  (secondary) and Allow (primary, arrow mirrored in right-to-left), and "Use another account" (ghost).
- **MUST** A link the server refuses (an unknown app, a redirect it never registered) is the `StatePage` with the
  `error` drawing; an academy that has not switched outside assistants on is the `StatePage` with the `onboarding` drawing
  and Cancel only. Neither ever sends the browser back to the app on its own.
- The page sends the request's query string to the server as it came and follows only the redirect the server answers.
- **MUST** (ACA-2716) Each scope's label is the area scope's own message key (`auth.oauth.scope.<area>`: "See the
  schedule", "Mark attendance for your sessions, after you approve the marks" …), never the raw scope id; the list is exactly what
  the server offered for this person in this academy now (the four layers), never a list the page builds. Allow sends the
  academy id the screen showed; when the session's academy changed in another tab the server refuses
  (`identity_oauth_academy_changed`), the switches reset, the screen is read again and the danger line above the buttons
  (`role="alert"`) says the academy changed, so the person looks and presses Allow again.
- **MUST** (ACA-2715) When the academy, or its organization, signs its people in through its identity provider (or wants
  a newer sign-in, or another way), the server answers `sign_in` and the screen is the `StatePage` with the `onboarding`
  drawing: the client's title, one line naming the academy and the provider, then one primary button ("Continue with
  <provider>", which keeps the request in the tab's sign-in note and comes back to this page after `/sso/complete`; or
  "Sign in again", which signs out and returns here) and Cancel (secondary, "access denied" to the app). Never a form of
  the page's own: the provider and the way come from the server.
- **MUST** (ACA-2715) When the server says Allow needs a confirmation (`stepUp.needed`: `writes` while a scope that acts
  is kept, `always` where the academy requires a second factor), an info `Notice` with the shield-check icon above the
  buttons says so in words (and, when `strong`, that a code by email doesn't count). Allow then opens "Confirm it's you"
  (the website editor's dialog, 5e) and sends only after it confirms; a refusal `identity_oauth_step_up_required` opens it
  again. How long the grant lasts reads in hours below two days (`auth.oauth.howLongHours`), since the academy's session
  lifetime can cut it.

#### Outside assistants for staff (Sidekick settings → Academy, ACA-2716)

- **MUST** A bordered section (`rounded-surface border border-separator`, heading, one muted line) with one labelled
  `Switch` "Staff may connect outside assistants" and a status line under it saying on or off in words (colour is never
  the only signal). It shows only while the server answers the switch (`ai.connectors.staff` on, and the caller manages
  the academy's AI); not_found or a refusal hides it.
- **MUST** Only the academy's owner changes it (`canChange`, the server's answer): for everyone else the switch is
  disabled and a muted line says only the owner can change it. A save confirms with a success toast; an error is the
  `ApiError` sentence in a danger toast. Turning it off stops every staff grant at once, so no confirm dialog is added
  on top.

#### Approving an outside assistant's change (ACA-2723)

The console's `/ai/approvals` (`components/dashboard/assistant/outside-approvals.tsx`) and the app's Approvals sheet
(`app/ai/approvals.tsx`, a `formSheet`), behind `ai.approvals.outside`. The "waiting for your approval" push and inbox
item open it with `?id=`: that card comes first, in any state, and its press is sent as `push`.

- **MUST** Each waiting card is a bordered surface (`rounded-surface border border-separator bg-surface`; the app's
  `rounded-2xl bg-surface`) with the shield-check mark, a label line "<client> asks to make this change · <the write in
  the present tense>", then the server's title, lines and amount (the money formatter, integer minor units), "Nothing
  changes until you approve. Open until <time>." Nothing on it is the model's.
- **MUST** Approve (primary) then Decline (secondary), each named with the card's title for assistive tech, at least
  44 px tall on touch. Approve sends the hash of the card shown; the app adds a success haptic on an approval.
- **MUST** Every refusal is the server's own fixed sentence, as a danger toast and under the card (`role="alert"`), and
  the list is read again; no retry button. A `step_up_required` answer opens "Confirm it's you" (console: the website
  editor's dialog, 5e; app: a sheet with the authenticator code field) and the press is sent once more after it confirms.
  `needsStepUp` is only a muted line with the shield icon ("may ask you to confirm it's you first").
- **MUST** A decided or expired card says its outcome in words with an icon (approved, declined, no longer open) and has
  no buttons. No card waiting: the empty state with its drawing. Off: the unavailable line. A card that is not the
  person's: a danger line above the list. Not the person's own session (`permission_denied`): the `StatePage` with the
  `error` drawing saying to open Academorix themselves.

**On the phone (ACA-2726).** The app's "Connect an outside assistant" form sheet (`apps/academorix/mobile/src/app/ai/connect.tsx`)
is the same consent screen. The sign-in host's `/oauth/authorize` link opens it (associated domains and verified app
links; `src/functions/oauth-connect.function.ts`); without the app the web page above shows. The pasted connector code is retired.

- **MUST** The same content in the same order as the web card, in the sheet's own patterns: the `AiPoster` with
  "<client> wants to work for you" and the address it returns to (isolated) or "the app on this device"; the warning
  `Notice` for a client Academorix can't vouch for; "Where it will act" on a `surface` card (with more than one
  academy a "Switch academy" button that opens the app's academy switcher, never a field); "What it may do" as
  `SwitchRow`s, all on, Allow disabled when none is kept, then the info `Notice` with the shield; how long, "replaces",
  the account; then Allow (primary, arrow mirrored in right-to-left) and Cancel (secondary), each 44 pt, with
  `NeedsConnection` when offline. No "Use another account": the app signs out in its own settings.
- **MUST** A link the server refuses (not valid, region) is the `Empty` with a way back and never sends the person to
  the app on its own; an academy that has not switched outside assistants on is one line and Cancel; loading, offline
  and failed reads are `QueryPending`. The sheet opens only the redirect the server answers (https, a loopback http or
  an app's own scheme), shows "Going back to <client>", then closes.
- **MUST** Connected apps (`apps/academorix/mobile/src/app/ai/connected-apps.tsx`): one list, newest first, of the apps connected with
  OAuth (the app, its address, the academy it acts in) and the ones still connected with a pasted code ("Connected
  with a code"), each a `surface` card with what it may do, when access ends, when it was last used and Revoke
  (`danger-soft`, 44 pt, behind the native destructive confirm). Nothing connected is the `Empty` with a description.
- **MUST** The same list also shows the chat channels the Assistant answers the person on in this academy (ACA-2755
  links: WhatsApp, Telegram, email, Apple Messages), after the apps under their own `Eyebrow` ("Chat channels"), each a
  `surface` card with the channel's name and a neutral icon (a mail glyph for email, a chat bubble otherwise), the
  link's hint exactly as the server sends it (•••4567, isolated, never a full number or address), the person's
  switch in words ("The Assistant answers you here" / "Switched off"; never colour alone), and Unlink (`danger-soft`,
  44 pt, behind the native destructive confirm, then a success toast with haptics). Unlink is never disabled by a
  flag, a role or a closed academy, only while offline (`NeedsConnection`). The morning brief is not a link and is
  not listed. A channel read that fails is `QueryPending`; one that answers not found lists none.

### Cards inside outside assistants (MCP Apps, ACA-2727)

An outside assistant (Claude, ChatGPT and other MCP Apps hosts) connected with OAuth can draw some tool answers as a
card in a sandboxed frame inside its own chat. The cards are ours, but the frame and the chat around them are the
host's; they follow this file inside the frame. No board: each card is a composition of existing parts only.

- **MUST** Four cards, one single-file bundle each, built by the console from HeroUI v3 and its own card parts
  (`apps/academorix/console/src/styles/mcp-apps`, `card-parts.tsx`, `card-bar-chart.tsx`, `card-data-table.tsx`, copied from
  Stackra under ADR 0052 with a `NOTICE`; `pnpm --filter @academorix/console mcp-apps:gen`): **KPIs** (`FigureBand` + `Figure`),
  **table** (`DataTable`, with the summary as a `FigureBand` above it), **chart** (`BarChart`, the summary above it) and the
  **approval preview** (`Surface` + `Text` lines + a warning `Chip` + the info `Notice`). The look is the console's: brand
  `tokens.css`, theming `theme.css` / `roles.css` / `surfaces.css`; never Stackra's own theme, never the host's colours.
- **MUST** The card draws only the card model the server attached to that one tool result, which is a projection of
  what the tool returned (`@academorix/domain` `mcpCardFor`). It never fetches, never links out, never names a record
  id and never shows a handle. Figures, money and dates come preformatted from the tool or are formatted with
  `@academorix/i18n` formatters in the host's locale; words are `ai.mcpCard.*` catalogue keys.
- **MUST** The approval preview has no Approve, Deny or any other control. It shows the server-built preview, the
  "Waiting for approval" chip and the notice "Approve or decline it in Academorix. A yes typed in this chat approves
  nothing."; once the write ran, one success line. The person approves only in Academorix (ACA-2723).
- **MUST** Light and dark from the host's theme (else the system's), right-to-left from the host's locale (`dir` on the
  document), the card's name is the region's accessible name, a table and a chart carry their label, the chart its
  data table, a held-back record ("about a child without AI consent") is a muted count line, never a name.
- **MUST** One surface (the frame's own edge is the host's), the console's spacing scale, no shadow, no illustration,
  no AI mark, no glass; the caption "From Academorix" in muted small text under the title.
- **MUST** The bundle's own content-security policy: `default-src 'none'`, its one script and one style by hash,
  images and fonts from `data:` only, `connect-src 'none'`, `form-action 'none'`, `base-uri 'none'`; the resource's
  `_meta.ui.csp` declares no outside domain.
- States: before the result arrives, a muted "Waiting for the answer…" line; a result with no card model (an error, a
  tool without a card), the muted "This answer has no card. The assistant shows it as text."; an empty list, the
  table's own empty state "Nothing to show.".

### The morning brief: settings and the opt-out page (ACA-2736)

The brief is an Academorix AI text the person asked for, at a time they chose. No board of its own: the settings card is
the Sidekick settings' existing row pattern (switch, picker, checkbox group), and the opt-out page is the auth frame card
of the email approval page below, with one button.

- **MUST** Settings (`apps/academorix/console/src/components/dashboard/assistant/settings/morning-brief-card.tsx`): one bordered card
  in the Me tab, shown only while the server says the brief is available (or the person still has one): the title, one
  line saying it carries counts and first names only, the switch, then the time (`SelectField`, quarter hours, the time
  zone as its help line) and "Where it goes" (in the app, always and disabled; email, WhatsApp, Telegram). A channel the
  server doesn't offer is shown disabled with its reason as the description ("Your academy hasn't turned this on", "Link
  it to Academorix AI first"), never hidden and never colour alone. Every change saves at once with the usual toast.
- **MUST** The opt-out page (`/ai/brief/stop`, `apps/academorix/console/src/routes/ai-brief-stop.tsx`) is one card in the auth frame:
  the bell-off mark, "Morning brief", "Stop your morning brief?", one line on what it is and where to switch it back on,
  the signed-in account, the primary "Stop my morning brief" and "Use another account" (ghost). Opening the link changes
  nothing; only the press does.
- **MUST** After the press the `StatePage` with the `security` drawing says "Your morning brief is off" (or "was already
  off") with the server's words and "You can close this page"; a link that isn't this person's in this academy is the
  `StatePage` with the `error` drawing and the server's fixed words. The page never names the brief's contents.
- The push for a brief only says it is ready; the email's subject carries no name or number; every brief ends with its own
  opt-out link.

### Approval controls in chat apps and the email approval page (ACA-2724)

Every write the assistant proposes in a chat app ends with three controls, Approve, Change and Cancel, under the
server-built preview (the `ApprovalCard`'s title, lines and amount; never the model's words). The forms come from one
place (`services/academorix/assistant/src/modules/ai_consent/functions/approvals/render.ts`) inside the channel kit's limits, so the preview is what goes out.
No board of its own: the chat forms are the channel previews' forms (below), and the email page is the `ApprovalCard`
inside the auth frame, as the OAuth consent screen above.

- **MUST** WhatsApp: the preview as the body of one interactive message with three reply buttons; Telegram: the preview
  with an inline keyboard, Approve alone on the first row, Change and Cancel under it; Apple Messages: the preview as text,
  then a list picker of the three; email: the preview and three links, one per control. Labels are the fifteen-language
  words of `approvals/words.ts`, never longer than a WhatsApp button (20 characters).
- **MUST** Typed text never approves. A typed "yes" while a preview waits gets the fixed line "Typing doesn't approve
  anything…"; an expired, used or someone else's button gets the one fixed line "This button has expired or was already
  used…", whatever the reason. Neither carries anything from the preview.
- **MUST** A preview whose words carry a contact detail or a special-category term never goes to a chat app: the person
  gets "Approve this change in the Academorix app" instead.
- **MUST** The email page (`/ai/approve`, `apps/academorix/console/src/routes/ai-approve.tsx`) is one card in the auth frame: the
  shield, "Approval needed", the preview's title as the heading (`dir="auto"`), the line "Academorix AI prepared this change
  from your request", the lines, the amount (money formatter), "Nothing happens until you approve" with the expiry, the
  signed-in account, then the link's one button (Approve primary; "Change it" or "Cancel the request" secondary) and "Use
  another account" (ghost). Opening the link changes nothing; only the press does.
- **MUST** A link that can't be used (expired, used, edited, another member's, or switched off) is the `StatePage` with the
  `error` drawing and the server's fixed words; after the press, the `StatePage` with the `security` drawing says what
  happened in the server's words and "You can close this page". The page never offers a second press.
- A family member signs in the normal way and keeps their session for this page (no console role needed); the server
  decides whose link it is.

### Channel previews (ACA-2731)

How an Assistant answer reads in a chat app that can't draw the panel's blocks. One kit makes every channel form
(`@academorix/domain` `ai-channel-forms.ts`): the server sends with it (`services/academorix/assistant/src/modules/ai_consent/functions/channels/fallback.ts`)
and the console previews with it, so the preview is exactly what goes out. No board of its own: it is drawn on the
stage and the email frame (5e "Frames").

- **MUST** Each part of an answer has a plain channel form. WhatsApp: text, up to 3 reply buttons, or a list message
  (at most 10 rows); Telegram: text with an inline keyboard; Apple Messages: text and a list picker; email: the
  `assistant-answer` template of the brand email kit. The provider limits are the kit's (`WHATSAPP_LIMITS`,
  `TELEGRAM_LIMITS`, `APPLE_LIMITS`, `EMAIL_LIMITS`); a longer text is cut on a whole character with "…" or split into
  more messages, never sent over the limit.
- **MUST** A child is named by first name only in every channel form: a record of a person kind keeps its first name
  and loses its detail line. Guides, message drafts and anything the kit doesn't know stay in the app; the form then
  says "Open Academorix to see the rest of this answer". Numbers are the blocks' own (money through `formatMoney`,
  Latin digits in every language).
- **MUST** Settings > AI shows the preview to owners and admins while at least one `ai.channels.*` flag is on: one
  section with the AI mark, the heading "How answers look in chat apps", a `SegmentedControl` (5g.17) with one option per channel
  that is on (WhatsApp, Telegram, Apple Messages, Email, in that order) and the form on the stage (a `surface` panel,
  6 px corner, 16 px padding, the page's own theme).
- **MUST** The preview answer is a fixed sample with the fictional cast, in the console's language; never a real
  person's answer.
- **MUST** The preview has no controls (5e "Frames": a picture that cannot answer is drawn without controls): message
  bubbles are `surface-secondary` cards with the text as it is sent (`dir="auto"`, line breaks kept); reply buttons,
  keyboard keys, list rows and list-picker items are drawn as outlined items in a list, never as buttons. The email
  tab is the email frame: sender, subject and preheader above the message.
- **MUST** Under the form, one muted line says what the channel allows ("Up to 3 buttons or a list of up to 10 rows")
  and, when parts stayed in the app, how many ("1 part opens in Academorix").
- Right to left: the stage, bubbles and rows mirror with the page; each sent text keeps its own direction.

### Linking a chat to the Assistant (ACA-2718)

The Assistant answers an unknown sender on WhatsApp, Telegram, email or Apple Messages with one sign-in link
(`/link/chat#r=<token>` on the sign-in host, `apps/academorix/console/src/routes/link-chat.tsx`) and a linked chat that was idle
for 12 hours, or wants to make a change, with a step-up link (`#s=<token>`). The page is the `AppConsent` card of
"Connecting an outside app" with the chat in place of the client; no new pattern.

- **MUST** Inside the auth frame, one card: "Link <channel> to the Academorix Assistant", then "The chat ending" and the
  chat's last four characters (`dir="ltr"` inside `bdi`). Never the full number or address.
- **MUST** "Where it will act": the academy from the session; with more than one academy, the picker that switches the
  session's academy (`useSwitchTenant`), never a request field. The academy's name comes from the person's memberships.
- **MUST** On WhatsApp the phone check is a `Notice`: success "This chat's number is the verified phone on your
  account", or warning for an unverified phone or a different number (and "Show my code" disabled). A closed academy,
  channel or person is the warning `Notice` "Not available here" with the server's reason.
- **MUST** "What it can do" (answers, prepares changes that wait for Approve in the chat and a confirm, asks again after
  12 idle hours), the info `Notice` with the shield for what it never does, how long (90 days, removable in Connected
  apps), "replaces" when the server says so, the account, then Cancel (secondary) and "Show my code" (primary, arrow
  mirrored in right-to-left), and "Use another account" (ghost).
- **MUST** The code view: the six digits in two groups of three, mono, left to right, read digit by digit to a screen
  reader; "It works for 10 minutes, once"; Copy code (secondary). The page forgets its token once the code is shown.
- **MUST** The step-up view: "Confirm it's you to keep using <channel>" and one primary that runs the shared Confirm it's
  you dialog (`useConfirmThenRetry`); a session in another academy first gets the warning `Notice` and a switch button.
- **MUST** A link that is unknown, used or expired, or opened inside an Impersonation Session, is the `StatePage` with the
  `error` drawing; a cancelled link the `onboarding` drawing; a finished step-up the `security` drawing.
- **MUST** The token is read from the fragment once, dropped from the address bar and kept for this tab only, so a
  sign-in in between comes back to it; a family member keeps their session on this page (no console role needed).
- **MUST** Connected apps lists the person's linked chats in this academy: console "Your settings" → Apps
  (`components/dashboard/apps/connected-chats.tsx`) and mobile Connected apps. Each row: the channel and the last four
  characters, linked and end dates, last used, and Remove (console `ConfirmDialog`, danger; mobile the native
  destructive confirm). A person in more than one academy may move a chat's link here; it keeps its end date.

### Settings, split in two

"Your settings" is for everyone: profile, sign-in and security, appearance,
notifications, apps, privacy. Every console member (a coach too) opens them; the route gate never refuses
`/settings` or `/settings/you/…`. "Academy settings" appears only for owners and admins, and the server decides
(the `tenant-settings` answer and the grants), never a role check in the client. Both are one window over the
page, never a section on the rail, with a switch at the top of the list. Your settings save as you go, with
Undo in the toast. Academy settings wait for Save, because they change things for other people.

### Accent and sport

The accent colour follows the academy's brand, or Academorix lime when the academy has
set none. It never follows the sport. A sport shows only through the programme colours, and only on tags,
stripes, dots, calendar blocks and chart series: never on a button, a link, a focus ring or the current page.

### Navigation style

The rail has three styles with the same sections and pages: Grouped (the default: three
labels, Today, People and teams, Business, with pages on a hairline guide), Two-level and Workspace. The choice
is the personal setting "Navigation" in Your settings, Appearance (`ChoiceCards`), stored per person like theme
and row height. A page never depends on the style.

### Keyboard keys

A key cap (`ShortcutKbd`) is shown in menus, tooltips, the search field and the
shortcuts sheet. It is never printed on a button face. Every accent button has a shortcut, shown in its
tooltip. In the console the tooltip is `ShortcutTip` (the button's name and its key cap; `ShortcutButton`,
`PageHeader`, the drawer primary and the confirm dialogs use it), and `scripts/check-keycaps.mjs` fails on a key
cap inside a button.

What these rules replace, and when:

| Text above | Replaced by | From |
| --- | --- | --- |
| Section 4, "Readable accent": fields carry a 1px edge set in `apps/academorix/console/src/styles/styles.css` | the edge is set in the theme | PR R1-01 |
| Section 4, "Radius": `--radius` (4px, tight) and the token scale | the four roles; the theme no longer overrides the brand's 4 px | PR R1-01 |
| Section 4, "Account drawer": the account menu is a drawer | an account menu at the foot of the rail; preferences move into "Your settings" | PR R1-06 |
| Section 4, "Account drawer": the header keeps the bell | the bell becomes Activity (Needs you, Jobs, Updates) | PR R1-08 |
| Section 3: tips and shell banners as `Notice` strips on the page | the notice places above | PR R1-10 |
| Blurred sticky page headers, profile headers and drawer headers (`backdrop-blur` in 9 console files today) | glass on the floating tier only | PR R1-05 |

## 5f. Owner decisions on every surface (13, 14 and 15 Nov 2026)

These hold everywhere unless a row names one surface. Where an older rule above says otherwise, this
section wins.

**Screens**
- **No annotations on product screens.** No notes, numbered pins, legends or "what changed" text drawn on
  a screen or a design board of a screen; explanations live in docs, comments or the PR.
- **Create and edit open as route drawers** (the address changes, Back closes it): widths 560, 760, 1040 or
  full; a long flow is steps inside the drawer; a stacked drawer creates a parent while creating a child; a
  focus modal hosts builders; anything with a visible result opens a live preview beside the drawer.
- **Stat tiles are the KPI components** (`MetricKpi`, `KpiStrip`, HeroUI Pro KPI); never a hand-made card. Rules:
  5g.7 "KPIs".
- **One rich text editor** (markdown shortcuts, toolbar, mentions, slash commands, field tokens) wherever
  staff write more than a line; text messages and push stay plain text. Rules: 5g.6 "Rich text".
- **Keyboard keys**: 5e "Keyboard keys", on every surface.
- **A standalone link**: 5e "Action links and the new-tab mark", on every surface.
- **Row swipe** exists on phones only; desktop rows use the row's actions menu.
- **Settings show the result, never a provider dropdown** ("Text messages: sent through Unifonic · Change").
- **Your settings and Academy settings are separate** (5e "Settings, split in two"; personal Assistant settings
  under You, the academy's under Academy, never one on the other's page).
- **Major changes ask for step-up confirmation** in the console and Ops (which changes: configurable in Ops).
- **Set-up mode** shows one strip on every page ("Set-up mode · nothing reaches families yet · Go live"),
  the app-strip level of the notice table; settings are never locked by mode.
- **Set-up guide** is a floating card opened from the rail footer (not a Home card); what a provider or the
  law requires goes to the Requirements page; help goes to the Support centre with cases.

**Console shell (`apps/academorix/console`, `apps/academorix/ops`)**
- **Rail head like Linear:** a small academy switcher with a compose (pencil) button beside it; search
  stays separate; history is not in the rail. The rail ends with Pinned and Recent (owner, 29 Nov 2026; 5g.3).
- **Marketing and Analytics are their own rail sections** (campaigns, audiences, automations, templates,
  consent, ads; overview, website and search incl. AI-search visibility, social, reputation, reports).
- **Apps catalogue = capabilities with providers:** an app is a capability priced once (Ads, Accounting,
  Text messages ...); providers connect inside it. Plans differ by capacity only; white label, own domain,
  own sender and the branded app are add-ons in it.
- **The station lock screen has the sign-in screens' identity:** two panels, the lit art panel (crest, large
  clock, tiles) and one task in the form column (staff list, then the chosen person with the PIN pad).
  The session lock of the console and Ops is another screen: [Lock screen](#lock-screen-console-and-ops).
- **The academy's look loads before the first paint;** switching academies feels instant.

**People and pictures**
- **Staff show their approved official photo** with a small verified mark wherever staff appear; no
  photo yet: their drawn character and "Photo needed". **Families and athletes always keep drawn avatars.**
- **Marketing surfaces, demos and design boards use realistic photographs** of a fictional cast (adults and
  children); never a real child, a real academy as a customer, or a real sportswear brand.
- **The accent follows the academy's brand**: 5e "Accent and sport", on every surface.

**AI**
- **AI leads, it does not wait:** the Assistant summarises, points at what matters and prepares the
  action (a draft ready, one press to approve); "I'm here if you need me" is not an AI surface.
- **The composer uses @ mentions** for what it is about, not a scope chip.
- **AI visuals are the brand:** the AI mark, glow and thinking state use brand lime and the slanted speed
  bars, never purple, rainbow gradients or sparkle icons. In navigation, AI is a branded item with its mark.

**Coaching and community**
- **The player card is a real flip card** (3D turn; a crossfade under reduced motion), console and phone.
- **Community feels like a real social network** (posts with photos and reactions, spaces, live moments)
  while staff can still run and moderate it.

**Public website header (`apps/academorix/landing`)**
- Main navigation: Product · AI (branded) · Solutions (By role, By organisation, By sport) · Pricing ·
  Resources · Company. Right side, utilities only: language · Sign in · Book a demo (the primary button).
  The help chat is a floating launcher at the bottom end corner.

**Every surface (owner, 15 Nov 2026 night)**

These apply to the console, the app, academy sites, the website and emails. Source pages in the brand
system: `05-motion.md`, `17-interaction-states.md`, `19-frames.md`, `03-type.md`,
`12-language-and-direction.md` (each has a section dated 15 November).

- **Every code field moves** (MUST). One shared code field per platform: digits arrive 90 ms apart, the
  caret shows in the next cell, a success wave runs once, a wrong code shakes once. A code that is shown
  (not typed) arrives once when it comes into view. Reduced motion shows the settled state.
- **A link that leaves carries the external mark** (MUST): an arrow leaving a box after the words,
  mirrored right to left, opening a new tab and announced to screen readers. A link that stays inside
  the product never carries it.
- **Arrow links** (MUST): on hover and focus only the arrow moves, 4 px; no underline; the arrow is
  centred on the x-height. A link inside a sentence stays underlined.
- **One size per row** (MUST): chips in a row share one height (28 px); buttons in a row share one size.
- **The primary action is lime, never white** (MUST). On the website one lime action is in view at a
  time.
- **Numbers** (MUST): a big figure (KPI, score, count, a plan's price on its card) uses the display
  face, 900 italic, tabular; amounts in tables and sentences use Barlow tabular; codes and references
  use Geist Mono; digits are Latin in every language by default.
- **Frames** (MUST where a product frame is shown): a frame in a card stands on the card's body; a frame
  starts at its own first line; a lifted element is never a device with a bezel; status chips never sit
  in a browser toolbar.
- **Arabic** (MUST): an Arabic page is Arabic all the way through, frames and the player card included;
  the highlight marker is never cut; "from" is translated and placed first.

**Website only (`apps/academorix/landing`, owner, 15 Nov 2026)**
- One ground, no grey bands, an inverse stage and a lime closing slab. No boxed page: no lines at the
  column edges, a fluid column, full-bleed stages.
- **One exception for the lime glow:** Academorix's own marketing pages may glow in brand lime around
  the assistant. Product screens keep the assistant to one mark and one edge, as today.

## 5g. Shared rules every surface follows (14 Nov 2026)

The rules a mature design system states that the sections above did not, gathered from the brand system,
spec 051, the PR checklists, the design canvases and what the code already does. Each rule is tagged:
**MUST** (missing it is a defect and a review BLOCK), **SHOULD** (the default; a PR that differs says why) or
**MAY** (an allowed option). Where a section above already holds a rule, this section points to it and does
not repeat it. Where this section and an older line above disagree, 5f wins, then this section.

### 5g.1 Foundations

**Colour roles** (brand "Colour"; values only from the token files, section 4 "Tokens only").

| Role | Token | Notes |
| --- | --- | --- |
| Page | `background` | Paper in light, Night in dark |
| Card, grouped rows | `surface` | never `surface` inside `surface` (section 4) |
| Nested in a card | `surface-secondary`, then `surface-tertiary` | chips, toggles, pads, badges |
| Menus, popovers, dialogs, drawers | `overlay` | with `overlay-shadow` |
| Text, secondary text | `foreground`, `muted` | |
| Control and card edges; hairlines between rows | `border`; `separator` | |
| Accent fill; readable accent; link; focus | `accent` + `accent-foreground`; `mark`; `link`; `focus` | Volt is never text, an icon, a border or a ring on a light ground (section 4) |
| Status | `success`, `warning`, `danger`, each with `-soft` and `-soft-foreground`; "new" is `accent-soft` | icon and word always; no info colour: information is the neutral surface with an icon (owner decision 14 Nov, on recommendation) |
| Programme | `programme-*` | tags, stripes, dots, calendar blocks, chart series only (5e "Accent and sport"); on mobile also the uses in 5i |

- **MUST** Warning is a fill or an icon in the light theme, never small text (3.4:1); amber text is
  `warning-soft-foreground` (`text-warning-text`). On a solid danger fill in dark the text is `ink`.
- **MUST** A count that needs the person is filled; an overdue count is an outline (red-green colour blindness).
- **MUST** A programme tag under 3:1 against its ground takes a `foreground` keyline; in light a Volt fill takes
  the `keyline` so its edge shows.
- **MUST** A stripe (the start edge of a row or of a sample card) reads `mark`, the accent's readable form (3:1
  on the page and a card in both modes), never `keyline`: the keyline is only the key's ledge and the filled
  count's edge, drawn by the shared theme (CN-1a, lead 19 Nov 2026). The current page is never a stripe: it takes
  the selected look (5e "Selected / current").
- **MUST** No gradient on a UI surface. The exceptions are artwork: the Assistant's edge (section 4), the player
  card's tier frame, the `soft3d` avatar look, and on mobile the hero poster and the tone pool (5i).

**Type scale.** Use the type classes; a screen never sets a font family, size or weight of its own.

| Style | Family | For |
| --- | --- | --- |
| `display-xl`, `display` | Barlow Condensed 800/900, italic capitals | stage headings, the caption of a big number |
| `title` | Barlow Condensed, italic capitals | the page title (one per page) and a dialog title |
| `h1` to `h3` | Barlow (`h1` and captions endorsed in Geist) | section and card headings, sentence case |
| `body` 16, `body-lg` | Barlow | forms and reading text |
| `small` 14 | Barlow | secondary lines, table text |
| `label` | Barlow, capitals, 0.06em tracking | section labels only |
| `caption` | Geist | captions |
| `data` | tabular figures | numbers and money in tables, KPIs, timers |
| `mono` | Geist Mono | codes, references, key caps |
| `title-ar`, `display-ar`, `display-xl-ar`, `body-ar` 17 on 1.8, `small-ar` | Changa, Tajawal | Arabic: upright, never italic, never capitals |
| the same roles in the other scripts (Oversight, `src/styles-languages.css`) | Urdu Noto Sans Arabic, Persian Vazirmatn, Hindi / Bengali / Malayalam / Chinese Noto Sans families, Russian Roboto and Roboto Condensed | upright, weight 800 (Chinese 900), never capitals or italic, no tracking; body 17 on 1.8 for Devanagari, Bengali, Malayalam and the Arabic-script languages, Chinese 16 on 1.7; faces self-hosted and loaded only when a glyph of the script is shown |

- **MUST** Italic condensed capitals only name a place: the page title, a dialog title, a stage heading, the
  caption of a big number. Never a sentence, a button, a table cell or a label in a form. In the console the face sits
  only on `h1` to `h4`, a `*.Heading` part or `Figure` (`scripts/typography-ratchet.test.mjs` fails elsewhere), and a
  KPI tile sets words and chips in the body face, only a figure in the display face (`kpiValueKind`).
- **MUST** Sentence case everywhere else. **MUST** Forms read at 16 px; tables and secondary lines at 14 px.
- **MUST** The lean (`--lean`, minus 12 degrees) is carried only by the page title, the tick that marks the
  current page, the speed bar and the slash; illustrations and the highlight marker lean 10 degrees. Nothing
  else is skewed.
- **SHOULD** One `title` and at most two heading levels below it on a page; headings in order for screen readers.

**Highlight marker** (owner, 14 Nov). The lime slanted band behind one word of a display headline (for example
"ONE" in "EVERY SPORT. ONE ACADEMY.") is the brand's highlight device.

- **MUST** It is skewed at the illustration lean (`skewX(-10deg)`), in brand lime on Paper and on Night, and it
  stays lime inside an academy (like the logo and the illustrations).
- **MUST** It covers only its own word: from 0.08em above the cap height to 0.12em below the baseline, with
  0.12em of padding at both ends. **MAY** touch the baseline of the line above when display leading is tight.
  **MUST NEVER** cover any glyph of another line.
- **MUST** One marker per headline. The text on it is graphite in both themes (chalk fails AA on lime on Night), so it always meets AA on the lime.
- **MUST** In right-to-left layouts the skew mirrors. **MUST** Never on body text, buttons or links.

**Spacing, radius, elevation.**

- **MUST** Gaps from the spacing scale and the gap table (5e "Spacing scale"); `space-16`, `space-18` and
  `space-20` are for marketing pages only. Corners by role (5e "Radius roles").
- **MUST** Depth comes from the surface levels and one hairline, not from shadows: `surface-shadow` on a card
  (a 1 px ring, a soft drop in light), `overlay-shadow` on menus, popovers, dialogs and drawers. A dragged item
  lifts one step (5e state table). No other shadow in a screen.
- **MUST** Translucency and blur only on the floating tier, through the one `glass` utility (5e "Glass, on the
  floating tier only"; mobile, see 5g.12).

**Icons and pictograms** (section 4 "Icons").

- **MUST** An icon and its words share one line, icon first on the start side; a warning or error line is a row,
  never an icon on a line of its own.
- **MUST** An icon-only button has an accessible name and a tooltip with the same words.
- **MUST** Directional icons mirror in right-to-left layouts (arrows, chevrons, breadcrumbs, pagination, the
  new-tab mark, sign out, undo and redo); non-directional icons never mirror (search, check, clock, play,
  refresh). A bare arrow glyph is never used for direction (`apps/academorix/docs/src/internal/standards/console-conventions.md` "RTL rules").
- **MUST** Brand pictograms take their stroke from their size (`strokeForSize`), never by eye; they take
  `foreground`, `mark` or the tag's text colour.
- **SHOULD** One icon size per row; icons take `currentColor` so state colours reach them.

**Patterns, illustrations, photos and avatars.**

- **MUST** Illustrations: section 4 "Illustrations". Brand patterns come from the `brand-pattern-*` classes,
  fade into their ground with the package's fade classes, and sit on the sides only behind a centred column.
  The slash field is for stages only (sign-in, the kiosk, empty dashboards).
- **MUST** Avatars: section 4 "Avatars"; groups: 5e "Avatar group". Staff show their approved official photo;
  families and athletes keep drawn characters (5f "People and pictures").
- **MUST** A child's photo appears in the product only with photo consent, from the files service's derived
  variant (EXIF-free, never the original), on a signed URL; never a public URL.
- **MUST** Marketing, demos and boards use realistic photos of a fictional cast (5f); never a real child, a real
  academy shown as a customer or a real sportswear brand.
- **MUST** Imagery (ACA-2814): realistic photos of the fictional cast show adults and places only on a
  published page. A child is the drawn 3D cast (`/cast/char-*`, the only athlete face): the player cards, the
  `/ai` hero and any hero or strip draw the character or a scene with no readable child face. One name wears one
  face everywhere: `LandPerson` for a drawn sample person, the player card's `castPortrait`, and `faceFor` in
  the live shots (a cast athlete wears their own character, a guardian the drawn guardian, staff their official
  photo). An athlete without a character of their own shows the sport's pictogram, never another child's face.
  Guard: `apps/academorix/landing/scripts/__tests__/child-imagery.test.mjs`.
- **MUST** Child photo ids (ACA-3126): every library photo is classified in
  `apps/academorix/landing/src/functions/marketing/photo-children.function.ts` (`CHILD_PHOTO_IDS` or
  `NO_CHILD_PHOTO_IDS`) before any page uses it. No landing route, menu, content file, constant or live shot
  names a child photo, and the photo kit (`hasPhoto`) refuses one wherever its id comes from, the CMS included.
  A scene with children only far off and unreadable (the venue at dusk, a coach with the session behind) is not
  a child photo. Guard: `apps/academorix/landing/scripts/__tests__/child-photo-ids.test.mjs`.

### 5g.2 Layout and responsive

**Breakpoints.** These are the only widths a layout changes at; a new one is added here first.

| Width | What changes |
| --- | --- |
| below 640 | phone layout: title-only header, the navigation sheet (language and scope at its top), card lists instead of tables, floating menus become bottom sheets (5e "Where a menu opens") |
| 640 and up | the language control and a short scope switcher in the header (spec 051 D5) |
| 768 and up | auth screens split form and art panel (mobile `AUTH_SPLIT_MIN_WIDTH`) |
| 900 and up | drawers slide in from the inline end (below: a sheet from the bottom); the canvas filter rail and Focus; mobile `expanded` |
| 1024 and up | breadcrumbs (D6) and the full scope switcher; the Website editor's end panel stays inline |
| 1100 and up | a drawer opens at its own start width (below: standard) |
| 1180 and up | an editor's sticky preview sits beside its controls (section 5 "Editors with a live result") |
| 1280 and up | the full sidebar under "Automatic" (section 4); a live preview beside a drawer (below: a Preview tab) |

Mobile keys on the window width class, never the device type (`apps/academorix/mobile/src/functions/layout.function.ts`): compact below 600,
medium 600 to 899, expanded 900 and up. An iPad in Slide Over gets the phone layout.

- **MUST** No sideways page scroll at any width down to 320 px. Sideways scrolling lives only inside its own row
  (a tab list, a chip row, a wide table's scroller).
- **MUST** Every screen is checked at 375 and 1440 (and the mobile app on iPhone and iPad, including Split View).

**Page widths.**

| Frame | Width |
| --- | --- |
| `PageShell` `document` (settings, forms, a record's detail) and the settings column | centred, at most 720 |
| `PageShell` `list` and `canvas`, and the shell's frame for every page | the shell, at most 1600 (`max-w-content`; `canvas` is full bleed, viewport height) |
| Console top bar | never capped: the whole width beside the rail, while the page under it stops at 1600 (THEME-W, lead's ruling 19 Nov 2026) |
| Fields inside a drawer | one column, at most 560; wider drawers add a side column |
| Tooltip and info popover | at most 320 |
| Public pages (landing, academy sites) | content 1200, narrow 960, prose 680 |
| Mobile auth form | at most 460 |

- **MUST** Every console page picks one frame (`document`, `list` or `canvas`), matching its nav item's
  `kind` (spec 051 "Nav classification").
- **SHOULD** Reading text runs at most about 70 characters a line (the 680 prose width).
- **MUST** Dashboards use the `DashboardStudio` grid (section 3), never a hand-made grid of widgets.

**Phone layouts.**

- **MUST** A phone screen is designed for the phone, not the desktop squeezed: one column, tables as card lists,
  drawers as sheets, the primary action reachable at the bottom (a sticky foot above the keyboard), touch
  targets at least 44 px.
- **MUST** A KPI group is two columns on a phone; an odd last tile spans both.

**Hero on phones** (owner, 14 Nov; landing, academy sites and any marketing page).

- **MUST NOT** be the desktop composition stacked. On a phone the hero is its own composition that fits the first
  screen (`100svh` minus the header): eyebrow, a two-line headline, one short sentence, the calls to action in one
  row, then one visual. For a product hero the visual is the app in the shared phone frame (5e "Frames"), rising
  from the bottom edge as a peek.
- **MUST** A showcase carousel on a phone moves by swipe and by chips, with a progress bar; it pauses on touch and
  when off screen (the carousel rules in 5g.11 apply).
- **SHOULD NOT** use autoplay video in a phone hero (first-load cost, Low Power Mode, and text inside a video
  cannot be translated). **MAY** add a muted loop only under 1 MB, with its poster painted first, and never under
  reduced motion or data saver.

**Landing band patterns** (ACA-2306, the `/product` overview; components in
`apps/academorix/landing/src/components/land/sections/platform/`). A page of many bands gives each band its own shape, and two
neighbouring bands never share a layout. These four are offered to any landing page; the motion rules are 5g.11.

- **Constellation hero.** A split hero: the words on the reading-start side, and on the far side one sample record
  card with the page's areas as linked nodes around it. Each node is an anchor link to its band, so the
  constellation is also the page's "On this page" navigation. **MUST** be real links in the server render; the lines
  are decoration (`aria-hidden`). Motion: the nodes pop 80 ms apart and one mark-colour pulse runs from the card to
  each node, ONCE on view (`useDemoInView`); never a loop. On a phone the nodes are a 2 × 3 grid under the card and
  the lines are hidden.
- **Bento.** A grid of linked tiles, 4 columns on a wide screen, 2 on a tablet, 1 on a phone, tiles spanning one to
  three columns and one or two rows. Each tile is one card link with a title, a line and a small real sample (a
  board, a chart, masked rows, a captured shot, a figure); never an empty placeholder block. Status chips carry a
  word and an icon. Motion: one main move per bento (a card gliding to its column), once on view; none on a phone
  or under reduced motion.
- **Layered stack.** Full-width layers, one under the other: the layer's name on the reading-start side, its
  content on the end side (a tree, a sample line, provider tiles, links). It shows what sits above or below what.
  On a phone the name goes above the content. Motion: the layers rise 80 ms apart, once on view.
- **Module index.** Every capability of the page as plain link rows in ruled columns, one column per area, the
  column's count in its head; plan, add-on and beta chips only. **MUST** be complete and server-rendered with every
  column visible; an area filter (`ToggleButtonGroup`, one choice) is a progressive enhancement that only hides
  columns. No motion besides hover.
- **The one showcase.** A page has at most one auto-advancing showcase (for the overview: the tabbed day). It
  follows the carousel rules of 5g.11 on HeroUI `Tabs`, through `useDemoInView` and `useLoop`
  (`components/land/kit/in-view.ts`); every other demo on the page runs once on view and then rests.

#### Landing layout: sub-nav, hero types and inset bands (owner, 28 Nov 2026, ACA-2610)

Where the sub-nav sits, which hero a page may use, and how a dark or lime band is set in the page. Applies to
every landing page (`apps/academorix/landing`); academy websites follow the same shape where they have a sub-nav, a hero
or a dark band. The top stack's own behaviour (one controller, transform-only hide, adaptive glass) stays in
5e "The landing's top stack and its adaptive glass"; this section says where things go.

- **MUST** A page's sub-nav (the product bar, or the add-on navigation) is the floating pill under the site
  header, in the one sticky glass stack (banner, header, sub-nav; 5e "Floating sub-nav pill (landing)",
  ACA-2939). It never sits below the hero or below any other section, it is never a second full-width bar,
  and it never scrolls away on its own: it moves only with the stack's own slide (5e "The landing's top
  stack").
- **MUST** A hero is one of two types, and a page uses one:
  - **Standard.** Contained in the page column (content 1200, 5g.2 "Page widths") on the page ground. At rest
    the header and the hero are one surface (the header has the hero's ground), and the sub-nav pill floats
    under the header, above the hero's content. This is the default for every page.
  - **Immersive.** A full-bleed image or scene that runs under the glass header and sub-nav. The hero declares
    `data-tone="media"` (5e "Glass"), so the bars take the media recipe and their text stays AA over the
    picture. Moving layers (video, parallax, loops) stay below the bars, never under them (ACA-2449). Under
    reduced motion or data saver the still poster shows (5g.11).
- **MUST** The immersive hero is used **only** on home, AI, Studio, Sites and Enterprise. Every other page,
  including product, solution, sport, resource, add-on, pricing and legal pages, uses the standard hero. A page
  is added to this list in this file first, in its own commit. Enterprise is on the list because the owner
  approved its immersive hero (D6) after the rule was first drafted (28 Nov 2026).
- **MUST** The phone rules for a hero (5g.2 "Hero on phones") apply to both types: on a phone each is its own
  composition that fits the first screen, and an immersive picture never carries the headline's text inside
  itself (words stay live text, so they translate and meet contrast).
- **MUST** A Night (dark) or Volt (lime) band is always an inset panel: the same gap on its start and end
  sides, and the same gap above and below to the header, the footer and the neighbouring sections. One gap
  value for all four sides, from the spacing scale (5e "Spacing scale"), the same on every band of the
  page. No such band runs edge to edge, and none has one side flush and the other inset; a page never mixes
  inset and edge-to-edge dark or lime bands. The page ground shows in the gaps (this is the gutter the glass
  recipe's Night tint is built for, 5e "Glass"). Paper and Chalk sections (the page ground and its lifted
  surfaces) are not bands and run the full column as before.
- **MUST** Standard section rhythm: a section's title block and its content sit close, with no large gap
  between them. The gap from a title to its content is the small step of the spacing scale and is smaller
  than the gap between two sections; tabs, chips or a filter that belong to the section (the Studio sport
  tabs) sit inside that content, under the title, and never open a second block with a gap of their own.
- **MUST** All of the above hold in English and Arabic, light and dark, and at 375 and 1440 (5g.2), mirrored by
  logical properties only (RTL), with theme tokens only and no sport-specific wording or art.
- **Review.** A PR that moves a sub-nav below a hero, gives a page a hero type it may not have, or sets a
  dark or lime band edge to edge or with uneven gaps is a BLOCK against this section. The landing pages that
  do not yet follow it are moved in ACA-2611 to ACA-2615.

**Density.** The person's preference, never the page's (section 4 "Radius ... Density"; spec 051 D14).

- **MUST** Every list, form, menu and settings page works in comfortable, compact and dense. HeroUI sizes map
  comfortable to `md`, compact and dense to `sm`.

### 5g.3 Navigation

- **Rail.** Section 4 "Navigation" and "Sidebar 'Automatic'", 5e "Navigation style", 5f "Rail head like Linear".
  **MUST** The rail head is two rows: the academy switcher with the compose pencil, then search (⌘K) full width.
  `/` focuses search when no field has focus; C opens the compose menu, never inside a field.
- **Pinned and Recent** (owner, 29 Nov 2026; ACA-2858; board `RailPinnedRecents`). **MUST** The rail ends with two
  sections, the same on the web and in the desktop app, each heading opening and closing (remembered per person).
  **Pinned** keeps the pages, saved views and records the person chose, in their order, up to 12, on every device
  (the `appearance.pinned` setting); pin from the item's own menu ("Pin <name>"), a row's menu or a tab's menu; a
  pin moves by dragging (a line shows where it lands), by Move up and Move down in its menu, or by ⌥↑ ⌥↓ while it
  has focus. **Recent** is the ⌘K Recent list (below), its first five shown; a recent item's menu follows the
  context-menu order (5g.4): Open, Open in a new tab (⌘ click), Open in a new window (desktop app only), Copy link,
  then Pin <name> and Remove from Recent. ⌘↵ is never a rail key: it is a view's primary, and only the desktop
  History popover uses it for a new tab. A person shows as everywhere (`PersonAvatar`), anything else by its
  section's icon. Empty,
  each says how it fills ("Pin a page from its menu to keep it here.", "Pages and records you open show here.").
  On a short window Recent folds to one line first, then Pinned, then the group labels give way; the folded rail
  opens each as a flyout beside its icon.
- **Pins are typed ids, never names** (planned for the ACA-2858 build; this is the rule, the code is not changed
  yet). **MUST** A pin is `{kind, id}`: its kind (a page, a saved view or a record) and its id, and nothing else, so
  no name is ever stored in the setting; the title is read when the rail draws, from what the person may still
  open. Up to 12 per person (`PINNED_PAGES_MAX`). Today the setting holds navigation item ids only
  (`validatePinnedPages` in `packages/academorix/domain/src/core/ui/pinned-pages.ts`); the build widens it to the typed
  shape, and an id saved today reads as a page pin.
- **Sidebar toggle.** **MUST** ⌘B (Ctrl+B elsewhere), and `[` when no field has focus, opens and closes the
  sidebar on the web and in the desktop app: one key everywhere, from the one shortcut table. No other chord is
  used for it, in a menu or on a board.
- **Back and Forward.** **MUST** Icon buttons named for where they go ("Back to Athletes"), off when there is no
  history, on ⌘[ and ⌘] (an open overlay takes ⌘[ first, 5g.5). On the web they sit in the top bar before the
  breadcrumb; in the desktop app they sit in the title bar beside History, and the top bar starts at the
  breadcrumb (section 4 "Desktop window chrome"). Never twice in one window. History is never in the rail.
- **Breadcrumbs.** **MUST** From 1024 px, built from the nav registry (`nav.ts`) by `Breadcrumbs`; a page adds its
  record crumb through `usePageCrumb`. Never a hand-built trail. Phones show the title only.
- **Current place.** **MUST** The current page, tab or step carries `aria-current` and a visible mark (the lean
  tick or the accent tint with the strong weight), never colour alone. A link tab (HeroUI `Tabs.Tab` with an
  `href`, whose anchor React Aria draws without `aria-current`) renders that anchor through `LinkTabAnchor`
  (console `components/platform/link-tab-anchor.tsx`), which adds only `aria-current`; check-pressables lists
  it as a React Aria render target, and nowhere else writes the anchor by hand.
- **Tabs and segments.** 5e "Tabs or segments". **MUST** Page tabs sync the address (`?tab=`) and scroll sideways
  on a phone.
- **Back.** Sub-pages use `SubPageHeader` (section 5 "Sub-pages"); a drawer shows Back only when stacked; mobile
  uses the native back (Android back and the iOS edge swipe close the top layer).
- **Command menu.** **MUST** ⌘K opens one command menu: Recent (the last eight pages and records the person may
  still open, newest first, cleared at sign-out; the rail shows the same list), Navigation, Create, Commands, Help,
  and the shortcuts sheet on `?` (D7). A record's name is never stored, so after a reload a record waits until it
  is opened again. Its commands come from the one command registry that also feeds context menus and the desktop
  app's menus (5g.4 "Context menus").
- **Deep links.** **MUST** Every page, tab, view, filter set, open drawer, drawer step and stacked layer has an
  address that reopens it after a reload or in a new tab (`?tab=`, `?view=`, `?step=`, `&layer=`). **MUST** An
  address carries ids, a step and a layer name only, never a name, a typed value or personal data. **MUST** A link
  to something the person cannot open shows the no-access state (5g.7), never a blank page or a redirect loop.
  **MUST** Mobile deep links and notification taps open the right screen.
- **MUST** Navigation inside the console never opens a new tab by itself; only the person's own Open in a new tab
  or ⌘ click does (on the web a browser tab, its menu item carrying the new-tab mark; in the desktop app an app
  tab). Anything that leaves carries the new-tab mark (5e "Action links and the new-tab mark").

#### Landing navigation (`apps/academorix/landing`, owner, 26 Nov 2026)

How the public site moves between pages and to sections. Built in
`apps/academorix/landing/src/components/land/shell/page-nav.tsx` (with `section-scroll.ts`, `kit/page-link.tsx` and the
"Page change" block of `styles/land.css`).

- **MUST** A link to another page opens it at the top, at once: no smooth scroll from the old place, no
  frame of the old scroll position, no jump after the first paint. The page is put at scrollY 0 while the
  new page is committed (a layout effect, before paint), the header comes back at rest (no headroom
  slide) and the product bar is read at rest in the same commit. Do not rely on Next's own scroll (it
  skips the scroll whenever the new page's first box is already in the viewport). Never set
  `scroll-behavior: smooth` on `<html>`.
- **MUST** Back and Forward keep the browser's own restoration: the old place comes back, nothing fades.
- **MUST** A link to a section of the same page (`#id`, the product bar, an add-on page's navigation)
  scrolls smoothly to it and lands just below the stuck stack (header when it shows, plus the stuck bar);
  under reduced motion it jumps. The address takes the hash and focus moves to the section.
- **MUST** A page change cross-fades the main content only, about 160 ms (`2 × --motion-instant`,
  `--ease-enter`), with React's `<ViewTransition>` (Next 16.4 / React 19.3; no `next.config` flag:
  `experimental.viewTransition` was removed in Next 16.3). The header and the stuck stack carry their own
  `view-transition-name` while a transition runs and do not animate. No slide, no scale, no long fade. Off
  under reduced motion; a browser without View Transitions just swaps the page.
- **MUST** A page change from the footer fades too: the footer leaves with the old page (`PageExit`,
  ACA-2943). React animates a `<ViewTransition>` only when part of it is in the viewport, and from a
  footer link the page's content is all above the screen, so the footer is what fades out. No wheel
  smoothing or scroll-jacking library (Lenis and the like) on the site.
- **MUST** Only a navigation typed as a page change fades: every internal link uses
  `components/land/kit/page-link.tsx` (or `SiteLink`), never `next/link` directly; `router.push` from a
  HeroUI control goes through the shell's `RouterProvider`, which adds the type.
- **MUST** After a page change, focus moves to the new page's `h1` (`tabindex="-1"`, no focus ring), so a
  screen reader announces the page and the next Tab starts there.

### 5g.4 Actions

| Kind | Look | Use |
| --- | --- | --- |
| Primary | the accent fill | the one main action of the view (one per page area, one per drawer or dialog footer); has a shortcut shown in its tooltip (⌘↵ in a drawer or dialog) |
| Secondary | outlined | other actions beside the primary |
| Quiet | ghost or text | Cancel, Save as draft, Back |
| Danger at rest | outlined danger, set apart, last | remove, archive, disconnect, end session |
| Danger confirm | solid danger | only inside the confirmation |
| AI action | `AiAction` (section 4) | never filled; beside the primary, never instead of it |
| Action link | quiet link with icon (and arrow when it navigates) | standalone links (5e) |

- **MUST** One accent button per view (section 5, 5e "Danger actions").
- **MUST** **The ledge** (the raised edge: a keyline all round and a 2 to 4 px bottom edge in `--key-edge`, inside
  the button's height, travelling down when pressed; `@academorix/theming` `controls.css`) belongs to the Primary
  alone, the one main action of a view. Pickers, the language switcher, chips, menu rows and secondary or quiet
  buttons never take it: they use the field look (5e "One field look") at the control height, and the selected
  look of 5e "Stacked items never touch" (a pale accent tint, a 1 px ring, the strong text; a neutral hover).
  The help centre's language switcher follows this (ACA-2350). A segmented control, the theme switch included,
  never takes the ledge or the field look: it is [5g.17](#5g17-segmented-control-owner-2-dec-2026), with no lime and no edge.
- **MUST** A button starts with a verb and says what happens ("Save changes", "Send again", "Register Aisha");
  never "OK" or "Submit". The last step of a flow names its verb; a stacked layer names the return ("Add
  guardian").
- **MUST** A button label never wraps and never truncates (5e).
- **MUST** Footer order: Back on the start side; quiet actions (Cancel, Save as draft); the primary at the end.
- **MUST** A pressed button that waits shows its loading state (5e state table) and ignores further presses; writes
  carry an idempotency key through the `use*` hooks (AGENTS.md rule 4).
- **MUST** Hide what the person may not do, from the server's answer (`canManage`, `useCan`; AGENTS.md rule 5).
  Disable only what they may do but cannot do now, with the reason beside it or in a `LockedReason` (5a).
- **Confirming.** Section 5 "Confirming (one rule)"; major changes ask for step-up confirmation (5f).
- **Undo.** **MUST** A reversible action is done at once and offers Undo in its toast instead of a confirmation;
  Undo's accessible name says what it undoes. **SHOULD** A toast with Undo pauses while it is hovered or focused.
  Editors bind ⌘Z and ⇧⌘Z (5d), never browser history.
- **Shortcuts.** 5e "Keyboard keys". **MUST** A single-letter shortcut never fires while a field has focus; the
  innermost layer's ⌘↵ wins (section 3).
- **MUST** Right-click, Shift+F10, the context-menu key and long-press open one menu with the thing's `•••` list,
  read from the one command registry ("Context menus" below). Row swipe exists on phones only (5f).

#### Component language (C, the ledge)

The ten rules of the component language (owner, 17 Nov 2026: "main only", "we are not gonna create custom
components"), one line each. The section in the last column holds the rule and wins; where the 17 Nov wording and
a later decision differ, the later one is written there.

| Rule | In one line | Held in | Date |
| --- | --- | --- | --- |
| C1 | The one main action of a view is a key with the ledge and travels down it when pressed; nothing else has a ledge, and the phone's main action has none | [5g.4](#5g4-actions), [States](#every-interactive-element-has-every-state-owner-14-nov) | 17 Nov 2026; the Primary's alone 26 Nov 2026 (ACA-2350) |
| C2 | What is chosen is lit and flat: a pale accent tint, a 1 px ring in a stronger tint of the same accent (`--lit-edge`, never dark or neutral) and the strong text; the hover stays neutral and never looks chosen; a segmented control is the exception (its raised thumb, 5g.17) | [Stacked items never touch](#stacked-items-never-touch), [States](#every-interactive-element-has-every-state-owner-14-nov), [5g.4](#5g4-actions) | 17 Nov 2026; the selected look 26 Nov 2026 (ACA-2350); the tinted ring 27 Nov 2026 |
| C3 | A view switch is the one `SegmentedControl`: a borderless tinted track of two to four options, one raised thumb on the chosen one, no lime, no outline and no bar under it | [5g.17](#5g17-segmented-control-owner-2-dec-2026), [Tabs or segments](#tabs-or-segments) | 17 Nov 2026; Stackra's pattern replaces the bordered, lit group, owner, 2 Dec 2026 |
| C4 | Fields are wells: flat, one even 1 px edge, the field fill, 4 px corners, no shadow, never a ledge | [One field look](#one-field-look) | 17 Nov 2026 |
| C5 | The accent means go, on or chosen: solid for the main action and an on state, the tint for a chosen item; the sport never colours a control | [Accent and sport](#accent-and-sport) | 17 Nov 2026 |
| C6 | Buttons are the kinds of the 5g.4 table: one Primary per view, then secondary, quiet, and danger outlined at rest and solid only inside the confirm step | [5g.4](#5g4-actions), [Danger actions](#danger-actions) | 17 Nov 2026 |
| C7 | A ledge says "press me", one soft shadow says "I float" (menus, toasts, dialogs), flat with one edge says "read me" (cards, chips, tables) | [Surfaces](#surfaces) | 17 Nov 2026; the surface ladder 19 Nov 2026 |
| C8 | Every change of state moves, on the motion tokens, one thing at a time, transform and opacity only, and at once under reduced motion | [5g.11](#5g11-motion) | 17 Nov 2026 |
| C9 | Unchanged: 4 px controls, 6 px surfaces, pills for chips; the 2 px focus ring; 44 px touch targets; status never colour alone | [Radius roles](#radius-roles), [5g.10](#5g10-accessibility) | 17 Nov 2026 |
| C10 | No custom components: the stack's own parts, theme tokens and the theme's component layer; a wrapper may fix props, labels or a haptic but never draws | [§2](#2-one-stack-per-surface), [§3](#3-choosing-a-component-stop-at-the-first-that-fits) | 17 Nov 2026; console base components copied under ADR 0052, 29 Nov 2026 |

#### Context menus (owner, 29 Nov 2026; ACA-2857)

A thing has one menu of actions. Right-click (Control-click on macOS) opens it in the web console and the desktop
app, Shift+F10 or the context-menu key opens it on the focused thing, and a long press opens it on the phone.
Boards: `ContextMenuAnatomy`, `ContextMenuAthleteRow`, `ContextMenuKanbanCard`, `ContextMenuCalendarEvent`,
`ContextMenuSidebarItem`, `ContextMenuTableHeader`, `ContextMenuDesktopTab`, `ContextMenuMedicalRow` (Arabic twins
for the anatomy, the athlete row and the calendar event) and the phone's `MobileLongPressMenus`.

- **MUST** One list: the thing's commands from the one command registry (ACA-2856), each command declaring where
  it appears; the same words, icons, keys and order as its visible `•••` menu. ⌘K, the desktop app's menus, the
  Dock, the tray and the shortcuts sheet read the same registry, and the server decides what each person sees
  (AGENTS.md rule 5). Nothing is reachable only by right-click.
- **MUST** Where: anything with a `•••` menu or commands of its own (rows, cards, calendar events, column headers,
  sidebar pages, record headers, the desktop app's tabs), on every console screen that has one (about 80; the
  inventory is on ACA-2857).
- **MUST NOT** On a field or selected text (the system's Cut, Copy and Paste stay); on empty page, chrome,
  decorative pictures, the lock screen or inside an open dialog; on the web over a plain link we have no action
  for (the browser's menu stays); on public pages (the website, academy sites, the help centre); where a
  right-click already means something (Coach Studio's board, maps).
- **MUST** Where it comes from (copy, not wrap; ADR 0052): Stackra's web context menu is copied into our UI package
  (`@academorix/web-ui`), the copy naming its source path, commit and licence in the package's `NOTICE`
  (ADR 0052 decision 3), and themed by our tokens. We do not wrap or import `@stackra/ui` for it: ADR 0071 (base
  components from `@stackra/ui`) is only Proposed, so the context menu does not rely on it. The console's `ContextMenu`
  (`components/platform/context-menu.tsx`) is the one place a screen takes it from, on the web and in the desktop
  app. The phone does not use it: it uses the platform's own menu (5g.12, below).
- **MUST** Web and desktop look: groups split by a line; each item a 16 px muted icon, its words, an optional second line and key cap,
  a danger tone and a disabled state; one level of submenu, on the end side, its first item level with its
  parent. Items 34 px (48 px with a second line), the menu at least 228 px wide, the stacked-item spacing (5e), the
  overlay surface with its one shadow, never glass.
- **MUST** It opens at the pointer, kept inside the window; from the keyboard below the focused thing at its start
  edge. The thing keeps its hover look while its menu is open. The web at phone width shows the same list as a
  bottom sheet.
- **MUST** Order: Open (the thing's default action); Open in a new tab (web: a browser tab, with the new-tab mark
  and "(opens in a new tab)"; desktop: an app tab, also ⌘ click); Open in a new window (desktop only); Copy link
  (two or more copy items share one "Copy" submenu); then the thing's own actions in its `•••` order, a set of
  choices as one titled group with the current one lit and checked; danger last, after a line.
- **MUST** Hide what the person may not do; keep what they may do but cannot do now, dimmed, with the reason as its
  second line at full muted contrast.
- **MUST** Words: verb first, sentence case, one label per command everywhere; the object named only when it is not
  the thing right-clicked ("Move to team", "Pin Athletes"); "…" when the item asks for more before it runs
  ("Archive…"); a second line only for a reason or a result. A key cap only for a bound key, from the one formatter
  (⇧⌘N on macOS, Ctrl+Shift+N elsewhere), "⌘ click" for a click, never on the phone. Sorting is worded by the
  column's type under "Sort by <column>": "A to Z", "Lowest first", "Oldest first" and their reverses.
- **MUST** An item runs by its cost ("Confirming (one rule)"); the menu closes before a dialog opens, and focus goes
  into the dialog and back to the thing after.
- **MUST** Keyboard: Shift+F10 or the context-menu key opens it with focus on the first item; ↑ ↓ move and wrap,
  Home and End jump, letters jump, → opens a submenu and ← closes it (swapped in Arabic), Enter or Space runs, Esc
  closes and returns focus to the thing, Tab closes. A bound key works with the menu closed while the thing is
  focused or selected.
- **MUST** Screen readers: the thing keeps its role; the menu is a `menu` named "Actions for <name>", with named
  groups, separators and `menuitem` (`menuitemradio` with its checked state in a choice group); a key cap is
  `aria-keyshortcuts`, never read as words; a disabled item is read with its reason. The visible `•••` button is
  the way in; right-click is a shortcut to the same list. The result is announced and focus returns to the thing.
- **MUST** Special-category records (medical, safeguarding, pickup people): only the actions the server allows
  today, never shown disabled as a teaser; no Copy, Open in a new tab or window, bulk, Assistant, Export or Print;
  Open says where the read is logged ("Logged in the family's access log"; a safeguarding read names the case's own
  log); no diagnosis, case word or pickup person's name in a label; analytics carry the command id only.
- **MUST** Desktop only (`html[data-desktop]`): Open in a new window, a tab's own list (Move to a new window ⇧⌘N,
  Duplicate tab, Copy link, Pin <name>; Close tab ⌘W, Close other tabs; Reopen closed tab ⇧⌘T), and our menu on
  links, as the app has no browser menu. Never on the web, not even disabled or as a "Get the desktop app" teaser.
- **MUST** Phone: a long press with a light impact haptic (`@/lib/haptics`) opens the platform's own menu (5g.12):
  on iOS the system context menu with the pressed row lifted as its preview, on Android the system popup menu
  under the row. A tap still opens the item; row swipe stays a shortcut for one or two actions; a confirmation is
  the system alert. The lifted row shows only what the list shows.
- **MUST** Right to left: it opens to the left of the pointer and submenus open on the left; chevrons, arrows and
  the new-tab mark mirror, icons that do not point never do; key caps keep their Latin order.
- **MUST** With Names hidden on (section 4 "Desktop window chrome"), a label that would name a person uses the
  record's kind ("Pin Athlete", "Actions for Athlete").

### 5g.5 Overlays and layering

**Which overlay** (owner decisions 5f; design canvas STANDARDS-4).

| Need | Use |
| --- | --- |
| A list, a record, a dashboard, a report, the Settings window | a page |
| Create or edit one record (up to about 8 fields a step, up to 6 steps) | a route drawer (5e "Overlays") |
| A builder or editor, more than 6 steps, a canvas to arrange | a focus modal (screen less 12 px) |
| A yes or no | a dialog (`ConfirmDialog`); never a form in a modal |
| One value changed in place; an explanation | a popover (inline edit, `InlineHelp`) |
| A list of actions | a menu (5e "Where a menu opens") |
| The name or shortcut of a control | a tooltip |
| Help, the Assistant, Activity, a live preview | a side panel beside the page, no scrim |
| Any of these on a phone | a sheet (bottom or form sheet) |

**Route drawers.**

- **MUST** Widths: narrow 560 (a quick create or edit), standard 760 (a record with sections or steps), wide 1040
  (steps with a table or a preview), full (builders). The person may resize by the inner edge or the width menu;
  it snaps to the four widths and is remembered per drawer, per person, per device. Below 1100 px a drawer opens
  at standard. The old 440 width goes with the revamp.
- **MUST** Anatomy: head (Back only when stacked, the breadcrumb of the layers beneath, the title, the draft state
  when the flow keeps drafts, the width menu, Close), a step strip for 2 to 6 steps (speed bar segments and step
  names), one notice slot under the head (5e "Where a notice may appear"), a body of one field column, a sticky
  foot (5g.4 order).
- **MUST** Stack: a stacked drawer opens at the width of the one beneath (or its own start width if wider); the
  one beneath steps back, dims and goes inert, and only two levels are visible (5e). At most three layers exist
  (the route and two stacked), two of them visible (owner decision 14 Nov, on recommendation); a deeper need offers "Open as a page". Finishing a stacked layer returns its result
  to the step beneath, chosen, focused and marked "Added". Escape closes the top layer only.
- **MUST** A flow that keeps drafts never asks on close: the draft saves as the person works (server-side, 30 days,
  listed as "2 drafts"; a draft never sends, charges or notifies). A form without drafts asks inside the overlay
  (section 5 "Confirming", `InlineConfirm`).
- **MUST** Keys and screen readers: each layer is a modal dialog named by its title; focus starts on the first
  field and returns to what opened it; layers beneath are inert; ⌘↵ runs the top layer's primary; ⌘[ closes the
  top layer; steps read "Step 2 of 6, Guardians"; the resize edge is a separator with its value (arrows move one
  width, Home and End jump to narrow and full).
- **MUST** Right to left: drawers open from the inline end (the left in Arabic), the layer beneath peeks on the
  other side, Back and the resize edge mirror.
- **MUST** Phone (below 900 px): a drawer that holds a form is a full-height sheet with the same head; only a short
  read-only sheet may open at the 60 % snap point (owner decision 14 Nov, on recommendation); a stack becomes a push with
  a back arrow; the back gesture closes the top layer; the foot sticks above the keyboard; a preview becomes a tab.
- **MUST** Preview beside a drawer (anything with a visible result: email, push, website, family app, widget): the
  drawer at the inline end, the live preview filling the rest with no scrim, a preview bar (device, light and dark,
  language, what to show) that follows the field in focus.
- **MUST** Focus modal head: Close, title, save state, Undo, Preview and the main action ("Publish"); a form needed
  on the way is a stacked drawer; a second editor is a stacked focus modal inset 24 px from the top.

**Popovers, menus and tooltips.**

- **MUST** Placement, gaps and widths from 5e "Where a menu opens"; items keep the stacked-item gap (5e "Stacked
  items never touch").
- **MUST** A tooltip holds only a name, a short hint or a shortcut: never the only place information lives, never
  a link or a button. It shows on hover and on keyboard focus, after a short delay, and hides on Escape. Touch
  devices get the same words another way (the label, `InlineHelp`).
- **MUST** A popover or menu closes on Escape and on a click outside, and returns focus to its trigger.

**Layering (z-order).**

- **MUST** From bottom to top: the page; the sticky top bar and the floating bulk bar; docked side panels; drawers
  and focus modals in stack order; dialogs; popovers, menus and tooltips (above whatever opened them); toasts. The
  app strip sits in the flow above the top bar, never over content.
- **MUST** A screen never writes a `z-index`: overlays render through HeroUI's portals and the shared primitives
  (`OverlaySheet`, `ConfirmDialog`, the drawer stack).
- **MUST** One modal layer takes input at a time; everything beneath is inert and dimmed (5e "Overlays").
- **MUST** An overlay never opens while another is closing (the shared `transition-gate` and `whenOverlaysIdle`).
- **SHOULD NOT** open an overlay on page load unless the address asked for it (a deep link to a drawer), a
  blocking decision is required (Update required) or it is the day's one What's New (section 5 "What's New").

### 5g.6 Forms

- **Fields.** **MUST** One field look (5e "One field look"), from the HeroUI part (`TextField`, `Label`,
  `Description`, `FieldError`; mobile the same names in HeroUI Native) or the shared wrapper. No raw `<input>`.
- **Labels and hints.** **MUST** Every field has a visible label above it, linked to the field; a placeholder is
  never the label. The hint sits under the field (6 px). Units go inside the control ("Lock the desk after" with
  "2 min"). **Named exception: the assistant composer** (CTO ruling, 1 Dec 2026; 5e "The shared Assistant
  widget"). The composer has a visible placeholder hint and a programmatic accessible name (`aria-label` on the
  web, `accessibilityLabel` on the phone) and no separate visible label. No other field takes this exception.
- **Required and optional.** **MUST** A required field passes `isRequired` (the field gets `aria-required`) and its
  label carries **no mark**: no red asterisk anywhere. **MUST** An optional field says "(optional)" after its label,
  on every form, sheet, drawer and dialog (design lane, 16 Nov, replacing the 14 Nov "SHOULD"). Oversight does it in
  one place (`components/field-label.tsx`: `FieldLabel` / `OptionalMark`; the shared Picker, DayField, ClockField,
  CountedText and ChoiceCards take `isOptional` or `isRequired` and write it themselves; `styles.css` takes HeroUI's
  asterisk off). The console and Ops take it off in the shared C look (`packages/figentra/theming/assets/css/controls.css`,
  outside the layers), and the console's `scripts/check-required-marks.mjs` fails on any asterisk mark. A hint never
  repeats the word ("Optional.").
- **Validation timing.** **MUST** A field is checked when it loses focus and the whole step when the person presses
  Continue or Save, never on the first keystroke. Once a field shows an error it re-checks as the person types and
  clears as soon as it is right.
- **Errors.** **MUST** The edge turns danger and the message sits under the field, icon and words on one line,
  saying what is wrong and how to fix it ("Enter a full email address"). Server errors show at field and form
  level; a form-level error is a danger `Notice` under the header (5e notice table) and focus moves to the first
  field to fix. What the person typed is never cleared by an error. Failures go through `notify.apiError`.
- **Saving.** One rule per kind of form:

  | Form | Saves |
  | --- | --- |
  | Your settings | as the person goes, with Undo in the toast (5e "Settings, split in two") |
  | Academy settings and other settings pages | on Save, with the `ContextualSaveBar` |
  | Editors of a whole surface | autosave after 800 ms of quiet, status in words (5d) |
  | A route drawer flow with drafts | a server draft as the person goes ("Draft saved 10:14") |
  | Any other form | the primary in the footer |

- **Leaving with unsaved changes.** Section 5 "Confirming (one rule)".
- **Choosing.** **MUST** Every choose-from-a-list control follows section 5 "Choosing a value: one picker, chosen by
  case"; a visible result is a picture choice (section 5); yes or no is a switch whose label reads true when on.
- **Dates and times.** **MUST** HeroUI `DateField`, `DatePicker`, `DateRangePicker`, `TimeField` (mobile: Native
  Pro `DatePicker`, `DateTimePicker`); never a browser date or time input and never two loose date fields
  (section 3). **MUST** Display follows the person's date format, time format and time zone (spec 051 D4); the
  default shape is "14 Nov 2026" and "16:40". Times are in the academy's time zone; when the person's differs, the
  zone is named. **SHOULD** Recent activity may say "2 min ago" with the full date and time in its tooltip.
- **Money.** **MUST** Integer minor units, printed by `formatMoney` with the currency code ("AED 1,250"); never a
  float (AGENTS.md rule 3). An amount field is a `NumberField` showing the currency. Amounts in different
  currencies are never added together ("AED 1,200 + SAR 300").
- **Phone numbers and emails.** **MUST** `type="tel"` / `type="email"`, shown left to right and isolated inside
  Arabic text; a number the PII table masks is shown masked (`+971 4 ••• 0100`). The country code uses the
  country's flag (5e "Flags").
- **Uploads.** **MUST** HeroUI Pro `DropZone` through `useFileUpload` (mobile: the image picker); the accepted types
  and the size limit are shown before choosing; each file shows its progress, its scan state and, on failure, the
  reason and "Try again". Files are private (signed URLs only).
- **Rich text.** **MUST** One editor wherever staff write more than a line (5f), in **every product app**
  (console, Venue, the Website editor, Ops, Oversight and any app after them): the platform `RichTextEditor`
  (`apps/academorix/console/src/components/platform/rich-text`: HeroUI / HeroUI Pro `Toolbar`, `ToggleButton`, `Popover` and
  `Tooltip` around the browser's own editing). **No other editor library**: no TipTap or ProseMirror (and so not
  HeroUI Pro's `rich-text-editor`, which is built on TipTap), Lexical, Slate, Quill or Draft.js; a console test
  fails on such an import (`apps/academorix/console/scripts/__tests__/one-rich-text-editor.test.mjs`). An app outside the
  console takes the same editor as a shared part (moved, never copied or rebuilt). The stored format stays the
  caller's through an adapter (plain text with fields, Markdown, HTML, or the caller's own, such as a website post's
  markup with quotes and pictures); the editor offers only what that format holds. The toolbar goes by use (full for
  campaign email and templates, compact for announcements, messages, posts and notes, none for text messages and
  push, which keep a counter). Fields are tokens that cannot be half-deleted (first name, academy name, team name); a
  medical or safeguarding record is never offered as a mention; a field never carries a child's name, birth date or
  health detail; pasted styling is dropped.
- **Codes.** One-time codes use `InputOTP` and accept a pasted code whole.
- **Phones.** **MUST** Inputs are 16 px on narrow screens so the page never zooms; the keyboard never hides the
  focused field or the primary. **SHOULD** Fields carry the right `autocomplete` and keyboard type (name, email,
  tel, one-time-code).
- **Size.** **SHOULD** At most about 8 fields a step; a longer form is steps (5g.5 "Which overlay").
- **Academy websites** (`apps/sites/sites`, server-rendered, library-free: the look from `@academorix/theming/site`). **MUST** A select is the phone's own
  picker, a native `<select className="input">`, in the one field look: no platform chrome, the chevron drawn at the
  inline end in the muted colour (mirrored in Arabic), 44 px and 16 px words on a touch screen, the system arrow under
  forced colours (`styles/v3/fields`, linked by each form through `FieldsSheet`; ACA-1019).
  **MUST** A consent line is the checkbox's own label (`label.st-check.st-consent` around the box and the sentence),
  unticked until the visitor ticks it, the wording unchanged; a 44 px target, the box on the first line of a
  sentence that wraps, a policy link inside it underlined in the link colour (ACA-1022).
  **MUST** A choice is a real radio inside its own label. A short one in a row is a radio line (`label.st-check`, a
  44 px target, the dot on the first line); a longer one, or a booking step, is a choice card (`.st-daycard`: a label
  around the radio, or a link with `aria-current` and `data-selected`), one fine edge, no shadow, 44 px at least. Hover
  is the faint glow and press the card's press scale; the chosen one takes the shared chosen look (accent tint, bold,
  the link edge) and the filled dot, never colour alone; the focus ring rings the whole card or line; a switched-off
  one is muted with its reason in words, shows the not-allowed sign and has no hover or press (SITE-T28, ACA-2652).

### 5g.7 Data display

**Lists and tables.**

- **MUST** A list of records the person searches, filters, selects or pages is a `ResourceTable` (phone: a card
  list; mobile app: a virtualised `ListScreen`); a fixed read-only table is a `SummaryTable` (spec 051 D16).
- **MUST** Page sizes 10, 20, 50, 100 (20 by default), remembered per table; column widths and order are
  remembered per table; the page, search, filters and sort survive a reload (address or table memory).
- **Pagination or endless scroll.** **MUST** Record lists in the console page. Feeds (community, messages,
  notifications, the record timeline) load more as the person scrolls, with a "Load more" button as the keyboard
  path; the mobile app's growing lists scroll virtually. Never endless scroll on a list that has a footer or a
  bulk bar.
- **Sorting.** **MUST** A sortable column says so in its header and shows the direction with an arrow and
  `aria-sort`; one sort at a time unless the table says otherwise.
- **Filtering.** **MUST** Filters open from one Filters control with a count badge; active filters show as
  removable chips with "Clear all"; a filtered-out empty list says so and offers "Clear filters".
- **Search.** **MUST** A list search filters as the person types (debounced 250 ms, as the picker) and says what it
  searched ("No athletes match 'Ali'"). Global search is the command menu (5g.3).
- **Bulk actions.** **MUST** Selecting rows shows the floating bulk bar (glass, 5e) with the count, "Select all N"
  when more match than the page shows, the actions, "Ask about these N" (5e "The Assistant's fixed places") and
  Clear. A destructive bulk action confirms with the count in its words.
- **Export.** **MUST** Export is a menu item (CSV, PDF) shown only with the export permission; a large export runs
  as a job, tells the person when it is ready and downloads for its starter only; audited with counts, never
  values. A download carries the new-tab mark.
- **Truncation.** **MUST** A long name truncates at its own end on one line with the full text available (tooltip
  and accessible name); numbers, money, dates and button labels never truncate.

**Data-entry tables** (CTO ruling, 30 Nov 2026, ACA-776). A sheet where the person types one value per row down
a column (a stocktake count, marks, a tally) is neither a record list nor read-only, so it is not a `ResourceTable`
or a `SummaryTable`; it is this pattern.

- **MUST** Built on the HeroUI `Table` primitive: `Table` › `Table.ScrollContainer` › `Table.Content` with an
  accessible name, the first column `isRowHeader`, `Table.Body` with `renderEmptyState` for "nothing matches".
  Never a raw `<table>`. It sits on the surface like every table (no class needed), scrolls sideways below its
  minimum width on a phone and does not page.
- **MUST** One labelled input per row in the entry column: a HeroUI `TextField` + `Input` whose accessible name
  names the row ("Count for Training shirt (M)"), end-aligned tabular figures, the right `inputMode` and
  `enterKeyHint="next"`. A wrong value marks its own box invalid and is said in words under the table ("Boxes
  to fix: 2"), never by colour alone.
- **MUST** Enter and arrow-down move to the same column's next row, Shift+Enter and arrow-up to the previous one,
  selecting the value so it can be typed over; at the first or last row nothing moves. Tab follows the page order;
  typing, left and right, Home and End stay in the box; shortcuts with Cmd or Ctrl and Escape go on as usual. The
  HeroUI table is a react-aria grid, which would otherwise take the arrows from the box (moving between cells) and
  search the rows as the person types, so a wrapper around the table handles the entry boxes' keys in the capture
  phase (`onKeyDownCapture`), for those boxes only; every other cell keeps the grid's keys.
- **MUST** A totals row is the last row (row header "Total" with the number of rows it adds up), for the rows
  shown, in the same columns. A total of a column that is hidden (a blind count's shelf level) is hidden with it;
  nothing entered yet reads "—", never 0. Differences read in words and sign ("3 short"), never colour alone.
- **MUST** Light and dark from the table and field tokens only; the page states (loading, error, no access) are
  the page's own, around the table.
- **MUST** The console's platform check exempts the table, never its file: the file is listed under `dataEntry` in
  `apps/academorix/console/scripts/check-platform.mjs`, and only the `Table` and its row components sit between
  `{/* check-platform: data-entry-table begin */}` and `{/* check-platform: data-entry-table end */}` (a plain
  `/* … */` pair around row components). A HeroUI `Table` outside that region, a raw `<table>` anywhere, an unpaired
  marker or a marker in an unlisted file still fails `pnpm --filter @academorix/console lint`.
- Example: the Shop's stocktake count sheet (`apps/academorix/console/src/components/dashboard/inventory/stocktakes-view.tsx`;
  the key rule and the totals are `entryKey` and `sheetTotals` in `stocktake-model.ts`, tested on their own).
  Also the Development performance view's record-results grid (`apps/academorix/console/src/components/dashboard/development/performance-view.tsx`, ACA-2902): one box per athlete and test, keys move down a test's column, the totals row counts the results typed per test (it reuses `entryKey`).

**Cards.** **MUST** A card is `surface` with `surface-shadow`, 6 px corners, 16 or 20 padding; a whole-card link is
one target (HeroUI `Card` pressable) with no second button inside it; cards in a row keep one height.

**KPIs** (design canvas STANDARDS-4 section 3; section 3 "KPI rows").

- **MUST** Every stat tile is `Kpi` / `KpiGroup` (`MetricKpi`, `KpiStrip`, HeroUI Pro KPI). Dashboards use a regular
  group, list pages a compact group whose toggles count the same rows the table shows.
- **MUST** A change chip has an arrow for direction and colour for better or worse (overdue going up is worse), and
  always names its comparison; no comparison, no chip.
- **MUST** Money on a tile is in whole units. No data is "No figures yet" with the reason, never 0. Loading is a
  skeleton of the same height. Warning and danger carry an icon and words.
- **SHOULD** A money tile sets its currency code small, as a prefix beside the figure (`MetricKpi currencyPrefix`,
  `Kpi prefix`), so the big number carries the digits only. A checked figure (reconciled, read from the ledger)
  shows a tick beside its label with words for its tooltip and screen reader (`Kpi verified`), never the tick
  alone (board KpiGroup tile, ACA-3789).
- **MUST** One sentence per tile for screen readers ("Attendance, 30 days: 87%, up 3 points vs previous 30 days,
  better"). The whole tile is the target (a link or a pressed toggle). A sparkline runs oldest to newest, left to
  right, in every language.

**Charts.**

- **MUST** HeroUI Pro charts (`BarChart`, `AreaChart`, `LineChart` …; mobile Native Pro charts). Series colours
  are the chart tokens (worked out from the accent) or the programme colours for sports; never a hex.
- **MUST** A legend with words; colour is never the only way to tell series apart (labels, patterns or direct
  labels). Time runs left to right in every language. Figures use tabular digits.
- **MUST** Every chart has a text equivalent: a one-sentence summary and "Show as table" (`SummaryTable`).
- **SHOULD** One message per chart; axes start at zero for bars.

**Maps.**

- **MUST** HeroUI Pro `Map` through `LazyVenueMap`, loaded lazily. Pins are places (branches, venues), never homes.
  The attribution line shows on every map.
- **MUST** A list beside or under the map holds the same places, so nothing needs the map to be reached; geography
  never mirrors in Arabic.

**States every data view has** (section 5).

| State | Shows |
| --- | --- |
| Loading | a skeleton of the real shape (never a full-page spinner); a spinner only inside a button or a small inline area |
| Refreshing | the current data stays while new data loads; never a skeleton again |
| Empty, first use | `EmptyState`: what, why, the action that fills it, the brand illustration |
| In place of the whole page (not found, error, no access, off, offline) | the app's state page with its brand illustration ([Full-page states](#full-page-states-always-carry-a-brand-illustration-owner-28-nov-2026)) |
| Empty, filtered | what was searched or filtered and "Clear filters" |
| Error | `ErrorState`, classed by the error (validation, permission, network, conflict, server, not found, expired, integration) with its next step (D10) |
| No access | a plain state that says who can see it; never an empty table and never greyed data |
| Partial | what loaded shows; the part that failed shows its own error with Try again; one widget never blocks a page |
| Offline | the app strip on the web (5e notice table); on mobile the offline banner with the count of queued items; only desk check-in writes queue offline, payments never |
| Module off or not in the plan | the module-off state with what it does and who can turn it on |

### 5g.8 Feedback

- **Toasts.** **MUST** Through `notify` only (success, info, warning, danger, `apiError`); success and info stay
  4 s, warning 6 s, danger until dismissed (D11); one sentence and at most one action; for the result of what the
  person just did, never for something to read later (5e notice table); the new-version toast is the one
  exception, with its own timing (section 5 "App updates"). The web toast keeps the library's
  announcement (assertive, no focus move); the full recipe is "Feedback: toasts, alerts and notices" (Shared parts).
  On the phone the same times hold through `useToast` (`apps/academorix/mobile/src/functions/toast.function.ts`):
  it fills in each toast's duration from its variant and action (`@academorix/ui/feedback`, the same rules as the
  web `notify`: danger `'persistent'`, a
  toast with an action 8 s) unless the caller passes its own, and announces it to the screen reader.
  The times are settings, not constants: the numbers above are the defaults; Ops sets the platform defaults
  (`ui.feedback.toastMs.success` / `.info` / `.warning` / `.withAction`, bounded 2–10 s, 2–10 s, 3–15 s and 4–20 s)
  and a member may turn on "Keep messages on screen longer" (`accessibility.keepMessagesLonger`, Appearance), which
  doubles every time and never shortens one. A missing or out-of-bounds value is its default (`feedbackSettingsFrom`).
- **Notices.** Places and levels: 5e "Where a notice may appear"; component: `Notice` (section 3).
- **The family.** **MUST** Six statuses, each with one icon and one word (never the tint alone): neutral (info and
  the tip), success, warning, danger, Academorix AI, loading. A soft tint and ONE fine edge all the way round, never
  a bar on one side; info is never lime. Only danger is `role="alert"`; every other status is `role="status"`. Web
  toasts sit bottom centre, at most three at once (the shared `NotifyRegion`). Console rules: `apps/academorix/console/src/components/platform/feedback-rules.ts`
  (the times in force, handed to the shared `notify` as its `timeout`), gated by `scripts/feedback-family.test.mjs`.
- **Progress.** **MUST** Progress and meters are the slanted speed bar (`ProgressBar` / `Meter` styled by the
  theme), with their value as text. Work over about a second shows progress in words ("Importing 120 of 400");
  long work runs as a job and tells the person when done.
- **Success.** **MUST** The end of a drawer or wizard is `SuccessState` (section 5); a page-level success is a toast.
- **A closed system prompt is not an error (owner test, 27 Nov 2026).** **MUST** When the person closes, cancels or
  lets time out a prompt the system draws (the passkey sheet: `NotAllowedError`, `AbortError`, a timeout), nothing
  turns red and no error name or code is shown. Declining an offer (the "Create a passkey" step) quietly continues
  where the person was going. Cancelling a way to sign in ("Use a passkey") returns to the email field with ONE
  neutral line in muted text (`role="status"`): "Passkey not used. Sign in with your email instead." A real failure
  (wrong address, no usable authenticator, a passkey already on this device) is one plain sentence in the danger
  line, still with no error name, code or brackets, worded by the one shared map ("Lock screen (console and Ops)",
  ACA-2765) and reported value-free. Settings that add a passkey follow the same rule: a cancel says nothing, a real
  failure is a plain danger toast.
- **Signing out.** **MUST** "Sign out" ends on the sign-in page with one "Signed out" success toast; there is no
  separate "You're signed out" step. The session, the cached `me` and the query cache are cleared as before; an
  expired or revoked session keeps its own "Session ended" screen (it keeps the way back).
- **Celebration.** Once, at the end of a guided journey only (5c). No other confetti.
- **Sound.** None, except the desktop app's first-run welcome (section 4).

### 5g.9 Content

Plain words and voice: section 6. These are the formats.

- **Numbers.** **MUST** Latin digits by default (a person or academy may choose otherwise, D4); thousands separated
  ("18,460"); tabular figures in tables and KPIs; a percentage with no space ("87%").
- **Dates and times.** 5g.6. **Money.** 5g.6.
- **Plurals.** **MUST** Every count goes through the i18n plural rules (`pluralCategory`; Arabic has six forms,
  Russian three); never "item(s)" and never a sentence glued from pieces.
- **Translation.** **MUST** Every string is in `packages/figentra/i18n/assets/lang/{en,ar,ru}.json`; nothing is written
  into a screen. Layouts leave room for text 30 % longer than English.
- **Right to left.** **MUST** Logical properties only (`ms-`, `pe-`, `start-`, `text-start` …); physical only with an
  `rtl-physical:` reason (console-conventions "RTL rules"). Mixed content is isolated: phone numbers, emails, URLs,
  key caps left to right; names that may be either script `dir="auto"`; signed numbers in `<bdi>`.
- **Approved English in another language.** **MUST** A legal or consent text a catalogue leaves out
  (`packages/figentra/i18n/legal-fallback.keys`, shown in the approved English with the "translation pending
  review" line) is drawn through the isolating path: `useTn` / `<T>` (or `useMarkFallback` for a key known only at
  run time). The web draws `<bdi lang="en" dir="ltr">`, the phone a nested `Text` with `accessibilityLanguage`
  "en" and `writingDirection` "ltr"; a component that takes such a text (a title, a description, a notice) takes a
  node; a shared piece whose prop stays a string (it also names the piece for a screen reader or a test id) takes the
  key beside it (`titleKey`, `labelKey`, `descriptionKey`) and draws it marked (`<FallbackText>` on the phone), and a
  key reached through a key map is drawn with `tn(map.key)`, never `t(map.key)`; a key a local prefix helper builds
  (`key("consentTitle")`) is handed on the same way (`titleKey={key("consentTitle")}`).
  **MUST NOT** add bidi control characters to a translated string: `t()` stays plain for attributes, placeholders,
  accessible names, toasts and native alerts, and each such use of a listed key is counted in
  `packages/figentra/i18n/fallback-isolation.json` with its reason (ACA-3020, checked by
  `fallback-isolation.test.ts`).
- **Arabic typography.** **MUST** Changa and Tajawal, upright, never capitals or letter-spacing tricks; body 17 on a
  1.8 line; Arabic is never cut by a fixed height.
- **The product names in Arabic (ACA-2947).** **MUST** Inside Arabic text the names are these and no other spelling
  (owner, 30 Nov 2026, for the brand; owner, 2 Dec 2026, FIG-88, for the AI, replacing the CTO's 2 Dec
  «ذكاء أكاديموريكس» row):

  | English | Arabic | Example |
  | --- | --- | --- |
  | "Academorix AI" (the AI's name: bylines, chat, launchers, settings, emails, consent texts) | «أكاديموريكس AI» (the brand in Arabic script, then the Latin "AI") | «كتبه أكاديموريكس AI», «اسأل أكاديموريكس AI», «لأكاديموريكس AI» |
  | "Assistant" / "Academorix Assistant" (the feature) | «مساعد أكاديموريكس» | |
  | the brand alone, "Academorix" | «أكاديموريكس» | |

  "AI" is written plain, never with bidi control characters ("Approved English in another language" above); a prefix
  joins the Arabic brand directly (وأكاديموريكس AI, لأكاديموريكس AI). Latin stays in Latin-script text, legal company
  names, domains and addresses, the "Powered by Academorix" badge and the other lock-ups, code, store listings and
  the published, versioned legal documents (`policies/legal/v*`, `legal-v1.generated.ts`: frozen records, ACA-2958 C4;
  the owner's 2 Dec ruling reaches them with the next legal version folder he approves). The landing's legal pages
  write the names in Arabic. Checked by
  `packages/figentra/i18n/src/core/check/__tests__/arabic-ai-name.test.ts`: no Arabic text holds «ذكاء أكاديموريكس»,
  «ذكاء Academorix» or a Latin "Academorix AI", nor the Latin brand or a misspelling (أكاديموركس) outside the places
  the glossary keeps it (2 Dec 2026, the brand sweep). The same table is in the Arabic glossary and the brand's logo
  rules.
- **Language names.** **MUST** In their own script (English, العربية, Русский), never with a flag (section 4).

### 5g.10 Accessibility

The floor is WCAG 2.2 AA on every surface (brand "Accessibility").

- **MUST** Contrast: text 4.5:1, large text, icons, field edges and focus rings 3:1, on the ground its token names, in
  both themes and inside an academy's colours (gated by `status-contrast`).
- **MUST** Focus: the 2 px ring in `focus` with a 2 px offset on keyboard focus, never removed (5e state table);
  focus order follows the visual order; focus moves into an opened overlay and back on close; after a page change
  focus goes to the page heading.
- **MUST** Keyboard: everything works without a mouse; nothing depends on dragging (a drag has a menu and a keyboard
  path, each step announced, as the Website editor's section list does).
- **MUST** Screen readers: every pressable has an accessible name; decorative art is hidden; one `title` heading per
  page and headings in order; landmarks for the rail, the header and the main content; live regions polite for
  status (toasts, saves, AI work), never per-second announcements.
- **MUST** Targets: at least 44 px on phones and tablets; at least 24 px with spacing on desktop (WCAG 2.5.8).
- **MUST** Reduced motion, reduced transparency and more contrast are honoured (5g.11, the glass rule).
- **MUST** Text resize: the web works at 200 % zoom without loss; mobile works at the largest accessibility text
  size, Bold Text and Increase Contrast with nothing clipped (device checklist M3).
- **MUST** Time limits pause and can be stopped (as `SuccessState`'s countdown does); nothing flashes more than three
  times a second.
- **MUST** Status is never colour alone: icon and word (section 4).
- Checked by the axe `a11y` and `a11y-rtl` Playwright projects and the landing Lighthouse accessibility budget (5g.13).

### 5g.11 Motion

| Use | Token | Notes |
| --- | --- | --- |
| Hover and press colour | `motion-quick` (140 ms) | colour, background and shadow only (owner decision 14 Nov, on recommendation) |
| Small moves (an arrow nudge, a dot) | `motion-quick` | |
| Opening and closing (a chevron, a menu, an overlay arriving) | `motion-snap` (200 ms), `ease-burst` | |
| Collapsing and expanding (the sidebar or rail to its strip, a nav or settings group, a docked panel, the side panel) | `motion-collapse` (= snap, 200 ms), `ease-collapse` (= burst) | the named collapse motion (THEME-C, ACA-970); in the console HeroUI Pro's `--sidebar-duration` / `--sidebar-ease` and `--app-layout-aside-duration` read it |
| Drawers, stage transitions | `motion-sprint` (280 ms), `ease-drive`; exits at `exit-ratio` (0.7) | slide from the inline end |
| The segmented control's thumb | its indicator duration (0.22 s), ease-out | slides to the chosen segment; at once under reduced motion ([5g.17](#5g17-segmented-control-owner-2-dec-2026)) |
| Long sweeps | `motion-sweep` (420 ms), `ease-sweep` | the AI edge sweep uses its own `--ai-sweep-*` |
| Press | `ease-press` and `--press-scale` (0.97) | (owner decision 14 Nov, on recommendation) |

- **MUST** Transform and opacity only; no layout animation. Mobile uses interruptible Reanimated springs except for
  linear progress (section 4).
- **MUST** Durations come from the tokens, never typed into a screen.
- **MUST** Under reduced motion every duration is 0 except `motion-sprint` and `motion-sweep` at 120 ms; nothing
  counts up, slides, sweeps, tilts or loops; a crossfade or a still replaces it.
- **MUST** Nothing loops except progress that tracks real work, the AI streak while a request runs (section 4), a
  landing product demo while it is on screen (the loop rule below) and a What's New clip while its dialog is open,
  with its pause button (section 5 "What's New"); on mobile also the live pulse and a story's or clip's progress
  (5i).
- **MUST** Motion never carries meaning on its own.

**One token source** (ACA-2385). The durations (`--motion-instant` 80, `quick` 140, `snap` 200, `sprint` 280, `sweep`
420 ms), easings (`--ease-burst`, `drive`, `sweep`, `press`), `--press-scale` and `--exit-ratio` are defined once, in
`@academorix/brand/tokens.css` (with its reduced-motion block; the collapse pair, `--motion-collapse` and
`--ease-collapse`, are aliases of snap and burst there and follow them); no other stylesheet defines them again. On the landing the
other names are aliases of them (`apps/academorix/landing/src/styles/land/motion.css`): the brand's `--duration-fast` → quick and
`--duration-base` → snap, Stackra UI's `--duration-overlay-in` → snap with `--ease-overlay-in` → burst, and
`--duration-overlay-out` → quick (snap × exit-ratio) with `--ease-overlay-out` → drive. Scripts that need numbers read
`components/land/kit/motion-tokens.ts`; `scripts/motion-tokens.test.mjs` fails when the CSS and the JS disagree or a token
is defined twice. Piece A of ACA-2385 moves the source into the Stackra token pipeline (`@stackra/tokens`), which then
generates both.

**Academy websites** (`apps/sites/sites`, SITE-T32, ACA-1044). The site's sheets (`styles/v3`, built into `public/v3`) load no
brand sheet, so they read the motion tokens by name with the token's own value as fallback (`--st-quick:
var(--motion-quick, 140ms)`, `--st-ease: var(--ease-press, …)`, `45-states.css`) and no transition types a duration (the code field keeps the owner's own numbers). Every
control there has rest, hover (hover devices only), pressed, focus visible, current page and disabled (busy where it
waits), on colour, background, edge and shadow; only the main button travels down its ledge, no control scales (a
pressable card keeps `--press-scale`). Reduced motion settles everything; more contrast (lines and muted words at full
ink, a 4 px focus ring) and forced colours (a system edge on every button, the chosen segment's highlight edge) are one
small sheet, `styles/v3/prefs`, linked by every layout with `media` set to those settings, so the site's sheet keeps its
budget.

**In view** (landing; ACA-2384, ACA-2385).

- **MUST** Every landing demo and reveal starts by the one in-view rule, `useDemoInView(ref)` in
  `components/land/kit/in-view.ts`: when the visible part reaches 25 % of the element or 200 px, whichever comes first.
  Never on mount, never with a positive `rootMargin`, never before it is on screen. The page's runtimes (`MotionRuntime`,
  the enter runtime) use the same rule (`meetsInView`).
- **MUST** A component never makes its own `IntersectionObserver`, `setInterval` loop or mount-time start: it uses
  `useDemoInView`, `useLoop` or a kit piece.

**Loop** (landing product demos; owner and CTO, 25 Nov, ACA-2384 point 3).

- **MUST** A product demo (the product doing something) loops while it is on screen; it pauses while the pointer or
  keyboard focus is on it, while the tab is hidden and while it is off screen, and starts its round again when it comes
  back into view.
- **MUST** Its first visible change comes within 1.5 s of the start (the kit's default is 1.2 s).
- **MUST** One-time reveals (a fade or rise on scroll, a count-up, a marker sweep) stay one-time: once per page view, when
  they enter.
- **MUST** Under reduced motion it shows its settled frame and never moves.

**Kit** (web landing). One entry, `apps/academorix/landing/src/components/land/kit/motion-kit.tsx`, on one runtime (`kit/motion.tsx`,
`motion-client.tsx`, `enter-client.ts`, `styles/land/motion.css`, `enter.css`):

| Piece | What |
| --- | --- |
| `useDemoInView`, `useLoop`, `useReducedMotion`, `useTabHidden` | the in-view rule, the loop, the visitor's settings |
| `Reveal`, `Stagger`, `Fan`, `Wipe`, `Land`, `Mark`, `Roll`, `Rise`, `Runner` | one-time entrances (server components) |
| `LoopDemo` | a looped demo in frames: first change within 1.5 s, loops while on screen, pauses by the rule |
| `LoopStage` | the same rule for a demo whose moves are the page's CSS keyframes |
| `Typewriter` | a line typed in on entry, the whole line read once by assistive tech |
| `CountUp` | a number counted to its value on entry; money in integer minor units through `formatMoney` |
| `Presence` | a panel in and out with height and opacity (accordions, panels); instant under reduced motion |
| `PRESS` | the press class: sink to `--press-scale`, spring back |

- **MUST** The guard: an oxlint override in `.oxlintrc.jsonc` on `apps/academorix/landing/src/components/**` refuses a raw
  `IntersectionObserver`, `setInterval` and imports of `motion`, `motion/react` and `framer-motion` outside
  `components/land/kit/**`. Its allow-list holds the components still being moved onto the kit ("migrating (ACA-2385)")
  and a few that watch the page rather than play anything (scroll spies, sticky bars, a form countdown); a file leaves the
  list as soon as it no longer needs it.
- **Catalogue:** every pattern live, with its tokens, light and dark, English and Arabic:
  [`/internal/motion`](https://academorix.com/internal/motion) (internal: noindex, in no sitemap or menu;
  `apps/academorix/landing/src/app/[locale]/internal/motion`). A new pattern is added to the kit and the catalogue first.

**Carousels** (owner, 14 Nov; hero and showcase).

- **MUST** An auto-advancing showcase reserves a fixed box (an aspect ratio on the container), so changing slides
  never moves the page.
- **MUST** Slides change every 5 to 7 s with a visible progress indicator tied to the tabs or dots; it pauses on
  hover, on focus and when off screen.
- **MUST** The person can choose a slide by its tab (arrow keys move between tabs). Captions and alt text change
  with the slide. Never more than 6 slides.
- **MUST** Under reduced motion it shows the first slide with manual tabs only. On phones see 5g.2 "Hero on phones".

### 5g.12 Theming and platforms

**Theming.**

- **MUST** Light, dark and "Match device" (follows the system); every screen works in both, inside any academy's
  colours (section 1, `apps/academorix/docs/src/internal/standards/theming.md`).
- **MUST** The academy's look loads before the first paint (5f); no flash of the wrong theme or colour.
- **MUST** A colour preset never changes the status colours, the Assistant's lime, keylines, corners or fonts.
  An academy never chooses corners (5e).
- **MUST** A person's colour preset (Your settings, Appearance) recolours their accent surfaces only, through the
  `accent`, `focus` and `link` tokens (ACA-2372; a field's focus edge is the focus colour). It never changes pages,
  fields, the academy's second colour (`academy-*`, `mark`, `keyline`), chart series (`--chart-*` follow
  `chart-accent`, the academy's accent), the Branding preview (its tabs and switch wear the academy's accent) or the
  status colours. On the dark page its accent is lifted to 3:1; in light it is a fill like Volt (section 4,
  "Readable accent"); in both modes the text on it holds 4.5:1 (the accent moves, not the text), the link 4.5:1 and the
  focus ring 3:1.
- **MUST** AI visuals are the brand (section 4 "Academorix AI", 5f).
- **SHOULD** New design work uses the approved "dark, lifted" surfaces (brand "Approved for 1.1") until the code
  carries them.

**Web.** **MUST** The console is one lazy chunk per route behind a skeleton; a link out opens in a new tab with
`rel="noopener noreferrer"` and the new-tab mark.

**Desktop app.** Section 4 "First-run welcome", "Desktop shell feel" and "Desktop window chrome"; updates: section 5
"App updates".

**Email** (owner, 26 Nov: "too much wrapping and containers on the mobile"; the frame is
`packages/academorix/emails/src/core/components/layout.tsx`, the detail is `apps/academorix/docs/src/internal/standards/emails.md` "The design").

- **MUST** One surface, one frame. Below 600 px the message is one surface edge to edge: no page gutter, no
  card on a band, no inset box around the message, body padding 20 px. From 600 px it is one centred card, at
  most 600 px wide, with a hairline and 16 px corners on the page ground. Never a card inside a band inside a card.
- **MUST** The phone layout is the default (inline styles); the desktop card is added by a `min-width` media
  query, so a client that ignores media queries (some Gmail apps, Outlook for Windows) still gets the phone
  layout on a phone and a plain 600 px column on a desktop.
- **MUST** A compact header on the same surface: the sender's mark (the academy crest on its tile, or the
  Academorix app icon) and name in one row, at most 56 px tall, the brand's slanted bars at the end edge. No
  coloured header band and no empty band above the message.
- **MUST** No dark block in the light scheme. A client that recolours mail itself (Gmail apps, Zoho, Outlook)
  turns a dark ground light (the night band showed as a light-grey slab in Zoho, 26 Nov). Grounds are the
  surface, the page and the quiet boxes; the sender's colour is carried by the button, the bars, links and
  chips. An image that needs its own ground is an opaque raster (the app icon) or sits on a locked tile.
- **MUST** The heading is 24 px on phones and 28 px from 600 px.
- **MUST** The button fallback is one short line in small type under the button: "Button not working? Open"
  and the link, whose text is the address's host and leading path ("ops.academorix.com/sign-in/link"). Never
  the button's words a second time, never a token, a query or a fragment.

**Mobile native feel** (AGENTS.md rules 6 and 7, spec 054).

- **MUST** Native stack headers with large titles, `NativeTabs`, `formSheet` for flows, pull to refresh through
  `<Screen onRefresh>`.
- **MUST** Haptics through `@/lib/haptics` (it follows the member's setting): selection on a choice, impact on a
  confirmation, notification for success or failure. Never a haptic without a visible change.
- **MUST** First-open opening (phone) (ACA-2835; boards `MobileFirstOpenTimelineP1` / `P2`,
  `MobileFirstOpenStates`, `MobileFirstOpenBeats`). Once per install, before the welcome's page 1
  (spec 057 V.32), never on an install that already left the welcome (an update), never on a replay from
  Settings and never when a link opened the app (recorded as skipped). The launch screen hides with no fade;
  one frame clock starts on the next frame and the picture is a pure function of it, on the desktop's own
  timeline (`@academorix/ui/opening`): ten sport pictograms cut instantly in a 120 pt centre box (the launch
  screen's symbol), stand on a 128 pt ring (32 pt, muted), the ring closes into the mark (brand mark colour,
  never an academy's) and the mark rests until 4,120 ms, when page 1 mounts. Every time, size and haptic is
  one table (`apps/academorix/mobile/src/constants/opening-beats.constant.ts`). The whole screen is one button, "Tap to skip", the same
  words as the hint under the mark. Reduce Motion: the final frame (the mark, still) for 1,500 ms, no
  haptic. Haptics off (the app's setting, the iPhone's System Haptics, Android's Touch feedback): the same
  motion, silent. No sound. The sports and the mark hold no text and never mirror in Arabic; only the hint
  changes. Events `welcome_seen` / `welcome_skipped` (surface `mobile`), only after the analytics yes.
  Two noted exceptions (CTO, 29 Nov):
  - **Haptics on brand beats, not only confirmations:** eleven impacts, each on a visible beat (light on
    the first five cuts, rigid on the next five, one heavy as the mark lands); a skip, the app going to the
    background or the end cancels every one still to come.
  - **A clock-driven timeline instead of springs:** the cuts are instant and the ring and the mark follow
    the desktop's curves (`cubic-bezier(0.65, 0, 0.35, 1)`, `cubic-bezier(0.33, 1, 0.68, 1)`).
- **MUST** Safe areas respected on every edge; nothing under the notch, the Dynamic Island or the home indicator;
  the keyboard never covers the focused field or the primary.
- **MUST** Safe areas, measured (owner, 14 Nov; iPhone at 390 x 844): the top inset is 59 pt (status bar and
  Dynamic Island); nothing interactive and no text inside it; content starts below it. The bottom inset is 34 pt
  (home indicator); the floating glass tab bar sits 8 pt above it, and the last content row is padded so it can
  scroll fully clear of the tab bar. Landscape and tablets use the platform's insets. A keyboard pushes the sticky
  footer above it. Android: status bar 24 dp at the top, gesture bar 16 dp at the bottom.
- **MUST** Scroll edge effect (owner, 14 Nov): when content scrolls under the status bar or the collapsed title bar,
  a soft glass blur with a fade appears behind them (the iOS 26 scroll edge effect; in code the native header's
  blur or `GlassSurface`), and the same at the bottom edge behind the tab bar. At rest at the top no blur shows.
  Under reduced transparency a solid surface replaces it.
- **MUST** Platform menus, action sheets and context menus are drawn by the platform (5e "Stacked items never
  touch").
- **MAY** Floating chrome (the tab bar, bars over content, a floating action button) uses `GlassSurface`: the platform's own
  material, liquid glass on iOS 26 and later, a plain surface with a hairline elsewhere (owner decision 14 Nov, on recommendation). Nothing depends
  on the effect; the web's three-places rule does not apply to mobile.
- **MUST** Special-category screens sit behind the privacy cover, and the app-switcher snapshot hides sensitive
  screens.
- **MUST** Anything the phone does not handle offers "Open in console" (`consoleLink`).

### 5g.13 Performance that the person feels

- **MUST** The console's first load stays inside its gzip budget (locked at 1341 KiB and lowered 5 % per release;
  total tripwire and largest chunk in `packages/academorix/cli/src/config/check/console-bundle-budget.json`). A heavy part (maps, charts, the
  editor) loads lazily on the screen that uses it.
- **MUST** No-growth rule (CTO, 28 Nov 2026, until 16 Dec 2026): any train that grows the console's total (the
  deploy-like measurement of `console-bundle-budget.mjs`) cuts at least as much in the same train, so the total
  never ends a train higher than it started. Each train reports its console delta. The budget numbers, the
  restore line and the tools do not change for this rule.
- **MUST** The landing keeps its Lighthouse budgets (accessibility 95, SEO 100 blocking; performance and best
  practices warn under 0.9, `apps/academorix/landing/lighthouse.config.json`).
- **MUST** No layout shift: images, video, embeds and carousels reserve their box (width and height or an aspect
  ratio); fonts load with a matching fallback.
- **MUST** A press answers within a frame (pressed state); a write that should feel instant patches the cache with
  `optimisticUpdate` (section 5). Searches debounce; long lists virtualise.
- **SHOULD** Images are sized for their slot (the files service's variants: 256 thumbnails, 1024 in a bubble), WebP,
  lazy below the fold.

### 5g.14 Privacy in the interface

The PII table in AGENTS.md decides who sees what; the interface shows it.

- **MUST** A masked value stays masked (an IBAN as `AE07 •••• 3456`, a document as its last four). A reveal asks for
  a reason and says the reveal is logged.
- **MUST** Special-category data (medical, safeguarding, pickup photos) never appears in a notification, a preview,
  a list of another family's children, an Assistant answer, the address bar or analytics; its reads are not cached
  on clients (`gcTime: 0`).
- **MUST** No access is a plain state that says who can see it; a logged read says it is logged.
- **MUST** A locked session shows only the lock screen: the routes unmount and sensitive caches are removed
  ([Lock screen](#lock-screen-console-and-ops)).
- **MUST** No child's name, medical detail or person-linked amount in a push title or body, a URL or an analytics
  event; a promotion never carries a child's name.
- **MUST** Staff show their approved official photo; families and athletes keep drawn avatars (5f).
- **MUST** Replays and analytics are masked and off on medical and safeguarding routes.
- **MUST** The desktop app's chrome names no person while Names hidden is on or the app is locked: tab and window
  titles, History, All tabs, the rail's Pinned and Recent and menu labels show the record's kind (section 4
  "Desktop window chrome"). Its History lives in memory only and is cleared on quit and sign-out.
- **MUST** A context menu on a special-category record offers only the actions the server allows today and never
  copies it, opens it elsewhere, bulk-selects or exports it (5g.4 "Context menus").

### 5g.15 Link-preview cards

What X, WhatsApp, Slack and iMessage show for a pasted link (`og:image`, `twitter:image`). Scrapers run no script,
so everything below is in the served HTML. Added 22 Nov 2026 (ACA-2093): the console's card was a relative
address and the help centre had none, so both showed a blank file icon.

- **MUST** Every public page has an `og:image` and a `twitter:image` that are absolute `https` addresses on the host
  that was asked (the console's Worker rewrites them per host; the help centre builds them from its site URL).
- **MUST** Our own cards are 1200 x 630 PNG, with `og:image:width`, `og:image:height` and `og:image:alt`, and
  `twitter:card` is `summary_large_image`. The image answers 200 as `image/png`.
- **MUST** One card per language where the app has languages (the help centre: `public/og/help-<lang>.png`,
  drawn by `apps/academorix/docs/scripts/og-cards.mjs` from the app's own words), never one English card for all.
- **MUST** The look is the console's card: Night ground, Volt eyebrow and edge (on the start side in right-to-left),
  the speed bars, the place name in Barlow Condensed italic capitals (Arabic: Changa, upright, never capitals),
  body in Barlow / Tajawal, the wordmark below; brand tokens only.
- **MUST** No person, child, amount or document in a card; a share link's own card (`/s/<token>`) follows the
  privacy table in AGENTS.md.
- **MUST** The release smoke checks it (`apps/e2e/src/__tests__/smoke/og-images.test.ts`).

### 5g.16 Links: one rule (ADR, owner 23 Nov 2026)

**Context.** Links reach people in campaigns, on posters, in emails, texts and push. Some are public and worth
counting; others carry a credential or talk about a child. Treating both the same either leaks a secret into a tracker
or leaves campaigns without numbers. Owner decision, 23 Nov 2026 ("ok"), ACA-2146.

**Decision.** Two kinds of link, never mixed.

1. **Public, non-secret links go through our short-link engine** (Marketing → Short links,
   `services/academorix/marketing/src/modules/short_links/actions/short-links.action.ts`, served at `go.academorix.com/l/<code>`; a printed QR from
   `POST /notifications/short-links` with channel `qr` is served at `go.academorix.com/<code>`). They are signed,
   can expire and be revoked, carry the house UTM set at creation, have a QR code and count scans. A scan records
   only (link, UTC day) +1, so the count never names a person; anything more (landing analytics, ad pixels) follows
   the visitor's consent. Use them for:
   - campaigns, social posts and ads;
   - academy website pages, events, trial and sign-up pages;
   - app download links and their QR codes;
   - referral links and share buttons on public pages.

   No child's name or any personal data in a slug, a label that reaches the address, or a parameter (UTM values
   included).
2. **Secret or personal links never go through the tracker.** They use a short code on our own host
   (`go.academorix.com/<code>`; a secure 22-character code when the target holds a token, `shorten({ secure: true })`)
   or, in email, the full branded link (email never carries a short link). The credential behind the code is
   single-use and expires, and the code expires with it; the resolver is rate-limited per IP; the step that spends the
   credential is a POST with a session or a typed code, never the GET of the link (one-time links inventory,
   ACA-2199), and it is audited; nothing about the open is counted (`countsScans` is false). Use them for:
   - staff and family invites (ACA-2144), sign-in links, password and passkey recovery;
   - payment links for a specific invoice;
   - links in messages to families about a specific child (SMS, WhatsApp and push links to a notification).
3. **Files** (documents, medical, photos, signatures) always use short-lived signed URLs from `services/platform/files`,
   never a short link of either kind.

**Never.**

- **MUST** No outside shortener (bit.ly, TinyURL, t.co and the like) anywhere: it is a sub-processor and looks like
  phishing.
- **MUST** No click or open tracking in a transactional email, and none in any message about a child.
- **MUST** No tracking parameter (`utm_*`, `fbclid`, `gclid` and the like) on a transactional, auth or pay link.

**Checks.**

- `packages/academorix/cli/src/core/scripts/check/check-links.script.mjs` (`pnpm academorix check links`, in CI's repository checks): fails on an outside-shortener domain
  in any code or template under `apps/`, `packages/`, `services/` and `workers/`, and on a tracking parameter or
  click / open tracking on a transactional or auth surface (`services/` outside marketing, the emails package, the
  identity package). A real exception goes in its `ALLOW` list with the reason.
- `services/platform/notifications/src/modules/notifications/__tests__/short-links.test.ts`: a message link or a secure code redirects and records no scan.
- `packages/academorix/cli/__tests__/ci/one-time-links-inventory.test.mjs`: no public GET spends a one-time link.

### 5g.17 Segmented control (owner, 2 Dec 2026)

One segmented control on every surface, and it is Stackra's (owner decision, 2 Dec 2026, "go" via the CTO).
It replaces every older segmented, tab-pill and theme-segment look in this file. No second pattern may stay.
Reference: the board [Activity switch options](https://claude.ai/artifact/K8phBsFQ7pomV1SfKxPFWf), row
"Option B · neutral (Stackra)".

**When.** Two to four short options, one choice, that change the same content at once: a view, a period, the
theme (Light / Dark / System). Tabs that change the address stay tabs ([Tabs or segments](#tabs-or-segments)).
Five or more options are the [Picker](#choosing-a-value-one-picker-chosen-by-case). A visual setting stays
`ChoiceCards`.

**The components.**

- **MUST** Web: `SegmentedControl` in the `@academorix/ui` package (`packages/platform/ui`), on HeroUI Pro. It
  matches Stackra's `stackra/core/packages/design-system/ui/src/react/segmented-control` (ACA-3098). It is copied
  once with a `NOTICE` and themed by our tokens, never imported from `@stackra/*` (ADR 0052 decision 3, §2).
- **MUST** Phone: `SegmentedControl` on HeroUI Native. It matches Stackra's `native/segmented-control`
  (ACA-3099) and plays the selection haptic on a change.
- One API on both, Stackra's: `items` (id, label, optional icon), `selectedKey` or `defaultSelectedKey`,
  `onSelectionChange`, `label`, `size` (`sm`, `md`, `lg`), `isFullWidth`, `isDisabled`. Our copy adds an
  optional count on an item and marks whether that count is actionable.
- **MUST** It replaces the console's and `@academorix/web-ui`'s `ViewSegment`, the phone's `ViewSegment`, the
  HeroUI Pro and Native Pro `Segment` used directly, a single-choice `ToggleButtonGroup` used as a view switch,
  and HeroUI `Tabs` drawn as a pill group. New screens use only `SegmentedControl`. The old ones move to it as
  they are touched.

**The look.**

- **MUST** The track has no border. Its fill is the surface-2 tint (`surface-secondary`). In dark mode it is
  one step up from the surface it sits on.
- **MUST** One raised thumb marks the choice: the `surface` fill and one soft shadow. No ring, no outline and
  no accent tint.
- **MUST** The thumb sits 4 px inside the track. Its corners are the track's corners minus 4 px (the board: a
  10 px track and a 6 px thumb).
- **MUST** Segments are 32 px tall. The small size is 28 px and the large size is 40 px.
- **MUST** Labels are 14 px, medium weight. The chosen label is ink (`foreground`). The others are muted. The
  thumb's shape marks the choice too, so colour is never the only signal.
- **MUST** A count is a small badge after the label: a quiet pill with the figure in ink. An information
  count ("Updates 3") stays quiet.
- **MUST** The only brand colour allowed on the control is an actionable count, one that asks the person to
  act ("Needs you 2"). That badge is the brand green.
- **MUST** No lime on the control: not the thumb, the label or the track. No outline. No box in a box: no
  framed group around the track and no edged segment inside it. Lime stays on the single primary action of the
  view (5g.4). The control never takes the ledge or the field look.

**Motion and states.**

- **MUST** The thumb slides to the chosen segment in 0.22 s. Under reduced motion it moves at once. Nothing
  else moves.
- Hover (hover devices only): an unchosen label goes from muted towards ink; the track stays the same.
  Pressed: the label one step darker. Focus visible: the 2 px focus ring on the focused segment, never hidden.
  Disabled: the disabled opacity on the whole control or one segment, with the reason nearby. Forced colours:
  the thumb takes the system highlight edge.

**Behaviour and access.**

- **MUST** Web: a React Aria radio group (`RadioGroup` and `Radio`, horizontal) with a label. Tab enters and
  leaves the group; the arrow keys move the choice.
- **MUST** Phone: HeroUI Native with radio semantics. The group is a radio group and each segment is a radio
  with its selected state, named by its label, for VoiceOver and TalkBack.
- **MUST** It mirrors in Arabic: the first option sits at the start (the right), the arrow keys follow the
  reading direction, and the thumb slides the right way.
- **MUST** The touch target stays 44 px on phones (C9), even where the segment looks 32 px tall.
- A choice applies at once. It never needs Save.

**What it replaced (2 Dec 2026).** Shared parts C1 (the 3 px `--seg-inset` pill group and `data-segmented`);
the `--segment-lit-edge` thumb ring in the selected look (5e States, C2); C3's bordered, lit view switch; the
L14 note that a segmented group draws one edge; "no counts" in Tabs or segments; the field look and selected
look for segments and the theme switcher (5g.4, ACA-2350); the phone's `ViewSegment` and `ChoiceChip` rows of
two to four options; "tabs in a segment" in the Control radius role.

Replaces the accent-soft + segment-lit-edge selected state (L14).

## 5h. Oversight (`apps/oversight/oversight`)

The authorities' command centre is a sibling of the console and the ops console: the same stack,
tokens and components. What is its own:

- **A person is shown with the shared avatar** (`PersonAvatar`): their approved portrait where one exists,
  otherwise their drawn character from a stable seed. Never initials, never a grey circle. Initials are only
  for a tile that is not one person: an office, a household, an academy or an authority without a crest. A
  child never appears by name or picture; a named record shows only inside an approved request view.
- **An authority's brand is one colour and a heading face**, turned into tokens by the theming
  package. Status chips, the privacy marks ("Fewer than N", "Hidden", "Too few to show a rate"),
  the focus ring, map data colours and the Assistant's mark keep the Academorix colours in every brand.
  A data mark (bar, ring, line, chart series, progress) inside a white-labelled authority takes the authority's
  colour or its band's status colour, never the Academorix lime (design lane, 16 Nov).
- **Wall mode** (the command centre on a large screen): the same KPI, notice and list parts at a
  larger size, nothing under 18px, no control that needs a pointer besides the way back.
- **Words of a jurisdiction** (licence, inspection, case, warning, the band words, area and office
  names) come from the authority's profile, never from a screen or the catalogue
  (`apps/oversight/oversight/AGENTS.md`).

## 5i. Mobile: the look

Owner, 15 and 16 Nov 2026; the revamp built from it was approved by the owner as one unit on 20 Nov. Applies to
`apps/academorix/mobile` only; every other rule in this file still holds there. Plan and pieces:
`cbc6fc6270:docs/plans/mobile-revamp-map-2026-11-16.md`, `cbc6fc6270:docs/plans/mobile-kit-guide-2026-11-17.md`.

- **MUST** Colour. The programme colour of a session, team or child may also tint (a) the hero poster that opens a tab
  root or the first screen of a flow, (b) a tone pool behind the top of a screen, (c) a face's ring, a stripe on a row
  and a media stage's ground. Academy-wide things take the accent. The poster and the pool are artwork (the gradient
  exception). The accent stays the one action colour: one accent action per screen, never white. A deep poster ground
  comes from a token per programme, never from a colour written in a screen.
- **MUST** Pieces. Shared components only: `HeroPoster`, `ToneGlow`, `MediaStage` (with `GlassTag` and `Sticker`),
  `PhotoCard`, `StripeRow`, `StoryRing`, `LivePulse`, `CountUp`, `ProgressRing`, `SpeedBars`, `Rise`, `SuccessTick`,
  `CodeField` and `CodeDisplay`, `ProductLockup`, `ExternalMark` and `ExternalLink`, `IllustrationPanel`, `Face` and
  `AvatarGroup`, `PressableScale` (`apps/academorix/mobile/src/components/ui`, `components/brand`, `lib/motion.tsx`). No screen draws
  its own. A glass tag may sit on a picture (floating chrome on media).
- **MUST** Motion. Entrances (`Rise`), counts, rings and bars play once. Loops only for live (the live pulse), a story's
  or clip's progress, and loading. At most one halo per screen. A counting number is a whole number that is not money:
  money never animates; amounts and prices are plain text. Reduced motion shows the settled state at once.
- **MUST** Calm screens. Safeguarding, medical, incident, concern, document signing, account deletion and security
  screens take no poster, no tone pool, no `Rise` and no `CountUp`; their only motion is loading and the success tick.
  Typed and shown codes there use the calm variants. `apps/academorix/mobile/src/components/ui/__tests__/calm-screens.test.ts` fails if a listed
  calm route imports a banned piece.
- **MUST** Always dark. Story, highlights, live video, camera and scanner screens are dark whatever the device theme.
- **MUST** Children and pictures. A child is shown as the drawn character (`PersonAvatar`; never initials, CTO 27 Nov), never a bundled photo. Staff show
  the approved official photo with the verified mark. A picture of a person that is personal or special category (a
  receipt, a pickup photo, a private message picture, an incident photo, a story) is never written to the disk image
  cache.
- **MUST** Product lockups (Pay, Studio, Shop, Showcase by Academorix) come from the brand artwork only; until those
  files exist `ProductLockup` draws the wordmark alone with the lockup's name as its accessible name.

## 5j. Written exceptions to the one-UI rule (AGENTS.md rule 11)

Rule 11 says every screen, email and PDF uses the brand package, HeroUI / HeroUI Pro on web and HeroUI
Native on mobile. These are the only written exceptions; anything else is added here first.

- **The screen embedded in Shopify's admin (design lead, 18 Nov 2026).** An app that opens inside another
  product's admin must look like that admin. The embedded screen of the Shopify app
  (`packages/integrations/shopify/academorix-app`) therefore follows **Shopify's own kit**: Polaris web components with
  App Bridge, Shopify's tokens and spacing, Shopify's patterns for the page header, the banner, the empty
  state and the save bar. It means Shopify's components, not a hand-made set and not HeroUI restyled to
  look like them. What stays ours: the words (every string comes from the catalogue and is translated), the
  accessible labels, the privacy rules, and the one main action per view (decision 6). The exception covers
  that embedded screen only: the connect hand-off page on our own site, the Website editor's widget pages
  and everything else keep the stack above.
- **Public academy sites: library-free** (CTO 27 Nov 2026; ACA-972 closed as superseded). The sites
  (`apps/sites/sites`, the v3 renderer) use no HeroUI and no Tailwind: page weight and no extra hydration. They
  still meet rule 11, because their look comes only from the brand package's theming:
  `@academorix/theming/site`, its tokens and compound CSS (ACA-989, ACA-991). A part the sites need is
  added there, never drawn sites-local.
- **Public academy sites: the holding page** (Website → Visibility, 27 Nov 2026). A site that is not live (coming
  soon, password, maintenance) answers every path with one page: the academy's own frame (header with its logo and
  name, the language menu, the footer) around one state block (`st-state`, the not-found page's block) holding the
  academy's sports as the eyebrow, the mode's title and one line, then the mode's part: coming soon shows "Notify me
  when we open" as the site's own question form in its section look (the code step and "done" in place on
  `/contact`; a page that may not load the security check shows a button to `/contact` instead); password shows one
  password field in the one field look and one `st-btn`, a plain POST to the Worker with the refused try as a
  warning notice; maintenance shows the end time in the academy's zone. The contact details are plain links (numbers
  left to right). Never indexed. No new compound: the kit's classes only; every word from the catalogue
  (`frame.holding.*`, fifteen languages). In the console the four modes are radio cards with one line each
  (`/website/visibility`), saved behind a confirmation that names the mode.
- **Public academy sites: navigation as plain links** (decision 3, lead 17 Nov 2026): the header, the language
  menu and the filter chips stay plain links in plain markup (they must work without script and be read by
  search engines), styled by the C look; controls that change state are plain elements drawn by the
  `@academorix/theming/site` compounds, never a component library.

## 5k. Product apps on a path

A product that leaves the console to keep the console small (owner, 28 Nov 2026; CTO ruling, ADR 0079 and its
amendment of 28 Nov 2026) becomes its own app on a path of the same host, on every console host. To the person it is
still the console. These rules hold for every product app on a path, the same way; every other rule in this file
holds there too.

| Product | App | Path | Design canvas | Catalogue part | Shared-parts list |
| --- | --- | --- | --- | --- | --- |
| Venue | `apps/venue` | `/venue/*` | `venue-canvas` | `venue` | `apps/academorix/docs/src/internal/standards/aca-2653-shared-parts.md` |
| Website editor | `apps/website-editor` | `/website/*` | `sites-canvas` | `website` | `apps/academorix/docs/src/internal/standards/website-editor-shared-parts.md` (W1) |

A new product app joins by a row in ADR 0079's table (the rule for adding a prefix is there) and a row here, in the
same change; nothing below is rewritten per product.

- **MUST** One look with the console. The same brand package (`@academorix/brand`), the academy theme from
  `@academorix/theming`, the same fonts, the same stack (section 2: `@stackra/ui` base components themed by the
  same bridge, HeroUI v3 and HeroUI Pro), light, dark and right to left. Its screens are built from its design
  canvas (the table above), and where a board and this file disagree, this file wins. A product whose editor's
  result is a whole surface keeps that editor's frame, top bar and behaviour (the Website editor: 5d); the folded
  rail beside it follows the product's shell boards (`sites-canvas` `Rail` and `Main`).
- **MUST** The console's shell. The rail (`Rail`, folded to icons on the product with its item marked as current),
  the slim top bar with the breadcrumb, the scope switcher in the rail head (5g.3), the lock screen ("Lock screen
  (console and Ops)") and the states (empty, loading, error and no access, 5g.7 and 5g.8) look and behave as in the
  console. A way back to the console sits in the rail head (the academy's lockup), and each console item in the
  rail is a full-document link to the console.
- **MUST** Shared parts come from a package, never a copy. A part two apps draw lives in `@academorix/web-ui` (it
  may say "Academorix") or `@academorix/console-kit` (product-neutral, no router or API), or in the named shared
  package (`@academorix/logic`, `@academorix/theming`, `@academorix/api`); a part only one product draws stays in that
  product app. No app imports another (`apps/academorix/console`, `apps/venue`, `apps/website-editor`). A part that is still in
  the console moves to the package first, in its own commit, and the console switches to it. The product's
  shared-parts list (the table above) names every part, file by file, before its views move.
- **MUST** One rich-text editor everywhere (CTO ruling, 28 Nov 2026): the platform `RichTextEditor` (today
  `apps/academorix/console/src/components/platform/rich-text`, built on HeroUI with no editor library) with the toolbar by use
  (5g.6). A product app that needs it takes it from the shared package it moves to, never a copy, and never a second
  editor: no tiptap or ProseMirror, no HeroUI Pro `rich-text-editor`. What a product needs beyond it (the Website
  editor's news post: pictures and embeds) is added to that one editor, behind its capabilities, for every surface.
- **MUST** Words from the catalogue, in the product's own part (`locales/<lang>/<part>.json`, 15 languages: Venue
  `venue.json`, the Website editor `website.json`), never from the console's catalogue and never in a component.
- **MUST** The console links out with "Open <product> →" entries: "Open Venue →", "Open Website editor →" and, for
  a part of a product with its own address, its own words ("Open Website widgets →" to `/website/widgets`). An entry
  sits in the place the product's nav item, settings card or link had (Venue: Today rail, Schedule; the Website
  editor: the Settings → Website card, the old-page notice on Settings → Website and Branding, the Teams page, the
  settings registry and the connect page's "Manage") and in ⌘K. It is a plain link with the product's icon, the
  words and the arrow ("Action links and the new-tab mark"), never colour alone. It opens in the same tab with a
  full-document load (⌘-click opens a new tab, as browsers do), never a client-side navigation; any other path the
  console turns into a link (the notification inbox, ⌘K results, help links) is checked against the product
  prefixes and becomes a full-document load the same way. It shows only when the server opens the product's area,
  module or flag (Venue: `facilities.view` and the `facilities` module; the Website editor: the `website` area with
  the `sites.builder` flag, widgets with `sites.widgets`); the console never recomputes the permission. In the
  desktop app it opens the system browser and carries the new-tab mark, until the desktop shell can host the
  product.
- **MUST** The product's look stays in the product. No product code, route, string or dependency stays in the
  console bundle (ADR 0079 guards, one row per product); the console keeps only the entries, the old addresses as
  full-document redirects (`/teams/website` → `/website/teams`), a `<prefix>/*` stub and the sign-in round trip
  (`/sign-in?next=/venue/…`, `/sign-in?next=/website/…`). A page the product links back to the console with, such as
  the connect approval page (`/connect/:platform`), stays a console page.
- **MUST** Leaving a product for the console is a full-document load. A product with work not yet saved keeps the
  browser's leave warning (`beforeunload`) until the save lands, as well as the in-app ask of section 5 "Confirming
  (one rule)"; a product that holds a server-side session open (the Website editor's site preview) ends it on
  `pagehide` and on sign-out.
- **SHOULD** The product's wall view (Venue: `/venue/wall`) follows Oversight's wall rules (5h): no shell, nothing
  under 18 px, no control that needs a pointer besides the way back.

## 6. Copy

Plain, short, sentence case. Say what happens and what to do next. Sport words from `sport(key)` /
`terminology()`; level words ("Branch") from the scope tree, never hard-coded.

- **MUST** "You" and "your" for the person; "we" only when the product does something for them ("We email you a
  link and a 6-digit code").
- **MUST** One sentence, then one action. A notice is never a paragraph.
- **MUST** A button says what it does (5g.4); never "OK" or "Submit".
- **MUST** An error says what is wrong and how to fix it: no apology, never a code alone.
- **MUST** Name a thing for what it is, never for the mechanism ("Overdue reminders", not "Dunning policy"); name a
  page for what it holds, in one to three plain words.
- **MUST** A switch reads true when it is on ("Offer autopay", never "Disable autopay").
- **MUST** One word, one meaning (billing is what an academy pays Academorix; families get invoices). Write "and",
  not an ampersand.
- **MUST** No emoji, no exclamation marks, no em dashes, no filler, no lorem ipsum. Sample data is fictional, with
  `.example` addresses.
- **MUST** A promotion never carries a child's name.
- **SHOULD** Assistant wording follows `apps/academorix/docs/src/internal/standards/ai-voice-and-tone.md`; Arabic terms follow
  `apps/academorix/docs/src/internal/standards/arabic-glossary.md`.
- Formats (numbers, dates, money, plurals, right to left): 5g.9.

## 7. How it is enforced

- AGENTS.md rule 11 points every agent here.
- Builder agents (`.agents/claude/agents/{console,mobile}-builder.md`, generated into `.claude/agents`) and workflow prompts list this file first.
- Console lint: `apps/academorix/console/scripts/check-platform.mjs` (ratchet, D17), `check-info-icons.mjs`
  (no standalone info icon outside the inline help primitive), `check-pickers.mjs` (no raw select,
  console and operator) and `check-cursors.mjs` (no click handler or hand cursor on a plain element;
  console, operator and web).
- Shared lints, part of each app's `lint`: `packages/academorix/cli/src/core/scripts/check/check-rtl.script.mjs` (physical classes, unmirrored directional
  icons; web, console and every package), `packages/academorix/cli/src/core/scripts/check/check-illustrations.script.mjs` (no hand-drawn `<svg>` outside the
  allow-list), `packages/academorix/cli/src/core/scripts/check/check-state-illustrations.script.mjs` (every full-page state draws a brand illustration
  through the app's state page; console, Ops, mobile, landing, academy sites), `scripts/check-ai-mark.mjs` (no stock sparkle on AI; console and mobile), the corner-class ratchet
  (5e "Radius roles"), and the mobile `check-console-paths`.
- Repository check in CI: `packages/academorix/cli/src/core/scripts/check/check-links.script.mjs` (`pnpm academorix check links`; no outside shortener, no tracking on a
  transactional or auth link, 5g.16).
- Tests: `status-contrast` (every colour pair, both themes, academies), `field-contrast` (field edges, in the theming package), the
  density token test, the axe `a11y` and `a11y-rtl` Playwright projects, the RTL e2e specs at 1440 and 375.
- Budgets: the console bundle budget on every build and the landing Lighthouse budgets (5g.13).
- Checklists in the PR body: `apps/academorix/docs/src/internal/standards/console-pr-checklist.md` (console), `apps/academorix/docs/src/internal/standards/staff-mode-pr-checklist.md`
  (mobile staff mode); `apps/academorix/docs/src/internal/standards/device-checklist.md` per mobile release.
- Review: every UI PR goes through `platform-reviewer` against this file and the spec 051 checklist
  before merge; a new visual pattern not covered here is a BLOCK until this file is updated. A breach of a
  **MUST** is a BLOCK; a departure from a **SHOULD** needs its reason in the PR.
- Design boards follow the same rules as code (the strict rules at the top); a board that breaks one is redrawn.
- New pattern needed? Change this file in the same PR (or first), so the next screen reuses it.

## Change log

| Date | Change |
| --- | --- |
| 1 Dec 2026 | CTO ruling (ACA-2942): the Help Centre has both, per ADR 0083: help.academorix.com shows the public widget (signed out, the bot check, public answers); the signed-in assistant lives in the Help Centre on the academy host and in the console (5e "The shared Assistant widget") |
| 1 Dec 2026 | CTO ruling (ACA-2942): the assistant composer is a named exception to the visible label: a visible placeholder hint plus a programmatic accessible name (`aria-label` / `accessibilityLabel`), no separate visible label (5g.6 "Labels and hints") |
| 2 Dec 2026 | Product names in Arabic (5g.9, ACA-2947; owner, 2 Dec 2026, FIG-88): the AI is «أكاديموريكس AI» in every Arabic text (bylines, chat, launchers, settings, emails, consent texts), the Assistant «مساعد أكاديموريكس», the brand «أكاديموريكس»; replaces the CTO's 2 Dec «ذكاء أكاديموريكس» row and "The name stays Latin" |
| 2 Dec 2026 | One segmented control, Stackra's (owner, 2 Dec 2026, "go" via the CTO; board row "Option B · neutral (Stackra)"): `SegmentedControl` on the web (`@academorix/ui`, HeroUI Pro, ACA-3098) and the phone (HeroUI Native, ACA-3099); a borderless tinted track, one raised thumb sliding 0.22 s, a count as a small badge with only an actionable count in brand green, no lime, no outline, a radio group that mirrors in Arabic (5g.17, rules index). It replaces C1's pill group, the `--segment-lit-edge` thumb ring, C3's bordered group, the L14 segment note, the field look for segments and the theme switcher, and the phone's `ViewSegment` |
| 28 Nov 2026 | Mockup system (owner, all boards approved; ACA-2527): a product frame is one ring and no shadow, the floating tier carries the one shadow (5e "Surfaces" item 5, "Frames"); "Glass, on the floating tier only" replaces "Glass, in three places only": the MUST and MUST NOT lists, the `--glass-*` tokens, the one `glass` utility with its fallbacks, and `pnpm academorix check glass` (5e) |
| 29 Nov 2026 | Help Centre style v2 (owner approved): the help figure replaces the guide frame in articles; the code panel (Night on developer pages, a light well inline); the API method tag and endpoint bar; the numbered step ("STEP n" eyebrow); reading progress in "On this page" (2 "Help centre visuals", ACA-2680) |
| 1 Dec 2026 | Approved English in another language (ACA-3020, CTO): a listed legal or consent key is drawn through `useTn` / `<T>` / `useMarkFallback` (`<bdi lang="en" dir="ltr">` on the web, a nested Text with `accessibilityLanguage` and `writingDirection` on the phone), never with bidi characters in the string; plain `t()` uses counted in `fallback-isolation.json` (5g.9) |
| 1 Dec 2026 | About fact cards (ACA-2945, boards LandAboutToday*, owner-approved 1 Dec): a thumbnail of the brand set per fact, six in a row from 1,200 px on a subgrid, the shield's tick upright in right to left, a Latin name after "و" isolated, the registered name never broken inside its legal form (5e "About fact cards") |
| 1 Dec 2026 | The shared Assistant widget, board fix (ACA-2942, CTO): the public landing is never signed in (public header, the public widget only, "Sign in to continue" as its furthest step); the approve-in-app handoff is drawn on the Help Centre signed in on the academy host; boards in all four Paper / Night and English / Arabic combinations (5e) |
| 30 Nov 2026 | The shared Assistant widget (ACA-2942, owner): one launcher per host (floating on the landing and academy sites, the top bar in the console and Ops, the header on the phone), one panel anatomy, seven states (closed, open, page context, streaming, approve in the app, error, offline), the signed-out rules and the page-context limits; boards in `apps/academorix/docs/src/internal/product/design/ai-widget` (5e) |
| 30 Nov 2026 | Second step under the CTO ruling (ACA-2901 vs ACA-2765, ACA-2763 r1): the choice lists exactly the factors the account has and the server will accept for this action (`emailCode` for a "Confirm it's you", `emailCodeUnlock` for the lock screen); the console no longer always lists "Code by email"; the lock screen's emailed-code escape for a passkey-only member, whatever the flag (audited, rate-limited, always told, "This wasn't me" only with the flag on); operators never; **Sign out** always on the lock screen; the passkey lines stay the one shared map (ACA-2765) |
| 30 Nov 2026 | Floating sub-nav pill (landing) and mega-menu tiles (ACA-2939, CTO decision with the owner; design first, the board before the build): the header is one glass bar with one bottom hairline and dark glass in dark mode; the sub-nav is a centred floating glass pill (switcher, links, Help; filled current chip; pinned on scroll with anchor offsets; a chip row with the switcher pinned on phones; RTL mirrored), with the one merged glass block as the fallback; mega-menu tiles are neutral with a `mark` pictogram, only the current page lime with an Ink pictogram, one hover and one current look, one tile size per column, no black bands in dark (5e; rules index; the top-stack seam rule and 5g.2 "Landing layout" now name the pill) |
| 1 Dec 2026 | System status banner (ACA-2938): `status` goes second in the app strip (it joins `STRIP_ORDER` with the console build), seven states on the console strip and the phone banner, the localised line per stage in fifteen languages (`status.banner.*`), the posted title as secondary text only; boards on signin-canvas (5e "System status banner") |
| 1 Dec 2026 | Contact "Where we are" is the night-flight map (ACA-2941, board ContactMap B, owner approved with the CTO's go): the route from the visitor's time zone to our office in Dubai, marks for Dubai and Doha only, the instruments as a description list, motion once on first view, the local-options line under "Where we work" (5e "Contact 'Where we are': the night-flight map"; rules index) |
| 30 Nov 2026 | Email-unlock notice (ACA-2901 f4, CTO): an unlock or step-up with the emailed code by a member with a passkey or an app is audited and told by email and inbox with **This wasn't me**, whose page (`/security/wasnt-me`) ends every session after a fresh second factor and stays on its confirmation; behind `identity.emailStepUpForEnrolled` ("Lock screen (console and Ops)") |
| 30 Nov 2026 | Ops never offers "Code by email" (ACA-2901 f3, CTO): Ops lists it only when the server's factor answer (`emailCode`) allows it, never for an operator; the console still always lists it; an operator with no other way sees "Ask another operator for help", never an empty choice ("Lock screen (console and Ops)") |
| 30 Nov 2026 | Second step (ACA-2901, CTO): never a passkey by itself, "Use another way" on the lock screen and every console and Ops "Confirm it's you" names each factor (Passkey, Authenticator app, Backup code, Code by email, the last always), a passkey that ends returns to the choice; one shared `SecondFactorPanel` ("Lock screen (console and Ops)"); ACA-2707's fallbacks kept on top (a failed passkey in plain words, backup codes beside a passkey, Ops's "Can't use any of these?" under the choice) |
| 29 Nov 2026 | Base components aligned with ADR 0052 (CTO follow-up, ACA-2857): the console copies the Stackra components it needs, one at a time, each with a `NOTICE` (ADR 0052 decision 3), and never depends on `@stackra/*` (decisions 2 and 4); section 2 "Base components" and section 3 step 2 rewritten, the rules-index rows, the stack table row and the sources-of-truth line agree, and the heading's anchor is now `#base-components-copied-one-at-a-time-console-adr-0052-decision-3`; ADR 0071 stays Proposed and taking Stackra as a dependency (path B) stays the owner's call |
| 29 Nov 2026 | Owner-approved patterns (ACA-2856 to ACA-2860; one combined change, ACA-2858 carries it, with ACA-2857, ACA-2859 and ACA-2860): the desktop window chrome, with one title bar, tabs, History and the History menu, and Names hidden (section 4); DH-0090's "app tabs after launch" superseded by ACA-2858 (the hub record is outside this repository); Pinned and Recent in the rail, Back and Forward by surface and ⌘K Recent shared with the rail (5g.3); one context menu from the command registry (5g.4 "Context menus"); What's New and App updates (section 5); the toast, page-load and loop rules each gain one written exception (5e, 5g.5, 5g.8, 5g.11). CTO rulings of 29 Nov applied: (1) ⇧⌘N is Move to a new window, "Open schedule in a new window" has no key; (2) the sidebar toggle is ⌘B and `[` outside a field, everywhere; (3) rail items use ⌘ click and the context-menu order, ⌘↵ only in the History popover; (4) History is ⌘Y on macOS and Ctrl+H on Windows and Linux; (5) update thresholds are the latest version and the minimum supported version; (6) the desktop Update required page uses the `onboarding` drawing and writes "87%"; (7) "Clear history" in both places, no ellipsis, no confirmation, with an Undo toast; (8) pins are typed ids `{kind, id}`, never names, up to 12, planned for the ACA-2858 build; (9) the Desktop shell feel title-bar bullet points at Desktop window chrome and the ACA-2858 build rewrites the Tauri mechanism for Electron; (10) context menus are copied under ADR 0052, not a wrap of `@stackra/ui` (ADR 0071 is only Proposed), and the phone uses the platform's own menu; (11) Windows draws its own caption buttons, which are not mirrored in Arabic, and the macOS window buttons never move; (12) Back and Forward stay in every web top bar and History is desktop-only; (13) the rules-index links to 5f use `#5f-owner-decisions-on-every-surface-13-14-and-15-nov-2026` |
| 30 Nov 2026 | Connected apps on the phone also lists the linked chat channels (name, hint, the person's switch in words, Unlink behind the destructive confirm), after the apps under "Chat channels" (5e, ACA-2726 D2) |
| 30 Nov 2026 | Passkey failures (ACA-2765): a code is offered only when the account has one (`canUseCode`), the server's passkey refusal never offers one; one shared map of the browser's errors to plain words for every app (closed or timed out, another Academorix address, already on this device, can't use passkeys, no passkey here, generic), a cancel announced as `status` and a failure as `alert`; every failure reported value-free (`passkey.client_failed`) and as a Sentry breadcrumb ("Lock screen (console and Ops)") |
| 30 Nov 2026 | Backup codes for every account (ACA-2764): the "Backup codes" row on Sign-in and security (count, nudge at 2, confirm, shown once) in the console and the app; Ops's gate asks for a second factor and backup codes before it opens (board AuthSetup) ("Lock screen (console and Ops)") |
| 29 Nov 2026 | Cards inside outside assistants (MCP Apps): four Stackra-parts cards (KPIs, table, chart, approval preview without controls), the console's look, light + dark + RTL from the host, a strict CSP, only the tool's own result (5e, ACA-2727) |
| 29 Nov 2026 | SSO-aware connections and step-up on the OAuth consent screen: the "sign in again" state page (through the academy's or organization's identity provider, or simply again), the confirm-first notice and "Confirm it's you" before Allow, the lifetime in hours (5e "Connecting an outside app", ACA-2715) |
| 29 Nov 2026 | Connector grants v2: the area scope labels and the "academy changed" refusal on the OAuth consent screen, and the owner-only "Outside assistants for staff" switch in Sidekick settings → Academy (5e "Connecting an outside app", ACA-2716) |
| 29 Nov 2026 | The morning brief: the settings card in the Sidekick settings' Me tab (switch, time, where it goes, channels disabled with the server's reason) and `/ai/brief/stop` as an auth frame card with one button (5e, ACA-2736) |
| 29 Nov 2026 | Approval controls in chat apps and the email approval page: Approve, Change and Cancel per channel form, fixed lines for typed text and refused buttons, a held preview approves in the app, and `/ai/approve` as the `ApprovalCard` in the auth frame with the link's one button (5e, ACA-2724) |
| 29 Nov 2026 | Help Centre Assistant: one place in the search dialog ("Ask the Assistant, help pages only" with the typed words), the answer view with its cited pages and source numbers, no answer without a cited page, no entry point while off, no vote buttons (section 2, ACA-2732) |
| 29 Nov 2026 | Channel previews: one kit for the plain channel form of every answer part (WhatsApp buttons and lists, Telegram keyboard, Apple list picker, the email kit), first names only, provider limits; the Settings > AI preview on the stage with no controls (5e, ACA-2731) |
| 29 Nov 2026 | SSO-aware connections and step-up on the OAuth consent screen: the "sign in again" state page (through the academy's or organization's identity provider, or simply again), the confirm-first notice and "Confirm it's you" before Allow, the lifetime in hours (5e "Connecting an outside app", ACA-2715) |
| 29 Nov 2026 | Connector grants v2: the area scope labels and the "academy changed" refusal on the OAuth consent screen, and the owner-only "Outside assistants for staff" switch in Sidekick settings → Academy (5e "Connecting an outside app", ACA-2716) |
| 29 Nov 2026 | Linking a chat to the Assistant: the `/link/chat` page on the sign-in host (the `AppConsent` card with the chat, the session's academy, the WhatsApp phone check, the code view and the step-up view; gone links as state pages) and Connected chats with Remove on console and mobile (5e, ACA-2718) |
| 29 Nov 2026 | Connecting an outside app: the OAuth consent screen on the sign-in host (client and its address, the session's academy, a switch per scope, what it can never do, how long, Cancel and Allow; refused links and a closed academy as state pages), board `AppConsent` (5e, ACA-2714) |
| 30 Nov 2026 | Apps store app page r5 (ACA-2605, CTO ruling): every plan of an app page's price card offers exactly one primary action: Ask for it on a priced plan while paid apps can't be charged, Add to your academy everywhere else, free connections, included plans and plans that need a higher one among them ("It shows what your plan gives you and how to set it up." under it); a connection's hand-off opens its console page (`storeConnectionTarget`); a Coming app has neither (5 "App page parts", "App install hand-off") |
| 30 Nov 2026 | Integrations hub r4 (ACA-2609, CTO ruling): every directory card stays the link to its provider's page, named by the provider and its status, and now described by its category and "In the app" line (`aria-describedby`), so the link's name no longer hides what the card shows; the card's 0.98 press eases with its background (5 "The integrations hub") |
| 30 Nov 2026 | App tile corner role (ACA-2606 r3, CTO ruling): `--radius-app-tile` (22.5 %, the boards' squircle) is the one corner outside the four roles, with when it is used and when never; the console writes it only as `rounded-app-tile` inside its tile component (`DrawerAppTile`), which the install drawer's head now uses in place of the 6 px surface corner (5e "Radius roles", 5 "App icon tile", "App install hand-off") |
| 30 Nov 2026 | Apps store app page r3 (ACA-2605, CTO ruling): while paid apps can't be charged (`ADD_ON_BILLING_READY` off) the store never offers what the console refuses: no Install on the add-ons shelf or the price card and no invoice line; the price card keeps the amount, says plainly that paid apps are coming and offers Ask for it, which opens the request dialog with the app's name (5 "Apps store patterns", "App install hand-off") |
| 30 Nov 2026 | Integrations hub r3 (ACA-2609, CTO ruling): every hub tile and directory card links the connection's own page `/integrations/<slug>` (the drawing's tiles for a pointer, out of the tab order); "Not in the list" (`integrationsReach`) back as a fourth section, each box drawn only where true (Zapier and the developer API while Live, writing to us where the store's request slab is not served) (5 "The integrations hub") |
| 30 Nov 2026 | Integrations hub (ACA-2609, boards AppsStoreHub v94): drift and connect around the 3D A with all 18 connections (solid tiles, a solid line and lime dot for Live, a dashed line and the Coming chip for Coming), transform-only motion that stops on hover, focus, off screen and under reduced motion, with a Pause animation button; status from the one source (the connection and its app); the directory "Every connection, by what it does" with "In the app"; the store's request slab; partner tiles for Marketing's "Works with" (5 "Apps store patterns") |
| 30 Nov 2026 | Landing Apps page (ACA-2608, boards AppsStoreLanding and AppsStoreLandingPhone v94): the intro with the app shelf and its total from the price book, the three cards with catalogue fragments, the works-with strip and the store band, every store link under the store's switch and in the Product menu (5 "Landing Apps page") |
| 29 Nov 2026 | Apps store request (ACA-2607, boards AppsStoreRequest v94): the empty search's result surface with the apps and plans tile and the category chips, the request dialog (560 centred, a bottom sheet on phones) with which tool, what it should do, the email to answer and the academy from the session with Remove, the lime Send, the sent line; opened from the empty search, the header, the footer, the slab and `#request` (5 "Apps store patterns") |
| 29 Nov 2026 | Apps store app page (ACA-2605, boards AppsStoreApp v94, example Own domain): header and breadcrumb, head with the fact chips, the price card (price book amount for the chosen plan, Add to your academy with the id only, no price card on a Coming app, no partial-month amount in the store), gallery (poster, fragments, captured screenshots per language and theme), reads / changes / never, if you remove it, questions, an empty reviews row with no numbers, related apps, and the side column with price by plan, works with, who processes its data and before you add it; a store card with an Install links its name to the page (5 "Apps store patterns") |
| 29 Nov 2026 | Apps store category page (ACA-2604, boards AppsStoreCategory v94): header with the category menu and search, breadcrumb, banner with fact chips, the works-with chips, price segment and sort picker, the card stage, also useful, the rules panel; category cards link to their page (5 "Apps store patterns") |
| 29 Nov 2026 | Apps store patterns (ACA-2603, CTO ruling 1, boards AppsStore* v94): the app icon tile (one family of 25, `--radius-app-tile` 22.5 %, bars from 40 px), the works-with item and strip, the store app card, spotlight and category card, the app page parts, and the integrations hub beside the install hand-off (5 "Apps store patterns"; Radius roles) |
| 29 Nov 2026 | App install hand-off (ACA-2606, boards AppsStoreInstall and AppsStoreInstallPhone): the store's Install links to `<console>/apps/<appId>` with the id only; the 560 install drawer with Academy, Access, On, the server's quote, Add or Send request, and the next step after install (5 "App install hand-off") |
| 28 Nov 2026 | Coach Studio on the approved canvas: the `StudioPage` hub frame and its section tabs, the Studio no-access state, editors as a focus modal over Studio, mode tabs as links, the header order and More menu, the offline and read-only save chips, zoom as one button group, counts on panel tabs, the plan and drill library frames, the comments head (Coach Studio v2) |
| 28 Nov 2026 | One rich text editor in every product app: the platform `RichTextEditor`, no other editor library (TipTap, ProseMirror, HeroUI Pro's TipTap-based `rich-text-editor`); website news posts moved onto it (CTO ruling on FIG-88, ACA-2643; 5g.6, rules index) |
| 28 Nov 2026 | Product apps on a path, for every product app: the table of apps (Venue at `/venue/*`, the Website editor at `/website/*`, ADR 0079 amendment), the "Open <product> →" entries and the links the console turns into full-document loads, shared parts from a package never copied, one rich-text editor (the platform `RichTextEditor`, CTO ruling 28 Nov) named in 5g.6 too; 5k's anchor is now `#5k-product-apps-on-a-path` (5k, section 2, 5d, "Action links and the new-tab mark"; the Website editor move, ACA-2653) |
| 28 Nov 2026 | Product apps on a path of the academy host (Venue at `/venue/*`, ADR 0079): the console's look, shell and states, shared parts from `@academorix/web-ui` / `@academorix/console-kit` never copied, the console's one "Open Venue →" entry (5k, section 2, "Action links and the new-tab mark"; ACA-2653) |
| 28 Nov 2026 | Console no-growth rule until 16 Dec 2026: a train that grows the console total cuts as much in the same train; no budget number or tool changed (5g.13; CTO, ACA-2653) |
| 29 Nov 2026 | Second factor (ACA-2707): "Use another way" lists every enrolled factor from the server after the first factor, one shared `SecondFactorPanel` / `OtherWays`; a failed passkey in plain words (another Academorix address, no passkey here, generic) with its error name reported; Ops "Can't use any of these?" opens operator recovery; operator enrolment shows the backup codes once before the gate opens ("Lock screen (console and Ops)") |
| 29 Nov 2026 | CN-1a (lead 19 Nov): a stripe reads `mark`, never `keyline`; the console rail, flyout, settings and modules lists drop their keyline start bars (a class the theme never defined, so they drew nothing) for the selected look, and the Two-level strip adds the corner mark (5g.1 colour roles, ACA-953) |
| 28 Nov 2026 | Landing layout: the sub-nav under the header in the one sticky stack, two hero types (immersive only on home, AI, Studio, Sites and Enterprise), Night and Volt bands always inset with equal gaps, standard section rhythm (5g.2, ACA-2610, from ACA-2532) |
| 29 Nov 2026 | Academy websites: choices are real radios in their labels, radio lines and choice cards in one look (44 px, the shared chosen look and the dot, switched-off ones never press) (5g.6, SITE-T28, ACA-2652) |
| 27 Nov 2026 | Owner test round: the selected / current ring is an accent tint (`--lit-edge`, `--segment-lit-edge`), never a dark or neutral line, on every segmented control and the rail's current item (5e States, C2); a colour preset keeps the segment pair, its ring and the focus edge (the segmented control part is replaced by 5g.17, 2 Dec 2026) |
| 27 Nov 2026 | Owner test round: a closed passkey prompt is not an error, sign-out ends on sign-in with a toast (5g.8); the page behind an overlay never moves (5e Overlays); "Your settings" open to every member, academy settings decided by the server (5e "Settings, split in two") |
| 28 Nov 2026 | Full-page states always carry a brand illustration through the app's shared state page (heading, one line, actions), decorative, light + dark + RTL, no new art; the nearest-drawing table; `check-state-illustrations` (section 5, owner request) |
| 28 Nov 2026 | Sign-in by realm, round 4: the custom domain's return page, an organization's academies on its panel, and single sign-on only for an organization's members with the owners' break-glass passkey (5e "Sign-in by realm") |
| 28 Nov 2026 | Sign-in by realm, round 3: the band's share is computed by `@academorix/theming` (at most 36 / 45 %, the largest that keeps foreground and muted text at 4.5:1), the top bar says "<name> members" or the authority's host, "Powered by Academorix Oversight" for an authority, the passkey hint sits under the passkey button, "Try again" shows it is busy and "Change" is named "Change email" (5e "Sign-in by realm") |
| 28 Nov 2026 | Sign-in by realm, round 2: an unreadable context is "try again" with no way in (never the platform's page), no kind named while the realm loads, the organization and authority band in the realm's colour, the authority lock-up (short name over full name, endorse face), the single sign-on step's read-only address with "Change", the organization's two hints, "Get the desktop app" and the hand-off's checks (5e "Sign-in by realm") |
| 27 Nov 2026 | Sign-in by realm: the realm decides the page (academy, organization, authority), the art panel with "Powered by Academorix", officials never get a password, the unknown-host page, the single sign-on failure and the hand-off (5e "Sign-in by realm", ADR 0056) |
| 27 Nov 2026 | Sources in AI answers (source numbers, the Sources list, clip sources, the "No source" marker) and the AI provider screens (Ops switch, an academy's write-only key); boards in `apps/academorix/docs/src/internal/product/design/ai-sources` (ACA-1399) |
| 27 Nov 2026 | One lock screen for the console and Ops: never prompts by itself, routes unmounted while locked, passkey first with "Use a code instead", a cancelled passkey is a muted line, locks by hand, on idle and in every tab ("Lock screen (console and Ops)", 5g.14) |
| 27 Nov 2026 | Academy websites: a consent line is the checkbox's own label, unticked, a 44 px target, the policy link underlined (5g.6, SITE-T27, ACA-1022) |
| 27 Nov 2026 | Academy websites: a select is the phone's own picker in the one field look (5g.6, SITE-T26, ACA-1019) |
| 27 Nov 2026 | Academy websites on the kept renderer: motion tokens by name, no control scales, more contrast and forced colours in a media-linked sheet (5g.11, SITE-T32, ACA-1044) |
| 28 Nov 2026 | Processing location: "Analysed on secure servers in the EU" (or US) from the server's `processedIn` beside every video analysis output (match review, results, who is who, family summary, highlight reels, skills, trial day, assistant answers from the `processed_in` block, the summary draft), only from a succeeded run in the EU or the US; the stored place is named Qatar (Doha) (5e "Processing location") |
| 27 Nov 2026 | Sample results: the notice in assistant answers from the server's `sample` block; a sample never reaches progress, cards or Coach Studio, and the action says so (5e "Sample results") |
| 27 Nov 2026 | Sample results: the "Sample result" notice on every surface that shows video analysis output the server marks `sample` (5e "Sample results") |
| 26 Nov 2026 | Component language (C, the ledge): C1 to C10 in one table under 5g.4, each rule in one line with the section that holds it and its date (ACA-1783) |
| 26 Nov 2026 | The landing's top stack (banner, header, sub-nav: one controller, fixed order, transform-only hide with hysteresis) and its adaptive glass by section tone (5e "The landing's top stack", ACA-2449) |
| 26 Nov 2026 | Landing navigation: another page opens at its top before paint, section links scroll smoothly below the stuck stack, a 160 ms cross-fade of the main content only, focus to the new `h1` (5g.3) |
| 26 Nov 2026 | Every product picture on the landing answers a press, captured or hand-built; local state only, reset after 20 s idle; a picture that cannot answer is drawn without controls (5e Frames, ACA-2302) |
| 26 Nov 2026 | One link rule (owner, 23 Nov): public links through the short-link engine, secret or personal links as untracked expiring codes, files as signed URLs, no outside shortener, `check-links` in CI (5g.16, ACA-2146) |
| 26 Nov 2026 | Email frame: one surface on phones, one card on desktop, compact header with no band, no dark block in the light scheme, short button fallback (5g.12) |
| 26 Nov 2026 | The ledge is the Primary's alone; switchers, pickers and segments take the field look and the selected look (5g.4, ACA-2350; for segments replaced by 5g.17, 2 Dec 2026) |
| 26 Nov 2026 | Help centre visuals: one 16:9 guide frame (picture, console, phone, play disc) on every help page type; the visual list and Popular / New in one data file (2 "Help centre visuals", ACA-2351) |
| 22 Nov 2026 | Link-preview cards: absolute `og:image` per host, 1200 x 630 PNG with size and alt, one per language, smoke-checked (5g.15) |
| 14 Nov 2026 | Stacked items never touch: 4 px between items, 6 px panel padding, selected never looks like hovered (5e) |
| 14 Nov 2026 | Where a menu opens: one placement per kind, mega menus dock to the header, bottom sheets on phones (5e) |
| 14 Nov 2026 | 5f: owner decisions on every surface (no annotations, route drawers, KPI tiles, one rich text editor, staff photos, realistic imagery, AI that leads, flip card, the public header) |
| 14 Nov 2026 | Every interactive element has every state, built from the kit or the shared pressable (5e) |
| 14 Nov 2026 | Overlays: every drawer, dialog and focus modal dims the page; side panels that work with the page do not (5e) |
| 14 Nov 2026 | Frames: one set for showing the product (browser, desktop window, iPhone, generic Android, tablet, email, stage, none) (5e) |
| 14 Nov 2026 | 5g: every shared rule in one place, tagged MUST / SHOULD / MAY, with the highlight marker, hero on phones and carousel rules |
| 14 Nov 2026 | One picker, chosen by case, with every state (section 5; replaces "always the searchable picker" of 11 Nov); segments are two to four options |
| 14 Nov 2026 | The rules index at the top; 5e rules get their own headings; 5f duplicates point to one place |
| 14 Nov 2026 | On recommendation: press and hover on `--press-scale` and `motion-quick`; no info colour; full-height phone drawers for forms; three layers, two visible; toasts bottom centre; mobile `GlassSurface` (tab bar included); "optional" stays a SHOULD. Frames: iOS 26 chrome inside the iPhone frame, frame polish |
| 14 Nov 2026 | Safe areas measured (59 / 34 pt, Android 24 / 16 dp) and the scroll edge effect, in the app and on every phone board |
| 14 Nov 2026 | Real people, never stand-ins: official photos and cast avatars everywhere we show or design, no grey bars or generic person glyphs (5e Frames, index) |
| 14 Nov 2026 | Highlight marker: the word on the lime is graphite in both themes (found while building the Brand System) |
