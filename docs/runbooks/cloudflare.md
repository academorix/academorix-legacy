# Cloudflare: the academorix account inventory and import notes

- Purpose: what exists in academorix's Cloudflare account, who owns each item, why none of it is imported into Terraform yet, and what a human must
  read and add before it can be. Moved from the platform's `docs/runbooks/cloudflare-import.md` (sections 2.2 and 3, with the academorix rows of
  its sections 2.3 and 6); the platform keeps the Figentra account and the generic import procedure.
- Scope: the Cloudflare account `Academorix` and its zone `academorix.com`; the Terraform roots in
  [`terraform/stacks/academorix/`](../../terraform/README.md).
- Owner: release-operations. A **human** runs every step that needs a token: it needs live credentials and writes state.
- Secrets: none in this file. Account and resource ids are identifiers. Any command that needs a token gets it inside `infisical run`; nothing here
  prints, exports or stores one.
- Read on **2026-10-15**, read-only, by an agent with no API token (`wrangler` 4.130.0 under its existing OAuth login, public `dig` and `curl -I`).

## 1. Account

| Account | Account id | Owner | Zone (public NS) |
| --- | --- | --- | --- |
| Academorix | `8c6048c0174bc3ae148c88792e7db5a9` | academorix | `academorix.com` (`donald` and `paloma` `.ns.cloudflare.com`), account not confirmed |

Not read, needs a human with a token (section 4): the zone id, the full DNS record set (so record counts by type), the full list of Workers (wrangler has
no list command; the names below come from the apps' `wrangler.jsonc`), Worker routes and custom-domain ids.

## 2. Inventory

Owner rule: everything here is **academorix**. Wrangler owns each Worker script (platform ADR-0010 hosts web on Workers).

| Kind | Name | Id | Bound by |
| --- | --- | --- | --- |
| KV | `academorix-web-cache` | `aea14efc433e477fad1a4a5ba1622eae` | `academorix-web` (`NEXT_INC_CACHE_KV`) |
| KV | `academorix-web-staging-cache` | `f40ff087b5df46ca9852ea7e0edfb486` | `academorix-web-staging` |
| D1 | `academorix-web-tags` | `13e32cb9-03b6-4ac8-b3d6-729d4da4f613` | `academorix-web` (`NEXT_TAG_CACHE_D1`) |
| D1 | `academorix-web-staging-tags` | `58c22879-777b-4cb1-a1a7-f03a275e3092` | `academorix-web-staging` |
| R2 | **R2 is not enabled on the account** | | |
| Queues, Pages, Turnstile | none | | |
| Worker | `academorix-web`, `academorix-web-staging`, `academorix-console`, `academorix-console-staging`, `academorix-pitch` | | wrangler |
| Custom domain | `academorix.com`, `www.academorix.com` to `academorix-web` | ids unread | `apps/web/wrangler.jsonc` |
| Custom domain | `staging.academorix.com` to `academorix-web-staging` | id unread | |
| Custom domain | `console.academorix.com` to `academorix-console`; `staging.console.academorix.com` to `academorix-console-staging` | ids unread | `apps/console/wrangler.jsonc` |
| Custom domain | `pitch.academorix.com` to `academorix-pitch` | id unread | `apps/pitch/wrangler.jsonc` |

Workers for Platforms (dispatch namespaces) is not enabled.

### DNS observed from public resolvers (not a full record set)

| Name | Type observed | Points at / value |
| --- | --- | --- |
| apex, `www`, `staging`, `console`, `staging.console`, `pitch` | A/AAAA (proxied) | Worker custom domains |
| apex | TXT | `google-site-verification=...` |
| `_dmarc` | TXT | `v=DMARC1; p=none; rua=mailto:hello@academorix.com; adkim=r; aspf=r` |
| `api` | CNAME, DNS-only | `custom-domain.encr.app` (Encore Cloud) |
| `status` | CNAME, DNS-only | `statuspage.betteruptime.com` |
| `resend._domainkey` | TXT | Resend DKIM |
| `send` | CNAME | `send.forge.rmta.net` |

Record counts by type: **unknown until section 4 runs**; public DNS cannot enumerate a zone.

## 3. Why these are listed, not imported

`stacks/academorix/<env>` creates Cloudflare resources only through the platform's `stacks/_product` body, keyed by the export input key
(`module.product.module.kv["<member>_infra-cloudflare_<env>_<name>"]...`). An `import` block in a root would be wrong today, for three reasons:

1. **No export declares them.** `academorix-web`'s manifest has `infra-dns` but no `infra-cloudflare` KV or D1 inputs, and
   `terraform/stacks/academorix/export.json` is not committed (REMAINING-TASKS 6.16). With no matching instance in config an import block fails the plan.
2. **Names would force a rename.** The platform's fixture export carries one name for every environment (`academorix-web-tags`), while staging's live
   database is `academorix-web-staging-tags`. Adopting it under the exported name is a replace, which the module's `prevent_destroy` stops. The manifest must
   emit the per-environment name first.
3. **Worker custom domains have no home.** `_product` has no `cloudflare_workers_custom_domain` call, and the platform's ADR-0015 records that
   `cap-custom-domains` implements no `terraform()`. Worse, the `infra-dns` hosts `academorix.com`, `www...`, `staging...` are Worker custom domains, whose
   DNS records Cloudflare creates and owns; a `cloudflare_dns_record` for the same name collides on first apply.

When the manifests declare the four bindings with per-environment names, add to the environment root (the key shown is the fixture's format; use the real key
from `export.json`):

```hcl
import {
  to = module.product.module.kv["academorix-web_infra-cloudflare_production_academorix-web-cache"].cloudflare_workers_kv_namespace.this
  id = "8c6048c0174bc3ae148c88792e7db5a9/aea14efc433e477fad1a4a5ba1622eae"
}
# staging KV: id .../f40ff087b5df46ca9852ea7e0edfb486
# D1 (cloudflare_d1_database.this): production .../13e32cb9-03b6-4ac8-b3d6-729d4da4f613,
#                                    staging    .../58c22879-777b-4cb1-a1a7-f03a275e3092
```

## 4. What a human must read

`cf-terraforming` needs a token with **Zone:Read, DNS:Read, Workers Scripts:Read, Workers Routes:Read** on the account. Use the `/ci/academorix` token if it
has those scopes; otherwise create a short-lived read-only token, add it to Infisical, use it only through `infisical run`, and revoke it afterwards. Never
paste it into a shell.

```sh
brew install cloudflare/cloudflare/cf-terraforming
infisical login

infisical run --projectId <academorix project id> --env prod --path /ci/academorix -- \
  cf-terraforming import --resource-type cloudflare_zone --account 8c6048c0174bc3ae148c88792e7db5a9 --modern-import-block

# Per zone: records as config, then as import blocks; count by type from the generated config.
infisical run ... -- cf-terraforming generate --resource-type cloudflare_dns_record --zone <zone id> > dns.academorix.tf
infisical run ... -- cf-terraforming import   --resource-type cloudflare_dns_record --zone <zone id> --modern-import-block > dns.academorix.imports.tf
grep -h '^\s*type\s*=' dns.academorix.tf | sort | uniq -c

# Worker custom domains, routes and the full Worker list.
infisical run ... -- cf-terraforming import --resource-type cloudflare_workers_custom_domain --account 8c6048c0174bc3ae148c88792e7db5a9 --modern-import-block
infisical run ... -- cf-terraforming generate --resource-type cloudflare_workers_route --zone <zone id>
infisical run ... -- cf-terraforming generate --resource-type cloudflare_workers_script --account 8c6048c0174bc3ae148c88792e7db5a9 | grep '^resource'
```

Then fill the "unread" cells and the record counts above. Drop any generated record for a Worker custom-domain hostname (Cloudflare manages it). Scrub
generated HCL for anything secret before committing (TXT verification strings and DKIM public keys are fine; tokens never).

## 5. Import procedure (human, per root)

The platform's generic procedure applies (its `docs/runbooks/cloudflare-import.md` section 5), with this repository's roots: `development`, then `staging`, then
`production`, smallest blast radius first.

1. Prerequisite: the AWS account bootstrap re-applied with `github_repo = "academorix"` (REMAINING-TASKS 6.13); the roots then init with `-backend-config`
   from the bootstrap outputs. All inside `infisical run`.
2. Expect `Plan: N to import, 0 to add, 0 to change, 0 to destroy.` **Anything to add, change or destroy: stop, do not apply.** Align the module input so the
   config matches what exists, then re-plan.
3. Apply the saved plan; plan again; done when it prints `No changes. Your infrastructure matches the configuration.` Record the tail below.
4. Follow-up pull request: delete the root's `imports.tf`.

An import changes state only, never Cloudflare; undo with `terraform state rm '<address>'`. Every adopted module carries `prevent_destroy`.

## 6. DNS hygiene findings (reported, not fixed)

| # | Host | Finding | Suggested fix |
| - | --- | --- | --- |
| 1 | `academorix.com` apex | **No SPF at the apex** and no MX: the apex does not send mail but nothing says so | Publish null SPF `v=spf1 -all` |
| 2 | `_dmarc` | `rua=mailto:hello@academorix.com`, but the zone has **no MX**, so aggregate reports cannot be delivered; `p=none` is monitoring only | Point `rua` at a mailbox that receives mail; move to `quarantine` once reports are clean (also REMAINING-TASKS 1.15) |
| 3 | zone | **No DNSSEC** (no DS at the parent) and **no CAA** records | Enable DNSSEC and add the DS at the registrar; add CAA for the CAs in use |
| 4 | `send.academorix.com` | A **CNAME** to `send.forge.rmta.net` at the Resend return-path name; Resend's documented setup is an MX plus SPF TXT there | Verify in the Resend dashboard that the domain shows verified |
| 5 | `infra-dns` hosts | Records declared for hosts that are Worker custom domains will collide with the Cloudflare-managed record (section 3.3) | Emit `cloudflare_workers_custom_domain` for those hosts instead of `infra-dns` |

Every Worker host is proxied; `api` and `status` are DNS-only to third parties, which is correct for hosts whose TLS the third party terminates.

## 7. Evidence

| Root | Imported | Final plan tail | Date | By |
| --- | --- | --- | --- | --- |
| `academorix/development` | | _pending_ | | |
| `academorix/staging` | | _pending_ | | |
| `academorix/production` | | _pending_ | | |
