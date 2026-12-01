// node --test .agents/hooks/guard/__tests__/decide.test.ts   (Node >= 23.6 strips the types; no network)
import { test } from "node:test";
import assert from "node:assert/strict";
import { decidePath, decideShell, type ShellContext } from "../decide.ts";

const ROOT = "/Users/me/Projects/academorix";
const mac: ShellContext = { cwd: ROOT, repoRoot: ROOT, home: "/Users/me", platform: "darwin" };
const linux: ShellContext = { ...mac, platform: "linux" };
const kind = (c: string, ctx = mac) => decideShell(c, ctx).kind;

test("denies reading secret files", () => {
  for (const c of [
    "cat .env",
    "cat ./.env.local",
    "head -5 apps/academorix/mobile/.env.production",
    "grep KEY services/.secrets.local.cue",
    "cat ~/.ci-env",
    "less /Users/me/.sentryclirc",
    "cp .env /tmp/x",
    "ls && cat .env",
    "source .env",
  ])
    assert.equal(kind(c), "deny", c);
  assert.equal(kind("cat .env.example"), "allow");
  assert.equal(kind("cat README.md"), "allow");
});

test("read/edit tool paths", () => {
  assert.equal(decidePath(".env").kind, "deny");
  assert.equal(decidePath("/Users/me/.ci-env").kind, "deny");
  assert.equal(decidePath("services/.secrets.local.cue").kind, "deny");
  assert.equal(decidePath(".env.example").kind, "allow");
  assert.equal(decidePath("apps/academorix/console/src/env.ts").kind, "allow");
});

test("denies environment dumps and secret CLIs", () => {
  for (const c of [
    "printenv",
    "printenv | grep TOKEN",
    "env",
    "infisical export --env=prod",
    "infisical secrets get FOO --plain",
    "encore secret get StripeKey",
    "encore secret set --type prod StripeKey",
    ".agents/bin/sync-secrets.sh",
    "sh -x /Users/me/Projects/academorix/.agents/bin/sync-secrets.sh",
    "~/.local/bin/ci-box put-env HEROUI_AUTH_TOKEN /agents",
    "node packages/academorix/cli/bin/academorix.mjs bots register-sh",
    "node packages/academorix/cli/bin/academorix.mjs secrets sync-to-eas HEROUI_AUTH_TOKEN",
    "node packages/academorix/cli/bin/academorix.mjs secrets sync-to-github prod repo TURBO_API",
    "node packages/academorix/cli/bin/academorix.mjs secrets sync-edge-secret staging",
    "node packages/academorix/cli/bin/academorix.mjs secrets sync prod --apply",
    "cd tools/scripts/secrets && bash sync.sh dev --apply",
    "./sync.sh staging --apply",
    "SECRETS_SYNC_CONFIRM=prod node packages/academorix/cli/bin/academorix.mjs secrets sync prod",
  ])
    assert.equal(kind(c), "deny", c);
  assert.equal(kind("node packages/academorix/cli/bin/academorix.mjs secrets sync staging --target worker"), "allow");
  assert.equal(kind("infisical secrets get FOO --silent"), "allow");
  assert.equal(kind("env FOO=1 node x.js"), "allow");
  assert.equal(kind("echo $HOME"), "allow");
});

test("eas build/submit only outside the repo root", () => {
  assert.equal(kind("eas build -p ios"), "deny");
  assert.equal(kind("npx -y eas-cli@16 submit"), "deny");
  assert.equal(kind("eas build -p ios", { ...mac, cwd: `${ROOT}/apps/academorix/mobile` }), "allow");
  assert.equal(kind("cd apps/academorix/mobile && eas build -p ios"), "allow");
  assert.equal(kind("eas build:list"), "allow");
});

test("git: force-push to main, bulk staging and never-stage paths", () => {
  for (const c of [
    "git push --force origin main",
    "git push -f origin HEAD:main",
    "git push origin +main",
    "git push --force",
    "git add -A",
    "git add .",
    "git add .agents/bin/x.sh",
    "git add .mcp.json",
    "git add services/encore.app",
    "git add apps/academorix/landing/next-env.d.ts",
    "git -C /Users/me/Projects/academorix add apps/academorix/mobile/src/uniwind-types.d.ts",
    "git commit -am wip",
    "git clean -fd",
    "git reset --hard origin/main",
    "rm -rf node_modules",
  ])
    assert.equal(kind(c), "deny", c);
  assert.equal(kind("git add uniwind-types.d.ts", { ...mac, cwd: `${ROOT}/apps/academorix/mobile` }), "deny");
  for (const c of [
    "git push --no-verify -u origin chore/opencode-supercharge",
    "git push --force-with-lease origin my-branch",
    "git add .opencode/opencode.jsonc docs/OPENCODE-PROMPTS.md",
    'git commit -m "docs: never read .env"',
    "git status",
  ])
    assert.equal(kind(c), "allow", c);
});

test("heredoc bodies are content, not commands", () => {
  assert.equal(kind("cat > notes.md <<'EOF'\nnever run printenv or cat .env\nEOF"), "allow");
});

test("simulator, Maestro, Remotion are wrapped in exclusive.sh on the Mac", () => {
  for (const c of [
    "xcrun simctl boot academorix-shots-phone",
    "maestro test apps/academorix/mobile/__tests__/maestro/journeys/welcome.yaml",
    "~/.maestro/bin/maestro test x.yaml",
    "npx remotion render Main out.mp4",
    "bash apps/academorix/mobile/scripts/store-screenshots-all.sh",
  ]) {
    const d = decideShell(c, mac);
    assert.equal(d.kind, "rewrite", c);
    if (d.kind === "rewrite")
      assert.match(d.command, /^\/Users\/me\/\.local\/bin\/exclusive\.sh 'opencode \w+' sh -c '/);
  }
  const d = decideShell("maestro test it's.yaml", mac);
  assert.ok(d.kind === "rewrite" && d.command.endsWith(`sh -c 'maestro test it'\\''s.yaml'`));
  assert.equal(kind("xcrun simctl list devices"), "allow");
  assert.equal(kind("maestro --version"), "allow");
  assert.equal(kind("~/.local/bin/exclusive.sh 'me sim' xcrun simctl boot x"), "allow");
  assert.equal(kind("xcrun simctl boot x", linux), "allow");
});

test("encore test, Playwright and act go to ci-box on the Mac", () => {
  for (const c of [
    "encore test ./...",
    "npx playwright test console/",
    "pnpm --filter @academorix/journeys exec playwright test console/shell.test.ts",
    "pnpm academorix e2e console",
    "pnpm --filter @academorix/backend test -- commerce",
    "act -j verify",
  ]) {
    const d = decideShell(c, mac);
    assert.equal(d.kind, "rewrite", c);
    if (d.kind === "rewrite")
      assert.ok(
        d.command.startsWith(`/Users/me/.local/bin/ci-box run 'opencode `) &&
          d.command.includes(`'${ROOT}'`),
        d.command,
      );
  }
  const sub = decideShell("encore test ./money/...", { ...mac, cwd: `${ROOT}/services` });
  assert.ok(
    sub.kind === "rewrite" && sub.command.endsWith(`'cd services && encore test ./money/...'`),
  );
  assert.equal(kind("npx playwright test --grep 'a b'"), "deny"); // single quotes can't ride through ci-box
  assert.equal(kind("~/.local/bin/ci-box run 'x e2e' . 'pnpm academorix e2e all'"), "allow");
  assert.equal(kind("npx playwright --version"), "allow");
  assert.equal(kind("encore test ./...", linux), "allow"); // on the box itself
  assert.equal(kind("encore test && maestro test x.yaml"), "deny");
});

test("all testing and CI goes to ci-box on the Mac (owner rule 2026-10-21)", () => {
  for (const c of [
    "pnpm test",
    "pnpm verify",
    "pnpm typecheck",
    "pnpm lint",
    "pnpm build",
    "pnpm --filter @academorix/console typecheck",
    "pnpm -F @academorix/mobile test",
    "pnpm --filter @academorix/domain run lint",
    "pnpm -r test",
    "npx vitest run src/x.test.ts",
    "npx tsc --noEmit -p apps/academorix/console",
    "oxlint apps/academorix/console/src",
    "turbo run typecheck --filter=@academorix/api",
    ".agents/bin/heavy.sh pnpm --filter @academorix/console typecheck",
    "node --test tools/scripts/x.test.mjs",
  ]) {
    const d = decideShell(c, mac);
    assert.equal(d.kind, "rewrite", c);
    if (d.kind === "rewrite")
      assert.ok(d.command.includes("/.local/bin/ci-box run 'opencode "), d.command);
  }
  for (const c of [
    "pnpm install --frozen-lockfile",
    "pnpm --filter @academorix/console add zod",
    "git status",
    "pnpm academorix gen settings",
  ])
    assert.equal(kind(c), "allow", c);
  assert.equal(kind("pnpm test", linux), "allow"); // on the box itself
});

test("encore run (dev server) is denied on the Mac", () => {
  assert.equal(kind("encore run"), "deny");
  assert.equal(kind("cd services && encore run --port 4000"), "deny");
  assert.equal(kind("encore run", linux), "allow");
});
