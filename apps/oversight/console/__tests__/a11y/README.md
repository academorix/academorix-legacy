# Oversight accessibility scan (axe)

`run.mjs` visits every route in `routes.json` in English and Arabic, light and dark (1440 px wide),
runs axe (WCAG 2.0 / 2.1 A and AA, 2.2 AA) and prints the violations by impact. It exits 1 while a
`serious` or `critical` violation is left; `moderate` and `minor` are listed and do not block.

```bash
pnpm --filter @academorix/oversight-console dev          # a dev server on 3400 (or `preview` after a build)
node apps/oversight/console/__tests__/a11y/run.mjs           # everything
node apps/oversight/console/__tests__/a11y/run.mjs --locales ar --themes dark --only overview,alerts
node apps/oversight/console/__tests__/a11y/run.mjs --base http://localhost:3402 --json /tmp/axe.json
```

- Routes behind the session are scanned after the sample official signs in (the demo's sign-in
  button); `"session": false` routes are scanned signed out.
- No dependency of its own: axe and Playwright are the ones `apps/academorix/journeys` installs
  (`@axe-core/playwright`, `@playwright/test`); the script finds them through that package, so the
  lockfile does not change for Oversight. Browsers: `pnpm exec playwright install chromium` once.
- `"wait"` in a route is the milliseconds to let it settle before the scan (the map spreads its marks after it loads; scanned earlier, two marks can still overlap and axe reports a target-size finding that is not there a second later).
- Colour contrast is checked by axe in the page's real theme, so each mode and language is its own
  run. The map's tiles and the print page are outside what axe can judge.

## What the build lane wires

The scan is not part of `lint` or `build` (it needs a browser and a server). For CI, add
a Playwright project in `apps/academorix/journeys`
that starts `pnpm --filter @academorix/oversight-console preview` and runs this file's routes, as
`apps/academorix/journeys/src/__tests__/a11y/console.test.ts` does for the console; until then run it by hand before a release.
