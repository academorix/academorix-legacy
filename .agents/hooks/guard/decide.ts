// Pure decision function for the Academorix guard plugin (index.ts). No I/O, so node:test can cover it.
// Ports ~/.claude/hooks/guard-bash.mjs + guard-paths.mjs and the HANDOVER hard lines.
// shortcut: commands are split on && || ; | and newlines without honouring quotes, and `sh -c "<inner>"`
// is not unwrapped; good enough for agent-typed commands, upgrade to a real shell parser if one slips through.
import { posix } from "node:path";

export type Decision =
  | { kind: "allow" }
  | { kind: "deny"; reason: string }
  | { kind: "rewrite"; command: string; reason: string };

export interface ShellContext {
  cwd: string;
  repoRoot?: string;
  home: string;
  platform: string; // process.platform; wrap/redirect apply on "darwin" (the Mac) only
}

const ALLOW: Decision = { kind: "allow" };
const deny = (reason: string): Decision => ({
  kind: "deny",
  reason: `academorix-guard: ${reason}`,
});

// Heredoc bodies are file content, not commands (same as guard-bash.mjs).
const HEREDOC = /<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1[^\n]*\n[\s\S]*?\n\s*\2\s*(?=\n|$)/g;
export const stripHeredocs = (c: string): string => c.replace(HEREDOC, "<<HEREDOC");

// ---- paths -------------------------------------------------------------------------------------------
const SECRET_FILE = [
  /(^|\/)\.env(\.[^/]*)?$/,
  /(^|\/)[^/]*\.secrets[^/]*$/,
  /(^|\/)\.ci-env$/,
  /(^|\/)\.sentryclirc$/,
];
const SECRET_OK = /(^|\/)\.env\.example$/;

export function isSecretPath(p: string): boolean {
  const s = p.trim().replace(/^['"]+|['"]+$/g, "");
  return !SECRET_OK.test(s) && SECRET_FILE.some((r) => r.test(s));
}

/** read / edit tool paths. */
export function decidePath(path: string): Decision {
  return isSecretPath(path)
    ? deny(
        `${path} holds secret values and is never read or written by an agent. Names only: node packages/academorix/cli/bin/academorix.mjs secrets doctor.`,
      )
    : ALLOW;
}

const NEVER_STAGE = [
  /^\.agents(\/|$)/,
  /^\.mcp\.json$/,
  /^services\/encore\.app$/,
  /^services\/\.secrets\.local\.cue$/,
  /^apps\/landing\/next-env\.d\.ts$/,
  /^apps\/mobile\/uniwind-types\.d\.ts$/,
];

// ---- shell parsing -----------------------------------------------------------------------------------
const tokens = (s: string): string[] => s.split(/[\s=<>()'"`]+/).filter(Boolean);
const words = (s: string): string[] =>
  (s.match(/'[^']*'|"[^"]*"|\S+/g) ?? []).map((w) => w.replace(/^(['"])(.*)\1$/, "$2"));
const base = (w: string): string => w.split("/").pop() ?? w;

/** Drop leading VAR=x, env VAR=x, sudo, command, exec, time, nohup. */
function head(ws: string[]): string[] {
  let i = 0;
  while (
    i < ws.length &&
    (/^[A-Za-z_][A-Za-z0-9_]*=/.test(ws[i]) ||
      ["sudo", "command", "exec", "time", "nohup"].includes(ws[i]) ||
      (ws[i] === "env" && /=/.test(ws[i + 1] ?? "")))
  )
    i++;
  return ws.slice(i);
}

/** `npx -y eas-cli@x build` / `pnpm exec playwright test` -> ["eas-cli", "build"] / ["playwright", "test"]. */
function unrunner(ws: string[]): string[] {
  const [w0, w1] = ws;
  if (["npx", "bunx"].includes(base(w0 ?? "")))
    return ws.slice(1).filter((w) => w !== "-y" && w !== "--yes");
  if (["pnpm", "yarn"].includes(base(w0 ?? "")) && ["exec", "dlx"].includes(w1 ?? ""))
    return ws.slice(2);
  return ws;
}

const subcommands = (cmd: string): string[] =>
  cmd
    .split(/&&|\|\||;|\||\n/)
    .map((s) => s.trim())
    .filter(Boolean);

/** git <global opts> <sub> <args> */
function gitArgs(ws: string[]): { sub: string; args: string[] } | undefined {
  if (base(ws[0] ?? "") !== "git") return undefined;
  let i = 1;
  while (i < ws.length && ws[i].startsWith("-"))
    i += ["-C", "-c", "--git-dir", "--work-tree", "--namespace"].includes(ws[i]) ? 2 : 1;
  return { sub: ws[i] ?? "", args: ws.slice(i + 1) };
}

// ---- deny rules (one subcommand) ---------------------------------------------------------------------
function denySub(sub: string, cwd: string, ctx: ShellContext): Decision {
  const ws = head(words(sub));
  const cmd = base(ws[0] ?? "");
  const args = ws.slice(1);

  const git = gitArgs(ws);
  // a commit message may mention .env; the file itself can't be staged (add is checked below)
  const scan = git?.sub === "commit" ? "" : sub;
  for (const t of tokens(scan))
    if (isSecretPath(t))
      return deny(
        `${t} holds secret values; never read, copy or print it. Names only: node packages/academorix/cli/bin/academorix.mjs secrets doctor.`,
      );

  if (
    cmd === "printenv" ||
    (cmd === "env" && args.length === 0) ||
    (cmd === "export" && args[0] === "-p")
  )
    return deny(
      "printing the environment leaks injected tokens. Echo the one variable you need (never a secret's value).",
    );
  if (cmd === "infisical" && args[0] === "export")
    return deny("`infisical export` dumps secret values. Humans only.");
  if (
    cmd === "infisical" &&
    args[0] === "secrets" &&
    args[1] === "get" &&
    !args.includes("--silent")
  )
    return deny(
      "`infisical secrets get` without --silent prints values. Humans only; agents read names via secrets-doctor.",
    );
  if (
    cmd === "encore" &&
    args[0] === "secret" &&
    (["get", "set"].includes(args[1] ?? "") ||
      (args[1] === "list" && args.some((a) => a.startsWith("--value"))))
  )
    return deny(
      '`encore secret get/set` is a human\'s job. Declare secret("Name") in code and name it in your report.',
    );
  if (cmd === "wrangler" && args[0] === "secret" && ["put", "bulk"].includes(args[1] ?? ""))
    return deny("`wrangler secret put/bulk` is a human's job. Name the secret in your report.");
  const subTokens = tokens(scan); // not a commit message: it may name these
  if (subTokens.includes("SECRETS_SYNC_CONFIRM"))
    return deny(
      "SECRETS_SYNC_CONFIRM answers the owner's confirmation for a secrets sync; owner-only.",
    );
  for (const t of subTokens) {
    if (
      /(^|\/)(sync-secrets|sync-to-encore|sync-to-worker|sync-to-eas|sync-to-github|sync-edge-secret)\.sh$/.test(
        t,
      )
    )
      return deny(
        `${base(t)} moves real secrets; owner-run only. Never run, trace (sh -x) or source it.`,
      );
    // sync.sh's dry run (names only) is allowed; --apply writes secrets and is the owner's. Any sync.sh, so
    // `cd tools/scripts/secrets && bash sync.sh dev --apply` (or ./sync.sh) is caught too.
    if (/(^|\/)sync\.sh$/.test(t) && subTokens.includes("--apply"))
      return deny(
        "`sync.sh --apply` writes real secrets; owner-run only. The dry run (no --apply) is allowed.",
      );
    if (/(^|\/)packages\/academorix\/cli\/src\/core\/scripts\/bots\/register\.sh$/.test(t))
      return deny("packages/academorix/cli/src/core/scripts/bots/register.sh registers bots with real credentials; owner-run only.");
  }
  if (cmd === "ci-box" && args.includes("put-env"))
    return deny("`ci-box put-env` copies a token to the boxes; owner-run only.");

  const u = unrunner(ws);
  if (/^eas(-cli(@\S+)?)?$/.test(base(u[0] ?? "")) && ["build", "submit"].includes(u[1] ?? "")) {
    const rel = ctx.repoRoot ? posix.relative(ctx.repoRoot, cwd) : undefined;
    if (rel === "" || (rel === undefined && !cwd.endsWith("/apps/academorix/mobile")))
      return deny(
        "`eas build/submit` from the repo root makes stray app.json/eas.json and builds the wrong project. EAS runs only from apps/academorix/mobile, by the owner (it costs money): `pnpm academorix mobile build` asks first.",
      );
  }

  if (git) {
    const { sub: g, args: ga } = git;
    if (g === "clean")
      return deny("`git clean` silently deletes untracked files. Remove specific paths instead.");
    if (g === "reset" && ga.includes("--hard"))
      return deny("`git reset --hard` discards work. Name paths, or commit first.");
    if (g === "push") {
      const refs = ga.filter((a) => !a.startsWith("-"));
      const force =
        ga.some(
          (a) =>
            a === "-f" || a.startsWith("--force") || (/^-[a-zA-Z]+$/.test(a) && a.includes("f")),
        ) || refs.some((r) => r.startsWith("+"));
      const toMain = refs.some((r) => /(^|[:+])(refs\/heads\/)?main$/.test(r));
      if (force && (toMain || refs.length <= 1))
        return deny(
          "force-push to main (or with no explicit branch) is never allowed. Push your own branch by name.",
        );
    }
    if (g === "add" || g === "stage") {
      if (ga.some((a) => ["-A", "--all", ".", ":/", "*", "-u", "--update"].includes(a)))
        return deny(
          "stage explicit paths only (`git add <file>…`); bulk adds pick up .agents/, .mcp.json and other never-stage files.",
        );
      for (const a of ga.filter((x) => !x.startsWith("-"))) {
        const rel = ctx.repoRoot
          ? posix.relative(ctx.repoRoot, posix.resolve(cwd, a))
          : a.replace(/^\.\//, "");
        if (NEVER_STAGE.some((r) => r.test(rel)))
          return deny(
            `${rel} is on the never-stage list (HANDOVER §7). Unstage it and leave it out.`,
          );
      }
    }
    if (
      g === "commit" &&
      ga.some((a) => a === "--all" || (/^-[a-zA-Z]+$/.test(a) && a.includes("a")))
    )
      return deny(
        "`git commit -a` stages everything tracked. `git add <explicit paths>` then `git commit`.",
      );
  }

  if (cmd === "rm" && args.some((a) => /^-[a-zA-Z]*(rf|fr)[a-zA-Z]*$/.test(a)))
    return deny(
      "`rm -rf` is never the tool here. Delete specific paths without -f so a wrong path fails loudly.",
    );
  return ALLOW;
}

// ---- wrap / redirect (one subcommand) ----------------------------------------------------------------
const INFO = (a: string[]) =>
  a.some((x) => ["--version", "-version", "--help", "-h", "-list", "-showsdks"].includes(x));

/** iOS simulator, Maestro, Remotion: machine-wide Mac lock. Returns a label or undefined. */
function needsLock(sub: string): string | undefined {
  const u = unrunner(head(words(sub)));
  const c = base(u[0] ?? "");
  const a = u.slice(1);
  if (INFO(a)) return undefined;
  if (c === "xcrun" && a[0] === "simctl" && a[1] !== "list") return "simulator";
  if (c === "simctl" && a[0] !== "list") return "simulator";
  if (c === "xcodebuild") return "xcodebuild";
  if (c === "maestro") return "maestro";
  if (c === "remotion" || u.some((w) => w.startsWith("@remotion/cli"))) return "remotion";
  if (tokens(sub).some((t) => /store-screenshots(-all)?\.sh$/.test(t))) return "screenshots";
  if (c === "pnpm" && /^(run\s+)?e2e:mobile\b/.test(a.join(" "))) return "maestro";
  return undefined;
}

// Owner rule (2026-10-21): ALL testing and CI runs on the EC2 ci-box, never on the Mac — tests, verify,
// typecheck, lint and builds included (four Mac-side coordinators drove load to 128 on 2026-10-19).
const CI_SCRIPT = /^(run\s+)?(test|test:[\w:-]+|verify|typecheck|lint|build|build:[\w:-]+|check)\b/;

/** encore test, Playwright, act, unit tests, verify, typecheck, lint, builds: EC2 ci-box. Returns a label or undefined. */
function needsBox(sub: string): string | undefined {
  const ws = head(words(sub));
  const u = unrunner(ws);
  const c = base(u[0] ?? "");
  const a = u.slice(1);
  const joined = ws.join(" ");
  if (INFO(a)) return undefined;
  if (c === "encore" && a[0] === "test") return "encore-test";
  if (c === "vitest" || c === "tsc" || c === "oxlint" || c === "jest") return c;
  if (c === "turbo" && a[0] === "run") return "turbo";
  if (c === "heavy.sh" || /(^|\/)\.agents\/bin\/heavy\.sh$/.test(ws[0] ?? "")) return "heavy";
  if (c === "node" && a.includes("--test")) return "node-test";
  if (c === "pnpm") {
    // pnpm <script> | pnpm -F <pkg> <script> | pnpm --filter <pkg> run <script> | pnpm -r <script>
    let i = 0;
    while (i < a.length && /^(-F|--filter|-r|--recursive|-w|--workspace-root)$/.test(a[i]!))
      i += a[i] === "-F" || a[i] === "--filter" ? 2 : 1;
    if (CI_SCRIPT.test(a.slice(i).join(" "))) return "pnpm-ci";
  }
  if (ws.some((w, i) => base(w) === "playwright" && ws[i + 1] === "test")) return "playwright";
  if (c === "act") return "act";
  if (c === "pnpm" && /^(run\s+)?e2e(:[\w-]+)?\b/.test(a.join(" "))) return "playwright";
  if (/^pnpm\s+(--filter|-F)\s+@academorix\/e2e\s+(run\s+)?(e2e|test)/.test(joined))
    return "playwright";
  if (/^pnpm\s+(--filter|-F)\s+@academorix\/backend\s+(run\s+)?test\b/.test(joined))
    return "encore-test";
  return undefined;
}

const sq = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;

// ---- entry point -------------------------------------------------------------------------------------
export function decideShell(raw: string, ctx: ShellContext): Decision {
  const cmd = stripHeredocs(raw);
  let cwd = ctx.cwd;
  const subs = subcommands(cmd);
  for (const s of subs) {
    const d = denySub(s, cwd, ctx);
    if (d.kind === "deny") return d;
    const ws = head(words(s));
    if (ws[0] === "cd" && ws[1]) cwd = posix.resolve(cwd, ws[1].replace(/^~(?=\/|$)/, ctx.home));
  }

  if (ctx.platform !== "darwin") return ALLOW;
  if (/(^|\/)(exclusive\.sh|ci-box)\b/.test(cmd.trim().split(/\s+/)[0] ?? "")) return ALLOW; // already wrapped
  // Dev servers left running on the Mac ate ~9 cores for 3 days (2026-10-21). e2e on ci-box starts its own.
  if (
    subs.some((s) => {
      const u = unrunner(head(words(s)));
      return base(u[0] ?? "") === "encore" && u[1] === "run";
    })
  )
    return deny(
      '`encore run` (a dev server) never runs on the Mac. e2e and API checks start their own on ci-box: ~/.local/bin/ci-box run "<session> e2e" <repo-dir> "pnpm e2e:api".',
    );

  const box = subs.map(needsBox).find(Boolean);
  const lock = subs.map(needsLock).find(Boolean);
  if (box && lock)
    return deny(
      "this mixes a ci-box job (encore test / Playwright / act) with a Mac-only one (simulator / Maestro / Remotion). Run them as two commands.",
    );

  if (box) {
    if (!ctx.repoRoot)
      return deny(
        `${box} never runs on the Mac. Use: ~/.local/bin/ci-box run "<session> ${box}" <repo-dir> "<command>".`,
      );
    if (raw.includes("'"))
      return deny(
        `${box} never runs on the Mac, and this command has single quotes ci-box can't carry. Run: ~/.local/bin/ci-box run "opencode ${box}" ${ctx.repoRoot} "<command without single quotes>".`,
      );
    const rel = posix.relative(ctx.repoRoot, ctx.cwd);
    const inner = (rel && !rel.startsWith("..") ? `cd ${rel} && ` : "") + raw.trim();
    return {
      kind: "rewrite",
      command: `${ctx.home}/.local/bin/ci-box run ${sq(`opencode ${box}`)} ${sq(ctx.repoRoot)} ${sq(inner)}`,
      reason: `academorix-guard: ${box} redirected to ci-box (never on the Mac)`,
    };
  }
  if (lock) {
    return {
      kind: "rewrite",
      command: `${ctx.home}/.local/bin/exclusive.sh ${sq(`opencode ${lock}`)} sh -c ${sq(raw.trim())}`,
      reason: `academorix-guard: ${lock} wrapped in exclusive.sh (Mac lock)`,
    };
  }
  return ALLOW;
}
