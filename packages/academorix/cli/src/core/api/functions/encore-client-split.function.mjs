// The generated Encore client, split per service (cbc6fc6270:docs/plans/console-client-split-2026-11-12.md).
//
// `encore gen client` writes ONE module: every service's types and `ServiceClient` class in an
// `export namespace <service> { … }` block, `BaseClient` with the stream and error helpers, and a
// default `Client` whose constructor builds every service client. A bundle that makes one call
// therefore carries all of them (about 41 KiB gzip of the console's first load). `splitClient`
// cuts that text into
//
//   encore/base.ts      BaseClient, the streams, APIError, ErrCode, ClientOptions … (all exported)
//   encore/<ns>.ts      one file per namespace, verbatim, importing what it names from base.ts and
//                       (`import type`) from the other namespaces
//   encore/client.ts    the default `Client`, which builds every service client (eager)
//   encore/index.ts     SERVICE_CLIENTS: each service's `ServiceClient` class behind `import()`,
//                       except the eager services, which are bundled with it
//   encore-client.ts    the barrel: exactly the original module's exports, re-exported
//
// so an app loads a service's code on its first call (packages/academorix/api/src/core/http/
// service-client.ts) while every type import of `encore-client` keeps compiling (types are erased).
//
// A line scanner, no TypeScript parser: the generated layout is regular. A top-level declaration
// starts at column 0 with a keyword (`export namespace`, `function`, `class`, …), with its comment
// lines just above it; inside a namespace, column 0 holds only the `}` lines of inline object types.
// A new Encore CLI that changes the layout makes `splitClient` throw, and `gen:client:check` fails
// loudly: the intended failure.
//
// `readClientText` gives the text readers (gen-contract.mjs, hooks-generator.mjs) the namespaces back
// in their original order, followed by the shared base, as they read them before the split.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** The folder, next to the barrel, that holds the split files. */
export const SPLIT_DIR = "encore";
/** The barrel's file name (what every import of the generated client names). */
export const BARREL = "encore-client.ts";
/** File names a namespace may not take (they are the split's own). */
const RESERVED = new Set(["base", "client", "index"]);

/** A column-0 line that starts a top-level declaration. */
const STARTER =
  /^(export |function |class |const |let |var |type |interface |enum |abstract |declare |async )/;
/** A column-0 comment line (`//`, `/*`, `/**`, ` *`, ` *‍/`). */
const COMMENT = /^(\/\/|\/\*| \*)/;
/** A line that only holds a comment, at any depth: left out when looking for names. */
const COMMENT_LINE = /^\s*(\/\/|\/\*|\*)/;
/** The name a top-level declaration declares. */
const DECLARED =
  /^(?:export )?(?:default )?(?:declare )?(?:abstract )?(?:async )?(?:namespace|function|class|const|let|var|type|interface|enum) (\w+)/;
/** A declaration directly inside a namespace (4 spaces in). */
const LOCAL =
  /^ {4}(?:export )?(?:declare )?(?:abstract )?(?:namespace|function|class|const|let|var|type|interface|enum) (\w+)/gm;

const fail = (message) => {
  throw new Error(`encore-client-split: ${message}`);
};

/** The leading comment block of the generated file (the generator line and the lint switches). */
function headerOf(lines) {
  let end = 0;
  while (end < lines.length && (lines[end] === "" || COMMENT.test(lines[end]))) end++;
  // Comment lines right above the first declaration belong to it, not to the header.
  while (end > 0 && COMMENT.test(lines[end - 1])) end--;
  return end;
}

/**
 * The top-level units after the header: each starts at a declaration's first comment line (or the
 * declaration) and runs to the next unit. Blank lines stay with the unit above them.
 */
function unitsOf(lines, from) {
  const starts = [];
  for (let i = from; i < lines.length; i++) {
    if (!STARTER.test(lines[i])) continue;
    let s = i;
    while (s > from && COMMENT.test(lines[s - 1])) s--;
    starts.push({ start: s, decl: i });
  }
  if (!starts.length) fail("no top-level declaration found");
  if (starts[0].start !== from) {
    const stray = lines.slice(from, starts[0].start).filter((l) => l.trim());
    if (stray.length) fail(`text before the first declaration: ${JSON.stringify(stray[0])}`);
  }
  return starts.map((u, k) => {
    const end = k + 1 < starts.length ? starts[k + 1].start : lines.length;
    const text = lines.slice(u.start, end);
    const head = lines[u.decl];
    const ns = /^export namespace (\w+) \{$/.exec(head)?.[1];
    const kind = ns
      ? "namespace"
      : /^export default class Client \{$/.test(head)
        ? "client"
        : "base";
    if (kind !== "base") {
      let last = text.length - 1;
      while (last >= 0 && !text[last].trim()) last--;
      if (text[last] !== "}") fail(`${ns ?? "Client"} does not end with a column-0 "}"`);
    }
    return { kind, name: ns ?? DECLARED.exec(head)?.[1] ?? null, head, lines: text };
  });
}

/**
 * The identifiers a unit's code names: `all` (as a name, not as a property: `x.name` is not one) and
 * `qualified` (followed by `.`, as a namespace is used). Whole comment lines are left out: a name in
 * a comment is not a reference. A name inside a string counts, which at worst adds an unused import.
 */
function namesIn(lines) {
  const code = lines.filter((l) => !COMMENT_LINE.test(l)).join("\n");
  const all = new Set();
  const qualified = new Set();
  for (const m of code.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)(\.)?/g)) {
    all.add(m[1]);
    if (m[2]) qualified.add(m[1]);
  }
  const local = new Set([...code.matchAll(LOCAL)].map((m) => m[1]));
  return { all, qualified, local };
}

/** `import { … } from "./<file>"`: values first, then types; null when nothing is named. */
function importLine(values, types, from) {
  const parts = [...values, ...types.map((t) => `type ${t}`)];
  return parts.length ? `import { ${parts.join(", ")} } from "./${from}";` : null;
}

/**
 * The generated client's text as its header lines and top-level units (`kind`: namespace, client or
 * base; `name`, `head`, `lines`), for a reader that rebuilds the text (encore-client-fold).
 */
export function clientUnits(text) {
  const lines = text.split("\n");
  const headerEnd = headerOf(lines);
  const header = lines.slice(0, headerEnd);
  if (!/^\/\/ Code generated by the Encore .* DO NOT EDIT\.$/.test(header[0] ?? ""))
    fail("the first line is not Encore's generator line");
  return { header, units: unitsOf(lines, headerEnd) };
}

/**
 * Split the generated client's text. Returns `{ files, services, namespaces }`: `files` maps a path
 * relative to the generated folder (`encore-client.ts`, `encore/<name>.ts`) to its text, in a stable
 * order; `services` are the Encore services (the default Client's properties), `namespaces` every
 * namespace in file order.
 */
export function splitClient(text, { eager = [] } = {}) {
  const lines = text.split("\n");
  const headerEnd = headerOf(lines);
  const header = lines.slice(0, headerEnd);
  if (!/^\/\/ Code generated by the Encore .* DO NOT EDIT\.$/.test(header[0] ?? ""))
    fail("the first line is not Encore's generator line");
  const units = unitsOf(lines, headerEnd);

  const nsUnits = units.filter((u) => u.kind === "namespace");
  const clients = units.filter((u) => u.kind === "client");
  const base = units.filter((u) => u.kind === "base");
  if (clients.length !== 1) fail(`expected one default Client, found ${clients.length}`);
  const client = clients[0];
  const nsNames = nsUnits.map((u) => u.name);
  for (const n of nsNames)
    if (RESERVED.has(n)) fail(`a namespace is named "${n}", a file the split needs`);
  if (new Set(nsNames).size !== nsNames.length) fail("a namespace is declared twice");

  // The services: the default Client's `public readonly <s>: <s>.ServiceClient` properties.
  const services = [
    ...client.lines.join("\n").matchAll(/^ {4}public readonly (\w+): \1\.ServiceClient$/gm),
  ].map((m) => m[1]);
  if (!services.length) fail("the default Client names no service");
  for (const s of services) if (!nsNames.includes(s)) fail(`service ${s} has no namespace`);
  for (const e of eager) if (!services.includes(e)) fail(`eager service ${e} is not a service`);

  // What base.ts declares, and which of it is a type (imported with `type`).
  const baseDecl = base
    .map((u) => ({ name: u.name, type: /^(?:export )?(?:type|interface) /.test(u.head) }))
    .filter((d) => d.name);
  // The original module's own exports (the barrel re-exports exactly these from base.ts).
  const baseExports = base
    .filter((u) => u.head.startsWith("export ") && u.name)
    .map((u) => ({ name: u.name, type: /^export (?:type|interface) /.test(u.head) }));

  /** What a unit uses: the base declarations it names, and the other namespaces it qualifies (`ns.`). */
  const usesOf = (unitLines, self) => {
    const { all, qualified, local } = namesIn(unitLines);
    const fromBase = baseDecl.filter(
      (d) => d.name !== self && !local.has(d.name) && all.has(d.name),
    );
    const spaces = nsNames.filter((n) => n !== self && !local.has(n) && qualified.has(n));
    return { fromBase, spaces };
  };
  const baseImport = (fromBase) =>
    importLine(
      fromBase.filter((d) => !d.type).map((d) => d.name),
      fromBase.filter((d) => d.type).map((d) => d.name),
      "base",
    );
  /** A namespace file's imports: base names as they are, other namespaces as types only. */
  const typeImports = ({ fromBase, spaces }) =>
    [baseImport(fromBase), ...spaces.map((n) => `import type { ${n} } from "./${n}";`)].filter(
      Boolean,
    );

  const generatorLine = header[0];
  const headerWith = (role) => [generatorLine, `// ${role}`, ...header.slice(1)];
  const file = (role, imports, body) =>
    [...headerWith(role), ...(imports.length ? [...imports, ""] : []), ...body]
      .join("\n")
      .replace(/\n*$/, "\n");

  const files = new Map();

  // The barrel: the original module's exports, in its order.
  const valueExports = baseExports.filter((e) => !e.type).map((e) => e.name);
  const typeExports = baseExports.filter((e) => e.type).map((e) => e.name);
  files.set(
    BARREL,
    file(
      "The whole client, re-exported from ./encore/ (services/scripts/gen-client.mjs splits it per service). A type import from here costs nothing; at runtime an app loads a service's code through ./encore/index.ts.",
      [],
      [
        `export { default } from "./${SPLIT_DIR}/client";`,
        `export { ${valueExports.join(", ")} } from "./${SPLIT_DIR}/base";`,
        `export type { ${typeExports.join(", ")} } from "./${SPLIT_DIR}/base";`,
        ...nsNames.map((n) => `export * from "./${SPLIT_DIR}/${n}";`),
      ],
    ),
  );

  // base.ts: everything that is neither a namespace nor the default Client, every declaration exported.
  const baseLines = base.flatMap((u) =>
    u.lines.map((l) => (l === u.head && !l.startsWith("export ") ? `export ${l}` : l)),
  );
  files.set(
    `${SPLIT_DIR}/base.ts`,
    file(
      "The shared part of the split client: BaseClient, the streams, the errors and the options.",
      usesOf(baseLines, null).spaces.map((n) => `import type { ${n} } from "./${n}";`),
      baseLines,
    ),
  );

  // client.ts: the default Client, building every service (for code that wants them all at once).
  files.set(
    `${SPLIT_DIR}/client.ts`,
    file(
      "The default Client: every service client at once. Apps load services lazily through ./index.ts instead.",
      (({ fromBase, spaces }) =>
        [baseImport(fromBase), ...spaces.map((n) => `import { ${n} } from "./${n}";`)].filter(
          Boolean,
        ))(usesOf(client.lines, "Client")),
      client.lines,
    ),
  );

  for (const u of nsUnits)
    files.set(
      `${SPLIT_DIR}/${u.name}.ts`,
      file(
        services.includes(u.name)
          ? `The ${u.name} service: its wire types and ServiceClient.`
          : `The ${u.name} wire types (no endpoints of its own).`,
        typeImports(usesOf(u.lines, u.name)),
        u.lines,
      ),
    );

  // index.ts: each service's ServiceClient class, loaded on first use (eager ones bundled here).
  const eagerSorted = services.filter((s) => eager.includes(s));
  files.set(
    `${SPLIT_DIR}/index.ts`,
    file(
      `Each service's ServiceClient class, loaded on its first call (\`import()\`); ${
        eagerSorted.length ? eagerSorted.join(" and ") : "none"
      } bundled with this module, as an app reads ${eagerSorted.length === 1 ? "it" : "them"} before its first screen.`,
      eagerSorted.map((s) => `import { ${s} } from "./${s}";`),
      [
        "export const SERVICE_CLIENTS = {",
        ...services.map((s) =>
          eagerSorted.includes(s)
            ? `    ${s}: () => Promise.resolve(${s}.ServiceClient),`
            : `    ${s}: () => import("./${s}").then((m) => m.${s}.ServiceClient),`,
        ),
        "}",
        "",
        "export type ServiceName = keyof typeof SERVICE_CLIENTS",
      ],
    ),
  );

  return { files, services, namespaces: nsNames };
}

/**
 * The client's text as the readers knew it before the split: the barrel, then each namespace from
 * its `export namespace` line (in the barrel's order), then the shared base. A barrel that is not
 * split (no `export * from "./encore/…"`) is the whole client and comes back as it is.
 */
export function readClientText(barrelFile) {
  const barrel = readFileSync(barrelFile, "utf8");
  const parts = [...barrel.matchAll(/^export \* from "\.\/encore\/(\w+)";$/gm)].map((m) => m[1]);
  if (!parts.length) return barrel;
  const dir = join(dirname(barrelFile), SPLIT_DIR);
  const body = (name) => {
    const text = readFileSync(join(dir, `${name}.ts`), "utf8");
    const at = text.search(/^export namespace /m);
    return at < 0 ? "" : text.slice(at);
  };
  return [barrel, ...parts.map(body), readFileSync(join(dir, "base.ts"), "utf8")].join("\n");
}
