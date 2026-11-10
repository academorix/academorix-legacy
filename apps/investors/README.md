# Investor deck — investors.academorix.com

The Academorix investor presentation (English at `/`, Arabic at `/ar/`), static HTML served from
Cloudflare Workers static assets. Not a workspace package: no build step here, no secrets, no
server code.

**Private.** The site sits behind Cloudflare Access (Zero Trust → Access controls → Applications →
"Academorix investor deck"): `@figentra.com` signs in with a one-time code; anyone else requests
access and a founder approves. `workers_dev` and preview URLs are off so Access cannot be bypassed,
and every response is `noindex` (`generated/_headers`, `robots.txt`).

| Step    | Command                                                                                            |
| ------- | -------------------------------------------------------------------------------------------------- |
| Build   | `bash apps/pitch/scripts/build-decks.sh` (content in `apps/pitch/deck`) — rewrites `generated/`       |
| PDFs    | `bash apps/pitch/scripts/build-decks.sh --pdf <dir>` — also fills `generated/pdf/` (git-ignored)      |
| Deploy  | `wrangler deploy` from this folder (owner; production)                                             |

`generated/pdf/` is not committed: export the PDFs before a deploy, or the deployed site loses them.

Personal data: the founders' names, titles, LinkedIn handles and portraits (team slide), with
their consent. Nothing else personal; demo screenshots are fictional.
