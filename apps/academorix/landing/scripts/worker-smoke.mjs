#!/usr/bin/env node
// `pnpm --filter @academorix/landing smoke:cf` (after build:cf): the built marketing Worker must
// render under local workerd before it is deployed. See packages/academorix/cli/src/core/scripts/deploy/worker-smoke.script.mjs.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  answers,
  smokeMain,
} from "../../../../packages/academorix/cli/src/core/scripts/deploy/worker-smoke.script.mjs";

await smokeMain("landing", {
  appDir: resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  // The landing serves its prerendered pages from a KV page cache and checks a D1 tag cache
  // (open-next.config.ts): fill both locally first, as the deploy does.
  populateCache: true,
  checks: [
    { path: "/", expect: answers(200, '<html dir="ltr" lang="en"', "<h1") },
    { path: "/pricing", expect: answers(200, '<html dir="ltr" lang="en"', "<h1") },
    // Arabic and Russian read their dictionary from ASSETS too (ACA-2031): assert translated text,
    // not just the shell, so an English page in an RTL frame fails.
    { path: "/ar", expect: answers(200, '<html dir="rtl" lang="ar"', "<h1", "الأسعار") },
    { path: "/ru", expect: answers(200, '<html dir="ltr" lang="ru"', "<h1", "Цены") },
    { path: "/i18n/ar.json", expect: answers(200, '"strings"') },
    { path: "/i18n/ru.json", expect: answers(200, '"strings"') },
    // On-demand languages: rendered at request time, their dictionary read from the ASSETS binding.
    { path: "/hi", expect: answers(200, '<html dir="ltr" lang="hi"', "<h1") },
    { path: "/ur/pricing", expect: answers(200, '<html dir="rtl" lang="ur"', "<h1") },
    { path: "/i18n/de.json", expect: answers(200, '"strings"') },
    { path: "/robots.txt", expect: answers(200, "User-Agent") },
    { path: "/sitemap.xml", expect: answers(200, "<urlset") },
    { path: "/llms.txt", expect: answers(200, "# Academorix") },
    { path: "/this-page-does-not-exist", expect: answers(404) },
  ],
});
