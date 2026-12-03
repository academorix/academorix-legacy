// Academorix file contract:
// Purpose: the stale-path and shim rules of the strict layout check: no tracked file refers to a path that a move has taken away, and no temporary shim is left at an old path.
// Boundary: pure functions over repository paths and a text reader; reads and writes nothing itself. The moved paths come from the move plans the structure commands keep (window path map, tools plan, services plan), the owner moves of config/structure/layout-rules.config.mjs and the product placements of .generated/product-map.json; a path that still exists is never stale.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/repo-layout.md (section 9), ACA-2841 (Window B: stale-path and shim rules)
import {
  FROZEN_TEXTS,
  LAYERS,
  OWNER_MOVES,
  RULED_RENAMES,
  SHARED_PACKAGE_SCOPES,
  TOP_LEVEL_UNITS,
} from "../../../config/structure/layout-rules.config.mjs";
import { shimPaths } from "../../../config/tools-map.config.mjs";

const CLI = "packages/academorix/cli";
/** The registries of moved paths: they name the old paths on purpose, so no scan reads them. */
export const PATH_REGISTRIES = [
  `${CLI}/src/config/structure/codemods/move-plans/window-b-pathmap.json`,
  `${CLI}/src/config/structure/layout-rules.config.mjs`,
  `${CLI}/src/config/tools-map.config.mjs`,
  `${CLI}/src/config/tools-fixups.config.mjs`,
  `${CLI}/src/config/legacy-scripts.config.mjs`,
  `${CLI}/src/core/structure/functions/tools-plan.function.mjs`,
  `${CLI}/src/core/structure/functions/tools-apply.function.mjs`,
  `${CLI}/src/core/commands/structure/tools.command.mjs`,
  ".generated/structure/tools.json",
  ".generated/structure/services.json",
  ".generated/structure/services-products.json",
  ".generated/structure/services-resources.before.json",
  ".generated/structure/services-resources.after.json",
  ".generated/structure/docs.json",
  ".generated/structure/apps.json",
  ".generated/structure/packages.json",
  ".generated/structure/packages-products.json",
];
/** The apps products pass: where each app or worker folder was placed (`apps/console` to `apps/academorix/console`). */
const APPS_PRODUCTS = `${CLI}/src/config/structure/apps-products.json`;
/** A commit-pinned citation (`cbc6fc6270:docs/x.md`): a path the docs pass deleted is cited at the commit it was removed after. */
const PINNED = /^[0-9a-f]{7,40}:/;
/**
 * Folders whose text is not read for references: the structure toolbox names old paths on purpose (move engines, their plans, fixtures
 * and tests), the product map's record of old folders, the conversion patches, the installed agent skills are third-party text the skills CLI manages (never edited in place), and retired specs are history.
 */
const NOT_READ = [
  ".agents/skills/",
  ".agents/specs/.retired/",
  `${CLI}/src/config/structure/`,
  `${CLI}/src/core/structure/`,
  `${CLI}/src/core/scripts/structure/`,
  `${CLI}/src/core/commands/structure/`,
  // the command registry repeats each command summary, and the structure commands name the old paths on purpose
  `${CLI}/src/core/commands/index.mjs`,
  `${CLI}/__tests__/structure/`,
  `${CLI}/__tests__/core/structure/`,
  ".generated/structure/",
  // the product map records the folders before and after the products pass (`folders`), on purpose
  ".generated/product-map.json",
  // the conversion patches replay what the services looked like before the layout: history
  `${CLI}/src/config/codemod/`,
  // synthetic service trees whose folders carry the names the services had (a fixture, never a reference)
  `${CLI}/__tests__/ci/encore-affected.test.mjs`,
  // synthetic units whose folders are apps/<key> (unit() makes them from the key), as on development (ACA-2841 C2 fix round 1)
  `${CLI}/__tests__/ci/deploy-plan.test.mjs`,
  // the Encore client is made by `encore gen client` from the services: its text follows them at the next regeneration, never by hand
  "packages/academorix/api/src/core/generated/",
  // fixtures that name the old layout on purpose: synthetic repositories in the old package paths, and the tests of the docs move,
  // which read the docs plan by its old paths and check that the old root docs/ folder is gone
  `${CLI}/__tests__/gen/check-backend-closure.test.mjs`,
  "apps/academorix/docs/__tests__/public-pages.test.mjs",
  "apps/academorix/docs/__tests__/internal-collection.test.mjs",
  // the company-name rule names its history scope by the folder paths of the CTO ruling (28 Nov, FIG-88), and its test feeds it those paths
  "apps/academorix/landing/scripts/company-name-rule.mjs",
  "apps/academorix/landing/scripts/__tests__/company-name.test.mjs",
  // its allowlist reasons are the text the m1 transplant record writes, which says where each test lived before the restructure
  `${CLI}/__tests__/ci/no-chatwoot-in-code.test.mjs`,
  // the cast baseline's re-key test feeds the tool the paths of the layout before the move, on purpose
  `${CLI}/__tests__/check/cast-baseline.test.mjs`,
  // fixtures and readers of development's layout on purpose (ACA-2958): the Encore selection parity reads development's tree, the migration
  // folder key reads either layout, the API compatibility gate reads a production commit from before Window B, the catalogue gate measures
  // development's catalogue folders, and the assistant's corpus, safety-line and SSO fixtures name the sources by development's service folders
  `${CLI}/__tests__/ci/encore-affected-parity.test.mjs`,
  `${CLI}/__tests__/ci/migration-service-keys.test.mjs`,
  `${CLI}/src/core/scripts/check/migration-order-lib.mjs`,
  `${CLI}/src/core/scripts/check/api-compat-gate.mjs`,
  `${CLI}/__tests__/ci/api-compat-gate.test.mjs`,
  `${CLI}/src/core/scripts/ci/catalogue-gate.script.mjs`,
  "services/academorix/assistant/src/__tests__/security/safety-lines.test.ts",
  "services/academorix/assistant/src/modules/ai_consent/functions/security/red-team-corpus.ts",
  "services/platform/service-kit/__tests__/oversight-sso-tripwire.test.ts",
  // the legal generator writes the v1.0 header production served with the frozen v1.0 text, old paths and all (36066facf5)
  `${CLI}/src/core/scripts/gen/legal-v1.script.mjs`,
];
/**
 * Old paths a file names on purpose (ACA-3053, CTO ruling 2 Dec): only that moved path is exempt in that file, so any other stale
 * reference in it is still reported and still repaired. A gate file (.github, .gitleaks*) carries no inline marker: it is listed here.
 */
export const HISTORY_MENTIONS = [
  {
    file: ".github/workflows/release.yml",
    from: "tests/e2e",
    why: "served pre-WB commit fallback: the API compatibility gate reads a pre-Window-B production inventory at its old path",
  },
  {
    file: ".gitleaks.toml",
    from: "ci/scripts",
    why: "pre-WB history allowance: every commit before Window B holds the allowlist test at ci/scripts/",
  },
  {
    file: `${CLI}/__tests__/ci/gitleaks-allowlist.test.mjs`,
    from: "ci/scripts",
    why: "pre-WB history allowance: the test pins the .gitleaks.toml path line that names ci/scripts/",
  },
  {
    file: "apps/academorix/docs/src/internal/oversight/final-pass-list.md",
    from: "tsconfig.base.json",
    why: "history: the record says the build failed on the dangling old preset and where it moved",
  },
  {
    file: `${CLI}/__tests__/ci/frozen-records.test.mjs`,
    from: "services/platform/identity/migrations",
    why: "fixture: plants development's pre-Window-B migrations folder to prove pins follow the service key, not the path",
  },
  {
    file: `${CLI}/src/core/check/functions/contribution-boundaries.function.mjs`,
    from: "services/insights/assistant",
    why: "history: names the folder ADR 0084 uses, next to where the unit sits after Window B",
  },
  {
    file: `${CLI}/src/core/scripts/check/check-frozen-records.script.mjs`,
    from: "docs/legal",
    why: "history fallback: LEGAL_ROOTS also reads the legal records in development's pre-Window-B layout",
  },
];

/** Whether a file names this path (or a path below it) on purpose (HISTORY_MENTIONS). */
export const isHistoryMention = (file, path, mentions = HISTORY_MENTIONS) =>
  mentions.some((m) => m.file === file && (path === m.from || path.startsWith(`${m.from}/`)));

/** Files whose text is never read for references. */
const BINARY =
  /\.(?:png|jpe?g|gif|webp|avif|ico|icns|svgz|pdf|woff2?|ttf|otf|eot|mp[34]|mov|webm|wav|ogg|zip|gz|tgz|glb|gltf|bin|wasm|lockb|keystore|jks|p12|der)$/i;
/** A text bigger than this is not a place for references (generated data, recordings). */
const MAX_BYTES = 4_000_000;
/** A reference pinned to a commit (`cbc6fc6270:docs/x.md`) cites the past on purpose. */
const PIN = /[0-9a-f]{7,40}:$/;
const TOKEN = /[A-Za-z0-9_.@+\-/~]+/g;

/** Whether a file is a frozen text (an ADR, a policy, a migration: FROZEN_TEXTS); the stale-path rule and its repair never read one. */
export const isFrozenText = (path) => FROZEN_TEXTS.some((f) => f.re.test(path));

/** Every tracked path and every folder above one. */
export function pathIndex(files) {
  const have = new Set();
  for (const f of files) {
    have.add(f);
    for (let cut = f.lastIndexOf("/"); cut > 0; cut = f.lastIndexOf("/", cut - 1))
      have.add(f.slice(0, cut));
  }
  return have;
}

const json = (read, path) => {
  try {
    const text = read(path);
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
};

/**
 * Every moved path as `Map(old -> { to, source })`: the window path map (units and files), the tools plan, the services plan, the
 * docs plan (a deleted document is cited at the commit it was removed after), the apps plan (layout and refine moves inside each
 * app) and its product placements, the packages and packages-products plans, the owner moves, the ruled renames (RULED_RENAMES),
 * and the product placements of the product map (a unit not yet at `<layer>/<product>/<unit>`). A single-word old path
 * of a derived map is skipped (`tests` is a word, not a path); the owner moves are explicit and trusted.
 */
export function movedPaths({ read, productOf = new Map() }) {
  const moves = new Map();
  const put = (from, to, source, trusted = false) => {
    if (!from || !to || from === to) return;
    if (!trusted && !from.includes("/") && !from.includes(".")) return;
    if (!moves.has(from)) moves.set(from, { to, source });
  };
  const map = json(read, `${CLI}/src/config/structure/codemods/move-plans/window-b-pathmap.json`);
  for (const u of map?.units ?? []) put(u.from, u.to, "window path map");
  for (const [from, to] of Object.entries(map?.files ?? {})) put(from, to, "window path map");
  const tools = json(read, ".generated/structure/tools.json");
  for (const [from, to] of Object.entries(tools?.files ?? {}))
    put(from, typeof to === "string" ? to : to?.to, "tools plan");
  const services = json(read, ".generated/structure/services.json");
  for (const s of services?.services ?? [])
    for (const pair of s.moves ?? [])
      if (Array.isArray(pair))
        put(
          `services/${s.service}/${pair[0]}`,
          `services/${s.service}/${pair[1]}`,
          "services plan",
        );
  const products = json(read, ".generated/structure/services-products.json");
  for (const u of products?.units ?? []) put(u.from, u.to, "services products plan", true);
  for (const f of products?.files ?? []) put(f.from, f.to, "services products plan", true);
  for (const r of products?.renames ?? [])
    for (const pair of r.moves ?? [])
      if (Array.isArray(pair))
        put(`${r.unit}/${pair[0]}`, `${r.unit}/${pair[1]}`, "services products plan");
  const docs = json(read, ".generated/structure/docs.json");
  for (const r of docs?.rescues ?? []) put(r.from, r.to, "docs plan");
  // a collection is a folder: kept ones moved to their home, deleted ones are cited at the commit they were removed after
  for (const [name, c] of Object.entries(docs?.collections ?? {})) {
    if (c?.home) put(`docs/${name}`, c.home, "docs plan (collection)");
    else if (c?.kind === "deleted" && docs.removedAt)
      put(`docs/${name}`, `${docs.removedAt}:docs/${name}`, "docs plan (deleted collection)");
  }
  for (const [from, v] of Object.entries(docs?.files ?? {})) {
    if (v?.to) put(from, v.to, "docs plan");
    else if (v?.mergeInto) put(from, v.mergeInto, "docs plan (merged)");
    else if (v?.delete && docs.removedAt)
      put(from, `${docs.removedAt}:${from}`, "docs plan (deleted)");
  }
  const apps = json(read, ".generated/structure/apps.json");
  for (const [name, app] of Object.entries(apps?.apps ?? {}))
    for (const m of [...(app?.moves ?? []), ...(app?.refine ?? [])])
      put(`apps/${name}/${m.from}`, `apps/${name}/${m.to}`, "apps plan");
  for (const m of json(read, APPS_PRODUCTS)?.placements ?? [])
    put(m.from, m.to, "apps products plan");
  for (const plan of [
    ".generated/structure/packages.json",
    ".generated/structure/packages-products.json",
  ])
    for (const pkg of Object.values(json(read, plan)?.packages ?? {}))
      for (const m of pkg?.moves ?? []) put(m.from, m.to, "packages plan");
  // folders are judged from the plans that move the files of whole units (never the window path map or the docs plan: they move records)
  const unitPlans = new Set([
    "apps plan",
    "packages plan",
    "services plan",
    "services products plan",
    "tools plan",
  ]);
  const plans = [...moves.keys()].filter((k) => unitPlans.has(moves.get(k).source));
  for (const m of OWNER_MOVES) put(m.from, m.to, `owner move (${m.note})`, true);
  for (const m of RULED_RENAMES) put(m.from, m.to, `CTO ruling, 30 Nov (${m.note})`, true);
  // the docs plan lists every file the root docs/ held: below `docs`, only a path it knew (or a folder above one) is a moved path,
  // so the docs/ folder of an app (`content/docs/land/x.ts`) or a made-up path in a test is not read as the old root folder
  if (docs?.files && moves.has("docs")) {
    const known = new Set();
    for (const old of [...Object.keys(docs.files), ...(docs.rescues ?? []).map((r) => r.from)])
      for (let p = old; p.includes("/"); p = p.slice(0, p.lastIndexOf("/"))) known.add(p);
    moves.get("docs").known = known;
  }
  // a folder whose files a plan moved, all into one folder, moved with them (`apps/mobile/app` to `apps/mobile/src/app`)
  const folders = new Map();
  for (const from of plans) {
    const to = moves.get(from).to;
    if (PINNED.test(to) || !from.includes("/") || !to.includes("/")) continue;
    const a = from.slice(0, from.lastIndexOf("/"));
    const b = to.slice(0, to.lastIndexOf("/"));
    if (a === b) continue;
    folders.set(a, folders.has(a) && folders.get(a) !== b ? null : b);
  }
  for (const [from, to] of folders) if (to && from.includes("/")) put(from, to, "folder of a plan");
  const shared = new Set(SHARED_PACKAGE_SCOPES);
  for (const [id, product] of productOf) {
    const parts = id.split("/");
    const layer = parts[0];
    if (TOP_LEVEL_UNITS.has(id) || !LAYERS.includes(layer)) continue;
    if (layer === "packages" && shared.has(parts[1])) continue;
    const depth = layer === "apps" || layer === "workers" ? 2 : 3;
    if (parts.length !== depth) continue;
    put(id, `${layer}/${product}/${parts.at(-1)}`, "product map");
  }
  return moves;
}

/** The moved paths whose old path is gone: `Map(old -> { to, source })`. */
export function staleTable({ files, read, productOf = new Map() }) {
  const have = pathIndex(files);
  const stale = new Map();
  for (const [from, v] of movedPaths({ read, productOf })) if (!have.has(from)) stale.set(from, v);
  return stale;
}

/** The tokens of a text that can name a repo-relative path, with the offset of each and what the stale test strips from it. */
function* pathTokens(text) {
  for (const m of text.matchAll(TOKEN)) {
    let token = m[0];
    if (!token.includes("/") && !token.includes(".")) continue;
    // an absolute path or a fragment after a placeholder (`<member>/tests/e2e`, a JS template `${dir}/docs/x`) is not repo-relative;
    // a GitHub expression `${{ github.workspace }}/apps/x` is
    if (token.startsWith("/") && text.slice(Math.max(0, m.index - 2), m.index) !== "}}") continue;
    // a fragment of a brace pattern (`content/{local.ts,docs/*}`) is not a path of its own
    if (text[m.index - 1] === "{" || text[m.index - 1] === ",") continue;
    const lead = /^(?:\.\/|\/)+/.exec(token)?.[0] ?? "";
    token = token.slice(lead.length);
    const tail = /[./]+$/.exec(token)?.[0] ?? "";
    token = token.slice(0, token.length - tail.length);
    if (!token) continue;
    if (PIN.test(text.slice(Math.max(0, m.index - 41), m.index))) continue;
    const glob = text[m.index + m[0].length] === "*";
    yield { token, lead, tail, glob, at: m.index, length: m[0].length };
  }
}

/**
 * The longest stale prefix of a token (the whole path, or the nearest folder above it that moved), or null: a file a plan moved on
 * its own wins over the folder it sat in. A moved path that is one plain word (the owner move of `docs`) is a path only with a path
 * below it (`docs/x`) or as a glob (`docs/**`): the word, or the old folder named on its own ("the docs.", "no root docs/ folder"), is prose.
 */
function staleOf(token, stale, tail = "", glob = false) {
  let prefix = "";
  let found = null;
  for (const seg of token.split("/")) {
    prefix = prefix ? `${prefix}/${seg}` : seg;
    if (stale.has(prefix)) found = prefix;
  }
  if (found === token && !/[./]/.test(found) && !(tail.startsWith("/") && glob)) return null;
  const known = found === null ? undefined : stale.get(found).known;
  if (known && found !== token) {
    let p = token;
    while (p.length > found.length && !known.has(p)) p = p.slice(0, p.lastIndexOf("/"));
    if (p.length === found.length) return null;
  }
  return found;
}

/** Whether a token is read from the repository root: a `./` path is relative to its file's folder, so only a root file's `./x` is. */
const fromRoot = (file, lead) => !lead.startsWith(".") || !file.includes("/");

/**
 * The placements that moved a folder into a folder of its own (`apps/oversight` to `apps/oversight/oversight`): the old folder still
 * exists, so a path below it that is gone is followed into the new one.
 */
export function nestedPlacements(read) {
  return (json(read, APPS_PRODUCTS)?.placements ?? []).filter((p) => p.to.startsWith(`${p.from}/`));
}

/** Where a stale token's path is now, following every move it took (at most eight), or the token when none applies. */
function follow(token, stale, tail, glob, nested = [], have = new Set()) {
  let path = token;
  for (let hops = 0; hops < 8; hops++) {
    const prefix = staleOf(path, stale, tail, glob);
    if (prefix !== null) {
      path = stale.get(prefix).to + path.slice(prefix.length);
      continue;
    }
    const n = have.has(path)
      ? undefined
      : nested.find((p) => path.startsWith(`${p.from}/`) && !path.startsWith(`${p.to}/`));
    if (!n) break;
    path = n.to + path.slice(n.from.length);
  }
  return path;
}

/** Whether a rewritten path names something real: a tracked file or folder (globs judged by the folder before them), or a pinned citation. */
function landed(path, have) {
  if (PINNED.test(path)) return true;
  const plain = path.split("/");
  const cut = plain.findIndex((s) => /[*?[\]{}]/.test(s));
  const head = (cut < 0 ? plain : plain.slice(0, cut)).join("/");
  return head === "" || have.has(head);
}

/**
 * stale-path: a tracked text file that names a path a move has taken away. The path must no longer exist (a tracked file or a folder
 * holding one); a reference pinned to a commit (`<sha>:<path>`) is a citation, not a reference, and an old path a file names on
 * purpose (HISTORY_MENTIONS) is not reported. One finding per file and moved path,
 * with the line of its first mention. `skip` are files that are never read (the registries); a frozen text (isFrozenText) is never read either.
 */
export function stalePathFindings({ files, read, productOf = new Map(), skip = PATH_REGISTRIES }) {
  if (!read) return [];
  const stale = staleTable({ files, read, productOf });
  if (stale.size === 0) return [];
  const skipSet = new Set(skip);
  const have = pathIndex(files);
  const nested = nestedPlacements(read);
  const out = [];
  for (const f of files) {
    if (skipSet.has(f) || BINARY.test(f) || NOT_READ.some((d) => f.startsWith(d))) continue;
    if (isFrozenText(f)) continue;
    const text = read(f);
    if (typeof text !== "string" || text.length > MAX_BYTES || text.includes("\0")) continue;
    const hits = new Map(); // old path -> { line, count }
    let line = 1;
    let last = 0;
    for (const { token, lead, tail, glob, at } of pathTokens(text)) {
      if (!fromRoot(f, lead)) continue;
      let prefix = staleOf(token, stale, tail, glob);
      if (prefix === null && !have.has(token)) {
        const n = nested.find(
          (p) => token.startsWith(`${p.from}/`) && !token.startsWith(`${p.to}/`),
        );
        if (n && have.has(n.to + token.slice(n.from.length))) prefix = n.from;
      }
      if (prefix === null || isHistoryMention(f, prefix)) continue;
      const hit = hits.get(prefix);
      if (hit) hit.count += 1;
      else {
        for (; last < at; last++) if (text.charCodeAt(last) === 10) line += 1;
        hits.set(prefix, { line, count: 1 });
      }
    }
    const moved = (from) =>
      stale.get(from) ?? {
        to: nested.find((p) => p.from === from)?.to,
        source: "apps products plan (into a folder of its own)",
      };
    for (const [from, { line: at, count }] of hits)
      out.push({
        rule: "stale-path",
        path: f,
        message: `line ${at}${count > 1 ? ` (${count} mentions)` : ""}: \`${from}\` moved to \`${moved(from).to}\` (${moved(from).source})`,
      });
  }
  return out;
}

/**
 * The texts of the tracked files under `under` with every stale reference rewritten to where the path is now (a path that moved twice follows
 * every move; the longest moved prefix wins). A reference is rewritten only when its new path is in the tree (or is a pinned citation);
 * any other is left as written for a person. Pure: returns `[{ path, text }]` for the files that change; the caller writes them. Files the stale-path rule does not read
 * (the registries, the toolbox, installed skills, the frozen texts) are never touched.
 */
export function repairStaleReferences({
  files,
  read,
  productOf = new Map(),
  under = [""],
  skip = PATH_REGISTRIES,
}) {
  const stale = staleTable({ files, read, productOf });
  if (stale.size === 0) return [];
  const have = pathIndex(files);
  const nested = nestedPlacements(read);
  const skipSet = new Set(skip);
  const out = [];
  for (const f of files) {
    if (!under.some((d) => f.startsWith(d))) continue;
    if (skipSet.has(f) || BINARY.test(f) || NOT_READ.some((d) => f.startsWith(d))) continue;
    if (isFrozenText(f)) continue;
    const text = read(f);
    if (typeof text !== "string" || text.length > MAX_BYTES || text.includes("\0")) continue;
    let next = "";
    let cursor = 0;
    for (const { token, lead, tail, glob, at, length } of pathTokens(text)) {
      if (!fromRoot(f, lead) || isHistoryMention(f, token)) continue;
      const path = follow(token, stale, tail, glob, nested, have);
      // a path whose new home is not in the tree is left as written: a person decides (a dead reference, not a move to follow)
      if (path === token || !landed(path, have)) continue;
      next += text.slice(cursor, at) + lead + path + tail;
      cursor = at + length;
    }
    if (cursor === 0) continue;
    next += text.slice(cursor);
    out.push({ path: f, text: next });
  }
  return out;
}

/**
 * shim: a temporary shim left at an old path (the callers outside the repo are moved, the shim goes). A tracked file at one of `shimPaths`,
 * or a code or script file whose header comment starts with `Temporary shim`.
 */
export function shimFindings({ files, read = null, paths = shimPaths }) {
  const out = [];
  const listed = new Set(paths);
  for (const f of files) {
    if (listed.has(f)) {
      out.push({
        rule: "shim",
        path: f,
        message: "temporary shim at an old path; callers use the new path, delete the shim",
      });
      continue;
    }
    if (!read || !/\.(?:[cm]?[jt]s|sh|bash)$/.test(f) || PATH_REGISTRIES.includes(f)) continue;
    const text = read(f);
    if (
      typeof text === "string" &&
      /^(?:\/\/|#)\s*temporary shim\b/im.test(text.split("\n", 8).join("\n"))
    )
      out.push({
        rule: "shim",
        path: f,
        message: "marked a temporary shim in its header; delete it",
      });
  }
  return out;
}
