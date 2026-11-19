// repo-check adapter: a role file copied into .claude/agents has not drifted from its source.
// Only a file the copy step wrote (it carries the provenance line) can drift; hand-written files and
// roles not copied yet are information, so the check is quiet until the switch-over.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { finding } from "../lib/findings.mjs";
import { MODELS_FILE, SOURCE_DIR, TARGET_DIR, plan } from "../lib/agents-sync.mjs";

const FIX = "Edit the source in .agents/agents and run `pnpm agents:sync`; never edit a copy.";

export async function run({ root }) {
  if (!existsSync(join(root, MODELS_FILE)) || !existsSync(join(root, SOURCE_DIR))) return [];
  let entries;
  try {
    entries = plan(root);
  } catch (error) {
    return [
      finding({
        check: "agents-sync",
        rule: "unreadable",
        severity: "error",
        path: MODELS_FILE,
        message: String(error.message),
        fix: "Keep .agents/models.yaml a map of tier to { model, effort } under `claude`.",
      }),
    ];
  }
  const out = [];
  for (const e of entries) {
    const src = `${SOURCE_DIR}/${e.file}`;
    const dst = `${TARGET_DIR}/${e.file}`;
    if (e.state === "drift")
      out.push(
        finding({
          check: "agents-sync",
          rule: "drift",
          severity: "error",
          path: dst,
          message: `${dst} differs from a fresh copy of ${src}.`,
          fix: FIX,
          fixable: true,
        }),
      );
    else if (e.state === "orphan")
      out.push(
        finding({
          check: "agents-sync",
          rule: "orphan",
          severity: "error",
          path: dst,
          message: `${dst} was copied from a role file that is gone or no longer used.`,
          fix: "Remove the copy, or restore the source with status: used.",
        }),
      );
    else if (e.state === "error")
      out.push(
        finding({
          check: "agents-sync",
          rule: "bad-source",
          severity: "error",
          path: src,
          message: `${src}: ${e.message}.`,
          fix: "A role file needs name, description and a tier that models.yaml defines.",
        }),
      );
    else if (e.state === "clash")
      out.push(
        finding({
          check: "agents-sync",
          rule: "hand-written",
          severity: "info",
          path: dst,
          message: `${dst} is hand-written and stays as it is until it is named in --adopt.`,
        }),
      );
    else if (e.state === "missing")
      out.push(
        finding({
          check: "agents-sync",
          rule: "not-copied",
          severity: "info",
          path: dst,
          message: `${src} is not copied yet (the switch-over waits for the first green run).`,
        }),
      );
  }
  return out;
}
