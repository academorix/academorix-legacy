# Academorix AI, the shared widget: design boards (ACA-2942, 2026-11-30)

The board for item 2 of ACA-2942: one Academorix AI widget for the landing, the console, Ops and the phone app (academy
sites follow the landing's row; their own board comes with item 5). It shows the seven states the owner asked for
(closed launcher, open, page-context chip, streaming, the approve-in-app handoff, error, offline), Paper (light) and
Night (dark), English and Arabic (right to left), desktop (1440 px) and 390 px. Same format as `docs/design/ai-sources`:
each `*.dc.html` is one artboard in the canvas's Design Component format (it needs the canvas runtime, `support.js`, to
render exactly; the markup and the stylesheet read on their own), and `canvas.json` is the layout.

The rules these boards draw are in `docs/standards/ui.md`, "The shared Assistant widget (ACA-2942)" (5e, added before
these boards). Where a board and ui.md disagree, ui.md wins and the board is redrawn. The package names and the
page-context contract belong to the ACA-2942 ADR (wave e2), not to these boards.

These are design previews, not product code: names, prices, times and numbers are made up. Every word is live text;
nothing is written into a picture. Colours are the theme tokens of `packages/figentra/theming/css/theme.css` (Paper and
Night) and the `--ai-*` roles of `packages/academorix/brand/ai.css`; pictures are the brand package's own illustrations
(`ai-sidekick`, `error`, `attendance`, `fees`, `news-feed`, light and dark) and the logo files. The stylesheet gives every
interactive class its rest, hover, pressed, focus-visible, selected or open and disabled states. No board carries notes:
what each one shows is listed here.

## The boards

| Row | Boards | What it shows |
| --- | --- | --- |
| Landing, desktop | `Landing{Paper,Night}{En,Ar}` | The AI page of `apps/web`. Paper: signed out, the floating launcher pressed at the bottom end corner and the panel above it (400 px, no scrim): "Looking at" the page, a finished answer with its two public sources, "Written by Academorix AI from our public pages", the privacy line. Night: signed in, the approve-in-app handoff (the server-built purchase, `AiStatus` "Needs your approval", the amount, the expiry, "Approve in the console" with the new-tab mark, no Approve button), and the launcher with the marketing-only lime glow. |
| Console | `Console{Paper,Night}{En,Ar}` | The docked slot (460 px, pushes the page) opened from the top bar's `AssistantPill` (pressed). Paper: a session page, streaming (the mark streaks, "Reading attendance…", the caret, Stop in place of Send) after an earlier answer. Night: the invoices list, the stopped answer (the kept text, the danger notice with the reason and Try again). |
| Ops | `Ops{Paper,Night}{En,Ar}` | Paper: the academies list, the widget closed: the top-bar launcher with keyboard focus and its tooltip with ⌘J. Night: an academy page, offline: the warning notice above the composer, the typed question kept, Send disabled with the reason as its description, earlier answers still readable. |
| Phone app | `Phone{Paper,Night}{En,Ar}` | The coach's Today screen (390 x 844). Paper: the native form sheet at the 60 % detent over the system dimming: the page chip, the `ai-sidekick` illustration, the lead line and three suggestions, focus in the composer. Night: closed, the header's AI button (44 px, the mark in its edge). |
| Landing, 390 px | `Landing390{Paper,Night}{En,Ar}` | Paper: closed, the launcher as the mark alone (48 px) at the bottom end corner. Night: the full-height sheet (a modal dialog over the dimmed page) over the hourly limit: the fixed line with Contact us, the composer's placeholder saying when to try again, the privacy line. |
| States, web | `StatesWebPaperEn`, `StatesWebNightAr` | Every state of the web panel at its true 400 px width: 1 closed (the floating launcher wide and narrow, the top-bar pill wide and narrow), 2 open (signed out), 3 page context (Remove focused), 4 streaming, 5 approve in the app, 6 error before any text (the `error` illustration), 7 offline, 8 not for this role (the server's `ai.notForRole` line). |
| States, phone | `StatesPhonePaperEn`, `StatesPhoneNightAr` | The seven states in the native sheet, each a phone cut by the card's bottom edge: closed, open (60 %), page context, streaming, approve in the app (inside the app the `ApprovalCard` stays: Approve with an impact haptic, Cancel), error (the stopped answer), offline. |

## From a board to code

| On the board | In code |
| --- | --- |
| `.launch` (floating) | the shared web widget's launcher (React, HeroUI `Button` with the `AiAction` edge); mark-only below 1024 px |
| `.apill` | `AssistantPill` (console and Ops top bar), unchanged |
| `.hdrbtn` | the phone app's header AI button (`Button` isIconOnly in the `AiAction` edge, 44 px) |
| `.wp` (the panel) | web: the shared panel (HeroUI and HeroUI Pro chat parts); phone: a native `formSheet` with HeroUI Native and Native Pro parts |
| `.wctx`, `.ctx` | the "Looking at" chip from the host's page registration; Remove sends the next question with no page |
| `.who` with `.ai-thinking`, `.caret` | `AiThinking` (the streak) and the streamed `AnswerText`; under reduced motion both are still |
| `.hcard` | the handoff card: `AiStatus` `needsApproval`, the server's title, lines and amount (money formatter), the expiry, one action that opens the console's approval (web) or the app (phone) |
| `.notice.bad`, `.notice.warn`, `.notice.neutral` | `Notice` danger (stopped answer, error), warning (offline), neutral (limits) |
| `.src`, `.srow`, `.disc` | the source numbers and Sources list of "Sources in AI answers" |
| `.sug` | suggestion chips from the host (at most three) |
| `.scrim.sys-dim` | the system dimming iOS draws behind a native `formSheet` (as in `docs/design/ai-sources`); the web sheet below 768 px uses the theme's `--scrim` |
| the AI mark | `AiMark` (`components/platform` on the console, `components/ui` on the phone), mirrored right to left |

## For the owner to look at

1. **The landing launcher's words.** "Ask Academorix AI" (today's landing words), not "Ask about <page>" as in the
   console. The page is named in the panel's chip instead, because a marketing page's name is not a question.
2. **Send is never lime.** The page keeps its one lime action (Book a demo, New invoice, Approve on the phone), so the
   composer's Send is the default button. The console board of ACA-1399 drew Send lime; it would follow this.
3. **Approve in the app, on the web.** On the landing and academy sites a change is never approved in the widget: the
   card sends the person to the console's approval in a new tab. The alternative is a signed-in Approve in the widget
   on `*.academorix.com`; it widens where approvals can happen, so the boards do not draw it.
4. **Offline never queues.** The typed question stays and waits for the person to press Send again; nothing is sent
   on its own when the connection comes back, because the page and the answer may have moved on.
5. **The glow.** Drawn on the landing's Night launcher only (Academorix's own marketing pages, 5f). Academy sites, the
   console, Ops and the phone never glow.
6. **Arabic copy** on these boards is new where the catalogue has no string yet (the states, the handoff, offline); it
   goes through the Arabic review with the rest. "Academorix" stays in Latin script (`docs/standards/arabic-glossary.md`).

Not on these boards: the academy site's own assistant (item 5), the signed-out bot check (item 4, Turnstile; it stays
invisible unless it needs the visitor) and the generated read tools (item 6).
