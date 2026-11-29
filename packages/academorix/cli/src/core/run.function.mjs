// Academorix file contract:
// Purpose: the runner behind the `academorix` executable: resolves `<group> <name>` (or a group's `default` command, or an old colon-form script name), parses options, runs the command and returns its exit code.
// Boundary: no command logic; IO goes through the io object so tests capture it.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { commands } from "../commands/index.mjs";
import { renderHelp } from "./help.function.mjs";
import { expandLegacy } from "./legacy-scripts.function.mjs";
import { parseCommandArgs } from "./parse-args.function.mjs";
import { createRegistry } from "./registry.function.mjs";
import { findRepoRoot } from "./repo-root.function.mjs";

const defaultIo = {
  out: (l) => process.stdout.write(`${l}\n`),
  err: (l) => console.error(l),
};

/**
 * @param {string[]} argv arguments after the executable name
 * @param {{ io?: typeof defaultIo, registry?: ReturnType<typeof createRegistry>, repoRoot?: string }} [env]
 * @returns {Promise<number>} the process exit code
 */
export async function main(argv, env = {}) {
  const io = env.io ?? defaultIo;
  const registry = env.registry ?? createRegistry(commands);
  // an old script name is only that when no group of the same name exists (`check` is a group, and was a script)
  const legacy = argv[0] && !registry.groups().includes(argv[0]) ? expandLegacy(argv[0]) : null;
  if (legacy) {
    io.err(`academorix: "${argv[0]}" is now "academorix ${legacy.join(" ")}"`);
    argv = [...legacy, ...argv.slice(1)];
  }
  const [first, second, ...more] = argv;

  if (!first || first === "help" || first === "--help" || first === "-h") {
    for (const l of renderHelp(registry, first === "help" ? second : undefined)) io.out(l);
    return first && first !== "help" && first !== "--help" && first !== "-h" ? 1 : 0;
  }
  // `<group> <name> ...`, or a group's single command `default` (`academorix verify --fast`)
  let entry = second ? registry.find(first, second) : undefined;
  let rest = more;
  if (!entry) {
    entry = registry.find(first, "default");
    rest = second ? [second, ...more] : more;
  }
  if (!entry) {
    io.err(`unknown command: ${[first, second].filter(Boolean).join(" ")}`);
    for (const l of renderHelp(registry, registry.groups().includes(first) ? first : undefined))
      io.err(l);
    return 1;
  }
  const { default: def } = await entry.load();
  const repoRoot = env.repoRoot ?? findRepoRoot();
  if (def.passthrough) {
    const code = await def.run({ repoRoot, io, args: [], options: {}, rawArgs: rest });
    return typeof code === "number" ? code : 0;
  }
  let parsed;
  try {
    parsed = parseCommandArgs(rest, def.options);
  } catch (error) {
    io.err(`${first} ${second}: ${error.message}`);
    return 2;
  }
  if (parsed.options.help) {
    io.out(`academorix ${first} ${second}: ${def.summary}`);
    for (const [name, o] of Object.entries(def.options ?? {}))
      io.out(`  --${name.padEnd(18)} ${o.summary}`);
    return 0;
  }
  const code = await def.run({ repoRoot, io, ...parsed, rawArgs: rest });
  return typeof code === "number" ? code : 0;
}
