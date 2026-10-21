# 0028 — Expo Insights yes, Expo Observe no (mobile)

- Status: Accepted
- Date: 2026-10-18
- Deciders: the owner ("add all missing insights and observe if needed", 2026-10-18)
- Refines: `apps/mobile/store/PLAY-CONSOLE.md` §5a (Families SDK check), `APP-PRIVACY.md`

## Context

The audience includes under-13s, so any SDK that sends data is checked against the Families policy and
the "no personal data" rule in `AGENTS.md`. Source of both packages read at SDK 57 (`expo-insights@57.0.21`,
`expo-observe@57.0.25` with `expo-app-metrics@57.0.22`).

## Decision

1. **`expo-insights`: added.** On launch it makes one GET to `i.expo.dev` with the random per-install
   id (`eas_client_id`, the id `expo-updates` already sends), project id, app version, platform and OS
   version. No account, no device name, no hardware or advertising id. It feeds the active-user charts
   in the EAS dashboard.
2. **`expo-observe`: not added.** It dispatches session metrics with device model, locale, battery level
   and network type next to the install id and session ids, and offers no option to drop the install
   id (`dispatchingEnabled` / `sampleRate` only switch it off or thin it). Sentry already covers
   crashes. Not worth a second device-profile stream in a children's app.
3. **Push notifications** are sent by the backend through the Expo push service; the dashboard is empty
   only because no pushes have been sent.

## Consequences

- New native module: the next store build must be a full EAS build.
- Store answers updated: Apple "Other Diagnostic Data" = Yes, not linked, no tracking; Play "Diagnostics".

## Revival trigger

Observe: if Expo ships an option to drop or rotate the install id and the metrics fields can be limited
to startup timings, re-run the Families review.
