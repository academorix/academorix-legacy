# Mobile look: text for docs/standards/ui.md (proposal, 17 Nov 2026)

For the build lane to place in `docs/standards/ui.md`. The map (`mobile-revamp-map-2026-11-16.md`, section 6) proposed a first
text on 16 Nov. This version is updated for what the revamp actually built and for what the reviews found. It changes no
code. Until it lands, the written standard still says "nothing loops except real progress and the AI streak", "no gradient
on a UI surface" and "programme colour for tags, stripes, dots, calendar blocks, chart series only": the mobile screens
already break those lines on purpose (live pulse, tone pools, posters), so the text below is the owner's rule that makes
them allowed. The guide to the pieces is `mobile-kit-guide-2026-11-17.md`.

## The text

> **Mobile: the look (owner, 15 and 16 Nov 2026).**
>
> **Colour.** On mobile the programme colour of a session, team or child may also tint (a) the hero poster that opens a
> tab root or the first screen of a flow, (b) a tone pool behind the top of a screen, (c) a face's ring, a stripe on a row
> and a media stage's ground. Academy-wide things take the accent. The poster and the pool are artwork (the gradient
> exception). The accent stays the one action colour: one accent action per screen, never white. A deep poster ground
> comes from a token per programme, not from a colour written in a screen.
>
> **Pieces.** Shared components only: `HeroPoster`, `ToneGlow`, `MediaStage` (with `GlassTag` and `Sticker`), `PhotoCard`,
> `StripeRow`, `StoryRing`, `LivePulse`, `CountUp`, `ProgressRing`, `SpeedBars`, `Rise`, `SuccessTick`, `CodeField` and
> `CodeDisplay`, `ProductLockup`, `ExternalMark` and `ExternalLink`, `IllustrationPanel`, `Face` and `AvatarGroup`,
> `PressableScale`. No screen draws its own. A glass tag may sit on a picture (floating chrome on media).
>
> **Motion.** Entrances (`Rise`), counts, rings and bars play once. Loops are allowed only for live (the live pulse), a
> story's or clip's progress, and loading. At most one halo per screen. A counting number takes a whole number that is not
> money: money never animates; amounts and prices are plain text. Reduced motion shows the settled state at once.
>
> **Calm screens.** Safeguarding, medical, incident, concern, document signing, account deletion and security screens take
> no poster, no tone pool, no `Rise` and no `CountUp`; their only motion is loading and the success tick. Typed and shown
> codes there use the calm variants. A test (`components/ui/calm-screens.test.ts`) fails if a listed calm route imports
> one of the banned pieces.
>
> **Always dark.** Story, highlights, live video, camera and scanner screens are always dark, whatever the device theme.
>
> **Children and pictures.** A child is shown as the drawn character or initials; never a bundled photo. Staff show the
> approved official photo with the verified mark. A picture of a person that is personal or special category (a receipt,
> a pickup photo, a private message picture, an incident photo, a story) is never written to the disk image cache.

## What this text needs from the build lane

| Need | Why |
| --- | --- |
| A deep poster-ground token per programme | `HeroPoster` lays the programme tone at 45 percent over `bg-night` today. |
| The mobile look text above in ui.md, and the Rules index lines it contradicts changed | Reviews flagged the live pulse loop, tone pools and posters as not yet allowed by the written standard. |
| Product lockup artwork (Pay, Studio, Shop, Showcase, light and dark) | `components/ui/lockups.ts` is a TODO map; every lockup shows the wordmark. No screen should present a product lockup as final before it exists. |
| Confirm `border-mark` and `text-accent-soft-foreground` as tokens | The faces and the initials tile use them. |
| The athlete `character` field, its asset set and the `Face` props (P3) | The character picker is built and mounted nowhere until then. |

## Open decision for the owner

Feed pictures of children (post cards, shared embeds, the immersive feed, the moderation carousel) still go through the
disk image cache and persist on the device after their signed link expires. Story pictures, expense receipts, pickup
photos and private message pictures do not. If children's pictures must never be stored, the feed needs the same
`noDiskCache` setting; it is one prop on each place.
