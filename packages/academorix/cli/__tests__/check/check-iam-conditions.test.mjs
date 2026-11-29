#!/usr/bin/env node
/* ACA-2506: every IAM condition under infra/ uses only what IAM Conditions accept (startsWith / endsWith /
   extract on resource.name, ==, &&, ||, !). The staging bootstrap of gcp-vision stopped on 28 Nov at
   `resource.name.contains("/jobs/<job>/")` ("undeclared reference to 'contains'"); Terraform's validate and
   plan never see it. Runs on the repository and on throwaway fixtures (must fail / must pass). */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  iamConditionSites,
  rejectedFunctions,
} from "../../src/scripts/check/check-iam-conditions.script.mjs";

const repo = fileURLToPath(new URL("../../../../..", import.meta.url));
const script = fileURLToPath(
  new URL("../../src/scripts/check/check-iam-conditions.script.mjs", import.meta.url),
);

/** A throwaway infra/ tree with `files` ({ path: text }); returns its root and a cleanup. */
function tree(files) {
  const root = mkdtempSync(join(tmpdir(), "iam-conditions-"));
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}
const offenders = (root) => iamConditionSites(root).filter((s) => s.rejected.length);

// The line the 28 Nov staging run stopped at, before and after the fix.
const RUN_ONLY_BEFORE =
  'RUN_ONLY="expression=resource.name.endsWith(\\"/jobs/academorix-vision-worker\\") || resource.name.contains(\\"/jobs/academorix-vision-worker/\\") || resource.name.endsWith(\\"/jobs/academorix-vision-gpu\\") || resource.name.contains(\\"/jobs/academorix-vision-gpu/\\"),title=gcp-vision jobs only"';
const RUN_ONLY_AFTER =
  'RUN_ONLY="expression=resource.name.endsWith(\\"/jobs/academorix-vision-worker\\") || resource.name.extract(\\"/jobs/{job}/\\") == \\"academorix-vision-worker\\" || resource.name.endsWith(\\"/jobs/academorix-vision-gpu\\") || resource.name.extract(\\"/jobs/{job}/\\") == \\"academorix-vision-gpu\\",title=gcp-vision jobs only"';

test("the repository: no IAM condition under infra/ uses a function IAM Conditions reject", () => {
  const sites = iamConditionSites(join(repo, "infra"));
  assert.deepEqual(
    sites
      .filter((s) => s.rejected.length)
      .map((s) => `${s.file}:${s.line} ${s.rejected} ${s.expression}`),
    [],
  );
  // The check reads what it should: the vision bootstrap's grants, the bucket policy and its prefix local.
  const files = new Set(sites.map((s) => s.file));
  for (const f of [
    "stacks/academorix/vision/scripts/bootstrap.sh",
    "stacks/academorix/vision/storage.tf",
    "stacks/academorix/vision/main.tf",
    "bootstrap/gcp/bootstrap.sh",
  ])
    assert.ok(files.has(f), `${f} has IAM condition sites`);
  // 14 since ACA-2506 (28 Nov): the worker's and the GPU account's derived/ create bindings went (every
  // derived/ write is an API-signed URL), two terraform condition sites fewer.
  assert.ok(sites.length >= 14, `${sites.length} sites found`);
  const run = sites.find(
    (s) =>
      s.file === "stacks/academorix/vision/scripts/bootstrap.sh" &&
      /\/jobs\/\{job\}\//.test(s.expression),
  );
  assert.ok(run, "the vision jobs condition is read");
  assert.equal(
    run.expression,
    'resource.name.endsWith("/jobs/academorix-vision-worker") || resource.name.extract("/jobs/{job}/") == "academorix-vision-worker" || resource.name.endsWith("/jobs/academorix-vision-gpu") || resource.name.extract("/jobs/{job}/") == "academorix-vision-gpu"',
  );
});

test("the CLI exits 0 on the repository and 1 on an offender, naming file, line and function", () => {
  const ok = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.equal(ok.status, 0, `${ok.stdout}${ok.stderr}`);
  assert.match(ok.stdout, /check-iam-conditions: ok \(\d+ IAM condition sites/);
  const t = tree({ "x/scripts/bootstrap.sh": `#!/usr/bin/env bash\n${RUN_ONLY_BEFORE}\n` });
  try {
    const bad = spawnSync(process.execPath, [script, t.root], { encoding: "utf8" });
    assert.equal(bad.status, 1, `${bad.stdout}${bad.stderr}`);
    assert.match(
      bad.stdout,
      /^x\/scripts\/bootstrap\.sh:2\tgcloud --condition\tREJECTED \.contains\(/m,
    );
    assert.match(bad.stderr, /extract\("\/jobs\/\{job\}\/"\) == "<job>"/);
  } finally {
    t.cleanup();
  }
});

test("must fail: the 28 Nov RUN_ONLY line; must pass: the same line with extract (endsWith kept)", () => {
  const before = tree({
    "gcp-vision/scripts/bootstrap.sh": `set -euo pipefail\n${RUN_ONLY_BEFORE}\n`,
  });
  const after = tree({
    "gcp-vision/scripts/bootstrap.sh": `set -euo pipefail\n${RUN_ONLY_AFTER}\n`,
  });
  try {
    const bad = offenders(before.root);
    assert.equal(bad.length, 1);
    assert.deepEqual(bad[0].rejected, [".contains("]);
    assert.equal(bad[0].line, 2);
    assert.deepEqual(offenders(after.root), []);
    assert.equal(iamConditionSites(after.root).length, 1);
  } finally {
    before.cleanup();
    after.cleanup();
  }
});

test("must fail: a planted .contains( / .matches( in gcloud condition strings, a heredoc and a condition file", () => {
  const t = tree({
    "ops/bootstrap.sh": [
      "#!/usr/bin/env bash",
      '# a comment may say resource.name.contains("x"): comments are not conditions',
      "gcloud projects add-iam-policy-binding p --member=m --role=r \\",
      `  --condition='expression=resource.name.matches("^projects/p/.*"),title=t' --quiet`,
      'SQL_ONLY="title=sql only,expression=resource.name.contains(\\"/instances/ops\\")"',
      "cat > /tmp/cond.yaml <<EOF",
      "expression: resource.name.size() > 3",
      "EOF",
      "gcloud projects add-iam-policy-binding p --member=m --role=r --condition-from-file=ops/cond.json",
      'EXPR="resource.name.contains(\\"/jobs/a/\\")"',
    ].join("\n"),
    "ops/cond.json": '{"title":"t","expression":"resource.name.contains(\\"/buckets/b\\")"}\n',
  });
  try {
    const bad = offenders(t.root).map((s) => `${s.file}:${s.line} ${s.rejected.join(" ")}`);
    assert.deepEqual(bad, [
      "ops/bootstrap.sh:4 .matches(",
      "ops/bootstrap.sh:5 .contains(",
      "ops/bootstrap.sh:7 .size(",
      "ops/cond.json:1 .contains(",
      "ops/bootstrap.sh:10 .contains(",
    ]);
  } finally {
    t.cleanup();
  }
});

test("must fail: a planted .contains( in a terraform condition block, a heredoc and a local it refers to", () => {
  const t = tree({
    "root/iam.tf": `
resource "google_project_iam_member" "run" {
  project = var.project
  role    = "roles/run.admin"
  member  = "serviceAccount:x@p.iam.gserviceaccount.com"
  condition {
    title      = "jobs only"
    expression = "resource.name.contains(\\"/jobs/\${var.job}/\\")"
  }
}

resource "google_project_iam_member" "kms" {
  project = var.project
  role    = "roles/cloudkms.viewer"
  member  = "serviceAccount:x@p.iam.gserviceaccount.com"
  condition {
    title      = "key ring only"
    expression = <<-EOT
      size(resource.name) > 0 && resource.name.startsWith("projects/p/")
    EOT
  }
}

locals {
  under = "resource.name.contains(\\"\${local.bucket}/objects/raw/\\")"
}

data "google_iam_policy" "p" {
  binding {
    role    = "roles/storage.objectViewer"
    members = ["serviceAccount:x@p.iam.gserviceaccount.com"]
    condition {
      title      = "raw only"
      expression = local.under
    }
  }
}
`,
  });
  try {
    const bad = offenders(t.root).map(
      (s) => `${s.file}:${s.line} ${s.kind} ${s.rejected.join(" ")}`,
    );
    assert.deepEqual(bad, [
      "root/iam.tf:8 terraform condition .contains(",
      "root/iam.tf:18 terraform condition size(",
      "root/iam.tf:25 terraform CEL literal .contains(",
    ]);
  } finally {
    t.cleanup();
  }
});

test("must pass: Terraform's own contains() in validations and locals, lifecycle conditions, WIF conditions", () => {
  const t = tree({
    "root/variables.tf": `
variable "environment" {
  type = string
  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "staging or production"
  }
}

variable "apps" {
  type = list(string)
  validation {
    condition     = alltrue([for a in var.apps : contains(["glitchtip", "chatwoot"], a)])
    error_message = "known apps only"
  }
}
`,
    "root/main.tf": `
locals {
  enabled = contains(var.apps, "chatwoot")
  bucket  = "projects/_/buckets/\${var.project}-vision-video"
  under   = "resource.name.startsWith(\\"\${local.bucket}/objects/\${join("/", ["raw", ""])}\\")"
}

resource "google_storage_bucket" "b" {
  name     = "b"
  location = "me-central1"
  lifecycle_rule {
    condition {
      age = 3
    }
    action {
      type = "Delete"
    }
  }
}

resource "google_project_iam_member" "run" {
  project = var.project
  role    = "roles/run.viewer"
  member  = "serviceAccount:x@p.iam.gserviceaccount.com"
  condition {
    title      = "jobs only"
    expression = "resource.name.endsWith(\\"/jobs/w\\") || resource.name.extract(\\"/jobs/{job}/\\") == \\"w\\" || resource.type == \\"run.googleapis.com/Job\\""
  }
}

resource "google_storage_bucket_iam_member" "raw" {
  bucket = "b"
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:x@p.iam.gserviceaccount.com"
  condition {
    title      = "raw only"
    expression = local.under
  }
}
`,
    "root/scripts/bootstrap.sh": [
      "#!/usr/bin/env bash",
      'CONDITION="assertion.repository == \\"academorix/x\\" && assertion.repository_owner == \\"academorix\\""',
      'gcloud iam workload-identity-pools providers create-oidc p --attribute-condition="$CONDITION"',
      'contains() { case "$1" in *"$2"*) return 0 ;; esac; return 1; }',
      `STATE_ONLY="expression=resource.name == \\"projects/_/buckets/s\\" || resource.name.startsWith(\\"projects/_/buckets/s/objects/x/\\"),title=state only"`,
      'gcloud projects add-iam-policy-binding p --member=m --role=r --condition="$STATE_ONLY" --quiet',
      "gcloud projects add-iam-policy-binding p --member=m --role=r --condition=None --quiet",
    ].join("\n"),
  });
  try {
    assert.deepEqual(offenders(t.root), []);
    const kinds = iamConditionSites(t.root).map((s) => `${s.file}:${s.line} ${s.kind}`);
    assert.deepEqual(kinds, [
      "root/main.tf:5 terraform CEL literal",
      "root/main.tf:27 terraform condition",
      "root/main.tf:37 terraform condition (reference)",
      "root/scripts/bootstrap.sh:5 gcloud --condition",
    ]);
  } finally {
    t.cleanup();
  }
});

test("rejectedFunctions: the IAM set passes, the rest is named", () => {
  assert.deepEqual(
    rejectedFunctions(
      'resource.name.startsWith("a") && resource.name.endsWith("b") || resource.name.extract("/x/{x}/") == "y" && request.time < timestamp("2027-01-01T00:00:00Z") && !(resource.type == "t")',
    ),
    [],
  );
  assert.deepEqual(rejectedFunctions('resource.name.contains("a")'), [".contains("]);
  assert.deepEqual(rejectedFunctions('resource.name.matches("^a")'), [".matches("]);
  assert.deepEqual(rejectedFunctions("size(resource.name) > 1"), ["size("]);
  assert.deepEqual(rejectedFunctions('resource.name.lowerAscii() == "a"'), [".lowerAscii("]);
});
