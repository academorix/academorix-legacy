// `pnpm --filter @academorix/docs test`: no style sheet the Help Centre ships names an internal document by file name.
//   - the style sheets of the bundled packages (the brand and the theming package: generated theme layer included) name none
//   - the file names come from the floor (ui.md, theming.md, emails.md, docs-frontmatter.md, actions.json, ...) and from
//     src/internal/standards and src/internal/api
//   - planted cases: a built sheet or its map naming ui.md, a standards path or a catalogue fails; a class such as
//     `.input.md`, a longer word and a non-style file naming a document pass
//   - the theming package is one of the bundled packages the source-map guard reads
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  BUNDLED_PACKAGES,
  builtCssLeaks,
  INTERNAL_DOC_NAMES,
  internalDocNames,
  packageCssLeaks,
  packageLeaks,
} from "../scripts/public-build.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repo = resolve(app, "../../..");

/** A throwaway folder: files relative to it. */
function withFixture(files, check) {
  const dir = mkdtempSync(join(tmpdir(), "public-css-"));
  try {
    for (const [f, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, f)), { recursive: true });
      writeFileSync(join(dir, f), text);
    }
    check(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const NAMES = INTERNAL_DOC_NAMES;

test("the theming package is bundled by the docs build, and the bundled packages name no internal document", () => {
  assert.ok(BUNDLED_PACKAGES.includes("@academorix/theming"));
  assert.deepEqual(packageLeaks(app, repo), []);
});

test("the style sheets of the bundled packages name no internal document by file name", () => {
  assert.deepEqual(packageCssLeaks(app, repo), []);
});

test("the document names are the floor plus the standards and catalogues of src/internal", () => {
  const names = internalDocNames(app);
  for (const floor of NAMES) assert.ok(names.includes(floor), floor);
  assert.ok(names.includes("console-conventions.md"), "a standard outside the floor");
  assert.ok(names.includes("measures.json"), "a catalogue outside the floor");
});

test("a built style sheet or its map naming a standards file, a path or a catalogue fails", () => {
  withFixture(
    {
      ".next/static/css/a.css": "/* the ledge (ui.md 5g.4) */\n.a{color:red}\n",
      ".next/static/css/b.css.map": '{"sourcesContent":["/* theming.md section 4 */"]}',
      ".next/static/css/c.css":
        ".c{color:red} /* apps/academorix/docs/src/internal/standards/x */\n",
      ".next/static/css/d.css": "/* see api/actions.json */\n",
    },
    (dir) => {
      const leaks = builtCssLeaks([join(dir, ".next")], NAMES);
      assert.deepEqual(leaks.map((l) => l.file.slice(dir.length + 1)).sort(), [
        ".next/static/css/a.css",
        ".next/static/css/b.css.map",
        ".next/static/css/c.css",
        ".next/static/css/d.css",
      ]);
      assert.ok(leaks.some((l) => l.name === "ui.md"));
    },
  );
});

test("clean sheets pass: the UI standard by name, a `.md` class, a longer word, a script naming a document", () => {
  withFixture(
    {
      ".next/static/css/ok.css":
        "/* the UI standard 5e */\n.ax .input.md{width:2rem}\n.guide-ui.md-x{top:0}\n.mui.md{top:0}\n",
      ".next/static/chunks/page.js": 'const s = "ui.md";',
    },
    (dir) => {
      assert.deepEqual(builtCssLeaks([join(dir, ".next"), join(dir, ".missing")], NAMES), []);
    },
  );
});

test("a style sheet in a bundled package naming a document fails; an unbundled package is not read", () => {
  withFixture(
    {
      "apps/docs/package.json": JSON.stringify({ dependencies: { "@acme/theme": "workspace:^" } }),
      "packages/acme/theme/package.json": JSON.stringify({ name: "@acme/theme" }),
      "packages/acme/theme/assets/css/roles.css": "/* Cursors (theming.md section 4) */\n",
      "packages/acme/theme/assets/css/clean.css": "/* Cursors (the theming standard) */\n",
      "packages/acme/other/package.json": JSON.stringify({ name: "@acme/other" }),
      "packages/acme/other/assets/css/x.css": "/* ui.md */\n",
    },
    (dir) => {
      const leaks = packageCssLeaks(join(dir, "apps/docs"), dir, ["@acme/theme", "@acme/other"]);
      assert.deepEqual(
        leaks.map((l) => l.file),
        ["packages/acme/theme/assets/css/roles.css"],
      );
    },
  );
});
