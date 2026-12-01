// Event versions of the generated topics (G22; row 14.20, apps/academorix/help/src/internal/standards/event-versioning.md). The same rules
// packages/academorix/cli/src/core/scripts/event-catalogue/event-versions.script.mjs applies to a hand-written `events.ts`, read from the declaration instead:
//
//  - a topic declares `version: N` (a whole number, 1 or more): the literal `version: N` of its payload, which
//    the folder check reads in the file the payload is imported from;
//  - a topic named `<base>-vN` carries version N, and a version N >= 2 lives on `<base>-vN`;
//  - a version N >= 2 names its predecessor: `supersedes: "<topic>"` (declared in the same declaration with
//    version N-1) or `supersedes: { name: "<topic>", removed: true }` once that topic is gone; a v1 has none;
//  - `internalJob: true` (only the owning service publishes and subscribes) is exempt, like `@internal-job`.
//
// Pure: no file is read here (`payloadVersion` takes the payload file's text).
import { SUPERSEDES_KEYS, TOPIC_VERSION_SUFFIX } from "./registry.function.mjs";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isStr = (v) => typeof v === "string" && v !== "";

/** `supersedes` as `{ name, removed }`, or null when absent or malformed. */
export function supersedesOf(t) {
  const s = isObj(t) ? t.supersedes : undefined;
  if (isStr(s)) return { name: s, removed: false };
  if (isObj(s) && isStr(s.name)) return { name: s.name, removed: s.removed === true };
  return null;
}

/**
 * The problems of a declaration's generated topics, as `[{ path, message }]` (`path` is the dotted path into
 * the declaration, for the line). Empty when every topic keeps the rules.
 * @param {object[]} topics `generated.topics`
 */
export function topicVersionProblems(topics) {
  const out = [];
  const no = (path, message) => out.push({ path, message });
  const list = Array.isArray(topics) ? topics : [];
  const byName = new Map(list.filter((t) => isObj(t) && isStr(t.name)).map((t) => [t.name, t]));
  list.forEach((t, i) => {
    if (!isObj(t)) return;
    const p = `generated.topics.${i}`;
    const label = `topic ${isStr(t.name) ? t.name : `#${i}`}`;
    if (t.internalJob !== undefined && t.internalJob !== true)
      no(`${p}.internalJob`, `${label}: internalJob is true or absent`);
    if (t.version !== undefined && !(Number.isInteger(t.version) && t.version >= 1))
      return no(
        `${p}.version`,
        `${label}: version must be a whole number, 1 or more (the payload's literal \`version: N\`)`,
      );
    if (t.supersedes !== undefined) {
      const s = t.supersedes;
      const shapeOk =
        isStr(s) ||
        (isObj(s) &&
          isStr(s.name) &&
          Object.keys(s).every((k) => SUPERSEDES_KEYS.includes(k)) &&
          (s.removed === undefined || s.removed === true));
      if (!shapeOk)
        return no(
          `${p}.supersedes`,
          `${label}: supersedes is the predecessor's topic name, or { name, removed: true } once it is gone`,
        );
    }
    if (t.internalJob === true) {
      if (t.supersedes !== undefined)
        no(
          `${p}.supersedes`,
          `${label}: an internal job topic changes freely inside one deploy and names no predecessor`,
        );
      return;
    }
    if (t.version === undefined)
      return no(
        `${p}.version`,
        `${label}: every event carries a version: declare \`version: N\` (the payload's literal \`version: N\`), or \`internalJob: true\` when only this service publishes and subscribes`,
      );
    const suffix = isStr(t.name) ? TOPIC_VERSION_SUFFIX.exec(t.name)?.[1] : undefined;
    if (suffix !== undefined && Number(suffix) !== t.version)
      no(`${p}.version`, `${label}: the name ends in -v${suffix} but version is ${t.version}`);
    if (t.version >= 2 && suffix === undefined)
      no(
        `${p}.name`,
        `${label}: version ${t.version} is a breaking change and a new topic named \`<name>-v${t.version}\``,
      );
    const sup = supersedesOf(t);
    if (t.version < 2) {
      if (sup) no(`${p}.supersedes`, `${label}: a v1 topic has no predecessor`);
      return;
    }
    if (!sup)
      return no(
        `${p}.supersedes`,
        `${label}: v${t.version} names its predecessor: supersedes: "<topic of version ${t.version - 1}>"`,
      );
    const prev = byName.get(sup.name);
    if (!prev && !sup.removed)
      no(
        `${p}.supersedes`,
        `${label}: predecessor ${sup.name} is not a generated topic of this declaration (once it is removed, write supersedes: { name: "${sup.name}", removed: true })`,
      );
    if (prev && sup.removed)
      no(
        `${p}.supersedes`,
        `${label}: predecessor ${sup.name} is still declared but marked removed`,
      );
    if (prev && prev.internalJob !== true && prev.version !== t.version - 1)
      no(
        `${p}.supersedes`,
        `${label}: predecessor ${sup.name} has version ${prev.version}, expected ${t.version - 1}`,
      );
    if (prev && prev.internalJob === true)
      no(`${p}.supersedes`, `${label}: predecessor ${sup.name} is an internal job topic`);
  });
  return out;
}

/**
 * The literal `version` of the payload `type` in `text` (an interface or a type literal alias), or: `null` when
 * the type is declared without a literal `version: N`, `undefined` when the text does not declare the type.
 */
export function payloadVersion(ts, text, type, file = "x.ts") {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  let members;
  for (const st of sf.statements) {
    if (ts.isInterfaceDeclaration(st) && st.name.text === type) members = st.members;
    else if (
      ts.isTypeAliasDeclaration(st) &&
      st.name.text === type &&
      ts.isTypeLiteralNode(st.type)
    )
      members = st.type.members;
  }
  if (members === undefined) return undefined;
  for (const m of members) {
    if (!ts.isPropertySignature(m) || !m.name || m.name.getText(sf) !== "version") continue;
    if (m.questionToken) return null;
    const ty = m.type;
    if (ty && ts.isLiteralTypeNode(ty) && ts.isNumericLiteral(ty.literal))
      return Number(ty.literal.text);
    return null;
  }
  return null;
}
