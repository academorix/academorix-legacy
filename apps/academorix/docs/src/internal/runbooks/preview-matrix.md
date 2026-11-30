# Preview test matrix (backlog 11.8)

Run before every release that touches `apps/academorix/landing`, the console shell or a share route (inventory:
`apps/academorix/docs/src/internal/standards/share-surfaces.md`).

## 1. Automated OG fetch (staging, then prod)

```bash
node apps/academorix/landing/scripts/check-previews.mjs https://<host> [/path ...]
```

Fetches each URL with the WhatsApp, Facebook (also iMessage), Twitter/X, Slack, Telegram and LinkedIn
crawler user agents and checks `og:title`, `og:description`, `og:image` (absolute https, 200, `image/*`,
at most 600 KB), `og:url` and `twitter:card`. Defaults to `/`, `/ar`, `/ru`, `/pricing`, `/download`.
Add a live `/s/<token>`, invite and pay link to confirm brand-only cards (11.2).

## 2. Manual pass (paste the URL in each app, check the card)

| App      | Cache to clear first                                           | Check                                                |
| -------- | -------------------------------------------------------------- | ---------------------------------------------------- |
| WhatsApp | none; use a fresh `?v=<n>` suffix                              | image shows, title and description not truncated     |
| iMessage | none; send to a contact who never received the link            | rich card, not bare link                             |
| Telegram | message `@WebpageBot` with the URL                             | instant view not required, image shows               |
| Slack    | `/remind`-free: paste in a scratch channel                     | unfurl shows title, description, image               |
| LinkedIn | https://www.linkedin.com/post-inspector/                       | image at least 1200x627, no warnings                 |
| X        | paste in a draft post (card validator was retired)             | `summary_large_image` card                           |
| Facebook | https://developers.facebook.com/tools/debug/ (Scrape Again)    | no warnings, correct canonical                       |

Also check one `/ar` URL (RTL title) and one `/s/<token>` (minor: first name + last initial only).
Record the date, host and any failure in the release notes (`apps/academorix/docs/src/internal/release/`).
