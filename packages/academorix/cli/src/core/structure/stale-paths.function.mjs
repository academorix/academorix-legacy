// Academorix file contract:
// Purpose: the stale-path and shim rules of the strict layout check: no tracked file refers to a path that a move has taken away, and no temporary shim is left at an old path.
// Boundary: pure functions over repository paths and a text reader; reads and writes nothing itself. The moved paths come from the move plans the structure commands keep (window path map, tools plan, services plan), the owner moves of config/structure/layout-rules.config.mjs and the product placements of .generated/product-map.json; a path that still exists is never stale.
// Runtime: node
// Governing contract: docs/standards/repo-layout.md (section 9), ACA-2841 (Window B: stale-path and shim rules)
import {
  LAYERS,
  OWNER_MOVES,
  SHARED_PACKAGE_SCOPES,
  TOP_LEVEL_UNITS,
} from "../../config/structure/layout-rules.config.mjs";
import { shimPaths } from "../../config/tools-map.config.mjs";

const CLI = "packages/academorix/cli";
/** The registries of moved paths: they name the old paths on purpose, so no scan reads them. */
export const PATH_REGISTRIES = [
  `${CLI}/src/config/structure/codemods/move-plans/window-b-pathmap.json`,
  `${CLI}/src/config/structure/layout-rules.config.mjs`,
  `${CLI}/src/config/tools-map.config.mjs`,
  `${CLI}/src/config/tools-fixups.config.mjs`,
  `${CLI}/src/config/legacy-scripts.config.mjs`,
  `${CLI}/src/core/structure/tools-plan.function.mjs`,
  `${CLI}/src/core/structure/tools-apply.function.mjs`,
  `${CLI}/src/commands/structure/tools.command.mjs`,
  ".generated/structure/tools.json",
  ".generated/structure/services.json",
  ".generated/structure/services-resources.before.json",
  ".generated/structure/services-resources.after.json",
];
/**
 * Folders whose text is not read for references: the structure toolbox names old paths on purpose (move engines, their plans, fixtures
 * and tests), the installed agent skills are third-party text the skills CLI manages (never edited in place), and retired specs are history.
 */
const NOT_READ = [
  ".agents/skills/",
  ".agents/specs/.retired/",
  `${CLI}/src/config/structure/`,
  `${CLI}/src/core/structure/`,
  `${CLI}/src/scripts/structure/`,
  `${CLI}/src/commands/structure/`,
  `${CLI}/__tests__/structure/`,
  `${CLI}/__tests__/core/structure/`,
  ".generated/structure/",
];
/** Files whose text is never read for references. */
const BINARY =
  /\.(?:png|jpe?g|gif|webp|avif|ico|icns|svgz|pdf|woff2?|ttf|otf|eot|mp[34]|mov|webm|wav|ogg|zip|gz|tgz|glb|gltf|bin|wasm|lockb|keystore|jks|p12|der)$/i;
/** A text bigger than this is not a place for references (generated data, recordings). */
const MAX_BYTES = 4_000_000;
/** A reference pinned to a commit (`cbc6fc6270:docs/x.md`) cites the past on purpose. */
const PIN = /[0-9a-f]{7,40}:$/;
const TOKEN = /[A-Za-z0-9_.@+\-/~]+/g;

/** Every tracked path and every folder above one. */
function pathIndex(files) {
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
 * owner moves, and the product placements of the product map (a unit not yet at `<layer>/<product>/<unit>`). A single-word old path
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
  for (const m of OWNER_MOVES) put(m.from, m.to, `owner move (${m.note})`, true);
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

/**
 * stale-path: a tracked text file that names a path a move has taken away. The path must no longer exist (a tracked file or a folder
 * holding one); a reference pinned to a commit (`<sha>:<path>`) is a citation, not a reference. One finding per file and moved path,
 * with the line of its first mention. `skip` are files that are never read (the registries).
 */
export function stalePathFindings({ files, read, productOf = new Map(), skip = PATH_REGISTRIES }) {
  if (!read) return [];
  const have = pathIndex(files);
  const stale = new Map();
  for (const [from, v] of movedPaths({ read, productOf })) if (!have.has(from)) stale.set(from, v);
  if (stale.size === 0) return [];
  const skipSet = new Set(skip);
  const out = [];
  for (const f of files) {
    if (skipSet.has(f) || BINARY.test(f) || NOT_READ.some((d) => f.startsWith(d))) continue;
    const text = read(f);
    if (typeof text !== "string" || text.length > MAX_BYTES || text.includes("\0")) continue;
    const hits = new Map(); // old path -> { line, count }
    let line = 1;
    let last = 0;
    for (const m of text.matchAll(TOKEN)) {
      let token = m[0];
      if (!token.includes("/") && !token.includes(".")) continue;
      // an absolute path or a fragment after a placeholder (`<member>/tests/e2e`) is not repo-relative; `${{ github.workspace }}/apps/x` is
      if (token.startsWith("/") && text[m.index - 1] !== "}") continue;
      token = token.replace(/^(?:\.\/|\/)+/, "").replace(/[./]+$/, "");
      if (!token) continue;
      if (PIN.test(text.slice(Math.max(0, m.index - 41), m.index))) continue;
      let prefix = "";
      for (const seg of token.split("/")) {
        prefix = prefix ? `${prefix}/${seg}` : seg;
        if (stale.has(prefix)) {
          const hit = hits.get(prefix);
          if (hit) hit.count += 1;
          else {
            for (; last < m.index; last++) if (text.charCodeAt(last) === 10) line += 1;
            hits.set(prefix, { line, count: 1 });
          }
          break;
        }
      }
    }
    for (const [from, { line: at, count }] of hits)
      out.push({
        rule: "stale-path",
        path: f,
        message: `line ${at}${count > 1 ? ` (${count} mentions)` : ""}: \`${from}\` moved to \`${stale.get(from).to}\` (${stale.get(from).source})`,
      });
  }
  return out;
}

/**
 * shim: a temporary shim left at an old path (the callers outside the repo are moved, the shim goes). A tracked file at one of `shimPaths`,
 * or a code or script file that says in its first lines that it is a temporary shim.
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
      /^(?:\/\/|#)[^\n]*\btemporary shim\b/im.test(text.split("\n", 8).join("\n"))
    )
      out.push({
        rule: "shim",
        path: f,
        message: "marked a temporary shim in its header; delete it",
      });
  }
  return out;
}
