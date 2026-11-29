// repo-check adapter: everything generated into .claude (agents, skills, settings.json, launch.json) matches its source in .agents.
// Blocking: a generated file that differs or is missing, one whose source is gone, a hand-made file in a generated folder,
// a source that cannot be generated, and a roster role that is not used or proposed. The generator is
// `academorix agents sync` (packages/academorix/cli). If the yaml package cannot be loaded the check fails: it never skips itself.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { finding } from "../lib/findings.mjs";

const MODELS_FILE = ".agents/models.yaml";
const FIX =
  "Edit the source in .agents and run `pnpm academorix agents sync`; never edit a generated file.";
const LOAD = () =>
  import("../../../packages/academorix/cli/src/commands/agents/agents-state.function.mjs");

export async function run({ root, load = LOAD }) {
  if (!existsSync(join(root, MODELS_FILE)) || !existsSync(join(root, ".agents/agents"))) return [];
  let state;
  try {
    state = (await load()).agentsState(root);
  } catch (error) {
    const unreadable = !/Cannot find (package|module)/.test(String(error.message));
    return [
      finding({
        check: "agents-sync",
        rule: unreadable ? "unreadable" : "yaml-missing",
        severity: "error",
        blocking: true,
        message: unreadable
          ? `The agents sync cannot read its sources: ${String(error.message).split("\n")[0]}`
          : `The agents sync cannot load its yaml package: ${String(error.message).split("\n")[0]}`,
        fix: unreadable
          ? "Keep .agents/models.yaml a map of tier to { model, effort } under `claude`."
          : "Run `pnpm install`.",
      }),
    ];
  }
  const out = [];
  for (const r of state.results) {
    if (r.state === "same") continue;
    out.push(
      finding({
        check: "agents-sync",
        rule: r.state === "error" ? "bad-source" : r.state,
        severity: "error",
        blocking: true,
        path: r.state === "error" ? r.output.source : r.path,
        message:
          r.state === "error"
            ? `${r.output.source}: ${r.message}.`
            : r.state === "missing"
              ? `${r.path} is missing; it is generated from ${r.output.source}.`
              : `${r.path} differs from a fresh generation of ${r.output.source}.`,
        fix: FIX,
        fixable: r.state !== "error",
      }),
    );
  }
  for (const s of state.stray)
    out.push(
      finding({
        check: "agents-sync",
        rule: s.state,
        severity: "error",
        blocking: true,
        path: s.path,
        message:
          s.state === "orphan"
            ? `${s.path} was generated from a source that is gone or no longer used.`
            : `${s.path} is not generated and not listed anywhere: .claude holds generated files only.`,
        fix:
          s.state === "orphan"
            ? "Run `pnpm academorix agents sync` to remove it."
            : "Move it into .agents (see .agents/README.md) or delete it.",
      }),
    );
  for (const r of state.roles) {
    const path = `.agents/${r.file ?? "roster.yml"}`;
    if (r.state === "no-file")
      out.push(
        finding({
          check: "agents-sync",
          rule: "role-status",
          severity: "error",
          blocking: true,
          path: ".agents/roster.yml",
          message: `The role ${r.role} has no role file (${r.file ?? "no file: key"}).`,
          fix: "Give the role under roles: a file: that exists in .agents/agents.",
        }),
      );
    else if (r.state === "bad-status")
      out.push(
        finding({
          check: "agents-sync",
          rule: "role-status",
          severity: "error",
          blocking: true,
          path,
          message: `The role ${r.role} has status ${r.status === null ? "missing" : `"${r.status}"`}: a role in the roster must be used or proposed.`,
          fix: "Set status: used or status: proposed, or take the role out of roles: in the roster.",
        }),
      );
    else if (r.state === "proposed-in-use")
      out.push(
        finding({
          check: "agents-sync",
          rule: "proposed-in-use",
          severity: "warn",
          path,
          message: `The role ${r.role} is only proposed but ${r.seats.length > 1 ? "seats" : "seat"} ${r.seats.join(", ")} (running) ${r.seats.length > 1 ? "name" : "names"} it.`,
          fix: "The lead writes the decision down and sets status: used, or the seat changes role.",
        }),
      );
  }
  return out;
}
