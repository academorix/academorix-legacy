# Academorix AI sources and providers: design boards (ACA-1399, 2026-11-27)

The boards owed by ACA-1399 part 2 (carried by ACA-2502 item 2, checked against development on 1 Dec 2026): the Ops provider switch, an academy's own AI key, the `[n]` source
numbers, the Sources list, the clip source and the uncited marker, on the console and the phone, Paper (light)
and Night (dark), English and Arabic (right to left). Same format as `apps/academorix/docs/src/internal/product/design/ai-look`: each `*.dc.html` is
one artboard in the canvas's Design Component format (it needs the canvas runtime, `support.js`, to render
exactly; the markup and the stylesheet read on their own), and `canvas.json` is the layout.

The rules these boards draw are in `apps/academorix/docs/src/internal/standards/ui.md`, "Sources in AI answers" and "AI provider screens"
(added with these boards, rule 11). Where a board and ui.md disagree, ui.md wins and the board is redrawn.

These are design previews, not product code: names, prices, times and numbers are made up. Every word is live
text; nothing is written into a picture. Colours are the theme tokens of `packages/figentra/theming/assets/css/theme.css`
(Paper and Night), and the stylesheet gives every interactive class its rest, hover, pressed, focus-visible,
selected or open and disabled states. No board carries notes: what each one shows is listed here.

## The boards

| Row | Boards | What it shows |
| --- | --- | --- |
| Ops | `OpsSwitch{Paper,Night}{En,Ar}` | Ops > AI providers (`apps/operator`). Paper: editing, the primary model picker open with a model that is not available yet (disabled, icon, words and the server's reason), the fallback with its triggers and a Test result, the providers academies may choose, Recent changes, the save bar. Night: the confirm over the dimmed page with the "from … to …" changes, what moves, the reason field and the step-up line. |
| Console key | `AcademyKey{Paper,Night}{En,Ar}` | Academy settings > Academorix AI, the settings window over the dimmed page. The academy's choice shown as a result with Change; the own-key card with the billing note, Anthropic set ("Set on … by …", models with their state, Test connection, Replace key, Remove key last and outlined) and Bedrock. Paper: typing a write-only key (no reveal), Save key as the one Primary. Night: the remove confirm with the solid danger key. |
| Phone key | `PhoneAcademyAi{Paper,Night}{En,Ar}` | The owner's phone, Academy settings > Academorix AI: the choice and each provider's key as a result with Test connection; keys are set on the console through an action link with the new-tab mark. |
| Console sources | `SourcesConsole{Paper,Night}{En,Ar}` | A match page with the docked Assistant panel (no scrim). The answer with source numbers after the words they support, one line with the "No source" marker, the count line, the Sources list (match events, a clip with its poster frame and time range, attendance), Copy, Regenerate and the thumbs. Paper: number 2 open with the clip preview pinned and its row lit. Night: the "No source" sentence open and number 3 with keyboard focus. |
| Phone sources | `SourcesPhone{Paper,Night}{En,Ar}` | The coach's Assistant sheet, scrolled to the answer's end (edge fade under the header): the same numbers, marker and Sources list as pressable rows. Night: number 2 opened as a sheet over the chat, the clip with Play from and Open the match. |

## From a board to code

| On the board | In code |
| --- | --- |
| `.src` (a source number) | console: HeroUI Pro `ChatSource` composed (`ChatSource.Trigger` with the number, `ChatSource.Preview` for the card); phone: `PressableScale` opening a form sheet |
| the Sources section (`.disc`, `.srow`) | console: HeroUI Pro `ChatSources` with `ChatSources.Trigger` and `ChatSources.List`; phone: Native `Accordion` with pressable rows through `blockRoute` |
| `.poster` | the clip's poster frame from the video service (a signed URL), never text on it; the play glyph is not mirrored |
| `.nosrc` | a status chip (pill, dashed circle icon and the words) with a `Popover` / sheet for its sentence |
| `.seg` | the app's segmented control (`ViewSegment` / Pro `Segment` rules, C3) |
| `.select` + `.listbox` | the picker of "Choosing a value" (Ops: the library's select, disabled entries with their reason) |
| `.cb`, `.ccard` | HeroUI `Checkbox`, checkbox cards |
| `.chip.ok`, `.chip.note` | the status chips (`AiStatus` tones for provider state) |
| `.btn.primary` | the one Primary of the view with its ledge (C1); the phone's main action has no ledge |
| `.btn.danger`, `.btn.danger-key` | the danger action outlined at rest; the solid danger key inside its confirm |
| `.float` dialogs and `.scrim` | `ConfirmDialog` / the settings window and the overlay rules of 5e |
| the AI mark | `AiMark` from `components/platform` (console) and `components/ui` (phone), mirrored right to left |

## Right to left and the phone sheet's dimming

- **Logical spacing.** Every board uses logical properties for anything with a side (`padding-inline`,
  `padding-block`, `inset-inline` with auto margins to centre), so an Arabic board mirrors without rules of its
  own and the wider padding stays on the reading start.
- **Arabic accessible names** separate with the Arabic comma ("المصدر 1: أحداث المباراة، …") and start with the
  visible words (the "No source" chip is "بلا مصدر، …"; WCAG 2.5.3, label in name).
- **The phone sheet's dimming.** The phone boards dim the chat behind the Assistant sheet with `.scrim.sys-dim`
  (black at 30 %, 35 % behind a second sheet), the only colour literal outside the token blocks besides the
  hardware island and the flags. It is not a theme token on purpose: it stands for the system dimming iOS draws
  behind a native `formSheet` (`presentation: "formSheet"`), which the app neither paints nor colours. The
  phone has no scrim component; the theme's `--scrim` (the page colour at 55 % with a 6 px blur) is the
  console's overlay scrim only.

## For the owner to look at

1. **The uncited marker's tone.** Drawn on the warning tint with a dashed edge and the words "No source", plus one
   count line above the Sources list. A neutral grey would be quieter; the warning tint says "check this" without
   saying "wrong".
2. **Keys on the phone are read-only.** The phone shows the result and Test connection; setting, replacing or
   removing a key sends the owner to the console. The alternative is the same write-only field on the phone.
3. **The source number's shape.** A 4 px control square with the number in Geist Mono, not a pill, because it is
   pressed, not a status. It stays Latin digits in Arabic.
4. **Clip sources show a poster frame** (an abstract pitch on the boards). In the product it is the real frame of
   the moment, only for clips the reader may watch; a removed clip keeps its number and shows "Clip removed".
5. **Arabic copy** for the sources, the phone key screen and the settings window labels is new on these boards
   (the Ops and key-card strings are the catalogue's own); it goes through the Arabic review with the rest.

Not on these boards: the region rule for match video questions. The operator setting
`ai.video.ask.allowedRegions` that these boards were drawn beside is retired (CTO, 26 Nov, ACA-1422). The rule
now is the academy's own switch `ai.video.ask.outsideUs` (Settings > AI, "Match video AI outside the US",
ACA-2499): off by default, turned on only by a manager who accepts the current words, and decided by the server
(`videoOutsideUs.on`), never by the screen. The console moment panel and the phone match-moment section follow
that switch (ACA-2502 item 1); the boards here do not assume it is on and show no region wording of their own.
The "Data goes to the United States" line on the Ops boards is the provider's processing region, read-only there.
