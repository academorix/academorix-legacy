# infra

Everything that builds cloud resources, in one tree (moved here by ACA-2841; owner-confirmed 29 Nov 2026).

```
infra/
  modules/{aws,gcp,cloudflare}/<name>/   reusable Terraform modules (main.tf variables.tf outputs.tf versions.tf README.md)
  stacks/<product>/<name>/               what is applied: academorix/{app,vision,edge,platform}, figentra/ops
  bootstrap/{aws,gcp,cloudflare}/        the owner's one-time set-up (state bucket, identity pools, CDK policies)
  policies/                              plan checks (README: region pinning, required tags, no public buckets)
```

## Rules

- **Moves never change state.** A backend file (`envs/<env>.tfbackend`) keeps its content, so state keys stay. Every
  resource keeps its name: a rename creates a new resource and loses data. A module call keeps its label, so no
  `moved {}` block is needed.
- **Plan and apply go through CI** (`.github/workflows/infra-gcp.yml`, `infra-gcp-vision.yml`, `infra-platform.yml`), never from a laptop.
  Locally, only `terraform fmt -check` and `terraform validate` after `terraform init -backend=false`.
- **Naming and tags:** resource names carry the product and environment; every taggable resource has `product`, `env` and `owner` labels.
- **Check the tree:** `pnpm academorix structure infra --check` compares the resource inventory (every Terraform address, every CDK stack,
  every backend file) with the plan taken before the move.
- Chatwoot is cancelled but its module (`modules/gcp/chatwoot`) is kept: deleting it from code could destroy deployed
  resources on the next apply. Removing it needs its own owner-approved plan.
