# Mobile kit guide (17 Nov 2026)

For the next person who builds or reviews a mobile screen, and for the build lane that must write the mobile look into `docs/standards/ui.md`.
Everything here was read from the code in `apps/mobile` on branch `claude/mobile-revamp-5a407b`. Where a fact comes only from a commit message and not from code, it says so.

## 1. Overview

The kit is a set of shared pieces for the mobile look: a poster, a tone pool, pictures on a stage, faces, counts, rings, bars, a code field, a live pulse and the brand marks. A screen uses these pieces. It does not draw its own.

| Where | What |
| --- | --- |
| `apps/mobile/components/ui/` | The pieces and their pure helpers (`*-logic.ts`, `*-state.ts`, `rise-delay.ts`, `media-stage-ratio.ts`, `live-pulse-claim.ts`) |
| `apps/mobile/components/brand/programme-tone.ts` | One function from a sport key or programme name to the class names a surface needs |
| `apps/mobile/lib/motion-tokens.ts` | Every duration, easing, spring and the press scale |
| `apps/mobile/components/ui/calm-screens.test.ts` | The test that keeps poster and motion out of calm routes |
| `apps/mobile/scripts/add-strings.mjs` | The one way to add strings |
| `apps/mobile/app/kit.tsx` | The dev gallery |

How to see the pieces: run a development build and open the route `/kit` (deep link `academorix:///kit`). The page shows every piece with made-up props and has a "Replay animations" button (`testID` `kit.replay`) that replays everything that plays once. Facts about the gallery:

- In a release build (`!__DEV__`) it renders nothing and redirects to `/`.
- It is in no tab, no layout entry and no link. The route inventory skips it (`DEV_ONLY_ROUTES` in `scripts/check-route-inventory.mjs`), so the Maestro tours never visit it.
- No images, no network, no `@academorix/api` hooks. Its words are dev-only English literals, and `check-i18n-literals.mjs` skips the file.
- It follows the device theme. Switch the device between light and dark, and try Arabic, to look at both.
- `ProductLockup` draws the Academorix wordmark alone for all four products until the lockup art is supplied (`components/ui/lockups.ts`), so the four look alike in the gallery.

## 2. The pieces

Props listed are the ones that matter. Words always come from the caller, already translated. "A11y" means the piece names itself to a screen reader and colour is never the only signal.

| Name | File | What it is for | Props that matter | Rule that binds it |
| --- | --- | --- | --- | --- |
| `Rise` | `rise.tsx` | A block of a screen that arrives in order | `index` (arrival order, 0 first), `className`, `style`, `testID` | Motion: plays once on mount, opacity and a 12 pt translateY only. Banned on calm routes. No a11y role of its own |
| `CountUp` | `count-up.tsx` | A big whole number that counts up once | `value` (a number only), `className`, `testID` | Motion: counts once, a later change shows the new value without counting. Money: takes a number, never a formatted string, and `count-up.test.ts` fails if a money result is passed. Banned on calm routes. A11y: label is the final number |
| `ProgressRing` | `progress-ring.tsx` | A ring that fills once | `value` (0 to 100), `color` (already resolved), `size` 40, 64 or 96, `label`, `children` (replaces the centre), `valueHidden` | Motion: fills once after `KIT_MS.settle`, a new value springs on. A11y: `progressbar` role with value text, centre text shows the percent. `valueHidden` draws the fill but gives no figure (a goal under `numbersHidden`) |
| `SpeedBars` | `speed-bars.tsx` | A slanted bar that fills once, at the 12 degree lean | `value` (0 to 100), `color` (optional, else the brand mark colour), `height`, `label`, `showValue` | Motion: grows once from the start edge, flips in right to left. A11y: `progressbar` role, percent as text |
| `SuccessTick` | `success-tick.tsx` | A circle and a tick that draw themselves once | `size` 24, 48 or 72, `color`, `label`, `onDone` | Motion: plays once, `onDone` fires at the end (at once under reduced motion). Allowed on calm routes. A11y: an image named by `label` |
| `CodeField` | `code-field.tsx` | A typed code (HeroUI `InputOTP`): sign-in, pickup, verification | `value`, `onChange`, `length` (4 to 8, default 6), `status` (`idle`, `success`, `error`), `errorMessage`, `label`, `onComplete`, `calm`, `autoFocus`, `disabled` | Calm prop. Digits only, Latin, left to right in every language. A pasted code arrives 90 ms a digit. Success runs a wave then a tick, error shakes once. Error shows an icon and text and fires an error haptic. A11y: announced on iOS, live region on Android |
| `CodeDisplay` | `code-field.tsx` | A code that is shown, not typed (pickup, order, pass) | `code`, `label`, `calm` | Calm prop. Each character arrives once, 90 ms apart. The code never goes into a `testID` or a log |
| `ExternalMark`, `ExternalLink` | `external-mark.tsx` | The arrow-leaving-a-box mark on a link that leaves the app | `ExternalLink`: `label`, `url`, `onPress`, `className`; `ExternalMark`: `size` | A link that stays in the app never carries it. Only `https:`, `mailto:` and `tel:` open, anything else is dropped. Mirrored in right to left. A11y: "{label}, opens outside the app" |
| `MediaStage` | `media-stage.tsx` | Every photo, clip, product shot or album tile | `ratio` (1:1, 4:5 default, 16:9, 9:16), `label` (required), `uri`, `programme`, `noDiskCache`, `scrim`, `fill`, `rounded`, `topStart`, `topEnd`, `bottomStart`, `bottomEnd`, `center` | Reserves its box from the ratio alone, so a late picture never moves the layout. Tone ground while loading or when there is no picture, never a grey box. `label` says what the picture shows, never a person's name. Personal pictures use `noDiskCache` (section 5) |
| `GlassTag` | `media-stage.tsx` | A small tag on a picture ("Live", "12 photos") | `label`, `leading` | Glass where the system has it, a solid dark chip otherwise and whenever reduced transparency is on. The words carry the meaning |
| `Sticker` | `media-stage.tsx` | A slanted accent word on a picture (a score, an award) | `label`, `tone` (`accent` or `dark`), `size` (`md` or `sm`) | Brand lean, mirrored in right to left |
| `ToneGround`, `useReduceTransparency` | `media-stage.tsx` | The deep tone ground of a stage; the device setting as a hook | `programme` | Night with the tone fading in from the top in bands. Decorative |
| `PhotoCard` | `photo-card.tsx` | A picture-first card, one target, equal heights in a row | `title`, `subtitle`, `pictureLabel`, `uri`, `programme`, `ratio` (16:9 default), `scrim`, the four corner slots, `onPress`, `accessibilityLabel`, `testID` (required) | One pressable target for the whole card. Title two lines, subtitle one, the text block keeps its height. With no `onPress` it is a plain card |
| `StripeRow` | `stripe-row.tsx` | A row that belongs to a session, team or child, with a slanted programme stripe | `title`, `subtitle`, `programme`, `leading`, `trailing`, `onPress`, `accessibilityLabel`, `accessibilityHint`, `selected`, `stripe`, `titleBold`, `subtitleLines`, `footer`, `children`, `pressableProps`, `testID` (required) | One 44 pt target when pressable, so the trailing slot holds a pill or a chevron, not a control. Use `footer` for buttons outside the target. Stripe mirrors in right to left. `titleBold` is a second signal beside an unread dot |
| `StoryRing` | `story-ring.tsx` | The ring around a 64 face in a story tray, profile head or team header | `state` (`unseen`, `seen`, `live`, `own`), `stateLabel` (required), `children` (the 64 face), `programme`, `caption`, `liveTag`, `onPress`, `testID` (required) | Colour is never the only signal: thickness, dash, a live tag and a plus differ too. The live state carries the shared live pulse |
| `LivePulse`, `LivePulseRing`, `LiveChip` | `live-pulse.tsx` | The one loop: a dot, a ring, a "Live" chip | `live` (false means no loop), `size`, `tone` (`danger`, `onDanger`), `borderWidth`; `LiveChip`: `label` | Motion: one of the only loops. One loop per screen (section 3). A11y: the pulse is decorative, the chip carries the word |
| `IllustrationPanel` | `illustration-panel.tsx` | A brand illustration, a heading, one sentence, at most one action. It is what `Empty` draws for a named illustration | `illustration`, `title`, `description`, `actionLabel` with `onAction`, `compact`, `calm`, `testID` (default `state.empty`) | Calm prop: no motion, smaller drawing, neutral action. Otherwise rises in once. The action needs both its label and handler to show |
| `Empty` | `empty.tsx` | The empty state of any screen or section | `illustration` (a name or a node), `pictogram`, `icon`, `title`, `description`, `actionLabel`, `onAction`, `compact`, `calm`, `testID` | Calm prop. A named illustration goes through `IllustrationPanel` |
| `HeroPoster` | `hero-poster.tsx` | The deep poster that opens a tab root or the first screen of a flow | `programme`, `eyebrow`, `title` (two lines), `action` (`label`, `onPress`, `testID`), `cutout`, `index` (wraps in `Rise`), `testID` | At most one primary action. Chalk type in light and dark. Bars and cut-out are decorative, so give a person's name elsewhere. Banned on calm routes |
| `ToneGlow` | `tone-glow.tsx` | A quiet tone pool behind the top of a screen body | `programme`, `height` (default 280), `testID` | Decorative, never moves, never takes a touch. Place it first in the screen body. Banned on calm routes |
| `PressableScale`, `usePressFeedback`, `heroPressAnimation` | `press.tsx` | One press pattern for pressables that are not a HeroUI `Button` | `accessibilityRole`, `accessibilityLabel`, `testID` (all required), `disabled`, `disabledReason` | Press scale 0.97 by spring, no scale under reduced motion, the opacity dip stays. Disabled is 50 % opacity and the reason is read as the hint |
| `ProductLockup` | `product-lockup.tsx` | "Pay, Studio, Shop, Showcase by Academorix" | `product`, `size` (`md` 22 or `lg` 28), `align` (`center` or `start`), `ground` (`auto`, `light`, `dark`) | Pay once per screen where money is paid, a method is saved or a receipt is shown. Never invents lockup art: draws the wordmark alone until art exists. A11y: the product's full name |
| `Avatar` | `avatar.tsx` | The one avatar | `firstName`, `lastName`, `role`, `photoUrl`, `size` (`xs` 24, `sm` 32, `base` 40, `md` 44, `lg` 64, `xl` 96), `seed`, `sportKey`, `avatar`, `face` (`character` or `initials`), `initials`, `programme` (adds a thin ring), `verified`, `photoCachePolicy` | Name is always the accessible name. A photo wins over both fallbacks, and a failed photo falls back to the character without the verified mark |
| `RoleAvatar`, `InitialsTile` | `role-avatar.tsx` | The drawn character; initials on a programme-toned tile | `RoleAvatar`: `name`, `role`, `seed`, `shape`, `size`; `InitialsTile`: `name`, `initials`, `programme`, `shape`, `size` | Never drawn from anything but the name the screen already shows. Not hashed or stored |
| `StaffAvatar` | `staff-avatar.tsx` | A person shown in a staff role | `userId`, `role`, `size` plus the `Avatar` face props | Asks for an official photo only for a staff role with a login. Verified mark and memory-only cache (section 5) |
| `Face` | `staff-avatar.tsx` | One call for the right face | `kind` (`staff`, `athlete`, `guardian`, `household`), `size` (`xs`, `sm`, `base`, `lg`), `userId`, `role`, `photoUrl`, `programme` | Staff gets the official photo, athlete the drawn character (photo only where the caller may already show one), guardian the drawn avatar, household initials on a round tile |
| `AvatarGroup` | `staff-avatar.tsx` | Overlapping faces with a "+N" tile | `people` (each has an `id` and face props), `max` (default 3), `size` (default `sm`), `testID` | One image to assistive tech, labelled with every name, shown or not. Overlaps on the start side, so it mirrors |

Helpers worth knowing: `programmeTone(key)` returns `stripe`, `poster`, `ring`, `soft`, `onSoft`, `glow` and `colorVar` as static class names (no key means the accent, an unknown sport sorts under Community). Use `programmeTone(...).colorVar` with `useCSSVariable` when a piece wants a resolved colour (`ProgressRing`, `SpeedBars`). Never type a programme colour in a screen, and never write `if (sportKey ===`.

## 3. Motion rules

All values live in `apps/mobile/lib/motion-tokens.ts`. No screen types a duration. `motion-tokens.test.ts` reads `packages/academorix/brand/tokens.css` and pins the numbers.

1. **Plays once.** Entrances, counts, rings, bars, ticks and drawn illustrations play when they first appear and never again. A later change of value does not replay a count. A ring or bar springs on from where it is.
2. **Loops only for live.** Loading and real progress (a story's or clip's progress) may move. The only decorative loop is the live pulse.
3. **One halo per screen.** Every `LivePulse` and `LivePulseRing` asks `haloRegistry` (`live-pulse-claim.ts`). Only the newest mounted one loops, the others show the settled dot. The newest wins because the screen on top of a stack mounts after the ones below it. `live={false}` registers nothing.
4. **Reduced motion settles.** Under reduced motion every piece shows its final state at once: no wait, no transform, no loop. The words, icons and haptics stay. Switching it on mid-animation also settles. Read it with `useReducedMotion()` from `@/lib/motion`.
5. **Money never animates.** Money is integer minor units shown through `formatMoney`. `CountUp` takes a number only, and its test fails the build if a screen hands it a money result. Do not put `Rise`, a count or a ring on an amount.
6. **Transform and opacity only.** The exception is a paint property on a drawn path (the dash offset of a ring or tick).
7. **Press feedback is one pattern.** Scale 0.97 by spring (`PRESS_SCALE`, `SPRINGS.arrive`), no scale when reduced.

| Token | Value |
| --- | --- |
| `MOTION_MS` | instant 80, quick 140, snap 200, sprint 280, sweep 420 |
| `EASE` | burst, drive, sweep, press (cubic-bezier control points from `tokens.css`) |
| `KIT_MS` | count 1300, ring 1200, bars 900, draw 600, settle 250 (wait before a count, ring or bar), drawSettle 300, shake 360 |
| `RISE` | stagger 70 ms a block, first wait 120 ms, translateY 12 pt, total stagger capped at 400 ms |
| `DIGIT_STAGGER_MS` | 90 (digits of a code) |
| `WAVE_STAGGER_MS` | 40 (success wave across code cells) |
| `SPRINGS` | `arrive` (blocks, digits), `pop` (a tick, a cell), `fill` (a ring or bar) |

Note that the live pulse's own loop length (1800 ms) is a constant in `live-pulse.tsx`, not in `motion-tokens.ts`.

## 4. Calm screens

Safeguarding, medical, incident, deletion and security screens take no poster and no motion beyond loading and the success tick.

A prop is not enough, so `components/ui/calm-screens.test.ts` scans these paths (a folder covers every file below it):

`app/safety`, `app/medical`, `app/cases`, `app/documents/sign`, `app/account-deletion.tsx`, `app/security`, `app/suspended.tsx`, `app/staff/(incidents)`, `app/staff/(desk)/pickup.tsx`, `components/safety`, `components/care`, `components/security`.

It fails if any source file there imports `hero-poster`, `tone-glow`, `rise` or `count-up`. It is a plain text scan of module specifiers (static, dynamic, `require`, bare imports and re-exports) by the last path segment. `rise-delay` is a different file and is allowed. Test files are not scanned. If you add a calm route, add its path to `CALM_PATHS`. A second test checks that the listed paths exist, so a rename cannot empty the check.

What is still allowed in a calm route: `SuccessTick`, loading states, `ProgressRing` and `SpeedBars` are not on the banned list, so a reviewer must still judge them. Keep calm screens quiet.

Calm props that exist:

| Piece | What `calm` does |
| --- | --- |
| `CodeField` | No stagger, wave or shake. The words, the icon, the error haptic and the success tick stay |
| `CodeDisplay` | The characters are there at once, nothing arrives (a pickup code uses this) |
| `Empty` and `IllustrationPanel` | No motion, a smaller drawing (96 or 128 wide), a neutral secondary action |
| `AuthFrame` (`components/auth/auth-frame.tsx`) | No `ToneGlow` and no rotating brand panel, one quiet column at every width. Used by `suspended` and the required security step |

Story, highlights, live video, camera and scanner screens are not calm but are always dark. The story screens use an `AlwaysDark` scoped theme (from the C-stories commit message).

## 5. Faces and children

- **A face is the drawn character or initials.** Use `Face` with the right `kind`. An athlete shows the drawn character on the kit tile, or initials on a programme tile with `face="initials"`. A guardian shows a drawn avatar and never a photo. A household member shows initials on a round tile. Pass `programme` for a thin ring in the programme's tone.
- **Staff show an approved official photo, with the verified mark.** `StaffAvatar` asks for a photo only when the role is a staff role and the row has a login (`staffPhotoWanted`). `useStaffPhoto` batches every avatar on a screen into one request and renews the 5 minute link itself. The link is never stored. The image is kept in memory only (`photoCachePolicy="memory"`). The character shows while there is no approved photo, while the link loads, and when the image fails. A social sign-in picture is never an official photo. The verified mark appears only after the photo has loaded, and the name then reads "official photo". The server decides who is staff and which photo anyone may see.
- **Never a bundled photo.** Real people are shown by the drawn character, initials or a server-issued signed link, never a stock or bundled picture. I found no bundled photo in the pieces above, but I did not scan the whole app for one.
- **`noDiskCache` for personal pictures.** `MediaStage` passes `noDiskCache` to `ImageSlot` (`components/community/media.tsx`). With it set, the source is the plain signed URL and `cachePolicy` is `"none"`; without it the image uses `cachedImageSource` with a disk cache key per object. Set it on a receipt, an ID or any picture that identifies a child or a person. A `MediaStage` `label` says what the picture shows and is never a person's name.
- **Special-category data** (medical, safeguarding, pickup) is never cached (`gcTime: 0`) and never appears in a notification or analytics. That is AGENTS.md rule 6 and applies on top of the picture rules.

## 6. Strings

All copy goes through the catalogues in `packages/figentra/i18n/locales/` (`en.json`, `ar.json`, `ru.json`). Add keys only with the script, so two builders working side by side never overwrite each other.

```
node apps/mobile/scripts/add-strings.mjs <fragment.json>
```

Fragment format: one JSON object, each key mapped to all three languages.

```json
{
  "mobile.example.title": { "en": "Your week", "ar": "...", "ru": "..." }
}
```

What the script does and refuses:

| Case | Result |
| --- | --- |
| No file given, or the file does not exist | Usage message, exit 2 |
| A key is missing `en`, `ar` or `ru`, or one is empty | Error naming the key and language, exit 1, nothing written |
| An em or en dash in the `en` or `ru` text | Error, exit 1, nothing written. The `ar` text is not checked for dashes |
| A key already exists with the same text | Left alone |
| A key already exists with different text | Error "already in `<lang>.json` with different text; use a new key", exit 1, nothing written to any file. Use a new key |
| Success | Keys inserted at their sorted place, two-space JSON layout kept, "added N keys (en, ar, ru)" |

The lock is a folder `academorix-add-strings.lock` in the system temp folder. The script waits up to about 60 seconds for it (600 tries, 100 ms apart) and takes over a lock older than 60 seconds (a run that died). It always releases the lock, also when it refuses. `ADD_STRINGS_LOCALES` points it at another folder (its own test uses a copy).

It does not check placeholders such as `{value}` against the other languages, so read your three texts side by side. `check-i18n-literals.mjs --max 0` in the lint chain then fails any hard-coded literal left in a screen.

## 7. Gated pieces

These were built props-driven, mounted nowhere, or behind an explicit unavailable state because the server contract does not exist yet. Nothing is faked. The "waits for" column comes from the commit messages (`git log --oneline d985c686a..HEAD`, then `git show -s <rev>`). I did not check the server code, so treat those lists as the builders' statement and confirm against the API before wiring.

| Commit | State | What is built (where) | Waits for (server contract) |
| --- | --- | --- | --- |
| C-shop (`9db8592f8`) | Routes gated, not open | Shop home, collection, product, kit pack, kit prompt (`app/shop/*`, `components/shop/*`) show the existing not-open-yet state. The basket is live: in-memory per user, totals from `useOrderQuote` (ids and quantities only), integer minor units | A family catalogue read: products, collections, pictures, sizes, sold-out, kit packs. Shop is gated on the payments module |
| C-shop-orders (`bf8abe46d`) | Live, with gaps | Check-out, placed screen, orders list and detail, collection code pieces, return sheet. Places the order with `useCreateOrder` and a per-attempt request key. `OrderCollection` is mounted with `null` | The only order-placing write is the admin endpoint (family permission unconfirmed, a refusal shows the failure toast). Missing: a collection points read, a collection code and collected date on `OrderView`, product pictures on order lines, a programme per order. The shop catalogue is still missing, so the basket is empty on a real device |
| C-wallet-pass (`f887f96a8`) | Live, with gaps | Family Wallet pass sheet, Add to Wallet entry on the child profile, check-in and gate pass rows. Hooks wired: `useWalletPasses`, `useIssueWalletPass`, `useRevokeWalletPass`. A pass shows exactly five facts: first name, drawn character, programme, valid-until, academy. The token is held in component state only. iOS hands the `.pkpass` to the share sheet. No PassKit module added | A pass invalid reason, `validUntil` on the pass, detection of "already on this phone" (needs a native module decision), a guardian flag (uses `can.editPreferences` today), a module flag |
| C-wallet-tickets (`15746f64e`) | Mounted nowhere | Ticket face, back and panel (`components/wallet/ticket-*`), staff ID card and gate display (`components/staff/me-id-*`), shop loyalty card (`components/shop/loyalty-*`). Ticket facts never carry a child name, surname, photo, birth date or medical text. The staff ID shows only the approved official photo or the drawn character. The loyalty reward-ready flag is the server's, never computed here | A ticket pass kind with admits, `usedAt`, `cancelledAt` and reason, a door code and issue and revoke hooks. A staff ID pass kind with gate code, role label, status and expiry. A loyalty read (stamps, points, `rewardReady`, reward title) and a redeem endpoint. `WalletPassKind` has no ticket or staff ID kind today |
| B-characters (`cf4f6df94`) | Behind an unavailable state | Athlete character picker pieces (`components/onboarding/character-picker.tsx`, `character-step.tsx`), card photo consent panel (live), avatar builder restyle. `CHARACTER_PICKER_AVAILABLE = false` in `lib/character.ts` | A `character` field on `AvatarConfig`, the athlete character asset map (the 32-key map, plan item P3), `Face` props for it, an arrival step. The trim colour is not stored, so that frame is not built. The withdraw copy of the card photo consent needs a read by the owner or build lane against what the server really does |
| B-household (`5a8e10d8d`) | Part mounted | Family tab poster, children and guardians, add a child are live. `InviteAnswer` (`components/enrollment/invite-answer.tsx`) and `QuotePermission` (`components/family/quote-permission.tsx`) are props-driven and mounted nowhere | A guest invite kind, a family trial invite, a quote permission consent kind, a `useMyFamilyInvites` hook |
| C-staff-me (`b6642e2d4`) | Part mounted | Mounted: the official photo flow and the member's expense claims (matched by submitter name, shown only with `expenses.view`). Not mounted, props-driven: tasks, checklist, week or shifts, credentials, payslips with a masked bank line, website consent (`components/staff/me-*`) | Self reads for payslips, credentials, tasks and shifts. A website consent field. A mine filter or a submitter id on expenses |
| C-stories (`4bc29ba71`) | Live, with gaps | Always-dark story viewer, clip player and walkthrough, tray on the kit ring, drafts, share sheet, highlights queue. Reactions only where the server says `story.canReact`, report only where `canReport`, the author sees a view count only | Hooks for story stickers, direct story posts, saved clips, and the highlight-to-post hand-off. Frame 7 (paused on hold) is not built because there is no auto-advance by design |
| C-community (`f50018021`) | Live, with gaps | Feed with poster and stripe post cards, reaction counts, rules, compose, report, live list with the live pulse. Reactions show counts only. The under-18 hold notice comes from the server | Server fields for spaces and space albums, pinned and poster posts, blocked member names, live cover and score |

Also pending: the `ProductLockup` art is absent (wordmark fallback) until it is supplied.

## 8. What the written standard still lacks

`docs/standards/ui.md` has the motion rules (5g.11) and "Every code field moves", and the external mark, but no mobile look text. The proposed text is section 6 of `docs/plans/mobile-revamp-map-2026-11-16.md`. The build lane should place it, and it should also settle these points, which the code relies on and the standard does not yet say or contradicts:

1. **The poster and the tone pool are artwork.** `HeroPoster` and `ToneGlow` are the gradient exception, next to the AI edge, card tier frame and soft 3D avatars in the "no gradient on a UI surface" row. `MediaStage`'s `ToneGround` (a tone fading in from the top over night, in banded layers) is the same exception.
2. **The live pulse is a loop.** ui.md 5g.11 says "Nothing loops except real progress and the AI streak" and "nothing counts, slides, tilts or loops" under reduced motion. The live pulse is a decorative loop for "live now". Add it to the exception list, with the rule that reduced motion shows a settled dot and no ring.
3. **One halo per screen.** The registry in `live-pulse-claim.ts` enforces it. The rule is only in the plan (section 6) today.
4. **The glass tag on a picture.** `GlassTag` is glass where the system has it and a solid dark chip under reduced transparency. The 5g.11 "glass rule" should name it as the only glass allowed on a picture, and say that the words carry the meaning.
5. **A deep poster-ground token.** `programme-tone.ts` says "There is no poster-ground token yet": `poster` is the programme tone at 45 % (the academy accent at 30 %) laid over `bg-night`, and `ToneGround` and `ToneGlow` use opacity classes the same way. Add a real token per programme in `global.css` and `tokens.css`, then switch `programmeTone` to it. Until then the poster is only approximately the same deep tone in light and dark.
6. **Programme tone on faces, rings and stages.** The standard says programme colours only on tags, stripes, dots, calendar blocks and chart series. The mobile look extends this to the poster, the tone pool, a face's ring and a stage's ground, as the plan text states. Academy-wide things take the accent.
7. **The shared pieces list and the calm-route rule.** Name `HeroPoster`, `ToneGlow`, `MediaStage`, `StoryRing`, `StripeRow`, `CountUp`, `ProgressRing`, `SpeedBars`, `CodeField`, `ProductLockup`, `ExternalMark` and `IllustrationPanel` as the only way to draw these, and record that `calm-screens.test.ts` enforces the calm list.
8. **Always-dark screens.** Story, highlights, live video, camera and scanner screens are always dark (plan text; the story screens use `AlwaysDark`).

## 9. How to check a new screen

Under the owner's rule for this box, while you implement you run only lint, formatting and the quick typecheck of the package you touched. Full test suites, browser tests and `pnpm verify` are run once at the end by the check session after `lane check-request`.

| Step | Command | What it covers |
| --- | --- | --- |
| Typecheck | `pnpm --filter @academorix/mobile typecheck` | `tsc --noEmit` for the app |
| Lint (in `apps/mobile`) | `pnpm run lint` | `oxlint` plus the chain of checks below |
| Format | `pnpm exec oxfmt -c .oxfmtrc.json <file>` from the worktree root | Formatting |
| Route inventory and tours | `pnpm --filter @academorix/mobile inventory` | `check-route-inventory.mjs` and `maestro-tours.mjs` (the `kit` route is skipped) |
| Tests (end of the workflow only) | `pnpm --filter @academorix/mobile test` | `vitest run`, including `calm-screens.test.ts`, `count-up.test.ts`, `code-field.test.ts`, the motion token test |

`pnpm run lint` runs these checks in order, and each can be run alone with `node scripts/<name>.mjs`:

| Script | What it catches |
| --- | --- |
| `check-store-version.mjs` | `app.json` and store config versions that differ, or a wrong runtime version policy |
| `check-route-inventory.mjs --check` | A route missing from the inventory |
| `maestro-tours.mjs --check` | Tours out of date |
| `check-i18n-literals.mjs --max 0` | A hard-coded string in a screen |
| `check-families-sdks.mjs` | A build that breaks the Families-policy SDK rules |
| `check-console-paths.mjs` | An "Open in console" path that no console route matches |
| `check-hex.mjs` | A raw hex colour in a screen |
| `check-ai-mark.mjs` | A stock sparkle icon in an AI component |
| `check-rtl-icons.mjs` | Directional icons that do not mirror (name-based, not read in detail) |
| `check-a11y-pressables.mjs` | A pressable without a label or `testID` (rule 4; I did not read this script, so the exact scope is unconfirmed) |
| `check-toast-haptics.mjs` | A success or danger toast without a haptic |
| `check-query-pending.mjs` | A pending branch that is a bare skeleton |
| `ci/scripts/check-query-keys.mjs` | Query key rules |
| `ci/scripts/check-illustrations.mjs` | Illustration rules |

Review checklist for a new screen:

- Pieces from the kit only; no own poster, ring, avatar or press style.
- Every pressable has `accessibilityLabel` and a `testID` (spec 050 naming). Colour is never the only signal.
- Light, dark, Arabic (mirrored) and large text all look right in `/kit` and on the screen.
- Reduced motion shows the settled state, and no money figure animates.
- A calm route is in `CALM_PATHS` and imports no banned piece.
- Special-category data has `gcTime: 0` and is in no notification or analytics event.
- Strings added with `add-strings.mjs` in all three languages, with no em or en dashes.

Checks that need a simulator or device (the human, not this box): the look of each piece in light and dark and in right to left in `/kit`, reduced motion and reduced transparency switched on in system settings, VoiceOver and TalkBack reading of `CodeField`, `StoryRing` and `AvatarGroup`, the haptics, Wallet pass hand-off on iOS and Android, and a live pulse with two live things on one screen (only one may loop).
