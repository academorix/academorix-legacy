import assert from "node:assert/strict";
import { test } from "node:test";
import {
  kebabOf,
  kebabPath,
  kindOfPath,
  moveOf,
  planRefine,
  suffixPath,
} from "../../src/core/structure/functions/apps-refine.function.mjs";

const UNIT = "apps/academorix/landing";

test("an explicit move maps a folder or one file, the longest entry wins", () => {
  const moves = [
    { from: "app/", to: "src/app/" },
    { from: "app/special/", to: "src/routes/special/" },
    { from: "fonts.d.ts", to: "src/fonts.d.ts" },
  ];
  assert.equal(moveOf("app/page.tsx", moves), "src/app/page.tsx");
  assert.equal(moveOf("app/special/x.tsx", moves), "src/routes/special/x.tsx");
  assert.equal(moveOf("fonts.d.ts", moves), "src/fonts.d.ts");
  assert.equal(moveOf("fonts.d.tsx", moves), null);
  assert.equal(moveOf("application/x.ts", moves), null);
});

test("kebab case: camel, snake and runs of separators become one dash", () => {
  assert.equal(kebabOf("Barlow-Bold.ttf"), "barlow-bold.ttf");
  assert.equal(kebabOf("LandModuleFrontDeskP1.dc.html"), "land-module-front-desk-p1.dc.html");
  assert.equal(kebabOf("_blob"), "blob");
  assert.equal(kebabOf("img_elitegal008.webp"), "img-elitegal008.webp");
  assert.equal(kebabOf("Qw3N_-CRX.woff2"), "qw3-n-crx.woff2");
});

test("kebabPath changes only what the check would flag and leaves framework names", () => {
  assert.equal(kebabPath(UNIT, "src/app/[locale]/page.tsx"), "src/app/[locale]/page.tsx");
  assert.equal(kebabPath(UNIT, "assets/og/Tajawal-Bold.ttf"), "assets/og/tajawal-bold.ttf");
  assert.equal(kebabPath(UNIT, "public/shots/_blob/a.svg"), "public/shots/blob/a.svg");
  assert.equal(kebabPath(UNIT, "README.md"), "README.md");
  // a tool owns these names
  assert.equal(
    kebabPath("apps/academorix/console", "src-tauri/Cargo_Lock/x.rs"),
    "src-tauri/Cargo_Lock/x.rs",
  );
});

test("a code file below a kind folder carries its kind; the rest is left", () => {
  assert.equal(kindOfPath("src/constants/env.ts"), "constant");
  assert.equal(kindOfPath("src/components/platform/actions/adapters.ts"), "action");
  assert.equal(kindOfPath("src/build/aria-locales.ts"), "plugin");
  assert.equal(kindOfPath("src/functions/index.ts"), null);
  assert.equal(kindOfPath("src/functions/x.d.ts"), null);
  assert.equal(kindOfPath("src/functions/__tests__/x.test.ts"), null);
  // an app's route tree: its folders are URL segments (Expo Router /events/[id]), never kind folders
  assert.equal(kindOfPath("src/app/events/[id].tsx"), null);
  assert.equal(kindOfPath("app/functions/index-page.tsx"), null);
  assert.equal(kindOfPath("src/components/events/card.tsx"), "event");
  assert.equal(kindOfPath("src/functions/x.test.ts"), null);
  assert.equal(kindOfPath("src/constants/x.generated.ts"), null);
  assert.equal(kindOfPath("src/constants/data.json"), null);
  assert.equal(kindOfPath("src/components/x.tsx"), null);
  assert.equal(suffixPath("src/constants/env.ts"), "src/constants/env.constant.ts");
  assert.equal(suffixPath("src/functions/a/b.mjs"), "src/functions/a/b.function.mjs");
  assert.equal(suffixPath("src/functions/a/b.function.mjs"), "src/functions/a/b.function.mjs");
  // a name that is only the kind is not a name: `function.ts` becomes `function.function.ts`
  assert.equal(suffixPath("src/functions/function.ts"), "src/functions/function.function.ts");
});

test("planRefine moves first, then spells and suffixes the result, sorted", () => {
  const files = [
    "app/page.tsx",
    "assets/Logo_Dark.png",
    "src/functions/format.ts",
    "src/functions/format.function.ts.bak",
    "src/constants/Copy.ts",
    "README.md",
  ];
  const { moves, notes } = planRefine(UNIT, files, {
    move: [
      { from: "app/", to: "src/app/" },
      { from: "assets/", to: "src/assets/" },
    ],
  });
  assert.deepEqual(moves, [
    { from: "app/page.tsx", to: "src/app/page.tsx" },
    { from: "assets/Logo_Dark.png", to: "src/assets/logo-dark.png" },
    { from: "src/constants/Copy.ts", to: "src/constants/copy.constant.ts" },
    { from: "src/functions/format.ts", to: "src/functions/format.function.ts" },
  ]);
  assert.deepEqual(notes, []);
});

test("planRefine is idempotent and leaves a collision where it is", () => {
  const first = planRefine(UNIT, ["src/functions/a.ts", "src/functions/a.function.ts"], {});
  assert.deepEqual(first.moves, []);
  assert.equal(first.notes.length, 1);
  const done = planRefine(UNIT, ["src/functions/a.function.ts"], {});
  assert.deepEqual(done.moves, []);
  const twice = planRefine(UNIT, ["src/app/page.tsx"], {
    move: [{ from: "app/", to: "src/app/" }],
  });
  assert.deepEqual(twice.moves, []);
});

test("passes can be switched off and a folder kept", () => {
  const files = ["src/constants/Copy.ts", "scripts/Keep_Me.mjs"];
  assert.deepEqual(planRefine(UNIT, files, { suffix: false, keep: ["scripts/"] }).moves, [
    { from: "src/constants/Copy.ts", to: "src/constants/copy.ts" },
  ]);
  assert.deepEqual(planRefine(UNIT, files, { kebab: false, suffix: false }).moves, []);
});
