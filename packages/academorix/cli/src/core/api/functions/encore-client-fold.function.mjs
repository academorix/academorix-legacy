// Academorix file contract:
// Purpose: puts each service's wire types back into the service's own client namespace, for a service laid out in src/modules/<module>/<kind>/ folders.
// Boundary: pure text over `encore gen client` output (the whole app's, and one run per service); no file or process access; throws when the folded names would collide or a namespace it cannot place is left.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/service-layout (src/modules/<module>/actions|functions|...); packages/academorix/cli/src/core/api/functions/encore-client-split.function.mjs (the layout of the text)
import { clientUnits } from "./encore-client-split.function.mjs";

/**
 * `encore gen client` names a type's namespace after the folder that declares it, so every
 * service's `src/modules/<module>/actions/` types land in ONE shared `actions` namespace, where two
 * services' same-named types merge into a wrong interface. These are the folder names of the layout.
 */
export const LAYOUT_NAMESPACES = Object.freeze([
  "actions",
  "functions",
  "listeners",
  "events",
  "entities",
  "infra",
  "seeders",
  "services",
]);

/**
 * Namespaces that are not a service's and not a layout folder: packages the services import. After the products pass
 * (ACA-2841) a shared package's types sit in src/core/<area>/, so the area folder names the namespace: the domain
 * package's billing, coaching, comms, platform, site, sports and ui, the venue package's planning, the collaboration
 * package's protocol, and the services' own service-kit (`service_kit`).
 */
export const SHARED_NAMESPACES = Object.freeze([
  "billing",
  "coaching",
  "comms",
  "contracts",
  "core",
  "front_desk",
  "lib",
  "planning",
  "platform",
  "protocol",
  "seed",
  "service_kit",
  "site",
  "sports",
  "src",
  "ui",
  "walkthroughs",
  // Development's own sub-folders, carried by the ACA-2958 wb1 merge as development wrote them (assistant's
  // ai_consent/functions/{approvals,brief,channels,connectors,policy}, identity's actions/oauth, a video folder
  // whose types sit outside a kind folder): `encore gen client` names their own namespaces, as it did on
  // development, until they are laid out in kind folders.
  "approvals",
  "brief",
  "channels",
  "connectors",
  "oauth",
  "policy",
  "video",
]);

const COMMENT_LINE = /^\s*(\/\/|\/\*|\*)/;
const LOCAL =
  /^ {4}(?:export )?(?:declare )?(?:namespace|function|class|const|type|interface|enum) (\w+)/;

const fail = (message) => {
  throw new Error(`encore-client-fold: ${message}`);
};

/** `ns.` qualifiers of the layout namespaces a unit's code uses (comment lines left out). */
function layoutRefs(lines, layout) {
  const used = new Set();
  const re = new RegExp(`(?<![\\w$.])(${layout.join("|")})\\.(?=[A-Za-z_$])`, "g");
  for (const l of lines) if (!COMMENT_LINE.test(l)) for (const m of l.matchAll(re)) used.add(m[1]);
  return used;
}

/** Drop the layout qualifier from a unit's code lines: `actions.Foo` is `Foo` inside the service's namespace. */
function unqualify(lines, layout) {
  const re = new RegExp(`(?<![\\w$.])(?:${layout.join("|")})\\.(?=[A-Za-z_$])`, "g");
  return lines.map((l) => (COMMENT_LINE.test(l) ? l : l.replace(re, "")));
}

/** The body of a namespace unit: the lines between its `export namespace` line and its closing `}`. */
function bodyOf(unit) {
  const at = unit.lines.indexOf(unit.head);
  let last = unit.lines.length - 1;
  while (last > at && !unit.lines[last].trim()) last--;
  return unit.lines.slice(at + 1, last);
}

/** A comment line at declaration depth: the doc comment above a declaration. */
const isDeclComment = (l) => /^ {4}(\/\/|\/\*)/.test(l) || /^ {5}\*/.test(l);

/**
 * The declarations of a namespace body, each with the doc comment above it: [{ name, lines }].
 * A declaration runs from its `LOCAL` line to the next one's doc comment.
 */
function declarationsOf(body) {
  const out = [];
  const lead = [];
  let current = null;
  for (const line of body) {
    const m = LOCAL.exec(line);
    if (!m) {
      if (current) current.lines.push(line);
      else if (isDeclComment(line)) lead.push(line);
      else if (line.trim())
        fail(`unexpected line before the first declaration: ${JSON.stringify(line.slice(0, 80))}`);
      continue;
    }
    // the comment run at the end of the previous declaration belongs to this one
    let doc = lead;
    if (current) {
      const at = (() => {
        let i = current.lines.length;
        while (i > 0 && isDeclComment(current.lines[i - 1])) i--;
        return i;
      })();
      doc = current.lines.splice(at);
    }
    current = { name: m[1], lines: [...doc, line] };
    out.push(current);
  }
  for (const d of out) while (d.lines.length && !d.lines[d.lines.length - 1].trim()) d.lines.pop();
  return out;
}

/** Identifiers a set of code lines names (comment lines left out). */
function wordsOf(lines) {
  const out = new Set();
  for (const l of lines)
    if (!COMMENT_LINE.test(l)) for (const m of l.matchAll(/[A-Za-z_$][\w$]*/g)) out.add(m[0]);
  return out;
}

/**
 * Fold the layout namespaces into their services.
 *   full         the text of `encore gen client` for the whole app
 *   serviceText  (namespace) -> the text of `encore gen client --services=<service>`; called only
 *                for a service whose namespace names a layout namespace
 *   baseOwner    the service whose namespace takes the layout types the shared part of the client
 *                names (`auth?: services.AuthParams`: the auth handler's own service)
 * Returns the text with every layout namespace gone and each service's wire types, those its
 * namespace reaches, inside it; plus `services` and `folded` (namespace -> declarations added).
 */
export function foldLayoutNamespaces(
  full,
  serviceText,
  { layout = LAYOUT_NAMESPACES, baseOwner = "identity" } = {},
) {
  const { header, units } = clientUnits(full);
  const client = units.find((u) => u.kind === "client");
  if (!client) fail("no default Client");
  const services = [
    ...client.lines.join("\n").matchAll(/^ {4}public readonly (\w+): \1\.ServiceClient$/gm),
  ].map((m) => m[1]);
  const isLayout = (u) => u.kind === "namespace" && layout.includes(u.name);
  const qualified = new RegExp(`(?<![\\w$.])(?:${layout.join("|")})\\.([A-Za-z_$][\\w$]*)`, "g");

  // the layout types the shared part of the client names
  const baseRefs = new Set();
  for (const u of units)
    if (u.kind !== "namespace")
      for (const l of u.lines)
        if (!COMMENT_LINE.test(l)) for (const m of l.matchAll(qualified)) baseRefs.add(m[1]);
  if (baseRefs.size && !services.includes(baseOwner))
    fail(
      `the shared client names layout types (${[...baseRefs].join(", ")}) and ${baseOwner} is not a service`,
    );

  const folded = {};
  const replaced = new Map();
  const conflicts = [];
  for (const unit of units) {
    if (unit.kind !== "namespace" || !services.includes(unit.name)) continue;
    const wanted = layoutRefs(unit.lines, layout).size > 0;
    const owns = baseRefs.size > 0 && unit.name === baseOwner;
    if (!wanted && !owns) continue;
    const run = clientUnits(serviceText(unit.name)).units;
    const root = run.find((u) => u.kind === "namespace" && u.name === unit.name);
    if (!root) fail(`the run for ${unit.name} has no namespace ${unit.name}`);

    // what the service's own folders declare, unqualified; each name once per folder
    const parts = run.filter(isLayout).map((u) => ({
      name: u.name,
      decls: declarationsOf(unqualify(bodyOf(u), layout)),
    }));
    const text = unqualify(unit.lines, layout);

    // only what the namespace reaches: its own code, then what the reached declarations name
    const reached = new Set();
    const queue = [...wordsOf(text), ...(owns ? baseRefs : [])];
    const inRoot = new Set(declarationsOf(bodyOf(root)).map((d) => d.name));
    while (queue.length) {
      const w = queue.pop();
      if (reached.has(w)) continue;
      reached.add(w);
      for (const part of parts)
        for (const d of part.decls) if (d.name === w) queue.push(...wordsOf(d.lines));
    }
    const added = [];
    const byName = new Map();
    for (const part of parts)
      for (const d of part.decls) {
        if (!reached.has(d.name) || inRoot.has(d.name)) continue;
        const key = d.lines.join("\n");
        const was = byName.get(d.name);
        if (was && was.part !== part.name) {
          if (was.key !== key) conflicts.push(`${unit.name}.${d.name}`);
          continue;
        }
        byName.set(d.name, { part: part.name, key });
        added.push(d);
      }
    folded[unit.name] = added.map((d) => d.name);

    let last = text.length - 1;
    while (last >= 0 && !text[last].trim()) last--;
    replaced.set(unit, [
      ...text.slice(0, last),
      ...added.flatMap((d) => ["", ...d.lines]),
      text[last],
      ...text.slice(last + 1),
    ]);
  }
  if (conflicts.length)
    fail(
      `${conflicts.length} type name(s) are declared with different shapes by two folders of one service: ${[...new Set(conflicts)].join(", ")}`,
    );

  const requalify = (lines) =>
    lines.map((l) =>
      COMMENT_LINE.test(l) ? l : l.replace(qualified, (_m, name) => `${baseOwner}.${name}`),
    );
  const lines = [...header];
  for (const unit of units) {
    if (isLayout(unit)) continue;
    lines.push(
      ...(replaced.get(unit) ?? (unit.kind === "namespace" ? unit.lines : requalify(unit.lines))),
    );
  }
  const out = lines.join("\n");

  // nothing may still name a layout namespace, and no unknown package namespace may be left
  const left = layoutRefs(out.split("\n"), layout);
  if (left.size) fail(`a namespace still names ${[...left].join(", ")}`);
  const unknown = units
    .filter((u) => u.kind === "namespace" && !isLayout(u) && !services.includes(u.name))
    .map((u) => u.name)
    .filter((n) => !SHARED_NAMESPACES.includes(n));
  if (unknown.length)
    fail(
      `namespace(s) ${unknown.join(", ")} are neither a service, a layout folder nor a shared package`,
    );
  return { text: out, services, folded };
}
