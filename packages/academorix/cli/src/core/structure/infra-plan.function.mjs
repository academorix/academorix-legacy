// Academorix file contract:
// Purpose: the infra move map (ACA-2841, confirmed tree of 29 Nov): where every file under infra/ goes (modules, stacks, bootstrap), plus the resource inventory (every Terraform resource and module address, every CDK stack) that must be identical before and after.
// Boundary: reads the git index and the working tree; deterministic; never writes (the command does). Moves only: no state, backend or resource name changes.
// Runtime: node
// Governing contract: .generated/structure/infra.json (the plan), infra/README.md
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";

/** Ordered rules: the first that matches an old path gives its new place. `group` names the commit chunk. */
export const RULES = [
  { re: /^infra\/gcp-modules\/(.+)$/, to: "infra/modules/gcp/$1", group: "modules" },
  {
    re: /^infra\/figentra-ops\/(app-base|twenty|glitchtip|chatwoot)\/(.+)$/,
    to: "infra/modules/gcp/$1/$2",
    group: "modules",
  },
  { re: /^infra\/gcp-app\/scan\/(.+)$/, to: "infra/modules/gcp/upload-scan/$1", group: "modules" },
  { re: /^infra\/gcp-app\/(.+)$/, to: "infra/stacks/academorix/app/$1", group: "stacks" },
  { re: /^infra\/gcp-vision\/(.+)$/, to: "infra/stacks/academorix/vision/$1", group: "stacks" },
  { re: /^infra\/figentra-ops\/(.+)$/, to: "infra/stacks/figentra/ops/$1", group: "stacks" },
  { re: /^infra\/platform\/bootstrap\/(.+)$/, to: "infra/bootstrap/aws/$1", group: "bootstrap" },
  { re: /^infra\/platform\/(.+)$/, to: "infra/stacks/academorix/platform/$1", group: "stacks" },
  { re: /^infra\/gcp-bootstrap\.sh$/, to: "infra/bootstrap/gcp/bootstrap.sh", group: "bootstrap" },
];

/** The backend files lose `.gcs` in their name; their content is untouched, so every state key stays. */
const renameBackend = (p) => p.replace(/\.gcs\.tfbackend$/, ".tfbackend");

/** New path of a file, or null when the rule set does not move it. */
export function mapFile(path) {
  for (const { re, to } of RULES) if (re.test(path)) return renameBackend(path.replace(re, to));
  return null;
}

/** New path of a folder (the textual prefix rules, for folders named in docs and `source = ` lines). */
export function mapDir(dir) {
  const probes = [`${dir}/x`];
  for (const probe of probes) {
    const hit = mapFile(probe);
    if (hit) return hit.slice(0, -2);
  }
  return null;
}

export function groupOf(path) {
  return RULES.find(({ re }) => re.test(path))?.group ?? null;
}

const git = (root, ...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });

// ---- inventory --------------------------------------------------------------------------------------

const BLOCK = /^(resource|module|data)\s+"([^"]+)"(?:\s+"([^"]+)")?\s*\{/gm;
const SOURCE = /^\s*source\s*=\s*"(\.[^"]*)"/m;

/** The tf files directly in one folder, as { path, text }. */
function tfIn(root, dir, tracked) {
  return tracked
    .filter((f) => posix.dirname(f) === dir && f.endsWith(".tf"))
    .map((path) => ({ path, text: readFileSync(join(root, path), "utf8") }));
}

/**
 * Every address of a Terraform root, following local module sources: `module.a.module.b.type.name`.
 * @param {string} dir the root module folder (repo-relative)
 */
export function addressesOf(root, dir, tracked, prefix = "", seen = new Set()) {
  const out = [];
  if (seen.has(dir)) return out;
  seen.add(dir);
  for (const { text } of tfIn(root, dir, tracked)) {
    for (const m of text.matchAll(BLOCK)) {
      const [, kind, a, b] = m;
      if (kind === "resource") out.push(`${prefix}${a}.${b}`);
      else if (kind === "data") out.push(`${prefix}data.${a}.${b}`);
      else {
        out.push(`${prefix}module.${a}`);
        // the module's own block text, to find its source
        const start = m.index;
        const end = text.indexOf("\n}", start);
        const src = SOURCE.exec(text.slice(start, end));
        if (src)
          out.push(
            ...addressesOf(
              root,
              posix.normalize(posix.join(dir, src[1])),
              tracked,
              `${prefix}module.${a}.`,
              new Set(seen),
            ),
          );
      }
    }
  }
  return out;
}

/** The Terraform roots: folders holding a `providers.tf` or an envs/ folder with a backend file. */
export function terraformRoots(tracked) {
  return [
    ...new Set(
      tracked
        .filter((f) => /^infra\/.*\/(providers\.tf|envs\/[^/]+\.(?:gcs\.)?tfbackend)$/.test(f))
        .map((f) => f.replace(/\/(providers\.tf|envs\/.*)$/, "")),
    ),
  ].sort();
}

/** CDK stacks by class name and id, read from the app's sources (the platform stack). */
export function cdkStacks(root, tracked) {
  const out = [];
  for (const f of tracked.filter((p) => /^infra\/.*\/src\/[\w-]+-stack\.ts$/.test(p))) {
    const text = readFileSync(join(root, f), "utf8");
    for (const m of text.matchAll(/export class (\w+) extends (?:cdk\.)?Stack/g)) out.push(m[1]);
  }
  return out.sort();
}

/** The resource names a move must not change, per root, as sorted address lists keyed by the root's NEW-independent identity (its backend prefix file). */
export function inventory(
  root,
  tracked = git(root, "ls-files", "infra").split("\n").filter(Boolean),
) {
  const roots = {};
  for (const dir of terraformRoots(tracked)) {
    const backend = tracked.find(
      (f) => f.startsWith(`${dir}/envs/`) && /\.(gcs\.)?tfbackend$/.test(f),
    );
    // identity of a root: its name inside the repo (last segments) is not stable across the move, its backend content is
    const key = backend
      ? readFileSync(join(root, backend), "utf8").replace(/\s+/g, " ").trim()
      : dir;
    roots[key] = addressesOf(root, dir, tracked).sort();
  }
  return {
    terraform: Object.fromEntries(Object.entries(roots).sort()),
    cdk: cdkStacks(root, tracked),
  };
}

/** Backend files as sorted `<env>.tfbackend@<git blob hash>`: byte-identical means the same list after the move. */
export function backendFiles(root, tracked) {
  return tracked
    .filter((f) => /\.(gcs\.)?tfbackend$/.test(f))
    .map(
      (f) =>
        `${posix.basename(f).replace(/\.gcs\.tfbackend$/, ".tfbackend")}@${execFileSync("git", ["hash-object", f], { cwd: root, encoding: "utf8" }).trim()}`,
    )
    .sort();
}

export function buildInfraPlan(root, committed = null) {
  const tracked = git(root, "ls-files", "infra").split("\n").filter(Boolean).sort();
  const legacy = tracked.filter((f) => mapFile(f) !== null);
  if (legacy.length === 0 && committed) return committed; // applied: the committed plan is the record
  const moves = {};
  const unplaced = [];
  for (const f of tracked) {
    const to = mapFile(f);
    if (to) moves[f] = { to, group: groupOf(f) };
    else if (
      !f.startsWith("infra/modules/") &&
      !f.startsWith("infra/stacks/") &&
      !f.startsWith("infra/bootstrap/") &&
      !f.startsWith("infra/policies/") &&
      f !== "infra/README.md"
    )
      unplaced.push(f);
  }
  const byGroup = {};
  for (const m of Object.values(moves)) byGroup[m.group] = (byGroup[m.group] ?? 0) + 1;
  const inv = inventory(root, tracked);
  return {
    version: 1,
    note: "Plan for the infra move (ACA-2841, owner-confirmed tree of 29 Nov). Moves only: no state, backend or resource name changes. Nothing here is planned or applied against a cloud.",
    summary: {
      files: tracked.length,
      moved: Object.keys(moves).length,
      unplaced: unplaced.length,
      byGroup,
    },
    rules: RULES.map(({ re, to, group }) => ({ from: re.source, to, group })),
    modules: {
      "infra/modules/gcp/cloud-run-service": "was infra/gcp-modules/cloud-run-service",
      "infra/modules/gcp/cloud-run-worker-pool": "was infra/gcp-modules/cloud-run-worker-pool",
      "infra/modules/gcp/app-base":
        "was infra/figentra-ops/app-base (used by twenty, glitchtip, chatwoot)",
      "infra/modules/gcp/twenty": "was infra/figentra-ops/twenty (single use, moved for one rule)",
      "infra/modules/gcp/glitchtip":
        "was infra/figentra-ops/glitchtip (single use, moved for one rule)",
      "infra/modules/gcp/chatwoot":
        "was infra/figentra-ops/chatwoot: CANCELLED product, deployed resources may exist: moved as is, never deleted here",
      "infra/modules/gcp/upload-scan": "was infra/gcp-app/scan",
    },
    stacks: {
      "infra/stacks/academorix/app": "was infra/gcp-app",
      "infra/stacks/academorix/vision": "was infra/gcp-vision",
      "infra/stacks/academorix/platform":
        "was infra/platform (AWS CDK, moved as is; its bootstrap/ goes to infra/bootstrap/aws)",
      "infra/stacks/academorix/edge": "new: README only until Cloudflare-as-code lands",
      "infra/stacks/figentra/ops": "was infra/figentra-ops",
    },
    bootstrap: {
      "infra/bootstrap/gcp/bootstrap.sh": "was infra/gcp-bootstrap.sh",
      "infra/bootstrap/aws/*.json": "was infra/platform/bootstrap/*.json",
    },
    renamedBackendFiles: Object.entries(moves)
      .filter(([f]) => f.endsWith(".gcs.tfbackend"))
      .map(([f, m]) => ({ from: f, to: m.to, content: "byte-identical" })),
    movedBlocks: [],
    movedBlocksNote:
      "No moved {} block is needed: every module call keeps its label, so no resource address changes (checked by the inventory below).",
    moves,
    unplaced,
    inventory: inv,
    backendFiles: backendFiles(root, tracked),
  };
}

export function pendingInfra(root, plan) {
  const tracked = new Set(git(root, "ls-files", "infra").split("\n"));
  return Object.keys(plan.moves).filter((f) => tracked.has(f)).length;
}

/** Compares the inventory of the tree now with the plan's (taken before the move). @returns {string[]} problems */
export function checkInventory(root, plan) {
  const now = inventory(root);
  const problems = [];
  const before = plan.inventory.terraform;
  for (const key of new Set([...Object.keys(before), ...Object.keys(now.terraform)])) {
    const a = before[key];
    const b = now.terraform[key];
    if (!a || !b)
      problems.push(
        `a Terraform root with backend "${key.slice(0, 60)}..." ${a ? "disappeared" : "appeared"}`,
      );
    else if (JSON.stringify(a) !== JSON.stringify(b))
      problems.push(
        `addresses of the root with backend "${key.slice(0, 60)}..." differ: ${a
          .filter((x) => !b.includes(x))
          .slice(0, 3)
          .join(", ")} | ${b
          .filter((x) => !a.includes(x))
          .slice(0, 3)
          .join(", ")}`,
      );
  }
  if (JSON.stringify(plan.inventory.cdk) !== JSON.stringify(now.cdk))
    problems.push("the CDK stack classes differ");
  const nowBackends = backendFiles(
    root,
    git(root, "ls-files", "infra").split("\n").filter(Boolean),
  );
  if (JSON.stringify(nowBackends) !== JSON.stringify(plan.backendFiles))
    problems.push("a backend config file is not byte-identical (or one is missing)");
  return problems;
}

export const infraExists = (root) => existsSync(join(root, "infra"));
