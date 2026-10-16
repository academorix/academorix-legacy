# @academorix/reels

The launch campaign's video and stills, built with [Remotion](https://www.remotion.dev): feature reels, stories,
carousels and posts for every feature in English and Arabic, the 60 s launch film, the "2 Nov" teaser, countdown
stories and the pricing still. Launch is Monday 2 November 2026 with a 15-day free Pro trial, no card.

Private and never deployed. Renders go to `out/` (gitignored).

## Render

```sh
pnpm --filter @academorix/reels studio                                  # Remotion Studio, every composition
pnpm --filter @academorix/reels render:all                              # everything → out/<lang>/<format>/<name>.(mp4|png)
pnpm --filter @academorix/reels render:one FeatureReel f01-one-system en
pnpm --filter @academorix/reels render:one FeatureCarousel f03-coach-app ar   # all 5 slides
pnpm --filter @academorix/reels render:one LaunchFilm 16x9 en
pnpm --filter @academorix/reels render:one Countdown en                 # every countdown day, English
node apps/reels/scripts/render.mjs frames FeatureReel-f01-one-system-en 45,150,650   # review stills → out/_frames/
node apps/reels/scripts/render.mjs qa '^FeatureReel-f0[1-3]'            # first, middle, last frame of every match
pnpm --filter @academorix/reels index                                   # out/INDEX.md: every asset, channel, post date
```

Videos are H.264 + AAC at 30 fps (a silent AAC track when there is no voice); stills are PNG.

| Composition | Id | Format | Length |
| --- | --- | --- | --- |
| FeatureReel | `FeatureReel-<fNN-slug>-<lang>` | 9:16 1080×1920 | 20–30 s (23 s silent): hook 0–2 s → 3 device beats → trial end card |
| FeatureStory | `FeatureStory-<fNN-slug>-<lang>` | 9:16 | 3 frames × 5 s |
| FeatureCarousel | `FeatureCarousel-<fNN-slug>-<lang>-<1..5>` | 4:5 1080×1350 | still |
| FeaturePost | `FeaturePost-<fNN-slug>-<lang>` | 1:1 1080×1080 | still |
| LaunchFilm | `LaunchFilm-{16x9,9x16}-<lang>` | 16:9 1920×1080 and 9:16 | 60 s: logo reveal → problem → five doors → four hero features → CTA |
| Teaser | `Teaser-<lang>` | 9:16 | 8 s: logo reveal on a pattern → "2 Nov" |
| Countdown | `Countdown-<days>-<lang>` (7, 3, 1) | 9:16 | 6 s |
| Pricing | `Pricing-<lang>` | 4:5 | still: Starter 249 / Pro 449 / Business 799 AED a month; founding offer Pro at 249 for 12 months |
| Story | `Story-<set>-<n>-<lang>` | 9:16 | 5 s per frame: `teaser` (20 Oct), `countdown` (1 Nov), launch-day `live`, `poll`, `founding`, `thanks` |
| TeaserReel | `TeaserReel-<lang>` | 9:16 | 10 s: teaser.json `reel.onScreen`, one line per 2 s |
| TextPost | `TextPost-<post>-<lang>` | 4:5 / 1:1 | still: `teaser` (4:5), `countdown` (1:1), `launch` (4:5, Arabic only) |

## The brand layer (`src/brand/`)

- **Tokens** come from `@academorix/brand/tokens.css` (CSS variables under `data-theme`); nothing here holds a literal
  brand colour. Volt accents on Night (default) or Paper; Amber is the signal (caption underline, founding tag).
- **Motion** comes from the kit's `motion.json`, copied verbatim to `src/brand/motion.json`: enter with ease-burst,
  exit with ease-drive at 0.7×, the 12° lean, the speed-bar sweep from the reading-start edge (mirrored in RTL).
- **Fonts**: the kit's OFL woff2 files in `public/brand/fonts/`, loaded with `@remotion/fonts`; rendering waits for
  every face (`delayRender`). Barlow Condensed 900 italic for display, Barlow for body, Geist in the endorsement,
  Changa + Tajawal for Arabic.
- **Marks** are the outlined SVGs (`public/brand/logos/`) and never animate: no draw-on, morph or bounce. The logo
  reveal is the kit's two-sweep sequence (3314 ms), ported frame for frame in `LogoReveal`.
- **Safe areas** (`formats.ts`): 9:16 keeps the top 14 % and bottom 20 % clear; titles stay inside title-safe.
- No glass, no blur, no top-line highlights. EN and AR are separate renders; Arabic is RTL with Latin digits.

Refresh the copied kit assets (fonts, patterns, pictograms, illustrations, outlined logos) and
regenerate `src/brand/fonts.generated.ts` with `node scripts/sync-brand.mjs [path/to/brand-kits/academorix]`.

Components: `LogoReveal`, `SweepTransition` / `CutSweeps`, `KineticHeadline`, `LowerThird`, `TitleCard`, `EndCard`,
`Captions`, `DeviceFrame` (phone 390×844, laptop 1440×900), `FeatureCallout`, `Countdown`, `PricingCard`, and the
`Pattern`, `Lockup`, `BrandSymbol`, `Pictogram` brand pieces.

## Content contract

The schema is `src/content/schema.ts` (zod). A file that fails it fails the bundle with the zod error.

- `content/features/fNN-<slug>.json` — the file name must equal `${id}-${slug}.json`:
  `{ id: "f01", slug, order, feature, draft?, visuals: { clips: string[], slides?: string[], pictogram?,
  illustration? }, en, ar }`, each language `{ hook, beats: [3], cta, voice?: "reel"|"formal"|"family", voiceover,
  onScreen: string[], caption, hashtags: string[], linkedin, carousel: [{ title, body } × 5] }`.
  `pictogram` is a path under `public/brand/pictograms` without `.svg` (`core/coach`); `illustration` a stem under
  `public/brand/illustrations` (`attendance`). The end card's headline is the last carousel title.
- **Clips.** `visuals.clips[i]` names the capture for beat *i*; `visuals.slides[i]` for carousel slide *i* (defaults to
  `clips`). A clip is a manifest id in the render's language, `ar:<id>` / `en:<id>` to pin another language, or `-` for
  no screen. A clip with no capture in that language also renders as no screen: the beat becomes its line in kinetic
  type over the feature's illustration. **There is no stand-in screen**: never point a beat at a screen that does not
  show what the line says, and never at a mock of a feature that is not built (see the brand skill's claims list).
- `content/launch.json` — the launch film: `heroes` (4 feature ids) + `heroClips`, and per language `problem` (2–4
  lines), `doorsTitle`, `doors` (5 × `{ title, body, pictogram }`), `heroLines` (4), `close`, `cta`.
- `content/teaser.json`, `content/countdown.json`, `content/launch-day.json` — story frames (`onScreen`, `note`:
  "paper" sets the light ground, "volt on the number" colours the figures, "grid" adds the 12 feature pictograms;
  `sticker` is added in the app when posting) and the text posts. `launch-day.json` mirrors the story sets of
  `launch-day.md`; change the line there first.
- `public/captures/{en,ar}/` + `public/captures/manifest.json` — `[{ id, file, lang, kind: video|image, surface:
  console|mobile, w, h, durationMs?, features: string[] }]`, `file` relative to `public/captures/` (written by
  `capture/capture.mjs`). `console` plays in the laptop frame, `mobile` in the phone; every screen carries
  "Demo academy · sample data".
- `public/audio/<lang>/<id>.mp3` + `<id>.words.json` (`[{ text, startMs, endMs }]`) — optional. With them the reel
  runs to the voice length (clamped to 20–30 s) with word-by-word captions; without them it runs a timed silent
  track and builds captions from `onScreen`.

## Voice

```sh
ELEVENLABS_API_KEY=… pnpm --filter @academorix/reels voice [f01 f03] [--lang ar] [--music bed.mp3] [--force]
```

`scripts/voice.mjs` reads the key from the environment only — a human sets it in their shell; it is never written to a
file. Unset, it prints what is missing and exits 0. For each feature × language it calls ElevenLabs
`/v1/text-to-speech/{voice}/with-timestamps` with `eleven_v3` (falling back to `eleven_multilingual_v2`), turns the
character alignment into word timings, masters the audio to −14 LUFS / −1 dBTP with ffmpeg (an optional music bed sits
18 dB under the voice) and writes `public/audio/<lang>/<id>.mp3` + `.words.json` (gitignored).

Voices are in `voices.json`, chosen per language by the content's `voice` key (default `reel`):
`ar.reel` Abdullah Saadoun (Saudi, casual), `ar.formal` Saud (deep, formal), `ar.family` Nouf (Saudi commercial,
female; parent-facing pieces such as the f04 family-app reel). The English voices are ElevenLabs default voices
— `en.reel` Liam, `en.formal` George, `en.family` Sarah — picked as strong natural reads and **replaceable**.

**Plan:** the ElevenLabs account is on the free tier, which answers HTTP 402 `paid_plan_required` for Voice Library
voices (all three Arabic voices) through the API. `voice.mjs` detects it, prints "upgrade the ElevenLabs plan" and
exits 0; renders carry on with the silent track. Upgrade to Starter or above to generate the Arabic voice.

## Arabic review

Fixed Arabic lines (`src/content/strings.ts`) and the draft Arabic copy need a native writer's pass before publishing
(the kit's rule: Arabic is written first-hand, never translated).

## Licence

Remotion is free for individuals and companies of up to 3 people; **a company of 4 or more needs a Remotion Company
License** (<https://www.remotion.dev/license>). Buy one before this renders for the business. Fonts are SIL OFL 1.1
(`public/brand/fonts/LICENSE.md`).
