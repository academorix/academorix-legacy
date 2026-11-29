// Academorix file contract:
// Purpose: the few path edits the generic infra rewrite cannot make (a path built from parts, a matrix value, a depth).
// Boundary: data only; each entry names the file by its NEW path; applied once.
// Runtime: node
// Governing contract: .generated/structure/infra.json

/** @type {{ file: string, from: string, to: string, note: string, all?: boolean }[]} */
export const infraFixups = [
  {
    file: "infra/stacks/academorix/app/scripts/ci.sh",
    from: 'REPO_DIR="$(cd "$ROOT_DIR/../.." && pwd)"',
    to: 'REPO_DIR="$(cd "$ROOT_DIR/../../../.." && pwd)"',
    note: "the stack is four folders below the repo root now",
  },
  {
    file: "infra/stacks/academorix/platform/scripts/bootstrap.sh",
    from: 'upsert_policy "$BOUNDARY_NAME" bootstrap/permissions-boundary.json',
    to: 'upsert_policy "$BOUNDARY_NAME" ../../../bootstrap/aws/permissions-boundary.json',
    note: "the policy files moved to infra/bootstrap/aws (the script runs from the stack folder)",
  },
  {
    file: "infra/stacks/academorix/platform/scripts/bootstrap.sh",
    from: 'upsert_policy "$POLICY_NAME" bootstrap/cdk-execution-policy.json',
    to: 'upsert_policy "$POLICY_NAME" ../../../bootstrap/aws/cdk-execution-policy.json',
    note: "same",
  },
  {
    file: "infra/stacks/academorix/platform/test/stacks.test.ts",
    from: 'join(import.meta.dirname, "..", "bootstrap", "cdk-execution-policy.json")',
    to: 'join(import.meta.dirname, "..", "..", "..", "..", "bootstrap", "aws", "cdk-execution-policy.json")',
    note: "same",
  },
  {
    file: "infra/stacks/academorix/platform/test/stacks.test.ts",
    from: 'join(import.meta.dirname, "..", "bootstrap", f)',
    to: 'join(import.meta.dirname, "..", "..", "..", "..", "bootstrap", "aws", f)',
    note: "same",
  },
  {
    file: ".github/workflows/infra-gcp.yml",
    from: "infra/${{ matrix.root }}",
    to: "${{ matrix.dir }}",
    note: "the matrix labels (gcp-app, figentra-ops) stay; each carries its folder in `dir`",
    all: true,
  },
  {
    file: ".github/workflows/infra-gcp.yml",
    from: "        root: [gcp-app, figentra-ops]\n",
    to: "        root: [gcp-app, figentra-ops]\n        include: # the folder of each root (the labels stay: variables and comment markers use them)\n          - root: gcp-app\n            dir: infra/stacks/academorix/app\n          - root: figentra-ops\n            dir: infra/stacks/figentra/ops\n",
    note: "same",
    all: true,
  },
  {
    file: "packages/academorix/cli/__tests__/ci/figentra-ops-root.test.mjs",
    from: 'const read = (p) => readFileSync(join(root, p), "utf8");',
    to: 'const MODULE_DIRS = ["app-base", "glitchtip", "twenty", "chatwoot"];\nconst read = (p) =>\n  readFileSync(\n    MODULE_DIRS.includes(p.split("/")[0]) ? join(repo, "infra/modules/gcp", p) : join(root, p),\n    "utf8",\n  );',
    note: "the ops submodules live in infra/modules/gcp now",
  },
  {
    file: "packages/academorix/cli/__tests__/ci/figentra-ops-glitchtip.test.mjs",
    from: 'const read = (p) => readFileSync(join(root, p), "utf8");',
    to: 'const MODULE_DIRS = ["app-base", "glitchtip", "twenty", "chatwoot"];\nconst read = (p) =>\n  readFileSync(\n    MODULE_DIRS.includes(p.split("/")[0]) ? join(repo, "infra/modules/gcp", p) : join(root, p),\n    "utf8",\n  );',
    note: "the ops submodules live in infra/modules/gcp now",
  },
  {
    file: "packages/academorix/cli/__tests__/ci/figentra-ops-root.test.mjs",
    from: "const all = tfFiles().map((f) => [f, stripComments(read(f))]);",
    to: 'const all = [\n  ...tfFiles(),\n  ...MODULE_DIRS.flatMap((m) => tfFiles(join(repo, "infra/modules/gcp", m), m)),\n].map((f) => [f, stripComments(read(f))]);',
    note: "same",
  },
  {
    file: "packages/academorix/cli/__tests__/ci/figentra-ops-chatwoot.test.mjs",
    from: "\\.\\.\\/\\.\\.\\/gcp-modules\\/cloud-run-",
    to: "\\.\\.\\/cloud-run-",
    note: "the shared modules are siblings of the ops modules now",
    all: true,
  },
  {
    file: "packages/academorix/cli/__tests__/ci/figentra-ops-glitchtip.test.mjs",
    from: "\\.\\.\\/\\.\\.\\/gcp-modules\\/cloud-run-",
    to: "\\.\\.\\/cloud-run-",
    note: "the shared modules are siblings of the ops modules now",
    all: true,
  },
  {
    file: "packages/academorix/cli/__tests__/ci/figentra-ops-twenty.test.mjs",
    from: "\\.\\.\\/\\.\\.\\/gcp-modules\\/cloud-run-",
    to: "\\.\\.\\/cloud-run-",
    note: "the shared modules are siblings of the ops modules now",
    all: true,
  },
  {
    file: "packages/academorix/cli/__tests__/ci/infra-gcp.test.mjs",
    from: "figentra-ops\\/scripts\\/ci\\.sh",
    to: "figentra\\/ops\\/scripts\\/ci\\.sh",
    note: "the ops stack folder",
    all: true,
  },
  {
    file: "packages/academorix/cli/__tests__/ci/infra-gcp.test.mjs",
    from: "infra\\/\\$\\{\\{ matrix\\.root \\}\\}\\/scripts\\/ci\\.sh",
    to: "\\$\\{\\{ matrix\\.dir \\}\\}\\/scripts\\/ci\\.sh",
    note: "the matrix carries each root's folder in `dir`",
    all: true,
  },
  {
    file: "packages/academorix/cli/__tests__/ci/figentra-ops-root.test.mjs",
    from: '"\\\\./${app}"',
    to: '"\\\\.\\\\./\\\\.\\\\./\\\\.\\\\./modules/gcp/${app}"',
    note: "the ops submodules are called from infra/modules/gcp",
  },
  {
    file: "packages/academorix/cli/__tests__/check/check-iam-conditions.test.mjs",
    from: '    "gcp-vision/scripts/bootstrap.sh",\n    "gcp-vision/storage.tf",\n    "gcp-vision/main.tf",\n    "gcp-bootstrap.sh",',
    to: '    "stacks/academorix/vision/scripts/bootstrap.sh",\n    "stacks/academorix/vision/storage.tf",\n    "stacks/academorix/vision/main.tf",\n    "bootstrap/gcp/bootstrap.sh",',
    note: "sites are named relative to infra/",
  },
  {
    file: "packages/academorix/cli/src/scripts/check/check-runway.script.mjs",
    from: '    if (seg.length >= 3 && ["apps", "workers", "infra"].includes(seg[0]))\n      deployable.add(`${seg[0]}/${seg[1]}`);',
    to: '    if (seg.length >= 3 && ["apps", "workers"].includes(seg[0])) deployable.add(`${seg[0]}/${seg[1]}`);\n    // infra: a stack (infra/stacks/<product>/<name>) is deployable; modules, bootstrap and policies are not\n    if (seg.length >= 5 && seg[0] === "infra" && seg[1] === "stacks") deployable.add(`infra/stacks/${seg[2]}/${seg[3]}`);',
    note: "a deployable infra folder is a stack under infra/stacks/<product>/<name>",
  },
  {
    file: "packages/academorix/cli/__tests__/ci/infra-gcp.test.mjs",
    from: 'assert.equal(t[i]["working-directory"], "infra/${{ matrix.root }}");',
    to: 'assert.equal(t[i]["working-directory"], "${{ matrix.dir }}");',
    note: "same",
  },
  {
    file: "packages/academorix/cli/__tests__/check/check-iam-conditions.test.mjs",
    from: '(s) => s.file === "gcp-vision/scripts/bootstrap.sh" &&',
    to: '(s) => s.file === "stacks/academorix/vision/scripts/bootstrap.sh" &&',
    note: "sites are named relative to infra/",
  },
];
