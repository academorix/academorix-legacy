# Linear OAuth application — field values

Linear → Settings → API → OAuth applications → **New OAuth application**. Then run
`packages/academorix/cli/src/core/scripts/bots/register.sh linear` (it asks for the client ID and secret; it never stores the secret).

| Field | Value |
| --- | --- |
| Application name | `Figentra Bot` |
| Developer name | `Figentra` |
| Developer URL | `https://figentra.com` |
| Description | `Comments and issues from Figentra agents (Academorix, Figentra, Retail OS, Legal OS).` |
| Callback URLs | `http://localhost:8787/callback` |
| Application icon | upload `https://figentra.com/apple-touch-icon.png` (save it first) |
| Public | off (this workspace only) |
| Client credentials | off (the design uses the authorization-code flow) |
| Webhooks | off |

`register.sh linear` requests `actor=app` with scopes `read,write,issues:create,comments:create`. With
`actor=app`, figbot's `createAsUser` and `displayIconUrl` show each product's name and icon on comments
and issues, under the "Figentra Bot" app.
