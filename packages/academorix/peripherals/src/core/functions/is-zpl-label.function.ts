/**
 * Purpose: `isZplLabel`, whether a ZPL II document is exactly one label made only of label commands: `^XA` first,
 *          `^XZ` last and nowhere else, every command in `ZPL_LABEL_COMMANDS` (matched without regard to case, as the
 *          printer does), and no `~` anywhere.
 * Boundary: pure. It reads the document as the printer does: line breaks are dropped, and every `^` starts a command,
 *           field data included, so text cannot hide a command. `^CI` takes a character set number only (no character
 *           remap) and `^PQ` at most 999 copies. Anything it cannot read as a label is refused.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 threat model (a page cannot reconfigure, reset, wipe or reflash a printer through a
 *                     label).
 */
import { ZPL_LABEL_COMMANDS } from "../constants/zpl-label-commands.constant";

/** The allowed codes. */
const LABEL_COMMANDS: ReadonlySet<string> = new Set(ZPL_LABEL_COMMANDS);

/** The parameters of the commands checked beyond their code: `^CI` a character set number, `^PQ` 1 to 999 copies. */
const PARAMETERS: ReadonlyMap<string, RegExp> = new Map([
  ["CI", /^\d{1,2}$/],
  ["PQ", /^[1-9]\d{0,2}(?:,[0-9A-Za-z]*){0,3}$/],
]);

/** The code of one command (the text after its `^`): `A` for the font command, else its first two letters. */
function codeOf(command: string): string {
  const code = command.slice(0, 2).toUpperCase();
  if (code.length !== 2) return "";
  return code.startsWith("A") ? "A" : code;
}

/** Whether `command` (the text after its `^`) is an allowed command in the middle of a label. */
function isLabelCommand(command: string): boolean {
  const code = codeOf(command);
  if (code === "XA" || code === "XZ" || !LABEL_COMMANDS.has(code)) return false;
  return PARAMETERS.get(code)?.test(command.slice(2)) ?? true;
}

/**
 * True when `zpl` is one label of label commands only.
 *
 * @example
 * isZplLabel("^XA^FO20,20^A0N,30,30^FDKit 12^FS^XZ"); // true
 * isZplLabel("^XA^CC+^FDx^FS+JUF^XZ"); // false: changes the command prefix
 * isZplLabel("^XA^FDa^FS^XZ^XA^JUS^XZ"); // false: a second label
 */
export function isZplLabel(zpl: string): boolean {
  if (zpl.includes("~")) return false;
  const [before, ...commands] = zpl
    .replace(/[\r\n]/g, "")
    .trim()
    .split("^");
  const first = commands[0];
  const last = commands.at(-1);
  if (before !== "" || first === undefined || last === undefined || commands.length < 2)
    return false;
  if (codeOf(first) !== "XA" || first.slice(2).trim() !== "") return false;
  if (codeOf(last) !== "XZ" || last.slice(2).trim() !== "") return false;
  return commands.slice(1, -1).every(isLabelCommand);
}
