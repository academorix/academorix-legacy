// Academorix file contract:
// Purpose: compares the wanted outputs with the disk (same, missing, drift, error) and finds files in the generated folders that nothing generates (orphan: ours, remove; unmanaged: hand-made, report).
// Boundary: apply() writes only wanted outputs and removes only orphans that carry our header or are skill symlinks into .agents/skills; it never deletes a hand-made file.
// Runtime: node
// Governing contract: .agents/README.md
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { PROVENANCE } from "./roles.function.mjs";
import { SKILL_TARGET_PREFIX } from "./outputs.function.mjs";

const lstat = (p) => {
  try {
    return lstatSync(p);
  } catch {
    return null;
  }
};

/** @returns {{ path: string, state: "same" | "missing" | "drift" | "error", output: object }[]} */
export function compare(root, outputs) {
  return outputs.map((o) => {
    if (o.error) return { path: o.path, state: "error", message: o.error, output: o };
    const abs = join(root, o.path);
    const st = lstat(abs);
    if (!st) return { path: o.path, state: "missing", output: o };
    if (o.kind === "symlink")
      return {
        path: o.path,
        state: st.isSymbolicLink() && readlinkSync(abs) === o.target ? "same" : "drift",
        output: o,
      };
    return {
      path: o.path,
      state: st.isFile() && readFileSync(abs, "utf8") === o.content ? "same" : "drift",
      output: o,
    };
  });
}

/** Files in .claude/agents and links in .claude/skills that no output explains. */
export function findStray(root, outputs) {
  const wanted = new Set(outputs.map((o) => o.path));
  const stray = [];
  const agents = join(root, ".claude/agents");
  if (existsSync(agents))
    for (const f of readdirSync(agents)) {
      const path = `.claude/agents/${f}`;
      if (wanted.has(path)) continue;
      const ours = f.endsWith(".md") && readFileSync(join(agents, f), "utf8").includes(PROVENANCE);
      stray.push({ path, state: ours ? "orphan" : "unmanaged" });
    }
  const skills = join(root, ".claude/skills");
  if (existsSync(skills))
    for (const f of readdirSync(skills)) {
      const path = `.claude/skills/${f}`;
      if (wanted.has(path)) continue;
      const abs = join(skills, f);
      const ours =
        lstat(abs)?.isSymbolicLink() && readlinkSync(abs).startsWith(SKILL_TARGET_PREFIX);
      stray.push({ path, state: ours ? "orphan" : "unmanaged" });
    }
  const hooks = join(root, ".claude/hooks");
  if (existsSync(hooks)) stray.push({ path: ".claude/hooks", state: "unmanaged" });
  return stray;
}

/** Writes missing and drifted outputs, removes orphans. @returns {{ wrote: string[], removed: string[] }} */
export function apply(root, results, stray) {
  const wrote = [];
  const removed = [];
  for (const r of results) {
    if (r.state !== "missing" && r.state !== "drift") continue;
    const abs = join(root, r.path);
    mkdirSync(dirname(abs), { recursive: true });
    if (lstat(abs)) rmSync(abs, { recursive: true, force: true });
    if (r.output.kind === "symlink") symlinkSync(r.output.target, abs);
    else writeFileSync(abs, r.output.content);
    wrote.push(r.path);
  }
  for (const s of stray) {
    if (s.state !== "orphan") continue;
    rmSync(join(root, s.path), { force: true });
    removed.push(s.path);
  }
  return { wrote, removed };
}
