# 0035 — Community clients: an in-app emoji picker (no dependency) and `expo-video`

- Status: Proposed
- Date: 2026-11-11
- Deciders: owner; drafted by Claude
- Spec: [`apps/docs/src/internal/specs/055-academy-community`](../../apps/docs/src/internal/specs/055-academy-community/design.md) · CD-4

## Context

HeroUI Native / Native Pro and HeroUI v3 / Pro have no emoji picker and no video player. The
owner asked for emoji reactions with an emoji picker and for video.

## Decision

1. **Emoji picker: our own component, no package.** The emoji list (grouped, searchable by
   keyword) is data in `@academorix/domain` (`community/emoji.ts`); the picker is composed from
   HeroUI components on each surface (mobile: a bottom sheet with a grid; console: a popover).
   It is the first entry of a new pattern in `apps/docs/src/internal/standards/ui.md`.
2. **A reaction is one emoji** (`isSingleEmoji`, checked on the server); six quick reactions are
   shown first.
3. **Video playback: `expo-video`** (Expo first-party) on mobile, the browser's `<video>` on the
   console. Added only when a video provider is chosen (ADR 0034); until then no player ships.

## Consequences

- No third-party emoji package to audit or theme; the picker follows tokens, dark mode and RTL.
- The emoji list is ours to maintain (a fixed, curated set, not all of Unicode).

## Rejected

- A third-party emoji picker package (own styling, bundle weight, no RTL guarantee).
- A fixed set of six reactions with no picker (the 2026-11-11 request asks for a picker).
