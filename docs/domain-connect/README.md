# Domain Connect template for custom domains

`academorix.com.custom-domain.json` is the Domain Connect template (providerId `academorix.com`,
serviceId `custom-domain`) for the two DNS records Settings → Domains already asks for:

- `TXT _academorix.<host>` = `academorix-verify=<token>` (ownership),
- `CNAME <host>` → the Academorix target (routing).

The apply URL is built by `services/platform/tenancy/domain-connect.ts` (synchronous flow, no
signature: no key of ours is involved). A human submits the template to each provider (the
Domain-Connect/Templates repository on GitHub). Until a provider accepts it, its apply URL does
not work, so the console offers one-click setup only for providers listed in the platform setting
`domains.connect.providers` (empty by default). Add a provider's discovery host (the value of its
`_domainconnect` TXT record, for example `domainconnect.api.<provider>.com`) once it has accepted
the template. Manual records are always shown beside the offer.

`domain-connect.test.ts` reads the template and checks it against the records the service asks for.
