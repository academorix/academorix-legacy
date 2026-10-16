# 0011 — Infrastructure roots live in this repository, consuming platform modules by pinned ref

- Status: Accepted
- Date: 2026-10-16
- Deciders: the owner (platform split of 2026-10-16: the platform becomes generic, academorix-specific material
  moves to the product repository, `figentra` stays only the platform namespace)
- Builds on: the platform's ADR-0009 (Terraform CI/CD, provider mirror), ADR-0008 (store records adopted, never
  created) and ADR-0015 (one root per environment, one AWS account per product)

## Context

The Terraform roots for academorix (`stacks/academorix/{development,staging,production}`), their bootstrap inputs
and the academorix runbooks (store enrolment, Cloudflare inventory, the v2 upgrade) were written inside the platform
repository `figentra/enterprise-ci-cd`, next to the generic modules. That put one product's facts in the platform:
its bundle id, its App Store Connect app id, its EAS project id, its Cloudflare resource ids. The platform now
becomes generic (its example product is `acme`), and a product repository should own what only that product knows.

Two constraints decide the shape:

- the platform's `figentra export --terraform <product>` path and `terraform.yml` assume `terraform/stacks/<product>/<env>`
  and a committed `terraform/stacks/<product>/export.json`, so the same path must exist here;
- the platform's providers are installed only from a per-product S3 filesystem mirror filled from the roots' lock
  files, and the AWS roles trust a GitHub OIDC subject built from the repository name.

## Decision

1. **The roots live here**, at `terraform/stacks/academorix/<env>`, with their provider lock files. The directory
   is still the selection (one root per environment). `terraform/bootstrap/academorix.tfvars` holds the
   non-secret inputs of the platform's bootstrap for the academorix account.
2. **Modules come from the platform at a pinned commit.** Every `module` source is
   `git::https://github.com/figentra/enterprise-ci-cd.git//terraform/<path>?ref=<full commit SHA>`: the shared
   `stacks/_product` body and the store modules (`apple/*`, `googleplay/*`, `expo/*`). The ref is an immutable
   SHA, never a branch or floating tag, and every block carries the same one. The pin moves in one pull request
   together with `.github/workflows/terraform.yml`'s `uses:` ref (current pin `9d4f8f095ceb6d528ce8b06c83cd1593a15ff547`).
3. **Lock files and the mirror move together.** The lock files were copied from the platform at the pin; a change
   to either is incomplete until the platform's provider mirror is refreshed from `main`.
4. **The OIDC subject changes.** The platform's roles trust `repo:<github_org>/<github_repo>:environment:<env>`
   with the platform's own repository as default. For academorix it becomes
   `repo:figentra/academorix:environment:<env>`: the platform's bootstrap must be **re-applied with
   `github_repo = "academorix"` before the first plan or apply** of any root here. Until then no root can authenticate.
5. **The pipeline stays the platform's.** `.github/workflows/terraform.yml` is a thin caller of the platform's reusable workflow at the
   same SHA. It cannot run the real plan jobs until platform task DEC-4 makes that workflow callable from a product
   repository (checking out the platform for its scripts, exposing the apply inputs); input names may change then.
   Policy is the platform's `policy/policy.yaml`; this repository cannot relax it.
6. **The export artifact is generated here.** `figentra export --terraform academorix` from this repository's
   catalog writes `terraform/stacks/academorix/export.json`; the platform's copy is a test fixture and is not used.
7. **Reviews.** `.github/CODEOWNERS` covers `terraform/`, `policy.yaml`, `figentra.yaml` and `.github/`. One owner today; a second is pending.

## Consequences

- The platform no longer carries academorix literals; academorix controls when it takes a platform change (it bumps the pin).
- A bug in a platform module reaches academorix only through a deliberate pin bump, reviewed here; the cost is that fixes are not automatic.
- `terraform init` here needs read access to the private platform repository.
- Until DEC-4 lands and the bootstrap is re-applied, the Terraform workflow is a placeholder and nothing is planned or applied from here.
  The roots are statically valid (`terraform fmt` and `terraform init -backend=false && terraform validate` pass for all three).
- The platform's tests that referenced `stacks/academorix` use their own fixtures and are unaffected.

## Revival trigger

Move a root back into the platform, or publish the modules as tagged releases and pin a tag, if two products need to
change a shared module in lockstep more often than once a quarter, or if pin bumps stop being reviewed.
