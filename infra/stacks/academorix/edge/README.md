# infra/stacks/academorix/edge

Reserved for the edge (Cloudflare) as code: zones, routes, rules. Empty until Cloudflare-as-code lands (today the edge is
configured by `pnpm academorix deploy cf-edge-routes` and `deploy cf-host-routes`, and the Workers' `wrangler.jsonc`).
No Terraform lives here yet.
