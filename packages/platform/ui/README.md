# @academorix/ui

Shared web parts for the landing and the console: `ArrowLink`, `Callout`, `ImmersiveHero`, the header tone
(`HeaderToneProvider`, `useHeaderMode`) and `@academorix/ui/parts.css`. See `apps/academorix/docs/src/internal/standards/ui.md`, "Shared parts".

Platform-free rules shared with the phone: `@academorix/ui/feedback` (toast times), `@academorix/ui/names`,
`@academorix/ui/person` and `@academorix/ui/opening` (the brand opening's timeline: the desktop and web console
play it from `apps/academorix/console/src/functions/opening-audio.function.ts`, the phone from `apps/academorix/mobile/src/components/onboarding/opening.tsx`;
its picture functions are worklets so the phone runs them on the UI thread).
