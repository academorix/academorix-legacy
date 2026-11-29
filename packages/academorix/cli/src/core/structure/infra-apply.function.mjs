// Academorix file contract:
// Purpose: applies the infra move: git mv by chunk (modules, stacks, bootstrap), then rewrites every reference (workflows, scripts, docs, runway files, module `source` lines, relative paths of moved files), writes the READMEs the confirmed tree asks for, and updates the workspace globs and lockfile importer key.
// Boundary: idempotent; moves and text edits only: a backend config file keeps its bytes, no resource name changes; never runs terraform against a backend.
// Runtime: node
// Governing contract: .generated/structure/infra.json
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { infraFixups } from "../../config/infra-fixups.config.mjs";
import { mapDir, mapFile } from "./infra-plan.function.mjs";

const git = (root, ...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });

const SKIP = [
  /^docs\/(history|plans|adr|oversight|policies)\//,
  /^\.agents\/(specs|skills)\//,
  /^pnpm-lock\.yaml$/,
  /^\.generated\/structure\//,
  /\.(png|jpe?g|gif|webp|svg|ico|woff2?|ttf|otf|pdf|zip|mp4|mov|patch|lockb|wasm)$/i,
  /\.terraform\.lock\.hcl$/, // provider locks hold hashes only
  /\.tfbackend$/, // byte-identical by rule
];
const CODE = /\.(ts|tsx|mts|cts|js|mjs|cjs)$/;
const DATA = /\.(json|jsonc|ya?ml|sh|toml|tf|tfvars|hcl)$/;
const MD = /\.(md|mdx)$/;
const TOKEN = /(?<![\w./@~-])(\.{1,2}\/[\w@.\-/*]*)/g;

export function applyInfraMoves(root, plan, { only } = {}) {
  const moved = [];
  for (const [from, { to, group }] of Object.entries(plan.moves).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (only && group !== only) continue;
    if (!existsSync(join(root, from))) continue;
    mkdirSync(join(root, dirname(to)), { recursive: true });
    git(root, "mv", from, to);
    moved.push(from);
  }
  return moved;
}

/** `infra/gcp-app/scan/image` (a file, a folder, a prefix of either) -> its new text; unchanged when no rule applies. */
export function mapTextPath(p) {
  // a bare folder (no trailing file) is read as a folder first: `infra/figentra-ops/app-base` is a module
  const direct = mapDir(p) ?? mapFile(p);
  if (direct) return direct;
  const parts = p.split("/");
  for (let n = parts.length; n >= 2; n--) {
    const head = parts.slice(0, n).join("/");
    const hit = mapFile(head) ?? mapDir(head);
    if (hit) return [hit, ...parts.slice(n)].join("/");
  }
  return p;
}

const OLD_PATH =
  /(?<![\w@.-])infra\/(?:gcp-modules|figentra-ops|gcp-app|gcp-vision|platform|gcp-bootstrap\.sh)(?:\/[A-Za-z0-9_.\-/*]*[A-Za-z0-9_\-*])?/g;

export function rewriteInfraReferences(root, plan, { dry = false } = {}) {
  const tracked = git(root, "ls-files").split("\n").filter(Boolean);
  const newToOld = new Map(Object.entries(plan.moves).map(([o, v]) => [v.to, o]));
  const oldOf = (f) => newToOld.get(f) ?? f;
  const oldSet = new Set(tracked.map(oldOf));
  const oldDirs = new Set(["."]);
  for (const f of oldSet)
    for (let d = posix.dirname(f); d !== "." && !oldDirs.has(d); d = posix.dirname(d))
      oldDirs.add(d);
  const EXT = ["", ".ts", ".tsx", ".mts", ".js", ".mjs", ".json", ".sh", ".tf", "/index.ts"];
  const resolveOld = (p) => {
    for (const e of EXT) if (oldSet.has(p + e)) return { path: p + e, ext: e };
    if (oldDirs.has(p)) return { path: p, ext: "", dir: true };
    return null;
  };
  const changed = [];
  for (const file of tracked) {
    const oldFile = oldOf(file);
    if (SKIP.some((re) => re.test(file) || re.test(oldFile))) continue;
    if (
      file.startsWith("packages/academorix/cli/src/core/structure/infra-") ||
      file.startsWith("packages/academorix/cli/src/config/infra-") ||
      file === "packages/academorix/cli/src/commands/structure/infra.command.mjs" ||
      file === "packages/academorix/cli/__tests__/core/structure/infra-move.test.mjs"
    )
      continue;
    if (
      !CODE.test(file) &&
      !DATA.test(file) &&
      !MD.test(file) &&
      !/(^|\/)[^./]+$/.test(file) &&
      !/(^|\/)\.[\w-]+$/.test(file)
    )
      continue;
    let text;
    try {
      text = readFileSync(join(root, file), "utf8");
    } catch {
      continue;
    }
    if (text.includes("\0")) continue;
    const src = text;
    const oldDir = posix.dirname(oldFile);
    const newDir = posix.dirname(file);

    // 1. the old paths named in text
    text = text.replace(OLD_PATH, (p) => mapTextPath(p));
    text = text.replaceAll(".gcs.tfbackend", ".tfbackend");
    // a path built from separate string parts: join(root, "infra", "gcp-vision", "envs")
    if (CODE.test(file))
      text = text.replace(/(["'])infra\1((?:\s*,\s*(["'])[^"'/\\\n]+\3)+)/g, (m, q1, rest) => {
        const parts = ["infra", ...[...rest.matchAll(/["']([^"']+)["']/g)].map((x) => x[1])];
        const mapped = mapTextPath(parts.join("/"));
        return mapped === parts.join("/")
          ? m
          : mapped
              .split("/")
              .map((x) => `${q1}${x}${q1}`)
              .join(", ");
      });
    // the same inside a regex source: infra\/figentra-ops\/scripts\/ci\.sh
    if (CODE.test(file))
      text = text.replace(
        /infra\\\/(?:gcp-modules|figentra-ops|gcp-app|gcp-vision|platform|gcp-bootstrap\\\.sh)(?:\\\/[\w.\\\-/*]*[\w])?/g,
        (m) => {
          const plain = m.replace(/\\/g, "");
          const mapped = mapTextPath(plain);
          return mapped === plain ? m : mapped.replace(/[./]/g, "\\$&");
        },
      );

    // 2. relative paths and `source = "../x"` lines of a file that moved, or that point at something that moved
    const fix = (s) => {
      const trailing = s.endsWith("/") && s.length > 2 ? "/" : "";
      const bare = trailing ? s.slice(0, -1) : s;
      const target = posix.normalize(posix.join(oldDir, bare));
      if (target.startsWith("..")) return s;
      const hit = resolveOld(target);
      if (!hit) return s;
      const newTarget = hit.dir ? (mapDir(target) ?? target) : (mapFile(hit.path) ?? hit.path);
      const newHit = hit.dir ? newTarget : newTarget;
      if (newHit === (hit.dir ? target : hit.path) && newDir === oldDir) return s;
      let rel = posix.relative(newDir, newHit) || ".";
      if (hit.ext && !hit.dir) rel = rel.slice(0, rel.length - hit.ext.length);
      if (!rel.startsWith(".")) rel = `./${rel}`;
      return rel + trailing;
    };
    if (CODE.test(file) || DATA.test(file) || /(^|\/)[^./]+$/.test(file))
      text = text.replace(TOKEN, (m, s) => fix(s));
    else
      text = text.replace(/\]\((\.{1,2}\/[^)\s]+)\)/g, (m, s) =>
        fix(s) === s ? m : `](${fix(s)})`,
      );
    // the same file's `join(x, "..", "..")` climbs and `$(dirname ...)/../..` depth
    if (oldDir !== newDir) {
      const climb = (k) => {
        const target = posix.normalize(
          posix.join(oldDir, Array.from({ length: k }, () => "..").join("/")),
        );
        if (target !== ".") return null;
        const rel = posix.relative(newDir, ".");
        return rel.split("/").every((x) => x === "..") ? rel.split("/").length : null;
      };
      text = text.replace(
        /(dirname\s+"?\$\{?(?:BASH_SOURCE(?:\[0\])?|0)\}?"?\)?)((?:\/\.\.)+)/g,
        (m, head, ups) => {
          const k = ups.split("/..").length - 1;
          const next = climb(k);
          return !next || next === k ? m : `${head}${"/..".repeat(next)}`;
        },
      );
    }
    if (text !== src) {
      changed.push(file);
      if (!dry) writeFileSync(join(root, file), text);
    }
  }

  // workspace glob and lockfile importer
  const ws = join(root, "pnpm-workspace.yaml");
  const wsText = readFileSync(ws, "utf8");
  if (wsText.includes('  - "infra/*"')) {
    if (!dry) writeFileSync(ws, wsText.replace('  - "infra/*"', '  - "infra/stacks/*/*"'));
    changed.push("pnpm-workspace.yaml");
  }
  const lock = join(root, "pnpm-lock.yaml");
  const lockText = readFileSync(lock, "utf8");
  if (/^ {2}infra\/platform:$/m.test(lockText)) {
    if (!dry)
      writeFileSync(
        lock,
        lockText.replace(/^ {2}infra\/platform:$/m, "  infra/stacks/academorix/platform:"),
      );
    changed.push("pnpm-lock.yaml");
  }

  const unmatched = [];
  for (const fx of infraFixups) {
    const abs = join(root, fx.file);
    if (!existsSync(abs)) continue;
    const text = readFileSync(abs, "utf8");
    if (text.includes(fx.to) && (fx.to.includes(fx.from) || !text.includes(fx.from))) continue;
    if (!text.includes(fx.from)) {
      unmatched.push(`${fx.file}: ${fx.note}`);
      continue;
    }
    if (!dry)
      writeFileSync(
        abs,
        fx.all ? text.replaceAll(fx.from, () => fx.to) : text.replace(fx.from, () => fx.to),
      );
    if (!changed.includes(fx.file)) changed.push(fx.file);
  }
  changed.unmatched = unmatched;
  return changed;
}

// ---- READMEs ----------------------------------------------------------------------------------------

const namesIn = (text, kind) =>
  [...text.matchAll(new RegExp(`^${kind}\\s+"([^"]+)"`, "gm"))].map((m) => m[1]);

/** README of a Terraform module or stack, from its own files: what it is, its inputs and outputs. */
export function readmeFor(root, dir, title, intro) {
  const abs = join(root, dir);
  const read = (f) => (existsSync(join(abs, f)) ? readFileSync(join(abs, f), "utf8") : "");
  const vars = namesIn(read("variables.tf"), "variable");
  const outs = namesIn(read("outputs.tf"), "output");
  const lines = [`# ${title}`, "", intro, ""];
  if (vars.length) lines.push("## Inputs", "", vars.map((v) => `- \`${v}\``).join("\n"), "");
  if (outs.length) lines.push("## Outputs", "", outs.map((o) => `- \`${o}\``).join("\n"), "");
  lines.push(
    "Rules: every resource keeps its name (a rename creates a new resource and loses data); plan and apply run through CI, never by hand; see `infra/README.md`.",
    "",
  );
  return lines.join("\n");
}

const STATIC = {
  "infra/README.md": `# infra

Everything that builds cloud resources, in one tree (moved here by ACA-2841; owner-confirmed 29 Nov 2026).

\`\`\`
infra/
  modules/{aws,gcp,cloudflare}/<name>/   reusable Terraform modules (main.tf variables.tf outputs.tf versions.tf README.md)
  stacks/<product>/<name>/               what is applied: academorix/{app,vision,edge,platform}, figentra/ops
  bootstrap/{aws,gcp,cloudflare}/        the owner's one-time set-up (state bucket, identity pools, CDK policies)
  policies/                              plan checks (README: region pinning, required tags, no public buckets)
\`\`\`

## Rules

- **Moves never change state.** A backend file (\`envs/<env>.tfbackend\`) keeps its content, so state keys stay. Every
  resource keeps its name: a rename creates a new resource and loses data. A module call keeps its label, so no
  \`moved {}\` block is needed.
- **Plan and apply go through CI** (\`.github/workflows/infra-gcp.yml\`, \`infra-gcp-vision.yml\`, \`infra-platform.yml\`), never from a laptop.
  Locally, only \`terraform fmt -check\` and \`terraform validate\` after \`terraform init -backend=false\`.
- **Naming and tags:** resource names carry the product and environment; every taggable resource has \`product\`, \`env\` and \`owner\` labels.
- **Check the tree:** \`pnpm academorix structure infra --check\` compares the resource inventory (every Terraform address, every CDK stack,
  every backend file) with the plan taken before the move.
- Chatwoot is cancelled but its module (\`modules/gcp/chatwoot\`) is kept: deleting it from code could destroy deployed
  resources on the next apply. Removing it needs its own owner-approved plan.
`,
  "infra/policies/README.md": `# infra/policies

Plan checks that run before an apply. Only what exists today is listed; new policy code is a separate change.

| Rule | Where it runs |
| --- | --- |
| Regions: data classes only in the allowed regions (me-central-1 for personal and special data) | \`runway.yaml\` \`regions\`, checked by \`pnpm academorix check runway\` |
| IAM conditions on roles and policies | \`pnpm academorix check iam-conditions\` |
| Production region guard in the workflows | \`packages/academorix/cli/__tests__/ci/prod-region-guard.test.mjs\` |
| Required tags and no public buckets | not yet enforced by code: written here so the next policy change starts from the rule |
`,
  "infra/stacks/academorix/edge/README.md": `# infra/stacks/academorix/edge

Reserved for the edge (Cloudflare) as code: zones, routes, rules. Empty until Cloudflare-as-code lands (today the edge is
configured by \`pnpm academorix deploy cf-edge-routes\` and \`deploy cf-host-routes\`, and the Workers' \`wrangler.jsonc\`).
No Terraform lives here yet.
`,
};

export function writeInfraReadmes(root, plan) {
  const written = [];
  const put = (rel, text) => {
    const abs = join(root, rel);
    if (existsSync(abs)) return;
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
    written.push(rel);
  };
  for (const [rel, text] of Object.entries(STATIC)) put(rel, text);
  for (const [dir, was] of Object.entries(plan.modules))
    put(
      `${dir}/README.md`,
      readmeFor(
        root,
        dir,
        dir.replace("infra/modules/", ""),
        `Terraform module (${was.replace(/^was /, "was ")}).`,
      ),
    );
  for (const [dir, was] of Object.entries(plan.stacks)) {
    if (dir.endsWith("/edge")) continue;
    if (existsSync(join(root, dir, "README.md"))) continue;
    put(
      `${dir}/README.md`,
      readmeFor(
        root,
        dir,
        dir.replace("infra/stacks/", ""),
        `Stack (${was}). Environments: \`envs/<env>.tfvars\` and \`envs/<env>.tfbackend\`.`,
      ),
    );
  }
  put(
    "infra/bootstrap/gcp/README.md",
    "# infra/bootstrap/gcp\n\n`bootstrap.sh` is the owner's one-time set-up of a GCP app project (state bucket, Workload Identity pool, registries). Run by the owner; never by CI. `--dry-run` prints what it would do.\n",
  );
  put(
    "infra/bootstrap/aws/README.md",
    "# infra/bootstrap/aws\n\nThe CDK execution policy and the permissions boundary (`*.json`) that `infra/stacks/academorix/platform/scripts/bootstrap.sh` creates once, as the owner. A secret outside `academorix/*` must be added to both files first (tested).\n",
  );
  return written;
}
