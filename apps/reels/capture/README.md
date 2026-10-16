# Reel captures

Screen footage and stills for the Academorix launch reels, written to `apps/reels/public/captures/`
(`{en,ar}/<id>.mp4|png` + `manifest.json`). Sample data only: the fictional **Elite Sports Academy**
(the same demo world the seed uses); no real academy, family or athlete appears.

## Re-run

```bash
# from the repo root; needs Playwright's Chromium (pnpm store) and ffmpeg
node apps/reels/capture/capture.mjs                    # everything (~15 min)
node apps/reels/capture/capture.mjs console-fees mobile # only ids containing these strings
```

Overrides: `BRAND_KIT` (default `/Users/akouta/Projects/.old/brand-kits/academorix`), `PLAYWRIGHT_PATH`,
`FFMPEG` (default `/opt/homebrew/bin/ffmpeg`).

- `demo-data.mjs` — the demo names, amounts (AED), dates and counts that replace every bracketed placeholder.
  The fill throws if any placeholder survives, so a kit change cannot leak `[Academy]` into a reel.
- `engine.mjs` — loads a mock, fills it, disables CSS transitions, then drives a drawn cursor (console) or
  touch dot (mobile) frame by frame (60 fps JPEG frames → H.264 CRF 20, yuv420p, faststart). Console is
  1440×900 @2x (2880×1800), mobile 390×844 @3x (1170×2532). `hero()` writes the PNG still.
- `capture.mjs` — one scripted timeline per clip id, and the manifest writer.

## Sources

The console and mobile app have **no fixture or demo mode** (both READMEs: they only talk to the Encore
API; the seeded demo world needs a local Encore stack and the demo password from a human's shell), so no
clip is from the live app. Every clip is one of:

| Source | Clips |
| --- | --- |
| Brand-kit HTML mocks (`web-ui/{en,ar}/{light,dark}`), placeholders filled with demo data | all `console-*`, `mobile-family-home`, `mobile-coach-today`, `mobile-coach-register`, `mobile-family-rsvp-pickup` |
| Real app screenshots, demo data (`as-built/`, EN, dark) | `mobile-athlete-card` (slow push-in video) and the `mobile-athlete-card-*` stills |

Approximations (flagged with `note` in the manifest): `console-safety` rewrites the dashboard's
decision list as credential flags; `console-onboarding` is sign-in → first dashboard (no sign-up wizard
in the kit); `console-branding` animates the theme tokens and has no settings panel;
`mobile-family-rsvp-pickup` is the family schedule (no RSVP/pickup screen in the kit).
`mobile-pickup-code` was not captured: nothing in the kit or `as-built/` shows it.

When the live app gains a demo mode, re-shoot against it and switch `source` to `live-app`.
