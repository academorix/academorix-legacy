# Domain Connect template for custom domains

`academorix.com.custom-domain.json` is the Domain Connect template (providerId `academorix.com`,
serviceId `custom-domain`) for the two DNS records Settings → Domains already asks for:

- `TXT _academorix.<host>` = `academorix-verify=<token>` (ownership),
- `CNAME <host>` → the Academorix target (routing).

The apply URL is built by `services/platform/identity/tenancy/src/modules/domain/actions/domain-connect.action.ts` (synchronous flow, no
signature: no key of ours is involved). A human submits the template to each provider (the
Domain-Connect/Templates repository on GitHub). Until a provider accepts it, its apply URL does
not work, so the console offers one-click setup only for providers listed in the platform setting
`domains.connect.providers` (empty by default). Add a provider's discovery host (the value of its
`_domainconnect` TXT record, for example `domainconnect.api.<provider>.com`) once it has accepted
the template. Manual records are always shown beside the offer.

`domain-connect.test.ts` reads the template and checks it against the records the service asks for.

## Where custom domains live

Custom domains belong to the platform, not to one product (lead ruling 19 Nov 2026, PL-8k /
ACA-1026). The hostnames, their checks, this template and the tables stay in
`services/platform/identity/tenancy` when the products separate. The academy website (Sites) and any later
product that serves an academy's host read them as a client through
`services/platform/identity/tenancy/src/modules/domain/services/domain-lookup.service.ts`: which academy owns a verified host, and which verified
hosts an academy has, each for one purpose (`console` or `website`).
