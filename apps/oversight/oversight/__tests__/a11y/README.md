# Oversight accessibility scan (axe)

`run.mjs` visits every route in `routes.json` in English and Arabic, light and dark (1440 px wide),
runs axe (WCAG 2.0 / 2.1 A and AA, 2.2 AA) and prints the violations by impact. It exits 1 while a
`serious` or `critical` violation is left; `moderate` and `minor` are listed and do not block.

```bash
pnpm --filter @academorix/oversight dev          # a dev server on 3400 (or `preview` after a build)
node apps/oversight/oversight/__tests__/a11y/run.mjs           # everything
node apps/oversight/oversight/__tests__/a11y/run.mjs --locales ar --themes dark --only overview,alerts
node apps/oversight/oversight/__tests__/a11y/run.mjs --base http://localhost:3402 --json /tmp/axe.json
```

- Routes behind the session are scanned after the sample official signs in (the demo's sign-in
  button); `"session": false` routes are scanned signed out.
- No dependency of its own: axe and Playwright are the ones `apps/e2e` installs
  (`@axe-core/playwright`, `@playwright/test`); the script finds them through that package, so the
  lockfile does not change for Oversight. Browsers: `pnpm exec playwright install chromium` once.
- `"wait"` in a route is the milliseconds to let it settle before the scan (the map spreads its marks after it loads; scanned earlier, two marks can still overlap and axe reports a target-size finding that is not there a second later).
- Colour contrast is checked by axe in the page's real theme, so each mode and language is its own
  run. The map's tiles and the print page are outside what axe can judge.

## What the build lane wires

The scan is not part of `lint` or `build` (it needs a browser and a server). The blocking part is wired:
the `oversight-a11y` and `oversight-a11y-rtl` Playwright projects of `apps/e2e` (`apps/e2e/oversight/a11y.spec.ts`,
ACA-819) build the app on the mock server and scan `/` signed in, the sign-in and `/register` in English and
Arabic (`pnpm --filter @academorix/e2e e2e:oversight`). `figentra.yaml` `checks.config.a11y` is not set: the
verify runner's `cap-a11y-strict` runs the console's `a11y` projects. This file's wider route list stays a
report run by hand before a release.
