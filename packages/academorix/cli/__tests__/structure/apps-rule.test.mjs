import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import {
  after,
  changedLines,
  isApp,
  renamesOf,
  rewriteJson,
  rewriteText,
  skipFile,
} from "../../src/core/structure/codemods/rules/functions/apps.function.mjs";

const renames = [
  {
    oldDir: "apps/web",
    newDir: "apps/landing",
    oldName: "@academorix/web",
    newName: "@academorix/landing",
  },
  {
    oldDir: "apps/operator",
    newDir: "apps/ops",
    oldName: "@academorix/operator",
    newName: "@academorix/ops",
  },
];

test("a moved app's path and package name are rewritten where they are paths or names", () => {
  const cases = [
    ["- apps/web/**", "- apps/landing/**"],
    ["/apps/operator/", "/apps/ops/"],
    ["cd apps/web && next build", "cd apps/landing && next build"],
    ["pnpm --filter @academorix/web build:cf", "pnpm --filter @academorix/landing build:cf"],
    ['"@academorix/web#build"', '"@academorix/landing#build"'],
    ["--filter=@academorix/operator", "--filter=@academorix/ops"],
    ['"@academorix/web": "workspace:*"', '"@academorix/landing": "workspace:*"'],
    ["../../../../apps/web/styles/globals.css", "../../../../apps/landing/styles/globals.css"],
    ["^(apps/web/|packages/)", "^(apps/landing/|packages/)"],
    ["/Users/x/academorix/apps/web/lib/a.ts", "/Users/x/academorix/apps/landing/lib/a.ts"],
    ['path.join(root, "apps", "web")', 'path.join(root, "apps", "landing")'],
    ["join(root, 'apps', 'operator', 'src')", "join(root, 'apps', 'ops', 'src')"],
  ];
  for (const [was, now] of cases) assert.equal(rewriteText(was, renames), now, was);
});

test("live names, longer names and other words are never touched", () => {
  const same = [
    "name = academorix-web", // a worker name
    "academorix-web-staging",
    "academorix-operator-dev.academorix.workers.dev", // a host
    "https://ops.academorix.com/api",
    "@academorix/web-ui",
    "@academorix/webhooks",
    "@academorix/operator-kit",
    "apps/web-ui/src",
    "apps/website/x",
    "apps/webhooks",
    "myapps/web",
    "@x/academorix/web",
    "target operator", // a deploy target word
    "operator.rounded-full", // a debt id
    "packages/platform/web-ui/src/index.ts",
    'join(root, "apps", "web-ui")',
    'join(root, "apps", "console")',
  ];
  for (const s of same) assert.equal(rewriteText(s, renames), s, s);
});

test("a loop word that builds apps/$app is renamed, a command-line target is not", () => {
  const script = [
    'case "$target" in',
    "  web) apps=(web) ;;",
    "  all) apps=(console web) ;;",
    "esac",
    "usage: x.sh [console|web|all]",
    "for app in web sites console; do",
    '  (cd "$root/apps/$app" && pnpm exec wrangler rollback)',
    "done",
    "",
  ].join("\n");
  assert.equal(
    rewriteText(script, renames),
    [
      'case "$target" in',
      "  web) apps=(landing) ;;",
      "  all) apps=(console landing) ;;",
      "esac",
      "usage: x.sh [console|web|all]",
      "for app in landing sites console; do",
      '  (cd "$root/apps/$app" && pnpm exec wrangler rollback)',
      "done",
      "",
    ].join("\n"),
  );
  // a file with no apps/$var path keeps its lists
  const other = "for svc in glitchtip-web web; do\n  echo $svc\ndone\napps=(web)\n";
  assert.equal(rewriteText(other, renames), other);
});

test("running the rewrite twice changes nothing more", () => {
  const once = rewriteText("apps/web and @academorix/operator and apps/operator/src", renames);
  assert.equal(rewriteText(once, renames), once);
});

test("only whole unit folders are unit moves", () => {
  assert.equal(isApp({ from: "apps/web", to: "apps/landing" }), true);
  assert.equal(isApp({ from: "apps/web", to: "apps/academorix/landing" }), true);
  assert.equal(isApp({ from: "apps/edge", to: "workers/platform/edge" }), true);
  assert.equal(isApp({ from: "apps/shopify-app", to: "packages/integrations/shopify" }), true);
  assert.equal(
    isApp({ from: "workers/video-analysis", to: "workers/vision/video-analysis" }),
    true,
  );
  assert.equal(isApp({ from: "apps/web/lib", to: "apps/landing/lib" }), false);
  assert.equal(isApp({ from: "services/a/b", to: "services/c/b" }), false);
  assert.equal(isApp({ from: "apps/web", to: "services/x/web" }), false);
});

test("a unit placed in a product folder keeps its package name and gains the folder everywhere", () => {
  const { renames: placed } = renamesOf(
    [{ from: "apps/edge", to: "workers/platform/edge" }],
    () => ({ name: "@academorix/edge" }),
  );
  assert.equal(placed[0].oldName, null);
  assert.equal(
    rewriteText("paths: apps/edge/** and --filter @academorix/edge", placed),
    "paths: workers/platform/edge/** and --filter @academorix/edge",
  );
  assert.equal(
    rewriteText('join(root, "apps", "edge", "src")', placed),
    'join(root, "workers", "platform", "edge", "src")',
  );
  // a longer name is another unit
  assert.equal(rewriteText("apps/edge-kit/x", placed), "apps/edge-kit/x");
});

test("a folder placed inside its old one is not rewritten twice", () => {
  const { renames: grown } = renamesOf([{ from: "apps/sites", to: "apps/sites/sites" }], () => ({
    name: "@academorix/sites",
  }));
  const once = rewriteText('apps/sites/src/x.ts and join(r, "apps", "sites")', grown);
  assert.equal(once, 'apps/sites/sites/src/x.ts and join(r, "apps", "sites", "sites")');
  assert.equal(rewriteText(once, grown), once);
});

test("the internal documents under the docs app are records like the docs/ they replaced", () => {
  assert.equal(skipFile("apps/docs/src/internal/adr/0001-x.md"), true);
  assert.equal(skipFile("apps/docs/src/internal/history/launch-2026-10/x.md"), true);
  assert.equal(skipFile("apps/docs/src/internal/standards/ui.md"), false);
  assert.equal(skipFile("apps/docs/src/internal/runbooks/edge.md"), false);
});

test("the internal documents stay records after the products pass places the docs app", () => {
  assert.equal(skipFile("apps/academorix/docs/src/internal/adr/0001-x.md"), true);
  assert.equal(skipFile("apps/academorix/docs/src/internal/policies/legal/terms-2026-11.md"), true);
  assert.equal(skipFile("apps/academorix/docs/src/internal/history/launch-2026-10/x.md"), true);
  assert.equal(skipFile("apps/academorix/docs/src/internal/standards/ui.md"), false);
});

test("the files the rule leaves alone", () => {
  for (const f of [
    "pnpm-lock.yaml",
    ".generated/product-map.json",
    "packages/academorix/cli/src/config/structure/codemods/move-plans/apps-ops.json",
    "tools/scripts/codemods/rules/__tests__/x.mjs",
    ".agents/skills/turborepo/SKILL.md",
    "docs/adr/0060-oversight.md",
    "apps/docs/src/internal/adr/0060-oversight.md",
    "docs/plans/signin-by-realm-2026-11-16.md",
    "docs/history/launch-2026-10/x.md",
    "docs/specs/051/x.md",
    "docs/runbooks/owner-checklist-2026-10-24.md",
    // the owner moves of the strict check name the old app folders (apps/edge, apps/shopify-app) on purpose
    "packages/academorix/cli/src/config/structure/layout-rules.config.mjs",
  ])
    assert.equal(skipFile(f), true, f);
  for (const f of [
    ".github/workflows/frontends.yml",
    ".easignore",
    ".claude/launch.json",
    ".agents/rules/README.md",
    "AGENTS.md",
    "apps/web/AGENTS.md",
    "docs/standards/ui.md",
    "docs/runbooks/ci.md",
    "docs/runbooks/staging.md",
    "docs/api/measures.json",
    "packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh",
  ])
    assert.equal(skipFile(f), false, f);
});

test("a package name is renamed only when it follows @academorix/<folder>", () => {
  const files = {
    "apps/web": { name: "@academorix/web" },
    "apps/studio": { name: "studio-app" },
    "apps/x": {},
  };
  const { renames: r, notes } = renamesOf(
    [
      { from: "apps/web", to: "apps/landing" },
      { from: "apps/studio", to: "apps/cms" },
      { from: "apps/x", to: "apps/y" },
      { from: "services/a/b", to: "services/c/b" },
    ],
    (dir) => files[dir],
  );
  assert.deepEqual(r[0], {
    oldDir: "apps/web",
    newDir: "apps/landing",
    oldName: "@academorix/web",
    newName: "@academorix/landing",
  });
  assert.equal(r[1].oldName, null);
  assert.equal(r.length, 3);
  assert.equal(notes.length, 2);
});

test("JSON keys are renamed and a sorted table stays sorted; JSON it cannot write back is left to the text rewrite", () => {
  const table =
    JSON.stringify({ "apps/console": 1, "apps/mobile": 2, "apps/web": 3 }, null, 1) + "\n";
  const out = rewriteJson(table, renames, ".generated/cast-baseline.json");
  assert.deepEqual(Object.keys(JSON.parse(out.text)), [
    "apps/console",
    "apps/landing",
    "apps/mobile",
  ]);
  assert.equal(out.edits.length, 1);
  const pkg =
    JSON.stringify(
      { name: "x", dependencies: { "@academorix/web": "1", "@academorix/zeta": "1" } },
      null,
      2,
    ) + "\n";
  assert.deepEqual(
    Object.keys(JSON.parse(rewriteJson(pkg, renames, "package.json").text).dependencies),
    ["@academorix/landing", "@academorix/zeta"],
  );
  // an unsorted table keeps its order
  const loose = JSON.stringify({ "apps/web": 1, "apps/console": 2 }, null, 2) + "\n";
  assert.deepEqual(Object.keys(JSON.parse(rewriteJson(loose, renames, "x.json").text)), [
    "apps/landing",
    "apps/console",
  ]);
  // comments (jsonc) and hand formatting are not rewritten as JSON
  assert.equal(rewriteJson('{\n  // c\n  "a": "apps/web"\n}\n', renames, "x.jsonc"), null);
  assert.equal(rewriteJson('{"a":["apps/web"]}', renames, "x.json"), null);
});

test("changed lines report the line number and a window around the change", () => {
  const l = changedLines("a\nuse apps/web here\nc", "a\nuse apps/landing here\nc");
  assert.equal(l.length, 1);
  assert.equal(l[0].line, 2);
  assert.match(l[0].was, /apps\/web/);
  assert.match(l[0].now, /apps\/landing/);
});

/** A tiny repository: two apps, a workflow, a lockfile, a record, a third-party skill. */
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "apps-rule-"));
  const put = (f, text) => {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), text);
  };
  put(
    "apps/web/package.json",
    JSON.stringify({ name: "@academorix/web", scripts: { dev: "next dev" } }, null, 2) + "\n",
  );
  put("apps/web/README.md", "run `pnpm --filter @academorix/web dev` in apps/web\n");
  put("apps/web/wrangler.jsonc", '{ "name": "academorix-web" }\n'); // a worker name: stays
  put(
    ".github/workflows/f.yml",
    "paths:\n  - apps/web/**\nrun: pnpm --filter @academorix/web build\nhost: web.example.com\n",
  );
  put("pnpm-lock.yaml", "importers:\n  apps/web:\n    dependencies: {}\n");
  put("docs/adr/0001.md", "apps/web is the landing\n");
  put("docs/standards/ui.md", "the landing (`apps/web`)\n");
  put(".agents/skills/turborepo/SKILL.md", "// apps/web/package.json\n");
  put("apps/console/package.json", JSON.stringify({ name: "@academorix/console" }, null, 2) + "\n");
  const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8" });
  git("init", "-q");
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "x");
  return { root, git, read: (f) => readFileSync(join(root, f), "utf8") };
}

async function quiet(fn) {
  const log = console.log;
  const lines = [];
  console.log = (...a) => lines.push(a.join(" "));
  try {
    await fn();
  } finally {
    console.log = log;
  }
  return lines;
}

test("a dry run lists every file and line and writes nothing", async () => {
  const { root, git } = fixture();
  try {
    const moves = [{ from: "apps/web", to: "apps/landing" }];
    const out = await quiet(() => after({ root, dry: true, moves }));
    assert.equal(git("status", "--porcelain"), "");
    const text = out.join("\n");
    assert.match(
      text,
      /apps\/web\/package\.json {2}value @academorix\/web {2}->  @academorix\/landing/,
    );
    assert.match(text, /\.github\/workflows\/f\.yml:2 {2}- apps\/web\/\*\*/);
    assert.match(text, /\.github\/workflows\/f\.yml:3/);
    assert.match(text, /docs\/standards\/ui\.md:1/);
    assert.doesNotMatch(text, /pnpm-lock|docs\/adr|\.agents\/skills|wrangler/);
    assert.match(text, /lockfile: not edited/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the real pass, after the folder moved, rewrites the moved files and the others, and a second pass changes nothing", async () => {
  const { root, git, read } = fixture();
  try {
    git("mv", "apps/web", "apps/landing");
    const moves = [{ from: "apps/web", to: "apps/landing" }];
    await quiet(() => after({ root, dry: false, moves }));
    assert.equal(JSON.parse(read("apps/landing/package.json")).name, "@academorix/landing");
    assert.equal(
      read("apps/landing/README.md"),
      "run `pnpm --filter @academorix/landing dev` in apps/landing\n",
    );
    assert.equal(read("apps/landing/wrangler.jsonc"), '{ "name": "academorix-web" }\n');
    assert.equal(
      read(".github/workflows/f.yml"),
      "paths:\n  - apps/landing/**\nrun: pnpm --filter @academorix/landing build\nhost: web.example.com\n",
    );
    assert.equal(read("docs/standards/ui.md"), "the landing (`apps/landing`)\n");
    assert.equal(read("pnpm-lock.yaml"), "importers:\n  apps/web:\n    dependencies: {}\n");
    assert.equal(read("docs/adr/0001.md"), "apps/web is the landing\n");
    assert.equal(read(".agents/skills/turborepo/SKILL.md"), "// apps/web/package.json\n");
    const before = git("diff", "--stat");
    await quiet(() => after({ root, dry: false, moves }));
    assert.equal(git("diff", "--stat"), before);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a plan without app moves does nothing", async () => {
  const { root, git } = fixture();
  try {
    const out = await quiet(() =>
      after({ root, dry: false, moves: [{ from: "services/a/b", to: "services/c/b" }] }),
    );
    assert.deepEqual(out, []);
    assert.equal(git("status", "--porcelain"), "");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the apps layout is never rewritten by a move: its fixups name the old paths on purpose", () => {
  assert.equal(skipFile("packages/academorix/cli/src/config/structure/apps-layout.json"), true);
  assert.equal(skipFile("packages/academorix/cli/src/config/structure/tools-layout.json"), false);
});
