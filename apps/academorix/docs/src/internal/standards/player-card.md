# The player card standard

One written standard for the player card (ACA-1853, owner request of 15 Nov 2026). It covers the
tiers, the attributes each sport shows, the athlete's face on the card, the flip and the holo
treatment, so the console, the phone, the academy sites and the landing all draw **the same card**.

The reference is the Player Card Lab (`academorix-design-canvases/labs/player-card-lab.src.html`, the
boards in the design repository). The rules that hold on every surface also live in
[`ui.md`](./ui.md) 5f ("The player card is a real flip card"); this file is the detail behind them.
Where this file and a renderer disagree, the renderer is wrong.

## 1. One source of truth

| What                                                            | Where it lives                                               | Never                                          |
| --------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------- |
| Layout, stats, tier scale, chips, surface, pictogram per sport  | `SportConfig.card`: `CARD_CONFIGS` in `@academorix/domain` (`card-config.ts`) | a sport name in a renderer (`if (sport === …)`) |
| The card's data (numbers, tier, summary, deltas, rated against) | `buildPlayerCard()` (`player-card.ts`) → `PlayerCardView`     | a renderer computing an overall or a tier      |
| Tier thresholds                                                 | `CARD_TIER_THRESHOLDS`, `RATING_TIER_BANDS`, `GRADE_TIER_BANDS` | a copied number                                |
| Tier and special-card colours                                   | `TIER_FRAMES`, `NEUTRAL_FRAME`, `BELT_SWATCHES` in `@academorix/brand/card-frames` | a hex in a component, volt on a card            |
| What sits in the portrait slot                                  | `cardPortrait()` (consent-checked)                           | a photo URL passed past the consent check      |
| Hidden numbers for juniors                                      | `applyCardSettings()` / `hideCardNumbers()`                  | hiding numbers with CSS only                   |
| What may leave the app                                          | `cardShareDecision()` + `shareableCard()`                    | a share path that skips them                   |

A renderer switches on `card.layout` only. The renderers today:

| Surface        | Component                                                                  |
| -------------- | -------------------------------------------------------------------------- |
| Console        | `apps/academorix/console/src/components/dashboard/player-card/` (`PlayerCardPreview`, `FlipCard`) |
| Phone          | `apps/academorix/mobile/src/components/player-card/` (`PlayerCard`, `FlipCard`, `CardBack`, `EliteSheen`) |
| Landing        | `apps/academorix/landing/src/components/land/kit/player-card.tsx` (+ `player-card-client.tsx`) |
| Academy sites  | none yet; a site that shows a card uses the landing's component, not a new one |

## 2. Tiers

Four tiers, lowest first. The stored key of the top tier is `diamond`; it is **shown as "Elite"**
everywhere (`TIER_LABEL`), and stored data never changes.

| Tier   | Overall (rating cards) | Grade progress (belt cards) | Notches on the top edge | Frame                       |
| ------ | ---------------------- | --------------------------- | ----------------------- | --------------------------- |
| Bronze | under 65               | 0 to under 0.33             | 1                       | `TIER_FRAMES.bronze`        |
| Silver | 65 to 74               | 0.33 to under 0.66          | 2                       | `TIER_FRAMES.silver`        |
| Gold   | 75 to 84               | 0.66 to under 1             | 3                       | `TIER_FRAMES.gold`          |
| Elite  | 85 and up              | the top belt                | 4                       | `TIER_FRAMES.diamond`       |

- **The overall** is the average of the sport's rating attributes (1 to 99). For juniors it is rated
  **against their age group**, and the card says which (`ratedAgainst`, "vs U10"). Nothing converts
  one age group's overall into another's.
- **Untiered cards** (swimming's lane card, athletics' PB board, gymnastics' level card) have no tier;
  they wear `NEUTRAL_FRAME` and grow through personal bests and levels.
- **The tier is always written out** (the chip and the screen-reader summary), so colour, notches and
  foil are never the only signal.
- **The tier changes the frame only** (edge, ground, ink, notches). **The sport changes only the
  surface pattern and the pictogram.** Neither changes the layout of the frame, the type or the
  academy's accent. Volt never appears on a card.
- **Evolved:** when a new assessment puts the card in a higher tier, the surface plays the evolved
  moment (`detectEvolution`). A tier that holds or falls plays nothing.
- **Special cards** (`player_of_match`, `most_improved`, `tournament`, `graduate`) swap the frame for
  that kind's design and add a ribbon with the kind written out; the tier underneath is unchanged.

## 3. What each sport shows

From `CARD_CONFIGS`. Labels and spoken names come from the sport's attribute set and
`terminology()`; abbreviations are fixed per sport and are not translated (the spoken name is).

| Sport       | Layout     | Face stats                                    | Chips / position line | Tier basis | Surface         |
| ----------- | ---------- | --------------------------------------------- | --------------------- | ---------- | --------------- |
| Football    | `rating`   | PAC SHO PAS DRI DEF PHY                       | foot · position       | overall    | pitch           |
| Swimming    | `lane`     | 50 FR · 50 BK · 50 BR · 50 FL (times)         | stroke                | none       | lanes           |
| Tennis      | `ladder`   | SRV FH BH VOL MOV + ladder rank               | hand                  | overall    | tennis court    |
| Basketball  | `statLine` | SHT HND PAS DEF REB + line PTS REB AST FG%    | position              | overall    | basketball court |
| Karate      | `belt`     | KIH KAT KUM + belt and stripes (max 3)        | —                     | grade      | mat             |
| Volleyball  | `rating`   | SRV REC SET ATK BLK DEF                       | position              | overall    | grid            |
| Handball    | `rating`   | THR PAS HND DEF SPD                           | hand · position       | overall    | grid            |
| Padel       | `ladder`   | SRV VOL BAN WAL MOV + ladder rank             | side                  | overall    | tennis court    |
| Athletics   | `pbBoard`  | 100m 200m 400m (s, lower is better) · LJ (m)  | event group           | none       | track           |
| Gymnastics  | `level`    | FX VT UB BB (skills of 8 / 6 / 7 / 8), level 1–10 | discipline        | none       | floor           |
| Any other   | `rating`   | SKL EFF TMW                                   | —                     | overall    | grid            |

A new sport is a new `CARD_CONFIGS` entry (and its attribute set), never a new component. An
academy's custom attributes appear on the back, not on the face.

**Hidden numbers.** Under the academy's `hideNumbersUnderAge` (5 to 18, off by default) the card has
no numbers at all for every viewer: the headline becomes the tier emblem, the stat block goes, the
tier colour, belt, chips and badges stay. The numbers are removed from the view model, so no renderer
or shared picture can show them.

## 4. The face: who stands on the card

The portrait slot is decided by `cardPortrait()`, in this order:

1. **No photo consent → the silhouette**, whatever is stored. A withdrawal takes the picture off the
   card at the next read.
2. **`avatar`**: the stylised full-body render (row 12.25), made only with photo consent and never a
   photoreal likeness (`checkAvatarResult`).
3. **`cutout`**: the subject lifted from the photo on the device, standing on the card's floor.
4. **`photo`**: the original faded into the tier ground with a gradient mask (where the device cannot
   lift a subject).
5. **No photo → the silhouette.**

Rules for every surface:

- **The athlete's own character** (`avatar-config.ts`, the soft 3D or flat style they built in the
  avatar builder, `ui.md` "Avatars") is the drawn face wherever a family or athlete sees the card
  and no consented portrait exists. Families and athletes keep drawn avatars (`ui.md` 5f).
- **A cut-out, never a round avatar tile.** The figure stands in the sport's colour, full body or
  three-quarter, over the surface pattern.
- **The back never draws a photo of a child.** It repeats the card's data in full (every stat, the
  chips, the age group), not the picture.
- **Marketing, demos and boards** use the fictional cast's drawn 3D characters (`/cast/char-*` on the
  landing; Player Card Lab's ten athletes, one per sport); never a realistic generated child face on a
  published page (ACA-2814). An athlete without a character of their own shows the sport's pictogram,
  never another athlete's face. Never a real child, academy or sportswear brand. The kit carries the demo academy's crest; the card's corner carries the Academorix mark.

## 5. The flip

The card is a **real flip card** on every surface that shows one card at a time (`ui.md` 5f).

| Rule                   | Detail                                                                                              |
| ---------------------- | --------------------------------------------------------------------------------------------------- |
| The turn               | a 3D turn of the whole card around the vertical axis (about 500 ms, eased; a spring on the phone)   |
| Reduced motion         | the faces swap at once, no movement (a crossfade at most)                                           |
| One face at a time     | the face turned away is `inert` and hidden from assistive tech; only one face is read or focused    |
| The control            | a labelled button ("Show back" / "Show front", console) or the whole card as one pressable (phone) whose label reads the face shown plus the hint to turn it |
| Haptics                | a light selection haptic on each turn (phone)                                                       |
| The back               | same frame and tier as the front; every stat in rows with its spoken name, the chips, `ratedAgainst`, the season |
| Arabic                 | the card is Arabic all the way through, back included; the layout mirrors, figures stay tabular    |

Lists, grids and shelves show the front only and open the card (or put it on the stage) on a press.

## 6. Holo and light

| Treatment                    | Which cards                     | Detail                                                                                                     |
| ---------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Light and tilt               | every card shown on its own     | the light follows a pointer or a dragged finger, eased; keyboard focus settles it on the card; only transform, opacity and gradients move (HeroUI Pro `HoloCard` on the console, CSS variables `--mx` `--my` `--ang` on the landing) |
| Holographic foil (sheen)     | **Elite only** (`tierHasSheen`) | a low-alpha spectrum band and glare sweeping across the card every few seconds; the card's own colours and text stay readable under it |
| Reduced motion               | all                             | no tilt, no sweep; Elite keeps a still, faint foil and the "Elite" label carries the meaning              |

- The foil is decorative: hidden from assistive tech, never intercepts a press.
- No rainbow foil on Bronze, Silver or Gold, and the palette never changes with the sport.
- The phone ships no motion sensors, so its glare follows the timed sweep, not the device.

## 7. Sharing

A minor's card leaves the app only with guardian photo consent, and then with the first name only and
no group, school or place (`shareableCard`). An adult without photo consent shares the caption, not
the picture. Hidden numbers stay hidden in a shared picture.

## 8. Conformance today

Known gaps between the renderers and this standard, to close one surface at a time:

- **Console foil.** `PlayerCardPreview` gives every tier the HoloCard light and tilt but no Elite
  foil; the phone and the landing carry it. Add the Elite sheen on the console.
- **Console portrait.** `PlayerCardPreview` takes a `photoUrl`; it should take the consent-checked
  `CardPortrait` the phone uses, so the console draws the avatar, cut-out or silhouette in the same
  order.
- **Landing tier key.** The landing names the top tier `elite` in its own `CardTier`; it maps from the
  domain's `diamond` and must keep doing so (never store `elite`).
- **Academy sites** have no card yet; when one is added it reuses the landing's component.
