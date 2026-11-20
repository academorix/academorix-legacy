// repo-check adapter: the role files copied into .claude/agents match their sources.
// Blocking (lead's verdict, 19 Nov): a copy that differs, a copy whose source is gone, a source that cannot be
// copied, and, once any copy exists, a missing copy and a hand-written file not listed in the roster
// (`copy.hand_written`). Before the first copy only information is reported, so it is quiet until the switch-over.
// If the yaml package cannot be loaded the check fails: it never skips itself.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { finding } from "../lib/findings.mjs";

const MODELS_FILE = ".agents/models.yaml";
const SOURCE_DIR = ".agents/agents";
const TARGET_DIR = ".claude/agents";
const FIX = "Edit the source in .agents/agents and run `pnpm agents:sync`; never edit a copy.";

const MESSAGES = {
  drift: (src, dst) => [`${dst} differs from a fresh copy of ${src}.`, FIX],
  orphan: (src, dst) => [
    `${dst} was copied from a role file that is gone or no longer used.`,
    "Remove the copy, or restore the source with status: used.",
  ],
  "bad-source": (src, dst, e) => [
    `${src}: ${e.message}.`,
    "A role file needs name, a quoted description, and a tier that models.yaml defines.",
  ],
  missing: (src, dst) => [
    `${dst} is missing: ${src} is used and other copies exist.`,
    "Run `pnpm agents:sync`.",
  ],
  unlisted: (src, dst) => [
    `${dst} has no provenance line and is not listed under copy.hand_written in the roster.`,
    "Run `pnpm agents:sync` to restore the copy, or list the hand-written file in .agents/roster.yml.",
  ],
};

export async function run({ root, load = () => import("../lib/agents-sync.mjs") }) {
  if (!existsSync(join(root, MODELS_FILE)) || !existsSync(join(root, SOURCE_DIR))) return [];
  let lib;
  try {
    lib = await load();
  } catch (error) {
    return [
      finding({
        check: "agents-sync",
        rule: "yaml-missing",
        severity: "error",
        blocking: true,
        message: `The copy step cannot load its yaml package: ${String(error.message).split("\n")[0]}`,
        fix: "Run `pnpm install`.",
      }),
    ];
  }
  let entries;
  try {
    entries = lib.plan(root);
  } catch (error) {
    return [
      finding({
        check: "agents-sync",
        rule: "unreadable",
        severity: "error",
        blocking: true,
        path: MODELS_FILE,
        message: String(error.message),
        fix: "Keep .agents/models.yaml a map of tier to { model, effort } under `claude`.",
      }),
    ];
  }
  const roleFindings = lib.roleStatuses(root).flatMap((r) => {
    const path = `.agents/${r.file ?? "roster.yml"}`;
    if (r.state === "no-file")
      return finding({
        check: "agents-sync",
        rule: "role-status",
        severity: "error",
        blocking: true,
        path: ".agents/roster.yml",
        message: `The role ${r.role} has no role file (${r.file ?? "no file: key"}).`,
        fix: "Give the role under roles: a file: that exists in .agents/agents.",
      });
    if (r.state === "bad-status")
      return finding({
        check: "agents-sync",
        rule: "role-status",
        severity: "error",
        blocking: true,
        path,
        message: `The role ${r.role} has status ${r.status === null ? "missing" : `"${r.status}"`}: a role in the roster must be used or proposed.`,
        fix: "Set status: used or status: proposed, or take the role out of roles: in the roster.",
      });
    if (r.state === "proposed-in-use")
      return finding({
        check: "agents-sync",
        rule: "proposed-in-use",
        severity: "warn",
        path,
        message: `The role ${r.role} is only proposed but ${r.seats.length > 1 ? "seats" : "seat"} ${r.seats.join(", ")} (running) ${r.seats.length > 1 ? "name" : "names"} it.`,
        fix: "The lead writes the decision down and sets status: used, or the seat changes role.",
      });
    return [];
  });
  const failing = new Set(lib.problems(entries).map((p) => p.e));
  const out = lib.problems(entries).map(({ e, rule }) => {
    const src = `${SOURCE_DIR}/${e.file}`;
    const dst = `${TARGET_DIR}/${e.file}`;
    const [message, fix] = MESSAGES[rule](src, dst, e);
    return finding({
      check: "agents-sync",
      rule,
      severity: "error",
      blocking: true,
      path: rule === "bad-source" ? src : dst,
      message,
      fix,
      fixable: rule === "drift" || rule === "missing",
    });
  });
  for (const e of entries) {
    if (failing.has(e)) continue;
    const src = `${SOURCE_DIR}/${e.file}`;
    const dst = `${TARGET_DIR}/${e.file}`;
    if (e.state === "clash")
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
  return [...roleFindings, ...out];
}
