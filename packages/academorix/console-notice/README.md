# @academorix/console-notice

The warning every Academorix web app prints once in the browser's developer console (ACA-2865): the
Academorix mark in block characters on a graphite tile, "STOP." in volt, then one plain sentence in the page's
language. The website and the help centre add one hiring line in English. A white-label academy site prints the
warning only, without the mark, the brand's colours or the hiring line.

Why: a person can be talked into pasting code into that panel ("self-XSS"). The notice is a warning, not a
control: the controls are the content security policy, a session cookie scripts cannot read, and short sessions.

## Public surface

```ts
import { printConsoleNotice } from "@academorix/console-notice";

// once at start; prints nothing unless `production` is true, and only once per page load
printConsoleNotice({ production: import.meta.env.PROD, locale: document.documentElement.lang });
printConsoleNotice({ production, locale, hiring: true }); // website, help centre
printConsoleNotice({ production, locale, brand: false }); // a white-label academy site
```

`buildConsoleNotice(options)` returns the `console.log` calls without printing; `resolveNoticeText(locale)`
returns the words for a language (exact catalogue, then its language, then English).

## Generated

`src/core/notice.generated.ts` comes from the brand artwork and the catalogues:

```bash
pnpm --filter @academorix/console-notice gen         # write it
pnpm --filter @academorix/console-notice gen:check   # fail when it is out of date (the test does the same)
```

## Test

```bash
pnpm --filter @academorix/console-notice test
```
