# terraform/ — academorix infrastructure roots

- Purpose: the Terraform roots of academorix — one per environment — and the bootstrap inputs of its AWS account.
  The reusable modules, the shared `_product` body, the CI scripts and the policy live in the platform
  repository (`figentra/enterprise-ci-cd`); these roots consume them at a pinned commit. Decision:
  [ADR 0011](../docs/adr/0011-infra-roots-in-repo.md).
- Scope: `terraform/stacks/academorix/{development,staging,production}` and `terraform/bootstrap/academorix.tfvars`.
- Owner: release-operations (platform); the product owner reviews every change here (`.github/CODEOWNERS`).
- Secrets: none. No value in any file here; a root reads its tokens from Infisical `/ci` and AWS from the OIDC role
  the job assumes.

## Layout

```text
terraform/
  bootstrap/academorix.tfvars          inputs of the platform's terraform/bootstrap for the academorix account
  stacks/academorix/<env>/             one root per environment (the directory is the selection)
    main.tf                            calls the platform's stacks/_product (+ the store modules, production only)
    backend.tf providers.tf versions.tf variables.tf outputs.tf
    imports.tf                         production only: adopt the existing store records
    .terraform.lock.hcl                provider lock — see "Provider locks"
  stacks/academorix/export.json        NOT committed yet — see "The export artifact"
```

## Module sources are pinned to a platform commit

Every `module` block in `main.tf` is

```text
git::https://github.com/figentra/enterprise-ci-cd.git//terraform/<path>?ref=<full commit SHA>
```

The ref is an immutable SHA, never a branch or a floating tag, and **every block carries the same one**: a root
that mixes platform commits is a root nobody can reason about. Current pin: `9d4f8f095ceb6d528ce8b06c83cd1593a15ff547`
(the platform's `integration/prod-ready` on 2026-10-16). To move it, change the SHA in all of these together, in one
pull request, together with `.github/workflows/terraform.yml`'s `uses:` ref:

```sh
grep -rln '9d4f8f095ceb6d528ce8b06c83cd1593a15ff547' terraform .github   # every place the pin lives
```

The platform repository is private; `terraform init` needs read access to it (a developer's own git credentials; in
CI, the workflow's token once the platform's workflow can be called from here — see the header of
`.github/workflows/terraform.yml`).

## Provider locks

`.terraform.lock.hcl` in each root was copied from the platform at the pinned commit and must stay equal to the
platform's mirror: the platform's CI installs providers only from the per-product S3 filesystem mirror it fills
from the lock files' versions and hashes (ADR-0009 §2). So a lock change here is **not** complete until the mirror
is refreshed (the platform's `terraform.yml` `mirror` mode, run from its `main`), and a platform pin bump must
bring the platform's lock files with it. Never run `terraform init -upgrade` and commit the result on its own.

## The export artifact

The roots read `stacks/academorix/export.json` (`export_file = ../export.json` in CI), which is **generated, not
written**: `figentra export --terraform academorix`, run from this repository's root with the platform's CLI, reads
`figentra.yaml` and the members' manifests and writes it. It is not committed in this change: the platform's copy
(`tests/fixtures/terraform/academorix.export.json`) is a test fixture and must not be used as the real one. Until it
is committed, the platform's workflow skips the real plan with a notice, and `terraform validate` needs none.

## Static checks, and what is not run here

```sh
terraform fmt -recursive -check terraform
cd terraform/stacks/academorix/<env> && terraform init -backend=false && terraform validate
```

Never `plan` or `apply` from a laptop: both run in the platform's workflow, through the OIDC roles, behind the
GitHub environments listed in [`docs/runbooks/platform-v2-upgrade.md`](../docs/runbooks/platform-v2-upgrade.md) §5.
Store enrolment (Apple, Google, Expo) is in [`docs/runbooks/store-bootstrap.md`](../docs/runbooks/store-bootstrap.md);
the Cloudflare inventory is in [`docs/runbooks/cloudflare.md`](../docs/runbooks/cloudflare.md).
