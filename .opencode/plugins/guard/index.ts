// Academorix guard plugin (OpenCode v2 plugin API: https://opencode.ai/v2/docs/build/plugins).
// Port of the Claude safety hooks: denies secret reads and owner-only commands, wraps simulator /
// Maestro / Remotion in the Mac lock (exclusive.sh) and sends encore test / Playwright / act to ci-box.
// The rules live in decide.ts (unit-tested: node --test .opencode/plugins/guard/decide.test.ts).
// Plain { id, setup } export: V2 reads the default export's id and setup(), so no @opencode/plugin install.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { decidePath, decideShell, type ShellContext } from "./decide.ts";

function repoRootOf(dir: string): string | undefined {
  for (let d = dir; d && d !== "/"; d = dirname(d)) if (existsSync(join(d, ".git"))) return d;
  return undefined;
}

const ctxFor = (cwd: string): ShellContext => ({
  cwd,
  repoRoot: repoRootOf(cwd),
  home: homedir(),
  platform: process.platform,
});

// Minimal shapes of the hook events we use (PermissionEvaluation, ShellCreateBefore in the docs).
interface PermissionEvaluation {
  action: string;
  resources: readonly string[];
  effect: "allow" | "ask" | "deny";
  message?: string;
}
interface ShellCreateBefore {
  command: string;
  cwd: string;
}
interface Ctx {
  location: { directory: string };
  permission: {
    hook(name: "evaluate", cb: (e: PermissionEvaluation) => void | Promise<void>): Promise<unknown>;
  };
  shell: {
    hook(
      name: "create.before",
      cb: (e: ShellCreateBefore) => void | Promise<void>,
    ): Promise<unknown>;
  };
}

export default {
  id: "academorix.guard",
  async setup(ctx: Ctx) {
    const root = ctx.location.directory;

    // 1. Permission layer: deny before a prompt or an auto-approve (--auto) can let it through.
    await ctx.permission.hook("evaluate", (e) => {
      for (const r of e.resources) {
        const d =
          e.action === "shell"
            ? decideShell(r, ctxFor(root))
            : e.action === "read" || e.action === "edit"
              ? decidePath(r)
              : { kind: "allow" as const };
        if (d.kind === "deny") {
          e.effect = "deny";
          e.message = d.reason;
          return;
        }
      }
    });

    // 2. Execution layer: the real cwd is known here. Deny again (belt and braces), or rewrite.
    await ctx.shell.hook("create.before", (e) => {
      const d = decideShell(e.command, ctxFor(e.cwd || root));
      if (d.kind === "deny") e.command = `echo ${JSON.stringify(d.reason)} >&2; exit 126`;
      if (d.kind === "rewrite") {
        console.error(d.reason);
        e.command = d.command;
      }
    });
  },
};
