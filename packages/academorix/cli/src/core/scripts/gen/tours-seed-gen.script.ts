// Platform tours seed (HARDCODED-SCAN-PLAN move 3, ACA-1540): the code catalogues compiled into the
// record shape Ops manages, with the English and Arabic words (and the Russian ones, optional in a
// record, kept so the Ops editor shows and edits them) read from the i18n catalogues.
//
//   pnpm academorix gen tours-seed          write services/academorix/insights/assistant/src/modules/assistant/generated/platform-tours-seed.ts
//   pnpm academorix gen tours-seed --check    fail if it is stale (the code catalogues or the words changed)
//
// Build time only; needs no Encore CLI and no secret. The code stays the SEED and the FALLBACK:
// `POST /assistant/operator/guide-seed` copies a record in only where none exists yet, and the
// apps show the code's tour wherever there is no record.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  RELEASE_NOTES,
  validatePlatformTour,
  type PlatformTour,
  type PlatformTourCta,
  type PlatformTourSlide,
  type TourWords,
} from "../../../../../domain/src/core/walkthroughs";
import { ILLUSTRATION_NAMES } from "../../../../../brand/src/core/illustrations";
import { CONSOLE_STORY_DEFS } from "../../../../../../../apps/academorix/console/src/components/walkthroughs/story-defs";
import { MOBILE_STORIES } from "../../../../../../../apps/academorix/mobile/src/components/walkthroughs/stories";
import { illustrationFor } from "../../../../../../../apps/academorix/mobile/src/components/walkthroughs/story-art";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../../../../..");
const target = resolve(
  root,
  "services/academorix/insights/assistant/src/modules/assistant/generated/platform-tours-seed.ts",
);
const check = process.argv.includes("--check");

const catalogue = (lang: string): Record<string, string> =>
  JSON.parse(
    readFileSync(resolve(root, `packages/figentra/i18n/assets/lang/${lang}.json`), "utf8"),
  );
const EN = catalogue("en");
const AR = catalogue("ar");
const RU = catalogue("ru");

// Russian is optional in a record: a key the Russian catalogue lacks leaves it out, and the apps
// show their own translation of the slide's keys (the i18n check keeps the catalogues complete).
const words = (titleKey: string, bodyKey: string): TourWords => {
  for (const k of [titleKey, bodyKey])
    if (EN[k] === undefined || AR[k] === undefined) throw new Error(`missing en / ar words: ${k}`);
  const ru = RU[titleKey] && RU[bodyKey] !== undefined;
  return {
    en: { title: EN[titleKey]!, body: EN[bodyKey]! },
    ar: { title: AR[titleKey]!, body: AR[bodyKey]! },
    ...(ru ? { ru: { title: RU[titleKey]!, body: RU[bodyKey]! } } : {}),
  };
};
const label = (key: string) => {
  if (EN[key] === undefined || AR[key] === undefined)
    throw new Error(`missing en / ar words: ${key}`);
  return { en: EN[key]!, ar: AR[key]!, ...(RU[key] ? { ru: RU[key]! } : {}) };
};

const WHATS_NEW_PICTURES: Record<string, string> = {
  "console.commandCenter": "welcome-progress",
  "console.people": "primer-profile",
  "console.tables": "structure",
  "mobile.pickup": "welcome-safety",
  "mobile.offline": "sample-data",
  "mobile.share": "news-feed",
};

const cta = (
  c: NonNullable<(typeof CONSOLE_STORY_DEFS)[number]["slides"][number]["cta"]>,
): PlatformTourCta => {
  const base = { id: c.id, label: label(c.label), labelKey: c.label };
  return c.kind === "route"
    ? { ...base, kind: "route", href: c.href }
    : { ...base, kind: "action", action: c.action };
};

const slideOf = (
  n: number,
  s: (typeof CONSOLE_STORY_DEFS)[number]["slides"][number],
  picture: string,
): PlatformTourSlide => ({
  key: `s${n}`,
  picture,
  scene: null,
  spotlight: null,
  text: words(s.title, s.body),
  keys: { title: s.title, body: s.body },
  cta: s.cta ? cta(s.cta) : null,
});

const tours: PlatformTour[] = [];
let order = 0;

for (const s of CONSOLE_STORY_DEFS) {
  tours.push({
    id: s.id,
    kind: "story",
    app: "console",
    surface: s.surface,
    version: s.version,
    module: s.module,
    audience: [...s.audience],
    order: (order += 10),
    enabled: true,
    href: s.href ?? null,
    release: null,
    slides: s.slides.map((sl, i) => {
      if (!sl.picture) throw new Error(`${s.id}: slide ${i + 1} has no picture`);
      return slideOf(i + 1, sl, sl.picture);
    }),
  });
}

order = 0;
for (const s of MOBILE_STORIES.stories) {
  tours.push({
    id: s.id,
    kind: "story",
    app: "mobile",
    surface: s.surface,
    version: s.version,
    module: s.module,
    audience: [...s.audience],
    order: (order += 10),
    enabled: true,
    href: s.href ?? null,
    release: null,
    slides: s.slides.map((sl, i) => slideOf(i + 1, sl, illustrationFor(sl.illustration))),
  });
}

for (const n of RELEASE_NOTES) {
  for (const app of ["console", "mobile"] as const) {
    const items = n.items[app];
    if (!items.length) continue;
    tours.push({
      id: `whats-new.${app}.${n.release}`,
      kind: "whats_new",
      app,
      surface: "",
      version: 1,
      module: null,
      audience: [],
      order: n.release * 10,
      enabled: true,
      href: null,
      release: { number: n.release, version: n.version, date: n.date },
      slides: items.map((it, i) => {
        const base = it.title.replace(/^whatsNew\./, "").replace(/\.title$/, "");
        const pic = WHATS_NEW_PICTURES[base];
        if (!pic) throw new Error(`no picture for what's new ${base}`);
        return {
          key: `s${i + 1}`,
          picture: pic,
          scene: null,
          spotlight: null,
          text: words(it.title, it.body),
          keys: { title: it.title, body: it.body },
          cta: null,
        };
      }),
    });
  }
}

// The console welcome tour: three header controls (`welcome-tour-model.ts`, anchors in `welcome-tour.tsx`).
const WELCOME: readonly [string, string][] = [
  ["scope", "header.scopeSwitcher"],
  ["search", "header.search"],
  ["help", "header.help"],
];
tours.push({
  id: "welcome.console",
  kind: "welcome",
  app: "console",
  surface: "",
  version: 1,
  module: null,
  audience: [],
  order: 10,
  enabled: true,
  href: null,
  release: null,
  slides: WELCOME.map(([step, anchor]) => ({
    key: step,
    picture: null,
    scene: null,
    spotlight: anchor,
    text: words(`console.welcome.${step}.title`, `console.welcome.${step}.body`),
    keys: { title: `console.welcome.${step}.title`, body: `console.welcome.${step}.body` },
    cta: null,
  })),
});

const pictures = new Set<string>(ILLUSTRATION_NAMES);
for (const t of tours) {
  const problem = validatePlatformTour(t, { pictures });
  if (problem) throw new Error(`seed tour "${t.id}": ${problem}`);
}

const generated = `// GENERATED by pnpm academorix gen tours-seed — do not edit. Run \`pnpm academorix gen tours-seed\`.
// The code catalogues (console story-defs, mobile stories, what's new, the welcome tour) as platform
// tour records, English + Arabic (+ Russian) words from the i18n catalogues. The SEED of \`assistant_platform_guides\`.
import type { PlatformTour } from "@academorix/domain";

export const PLATFORM_TOURS_SEED: readonly PlatformTour[] = ${JSON.stringify(tours, null, 2)};
`;

const rel = relative(process.cwd(), target);
if (check) {
  let current = "";
  try {
    current = readFileSync(target, "utf8");
  } catch {
    /* missing */
  }
  if (current !== generated) {
    console.error(
      `tours-seed-gen: ${rel} is stale; run \`pnpm academorix gen tours-seed\` and commit it.`,
    );
    process.exit(1);
  }
  console.log(`tours-seed-gen: ${rel} is current (${tours.length} tours)`);
} else {
  writeFileSync(target, generated);
  console.log(`tours-seed-gen: wrote ${rel} (${tours.length} tours)`);
}
