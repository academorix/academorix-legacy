# Academorix AI, the shared widget: design boards (ACA-2942, 2026-11-30, fixed seven times 2026-12-01)

The board for item 2 of ACA-2942: one Academorix AI widget for the landing, the Help Centre, the console, Ops and the
phone app (academy sites follow the landing's row for the launcher; their own board comes with item 5). It shows the
seven states the owner asked for (closed launcher, open, page-context chip, streaming, the approve-in-app handoff,
error, offline), Paper (light) and Night (dark), English and Arabic (right to left), desktop (1440 px) and 390 px.
Same format as `docs/design/ai-sources`: each `*.dc.html` is one artboard in the canvas's Design Component format (it
needs the canvas runtime, `support.js`, to render exactly; the markup and the stylesheet read on their own), and
`canvas.json` is the layout.

The rules these boards draw are in `docs/standards/ui.md`, "The shared Assistant widget (ACA-2942)" (5e). Where a
board and ui.md disagree, ui.md wins and the board is redrawn. The package names and the page-context contract belong
to ADR 0083, not to these boards.

These are design previews, not product code: names, times and numbers are made up; prices and plan names are not
(below). Every word is live text; nothing is written into a picture. Pictures are the brand package's own
illustrations (`ai-sidekick`, `error`, `attendance`, `fees`, `news-feed`, light and dark) and the logo files. The
stylesheet gives every interactive class its rest, hover, pressed, focus-visible, selected or open and disabled
states. Screen boards carry no notes: what each one shows, and every caption line, is listed here.

## Fix of 1 Dec 2026 (independent brand check of 9a3ab92b6d: BLOCK)

1. **Arabic writes أكاديموريكس.** Owner, 30 Nov 2026 (ACA-2947; `docs/standards/arabic-glossary.md` row 1): Arabic
   running text, labels and accessible names write the product أكاديموريكس, and Academorix AI as أكاديموريكس AI (the
   catalogue's form). Latin stays only in addresses, domains, the legal name, code, store app names and logo
   lockups. ui.md's own wording (the "Words" line of 5e, 5g.9 and the launcher name) changes with ACA-2947 w17c,
   not here; until it lands, the dated owner decision wins over that wording.
2. **Arabic KPI values and the handoff amount are upright**, in Changa (then Tajawal), never the italic Latin display
   face (`.scr:lang(ar) .kpi .v`, `.scr:lang(ar) .hcard .amt`).
3. **Arabic body is 17 on a 1.8 line** (`body-ar`): answers, questions, notices, the composer, the Help Centre
   article. Meta and secondary lines (the "who" line, the privacy line, key and value rows, table text, the "Looking
   at" label, captions) use `small-ar`, the Arabic step ui.md's type scale already lists (15 on 1.7, from
   `packages/academorix/brand/tokens.css`); controls (buttons, chips, suggestions, tabs in the console) read at 15.
   Arabic never shrinks to fit: the web state panels are drawn at the panel's full height (700 px, ui.md 5e), the
   Help Centre's navigation wraps, and on the phone's 60 % detent the open state shows two of the host's suggestions
   (ui.md: up to three) with no "Try" label, in both languages.
4. **True phones.** The phone matrices draw a 375 x 812 phone (the 390 x 844 safe areas scaled: 59 pt top, 34 pt
   bottom), with the 60 % detent at 487 px and the 92 % detent at 747 px of a real height, cut by the card's bottom
   edge at 790 px, inside the home-indicator safe area, so no text or control is cut. Never a shortened phone.
5. **No cut line.** No text line or box is cut by a log's top edge (`.wl.end`): every log is laid out to fit its
   panel, or the scroll offset puts the cut in the gap between turns.
6. **The landing is public only** (CTO, never a signed-in widget on the public landing). Its header is language ·
   Sign in · Book a demo; it has the public widget only (the invisible bot check and public answers). The Night
   board draws the furthest the public widget goes: a question about the person's academy gets the public answer
   (the pack's public price, with its source) and a plain "Sign in to continue" link to the sign-in host. The
   approve-in-app handoff is redrawn on a signed-in host, the Help Centre on the academy host (`Help*` boards), and
   StatesWeb 5 shows it there (its chip names "Help Centre · AI credits").

## Second fix of 1 Dec 2026 (brand re-check on 59ab3b6168: BLOCK)

1. **Arabic chat text on the phone is 17 on 1.8.** States 4, 5 and 7 of `StatesPhone{Paper,Night}Ar` set their
   bubbles and answers to 16 px inline, so `body-ar` never reached them. The inline sizes are gone and the phone
   itself carries `body-ar` in Arabic (`.scr:lang(ar) .phone`), so every Arabic line in a phone inherits 17 on 1.8,
   as state 6 already did. The logs grow; nothing shrinks.
2. **AI credit packs last 12 months.** The Help Centre article (both languages) tied a pack to the current month.
   The truth (`packages/academorix/domain/src/ai-top-ups.ts`, owner decision 2026-11-12): pack credits last 12 months
   from purchase and are spent after the plan's monthly credits, the pack that expires first going first. The
   article now says that; the widget question on `Help*` and StatesWeb 5 is "Buy 2,000 more AI credits" with no
   month. The Arabic stays a draft for the native read (list below).
3. **Real weekdays.** 29 Nov 2026 is a Sunday. The boards' Saturday is now 28 Nov 2026 ("Sat 28 Nov 2026", "Saturday
   28 November", «السبت 28 نوفمبر»), and the console's "last four Saturdays" are 28, 21, 14 and 7 Nov. Every
   weekday and date pair on the boards was checked against the 2026 calendar.
4. **One mirroring rule for illustrations** (below, under Arabic).
5. **The Arabic landing lead** is `body-lg-ar`, 19 on 1.8 (`packages/academorix/brand/tokens.css`; English keeps
   `body-lg` at 18), through one `.lead` rule instead of an inline size.
6. **The Ops tooltip covers nothing.** It sits below the top-bar launcher, 6 px away and centred on it (ui.md 5g.5:
   below when there is no room above), and the academies page's search field follows the page title, so nothing
   sits under the tooltip in either language.

## Third fix of 1 Dec 2026 (brand re-check on ec03466964: BLOCK)

1. **No key cap on a button face.** The top-bar `AssistantPill` (`.apill`) on the Console, Ops and StatesWeb 1 boards
   printed ⌘J on its face. ui.md ("Keyboard keys"): a key cap sits in menus, tooltips, the search field and the
   shortcuts sheet only. The pill now says "Ask about <page>" and nothing else; ⌘J lives in its tooltip (Ops Paper)
   and in `aria-keyshortcuts`. The tooltip sits beside the button, not inside it, and names it by
   `aria-describedby`, so no key cap sits inside any button on any board.
2. **KPI words in the body face.** The Ops Night plan tile wrote "Business" in the display face (Barlow Condensed
   italic in English, Changa in Arabic). A KPI tile sets words and chips in the body face and only a figure in the
   display face (ui.md 5g.1, `kpiValueKind`): the plan name is now body 20 / 600, in the board's body family. Every
   other KPI tile on the boards holds a figure (16, 14, 2, 412, 3,140) and keeps the display face.
3. **Invoice ages match the boards' day**, Saturday 28 November 2026, on the academy's default terms (an invoice is
   due 7 days after it is issued: `invoicing.dueDays`, `services/money/commerce/settings-definitions.ts`). INV-2041,
   issued 3 Nov, is overdue 18 days; INV-2066, issued 8 Nov, 13 days; INV-2090, issued 23 Nov, is due in 2 days
   (30 Nov); the paid INV-2104 and INV-2117 were issued 24 and 26 Nov. The two overdue invoices still total
   AED 1,730.00, as the answer says. Every other relative date on the boards was checked against 28 Nov 2026.
4. **No undeclared colour.** The raw values the stylesheet used (the danger key's edge, the tab bar's shadow, the
   clip poster's play button, the Dynamic Island, the system dimming) are now board-local custom properties on
   `.scr`, each listed under Tokens below.
5. **The search key cap (⌘K) is 11 px in both languages**, the `mono` key-cap size; the Arabic console drew it at 15.

## Fourth fix of 1 Dec 2026 (brand re-check on 73cc27e8aa: BLOCK)

Every token value below is read from the code on `development`, never drawn by eye.

1. **The key's edge is the keyline, never red.** The third fix declared `--key-edge` as the danger colour into black,
   so the lime main key (Book a demo, New invoice) wore a maroon edge and ledge. The boards now carry the code's own
   definition, word for word from `packages/figentra/theming/css/controls.css` (the file `apps/web` imports, so this is
   what the live landing's `Cta` primary draws): Paper `--key-edge: var(--keyline)` (graphite), Night
   `--key-edge: color-mix(in oklab, var(--accent) 55%, oklch(0 0 0))` (the lime darkened, a green close to the Night
   `--keyline`). The key is drawn as `.button--primary` draws it: a 1.5 px inset keyline all round and a 3 px ledge
   inside the height, travelling down when pressed (ui.md 5g.4 "The ledge"). The landing header's Book a demo is the
   exception, corrected in the fifth fix: it is `.lk-head-cta` (no ledge). No board has a danger key, so the
   danger mapping and the `.btn.danger-key` style are gone.
2. **The phone's main action has no ledge** (ui.md C1): the phone Approve is the solid lime key with no edge and no
   travel.
3. **The selected ring is drawn.** `--lit-edge` was used and defined nowhere, so the selected item had no ring. It is
   now the code's accent tint (`controls.css`: Paper accent 50 % into accent-soft, Night 40 %), and a segment's chosen
   item would use `--segment-lit-edge` (ui.md "Selected / current", C2). The ring shows on the Help, Console and Ops
   navigation's current item, the landing's current link, the phone's current tab and an open source number (the
   boards draw no segment or option list; their unused styles went in the fifth fix).
4. **Gravity icons on the web, Lucide on the phone** (ui.md rules index "Gravity on web, Lucide on mobile", 4 Icons).
   Every icon on the web boards is now the `@gravity-ui/icons` glyph (2.23.1, the path data copied from the package
   `apps/web` uses), each tagged `data-icon="gravity:<name>"`; every icon on the phone boards is the exact
   `lucide-react-native` node (1.73.0, the package `apps/mobile` uses), tagged `data-icon="lucide:<name>"`. The phone's
   earlier icons were drawn in the Lucide style but were not Lucide's shapes. The mapping is under Icons below; the
   mirroring rule is unchanged.
5. **Smaller notes.** Controls set their own line (1.25) so a label sits in the middle of its 36 or 44 px box in both
   languages (Arabic running text keeps 17 on 1.8); the composer's text is centred in its field. The phone's home
   indicator sits above a sheet and its dimming, as on iOS. A date never breaks across lines, like money. The Ops pill
   says "Ask about academies" (sentence case). The approval expiry follows the code (Facts). The Help Centre article
   added a price past the monthly credits; the fifth fix replaced it with the code's pause (Facts).

## Fifth fix of 1 Dec 2026 (merged wave e1j: system check A, 25 findings; content check B, 14 findings)

Every value is read from the code on `development` (theme.css, controls.css, controls-rows.css, land.css, brand
tokens.css, ai.css); every fact from the current code (Facts, with file and line).

- **Phones.** The Arabic status bar mirrors (time on the right; signal, Wi-Fi and battery on the left; the glyphs and
  the device do not mirror); every status bar shows Wi-Fi between signal and battery (the `.ld-wifi` shape of
  land.css). The tab bar sits 8 pt above the 34 pt inset (`bottom: 42px`) in the glass recipe, and the list pads its
  last row clear of it. The states matrix draws the one phone frame (land.css `.ld-phoneframe`: thin titanium bezel,
  side buttons, one two-layer hardware shadow, the 390 x 844 screen at 375 x 812: corner 53, island 121 x 36, top
  inset 57), cut by the card at 790. StatesPhone 4 shows the scroll edge: an earlier turn runs under the sheet's
  glass header. Every phone and 390 px target is at least 44 px (C9).
- **Controls.** Desktop buttons, fields and the top-bar pill are 32 px (THEME-H) with one `--field-border` edge; hover
  and pressed are `--default`; rows, sources and the launchers press to `--glow-strong`; the main key hovers to
  `--accent-hover`; Send and Stop sit in the composer's one frame without their own (L14). Selected and current is
  the accent-soft fill, accent-soft-foreground, 600 and the `--lit-edge` ring (rail, landing nav, phone tab, open
  source); an open launcher, pill or header button is accent-soft. Every interactive class has rest, hover, pressed,
  focus-visible (2 px ring, 2 px off) and, where it applies, selected and disabled.
- **The landing's Book a demo** is `.lk-head-cta`: the lime face, a 1.5 px keyline round it, 120 px wide, no ledge.
- **Surfaces.** The console and Ops top bar is glass (the `--glass-*` recipe); notices and status chips follow the
  feedback family (`.lk-toast`); the handoff card is transparent inside its panel (no surface in a surface); the log
  has no gradient fade; the StatesWeb launchers and the "not for this role" line sit on stage panels, one per host,
  the host named in the caption; every caption follows its frame.
- **The console shell** draws the compose pencil beside the academy switcher, Back and Forward before the breadcrumb
  (Forward off, no history) and Pinned and Recent folded at the rail foot (ui.md 5g.3). The attendance track takes the
  2 px mark corner.
- **Type and spacing from the tokens.** Answers are `body` 16 / 1.5, secondary text `small` 14, captions `caption`
  12 (Geist), labels `label` 12 (`label-ar` 13 in Arabic), panel and launcher names `h3` 16 / 600, console and Ops
  titles `title` 28 (`title-ar` 28 / 1.4), KPI figures `title` 28 and KPI words `h3`; gaps, paddings and margins are
  on the 4 to 48 scale (the notice's 14 px start padding is `.lk-toast`'s own; safe areas and the bezel are
  hardware). The AI streak is ai.css word for word (`ai-mark-bars`, scale 0.3 to 1, 900 ms, the burst ease, 80 ms
  apart); the caret blinks on `--duration-blink` and `--ease-blink`.
- **Words.** Who buys and approves credits, how a pack is paid and what happens at 100 % follow the code (Facts). A
  trial runs on Pro; the invoices answer counts the five listed (AED 4,210.00); the Ops Night credits left are within
  Business's 2,000; "next Saturday" (5 Dec 2026) is the session moved at 9:41; "guardians" everywhere; sentence case
  on the pill; one composer placeholder per situation ("Ask Academorix AI" when no record is named, "Ask about this
  session" / "these invoices" when one is, the limit's own line); the stopped answer reads the same in both languages.
- **Accessibility.** The composer is a named multi-line textbox, search fields are named searchboxes, menu buttons
  say they open a menu, the 390 px sheet makes the page behind it inert, links that open a tab say so, the limit
  names Send's reason, and the AI mark beside the visible "Academorix AI" is hidden from screen readers.

## Sixth fix of 1 Dec 2026 (the CTO's ui.md rulings, wave e1k)

The CTO ruled on the five questions the fifth fix raised. ui.md now says what these boards draw, each change with
its own change-log row (1 Dec 2026, "CTO ruling").

1. **Arabic writes أكاديموريكس.** The boards follow the owner's 30 Nov decision (ACA-2947, `arabic-glossary.md`
   row 1): Arabic running text, labels and accessible names write أكاديموريكس, and Academorix AI as أكاديموريكس AI.
   They already did (first fix, item 1). ui.md 5e "Words" is corrected by ACA-2947 w17c on its own branch, not here.
2. **The Help Centre has both** (ui.md 5e "The shared Assistant widget", ADR 0083). help.academorix.com shows the
   public widget (signed out, the bot check, public answers); the signed-in assistant lives in the Help Centre on the
   academy host and in the console. The signed-in Help boards (`Help*`, StatesWeb 5) are the academy-host Help Centre
   (`<slug>.academorix.com`), never help.academorix.com.
3. **The composer label** is a named exception in ui.md 5g.6: a visible placeholder hint plus a programmatic
   accessible name, no separate visible label. Every composer on the boards has both: the placeholder and
   `role="textbox"` with `aria-multiline` and `aria-label` (web), the same name as `accessibilityLabel` in the
   native build (phone).
4. **Segments** (ui.md L14): the selected segment takes accent-soft and the 1 px `--segment-lit-edge` ring; a resting
   segment drawing its own edge is still a BLOCK. These boards draw no segment, so no board changes.
5. **The AED 0.10 overage is catalogue text, never charged.** `packages/academorix/domain/src/academy-plans.ts:364`
   says "Past it, AED 0.10 a credit (catalogue)", but the ledger does not charge it: at 100 % AI pauses
   (`services/platform/ai/credits.ts:104-133` `creditGate` and the pause line; `services/platform/ai/ledger.ts:271-272`
   throws `resource_exhausted` `ai_credits_paused`; re-read on `development` 35ac9f5f30). The boards say AI pauses at
   100 % and offer a pack (fifth fix, B3), and never print AED 0.10 as a live price. The code comment itself is a
   Backlog item; this wave changes no code.
6. **The Ops shell follows ui.md 5g.3.** It applies to `apps/operator`: 5f "Console shell (`apps/console`,
   `apps/operator`)" names both apps for the rail head with the compose pencil and the rail's Pinned and Recent, and
   5g holds for every surface. The Ops code already draws Back and Forward and the rail search
   (`apps/operator/src/components/app-shell.tsx`, `lib/history-nav.ts`). The four `Ops*` boards now draw the same shell
   as the console: the compose pencil (`gravity:pencil`, "Compose", C) beside "Academorix Ops"; "Find an academy" with
   ⌘K full width under it (named "Search academies and pages", the Ops catalogue's `ops.shell.search` and
   `searchLabel`); Back and Forward before the breadcrumb (`gravity:chevron-left` and `chevron-right`, mirrored in
   Arabic; Paper "Back to Overview", Night "Back to Academies", Forward off: no history; `ops.shell.backTo` and
   `forward`); and Pinned and Recent folded at the rail foot (`gravity:chevron-right`, mirrored). The Ops rail is
   248 px, as on the console, so the Arabic name and the search line each stay on one line.

## Seventh fix of 1 Dec 2026 (after the final pass, wave e1l)

A source number and the punctuation after it never wrap apart. On ConsoleNightEn the full stop after source 2
started a line of its own. The shared stylesheet now has `.src-run{white-space:nowrap}`, and on every board each
source number followed by punctuation sits in a `<span class="src-run">` with that punctuation (36 numbers on 18
boards; every one is followed by a full stop). A line can still break before the number, never between the number
and its punctuation. Checked on the brand-font render of all 32 boards: no punctuation leaves its number's line.

## The boards

| Row | Boards | What it shows |
| --- | --- | --- |
| Landing, desktop | `Landing{Paper,Night}{En,Ar}` | The AI page of `apps/web`, signed out, header language · Sign in · Book a demo (the page's one lime action). The floating launcher pressed at the bottom end corner and the panel above it (400 x 700, no scrim, no "Conversations"). Paper: "Looking at" the page, a finished answer with its two public sources, "Written by Academorix AI from our public pages", the privacy line. Night: a question about the person's academy ("Buy 2,000 more AI credits for my academy"): the public answer (it can't see or change an academy here; a pack of 2,000 credits costs AED 169.00 with its pricing source) and the plain "Sign in to continue" link to the sign-in host; the launcher with the marketing-only lime glow. |
| Help Centre, signed in | `Help{Paper,Night}{En,Ar}` | The Help Centre on the academy host (`<slug>.academorix.com`), signed in, on the "AI credits" article (the pack and its price, that pack credits last 12 months and are spent after the plan's monthly credits, oldest-expiring first, who approves). The panel (with "Conversations") shows the approve-in-app handoff: the server-built purchase, `AiStatus` "Needs your approval", academy and charge, the amount, the expiry, "Approve in the console" with the new-tab mark, never an Approve button. The launcher never glows on an academy host. |
| Console | `Console{Paper,Night}{En,Ar}` | The docked slot (460 px, pushes the page) opened from the top bar's `AssistantPill` (pressed). Paper: a session page, streaming (the mark streaks, "Reading attendance…", the caret, Stop in place of Send) after an earlier answer. Night: the invoices list, the stopped answer (the kept text, the danger notice with the reason and Try again). |
| Ops | `Ops{Paper,Night}{En,Ar}` | The Ops shell of ui.md 5g.3 (sixth fix): the compose pencil beside "Academorix Ops", "Find an academy" with ⌘K under it, Back and Forward before the breadcrumb, Pinned and Recent folded at the rail foot. Paper: the academies list (plans Starter, Pro, Business), the widget closed: the top-bar launcher with keyboard focus and its tooltip with ⌘J below it, centred, over nothing (the search field follows the page title). Night: an academy page (plan Business; history Starter to Pro, Pro to Business), offline: the warning notice above the composer, the typed question kept, Send disabled with the reason as its description, earlier answers still readable. |
| Phone app | `Phone{Paper,Night}{En,Ar}` | The coach's Today screen (390 x 844; a board of a screen has no frame). Paper: the native form sheet at the 60 % detent over the system dimming: the page chip, the `ai-sidekick` illustration, the lead line and two suggestions, focus in the composer. Night: closed, the header's AI button (44 px, the mark in its edge). Tab labels 11 px (Arabic 12 px). |
| Landing, 390 px | `Landing390{Paper,Night}{En,Ar}` | Paper: closed, the launcher as the mark alone (48 px) at the bottom end corner. Night: the full-height sheet (a modal dialog over the dimmed page) over the hourly limit: the fixed line with Contact us, the composer's placeholder saying when to try again, the privacy line. |
| States, web | `StatesWeb{Paper,Night}{En,Ar}` | Every state of the web panel at its true size (400 x 700): 1 closed, the launcher in each host's place on a stage panel per host (the landing and academy sites' floating launcher, and the console and Ops top-bar pill, each from 1024 px with its words and below 1024 px as the mark alone, the host named in the caption); 2 open, signed out, public pages only; 3 page context, the chip with Remove focused; 4 streaming, the mark streaks, Stop; 5 approve in the app, on the Help Centre signed in, never an Approve button there; 6 error before any text (the `error` illustration); 7 offline, the question kept, Send disabled; 8 not for this role, on the stage, the server's `ai.notForRole` line in place of the launcher (medical or safeguarding staff only, an athlete under 18). |
| States, phone | `StatesPhone{Paper,Night}{En,Ar}` | The seven states in the native form sheet (the same states and words), each in the one phone frame cut by the card's bottom edge: 1 closed, the header's AI button; 2 open at the 60 % detent with suggestions; 3 page context, the chip names the session; 4 streaming, Stop replaces Send, an earlier turn scrolled under the glass header (the scroll edge); 5 approve in the app (next Saturday's session, its day shown) (inside the app the `ApprovalCard` stays: Approve with an impact haptic, Cancel); 6 error, the stopped answer keeps its text; 7 offline, earlier answers stay readable. |

## Facts on the boards

- **Price.** The AI credit pack is the price book's `sidekick_2000` (`packages/academorix/domain/src/ai-top-ups.ts`,
  `SIDEKICK_PACKS`): 2,000 credits, AED 169.00 (16,900 minor units). Pack credits last 12 months and are spent after
  the plan's monthly credits, oldest-expiring first (the same file, owner decision 2026-11-12).
- **Dates.** The boards' day is Saturday 28 November 2026; every weekday and date pair matches the 2026 calendar.
- **Invoices** follow the default terms, due 7 days after issue (`invoicing.dueDays`), counted to 28 Nov 2026. The
  answer "5 invoices, AED 4,210.00" is the sum of the five listed (950 + 780 + 1,200 + 640 + 640).
- **Next Saturday** is 5 Dec 2026 (StatesPhone 5): at 9:41 on 28 Nov the 09:00 session has already started.
- **Approval expiry.** A previewed change waits 15 minutes for the person's yes (`services/insights/assistant`:
  the `confirmations` keyspace in `cache.ts`, "15 minutes, single use" in `confirmations.ts`; an approval never outlives
  it, `approvals/control-rule.ts` `CONTROL_TTL_MS`). The phone's clock reads 9:41, so every approval card on the web
  (Help, StatesWeb 5) and the phone (StatesPhone 5) says it waits until 09:56. The earlier "1 Dec, 23:40" and
  "23:40 tonight" were not what the code does.
- **At 100 %, AI pauses** (read on `development` e01c3d8018, 1 Dec). The gate stops a turn when the plan's allowance
  is used and no pack credit is left (`services/platform/ai/credits.ts:104-116` `creditGate`; `ledger.ts:271-272`
  throws `resource_exhausted` `ai_credits_paused`); the pause line says the credits "reset on <day>; an owner can add
  credits in Billing" (`credits.ts:125-133`), and they reset at 00:00 UTC on the 1st (`packages/academorix/domain/src/
  ai-credits.ts:35-37` `aiCreditResetsAt`). Owners and admins get `account.ai_credits_used_up` ("AI is paused",
  `services/platform/notifications/templates.ts:325-331`). Token pricing is on from launch
  (`packages/academorix/api/src/flags.ts:1701` `ai.credits.tokenPriced`). So the Help Centre article says AI pauses
  until the reset or a pack; the earlier "a credit costs AED 0.10" is gone. `academy-plans.ts:364` still says "Past it,
  AED 0.10 a credit (catalogue)"; the code does not charge it: catalogue text, never a live price (CTO ruling, sixth fix item 5).
- **Who buys and approves a pack** is whoever holds `settings.billing.manage` (`services/platform/tenancy/
  ai-top-ups.ts:224`). Among the built-in roles only the owner holds it: the admin role is "everything except billing
  and ownership" (`packages/academorix/iam/src/roles.ts:20-25`); a custom role may be given it. The article says "the
  academy's owner, or anyone allowed to manage its billing" (the earlier "owner or admin" was wrong, as the content check said).
- **How a pack is paid**: a one-time Stripe Checkout, the credits granted when Stripe confirms
  (`services/platform/tenancy/ai-top-ups.ts:31-32, 46-47, 218-219`), never a charge to a card on file. The Help
  Centre card has no "Charged" row (as StatesWeb 5) and the article says "pays once at checkout".
- **Approval expiry** re-read on `development`: 15 minutes (`services/insights/assistant/cache.ts:55-57`,
  `approvals/control-rule.ts:50-51` `CONTROL_TTL_MS`): unchanged, until 09:56.
- **Trials** run on Pro for 15 days (`packages/academorix/domain/src/academy-plans.ts:38, 41` `TRIAL_DAYS`,
  `TRIAL_PLAN = "pro"`): Dunes Swim School, on trial, is on Pro.
- **AI credits per month** (`academy-plans.ts:366-371`): Starter 500, Pro 1,000, Business 2,000, Enterprise 6,000;
  the Ops Night academy (Business) has 1,240 left.
- **Plans.** Plan names come from `packages/academorix/domain/src/academy-plans.ts`: Starter, Pro, Business,
  Enterprise. They stay Latin inside Arabic text, isolated (`<bdi>`), as the catalogue writes them (خطة Pro).
- **Money** sits in an isolated left-to-right run and never breaks across lines.

## Tokens

Every value comes from code or is declared here as board-local.

- `.paper` carries the light block and `.night` the dark block of `packages/figentra/theming/css/theme.css`, word
  for word (regenerate the boards' blocks from that file when it changes).
- The AI roles are `packages/academorix/brand/ai.css`: Paper `--ai-ink: var(--grass-volt)` and `--ai-edge`
  (grass-volt 60 % into `oklch(0.87 0.008 120)`), Night `--ai-ink: var(--volt)` and `--ai-edge` (volt 60 % into
  `oklch(0.34 0.006 125)`). `--grass-volt` (`oklch(0.5 0.14 136)`) and `--volt` (`oklch(0.92 0.209 130)`) are the
  brand values of `packages/academorix/brand/tokens.css`.
- Type: `body-ar` 17 / 1.8, `small-ar` 15 / 1.7, the lead `body-lg-ar` 19 / 1.8 (`packages/academorix/brand/tokens.css`).
- `--overlay-shadow` on Paper is `packages/academorix/brand/tokens.css` word for word (theme.css defines it for dark
  only, and globals.css imports tokens.css first); the floating launcher and the tab bar carry it as their one
  shadow. `--scrim` is land.css `.ld-scrim` (the page colour at 55 %, 6 px blur). The illustrations' and the logo's
  SVG colours are the brand package's static assets, not tokens. `--glass`, `--launch-shadow`, `--tabbar-shadow`,
  `--pitch`, `--pitch-deep`, `--chalk-line`, `--play-ink` and `--play-ground` are gone.
- The controls roles are `packages/figentra/theming/css/controls.css`, word for word, on `.paper` (its light block)
  and `.night` (its dark block): `--key-edge` (Paper `var(--keyline)`, Night `color-mix(in oklab, var(--accent) 55%,
  oklch(0 0 0))`), `--lit-edge` (Paper `color-mix(in oklab, var(--accent) 50%, var(--accent-soft))`, Night 40 %) and
  `--glow` and `--glow-strong` (the pressed tint). `--keyline` itself is theme.css's.
- From `packages/academorix/brand/tokens.css` and `ai.css`, copied on `.scr`: `--radius-mark` (2 px), `--ease-burst`,
  `--duration-blink`, `--ease-blink`, `--ai-streak-duration`, `--ai-streak-stagger`, `--ai-streak-ease`. The
  feedback family's `--fb-fill`, `--fb-edge`, `--fb-icon`, `--fb-title` are land.css `.lk-toast`'s. The phone frame's
  `--bezel`, `--bezel-edge`, `--bezel-inner` and `--hw-shadow` are land.css `.ld-phonebody` (hardware: the same black
  bezel in both themes, the edge one step lighter on Night).
- Board-local, on `.scr` (raw values the theme has no token for): `--island` (the Dynamic Island, black: hardware)
  and `--sys-dim` (the iOS system dimming behind a form sheet, black at 30 %). No other
  raw colour sits outside a custom property, and every `var()` on the boards has a definition on the board.

## Icons

Web boards (Landing, Landing 390, Help, Console, Ops, StatesWeb): `@gravity-ui/icons`. Phone boards (Phone,
StatesPhone): `lucide-react-native`. The AI mark, the logos, the illustrations and the status bar are not icons.

| Was (drawn in the Lucide style) | Web: Gravity | Phone: Lucide |
| --- | --- | --- |
| close | `xmark` | `x` |
| chevron down / right | `chevron-down` / `chevron-right` | `chevron-down` / `chevron-right` |
| send (arrow up) | `arrow-up` | `arrow-up` |
| stop | `stop-fill` | `square` (filled) |
| check | `check` | `check` |
| clock | `clock` | `clock` |
| warning | `triangle-exclamation` | `triangle-alert` |
| try again | `arrow-rotate-right` | `rotate-cw` |
| offline | `cloud-slash` (as the console's offline states) | `wifi-off` |
| needs approval | `hand` (as `AiStatus`) | `hand` |
| new tab | `arrow-up-right-from-square` | |
| search | `magnifier` | |
| source page | `file-text` | |
| home / today | `house` | `house` |
| schedule, session | `calendar` | `calendar` (the session row's pitch glyph was not Lucide) |
| invoices list | `list-ul` | |
| messages, support | `comment` | `message-square` |
| athletes / squads | `persons` | `users` |
| me | | `user` |
| matches | `flag` | |
| finance | `circle-dollar` | |
| notifications | `bell` | |
| new | `plus` | |
| language | `globe` | |
| menu | `bars` | |
| Ops, security | `shield` | |
| academies (Ops) | `cubes-3` (as the Ops navigation, `apps/operator` app-shell) | |
| plans and billing | `credit-card` | |
| plan history | `clock-arrow-rotate-left` | |
| compose (console and Ops rail head) | `pencil` | |
| back, forward (console and Ops top bar) | `chevron-left`, `chevron-right` (mirrored) | |
| an action link ("Sign in to continue", "Contact us") | `arrow-right` (mirrored; it moves on hover) | |

The phone status bar is hardware, not an icon: signal, Wi-Fi (land.css `.ld-wifi`'s shape) and battery, in that
order from the inner edge, mirrored as a group in Arabic and never flipped.

## Arabic, read by a native reader before the build

- The phone matrix's form sheet is "لوحة سفلية من نظام الهاتف" (never "ورقة أصلية").
- Seconds follow the plural rules: "استغرق ثانيتين", "استغرق 3 ثوانٍ".
- Credits: "2,000 رصيد" (the catalogue's `other` form), "شراء 2,000 رصيد للذكاء الاصطناعي", "وكم رصيدًا…".
- The credits word: the boards write «رصيد», and the plural «أرصدة» on the Ops Night credits tile («أرصدة الذكاء الاصطناعي
  المتبقية»); the glossary and the native reader settle «رصيد» and «أرصدة» against «نقاط» (not changed on these
  boards).
- The Help Centre article's new lines: «حزمة رصيد إضافية»، «يبقى رصيد الحزمة صالحًا 12 شهرًا من يوم الشراء. ويُستخدم
  بعد رصيد خطتك الشهري، بدءًا بالحزمة الأقرب انتهاءً.» and the question «اشترِ 2,000 رصيد إضافي.».
- The approval expiry: «تنتظر موافقتك حتى 09:56» (web) and «تنتظر حتى 09:56» (phone).
- The fifth fix's new lines: «حين ينفد، يستطيع مالك الأكاديمية، أو من يُسمح له بإدارة فوترتها، شراء حزمة رصيد إضافية.»،
  «حين ينفد رصيد خطتك الشهري وكل حزمة، يتوقف أكاديموريكس AI حتى يتجدد الرصيد في أول الشهر (00:00 UTC) أو تُشترى
  حزمة.»، «يوافق من يدير فوترة الأكاديمية على كل شراء في لوحة التحكم، ثم يدفع مرة واحدة في صفحة الدفع.»، «5 فواتير،
  مجموعها»، «318 رياضيًا، و94 من أولياء الأمور والطاقم»، «انقل تدريب تحت 10 يوم السبت القادم إلى 10:00.» with the row
  «اليوم · السبت 5 ديسمبر 2026»، the rail's «المثبّتة» and «الأخيرة»، «إنشاء» (compose)، «رجوع إلى الجدول» / «رجوع إلى
  المالية» and «تقدّم»، the textbox name «سؤالك إلى أكاديموريكس AI»، «هل يعمل أكاديموريكس AI دون اتصال؟»، «ويُظهر
  مصادر إجاباته»، «(تُفتح في علامة تبويب جديدة)» and the StatesWeb captions (hosts named).
- The sixth fix's Ops shell: «ابحث عن أكاديمية» and «البحث في الأكاديميات والصفحات» (the catalogue's
  `ops.shell.search` and `searchLabel`), «رجوع إلى نظرة عامة» and «رجوع إلى الأكاديميات» (`ops.shell.backTo`), «للأمام»
  (`ops.shell.forward`; the console boards say «تقدّم», so the reader settles one word), «إنشاء»، «المثبّتة»، «الأخيرة».
- Time ranges read from start to end in reading order: "09:00 إلى 10:30", each time isolated.
- Avatar tiles carry an Arabic initial (ن، ر، ك، خ، ه), never Latin initials.
- The session is "تدريب تحت 10 يوم السبت" everywhere (list, chip, change card); a stopped answer ends on a whole word.
- Mirroring, one rule on every board: right to left mirrors the AI mark, chevrons and arrows, the new-tab mark, the
  list icon and the message icon; it never mirrors clocks, refresh, search, the send arrow (up), the shield or
  hardware (the status bar, the Dynamic Island, key caps).
- Illustrations mirror right to left, every one of them, as the brand package says (`ILLUSTRATION_MIRROR` and the
  `mirrored` option in `packages/academorix/brand/illustrations.ts`; ui.md, Illustrations rule 2): `ai-sidekick`
  (the open state and the phone's 60 % detent), `error` (StatesWeb 6) and the landing's `attendance`, `fees` and
  `news-feed` cards. The words beside them never mirror.

## From a board to code

| On the board | In code |
| --- | --- |
| `.launch` (floating) | the shared web widget's launcher (React, HeroUI `Button` with the `AiAction` edge); mark-only below 1024 px |
| `.apill` | `AssistantPill` (console and Ops top bar), unchanged: no key cap on its face; ⌘J in its tooltip (`ShortcutTip`) and `aria-keyshortcuts` |
| `.hdrbtn` | the phone app's header AI button (`Button` isIconOnly in the `AiAction` edge, 44 px) |
| `.wp` (the panel) | web: the shared panel (HeroUI and HeroUI Pro chat parts); phone: a native `formSheet` with HeroUI Native and Native Pro parts |
| `.wctx`, `.ctx` | the "Looking at" chip from the host's page registration; Remove sends the next question with no page |
| `.who` with `.ai-thinking`, `.caret` | `AiThinking` (the streak) and the streamed `AnswerText`; under reduced motion both are still |
| `.hcard` | the handoff card: `AiStatus` `needsApproval`, the server's title, lines and amount (money formatter), the expiry, one action that opens the console's approval (web) or the app (phone) |
| `.notice.bad`, `.notice.warn`, `.notice.neutral` | `Notice` danger (stopped answer, error), warning (offline), neutral (limits) |
| `.src`, `.srow`, `.disc` | the source numbers and Sources list of "Sources in AI answers"; `.src-run` keeps a number and the punctuation after it on one line (`white-space: nowrap` around both) |
| `.sug` | suggestion chips from the host (at most three) |
| `.scrim.sys-dim` | the system dimming iOS draws behind a native `formSheet` (as in `docs/design/ai-sources`); the web sheet below 768 px uses the theme's `--scrim` |
| the AI mark | `AiMark` (`components/platform` on the console, `components/ui` on the phone), mirrored right to left |

## Questions for the CTO: answered

The fifth fix's five questions (5e "Words", the Help Centre public or signed in, the composer's visible label, L14
against the 27 Nov ring, the AED 0.10 overage) were ruled by the CTO on 1 Dec 2026; the sixth fix above says what
each ruling changed. None is open.

## For the owner to look at

1. **The landing launcher's words.** "Ask Academorix AI" (today's landing words), not "Ask about <page>" as in the
   console. The page is named in the panel's chip instead, because a marketing page's name is not a question.
2. **Send is never lime.** The page keeps its one lime action (Book a demo, New invoice, Approve on the phone), so the
   composer's Send is the default button. The console board of ACA-1399 drew Send lime; it would follow this.
3. **Approve in the app, on signed-in web hosts only.** The public landing is never signed in: its widget answers
   from public pages and, for anything about the person's academy, stops at "Sign in to continue". On a signed-in
   host that does not make the change (the Help Centre, an academy site) the card sends the person to the
   console's approval in a new tab; a change is never approved in the widget there.
4. **Offline never queues.** The typed question stays and waits for the person to press Send again; nothing is sent
   on its own when the connection comes back, because the page and the answer may have moved on.
5. **The glow.** Drawn on the landing's Night launcher only (Academorix's own marketing pages, 5f). The Help Centre,
   academy sites, the console, Ops and the phone never glow.
6. **Arabic copy** on these boards is new where the catalogue has no string yet (the states, the handoff, offline,
   the Help Centre article); it goes through the Arabic review with the rest (list above).

Not on these boards: the academy site's own assistant (item 5), the signed-out bot check's visible step (item 4,
Turnstile; it stays invisible unless it needs the visitor, then shows in the panel above the composer) and the
generated read tools (item 6).
