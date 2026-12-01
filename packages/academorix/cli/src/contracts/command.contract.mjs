// Academorix file contract:
// Purpose: the shape of a command definition and of the context a command runs with (JSDoc types).
// Boundary: types only, no runtime code.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md

/**
 * @typedef {object} CommandOption
 * @property {"boolean" | "string"} type
 * @property {string} summary
 * @property {string} [short]
 * @property {boolean} [multiple]
 */

/**
 * @typedef {object} CommandContext
 * @property {string} repoRoot      absolute path of the repository root
 * @property {string[]} args        positional arguments after the command name
 * @property {string[]} rawArgs     every argument after the command name, unparsed
 * @property {Record<string, string | boolean | string[] | undefined>} options  parsed options
 * @property {{ out(line: string): void, err(line: string): void }} io  where output goes (tests capture it)
 */

/**
 * @typedef {object} CommandDefinition
 * @property {string} group         kebab-case group, for example "structure"
 * @property {string} name          kebab-case command name, for example "cli"
 * @property {string} summary       one line shown by `academorix help`
 * @property {Record<string, CommandOption>} [options]
 * @property {boolean} [passthrough]  take every argument raw (ctx.rawArgs) and parse none: a moved tool keeps its own flags
 * @property {(ctx: CommandContext) => Promise<number | void> | number | void} run  returns an exit code (default 0)
 */

/**
 * @typedef {object} RegistryEntry
 * @property {string} group
 * @property {string} name
 * @property {string} summary
 * @property {() => Promise<{ default: CommandDefinition }>} load  commands are imported only when they run
 */

/** Group and command names are lowercase kebab-case. */
export const NAME_PATTERN = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
