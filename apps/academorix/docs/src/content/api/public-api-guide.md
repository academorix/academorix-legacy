Read an academy's data from your own tools, and connect AI assistants to Academorix. This document
lists only the public part of the API: the operations below. Internal, operator and special-category
endpoints (medical, safeguarding, documents, messages, payroll) are never part of it.

## Base URL

Call the API host of the academy's data region (the `servers` list). Today that is
`https://api.academorix.com` (United Arab Emirates).

## Authentication: academy API keys

Every operation takes an academy API key:

```http
Authorization: Bearer amx_...
```

- An owner or admin creates a key in the console: Settings, Roles and permissions, API keys. The
  secret is shown once, when the key is created.
- A key acts as the person who created it, inside that academy only. It never has more access than
  they have, and it stops working when they lose that access.
- A key can be narrowed to one part of the academy (a scope), to some permission groups, and to a
  date after which it stops working. A read key has every write refused (`api_key_read_only`).
- The academy comes from the key. Never send an academy or tenant id: no operation reads one. A
  filter such as `branchScopeId` only narrows the answer inside what the key may already see.
- Revoking a key stops everything that uses it at once.

## Writes

A write needs an `Idempotency-Key` header: 8 to 128 characters from `A-Za-z0-9_.:-`. Sending the
same key again answers the first result instead of writing twice. Use a new key for each new write.

## Errors

An error answers with an HTTP status and this body:

```json
{
  "code": "not_found",
  "message": "a human sentence",
  "details": { "fields": [{ "field": "code", "message": "webhook_endpoint_not_found" }] }
}
```

- `code` is the coarse code; the status follows it (400 `invalid_argument`, 401 `unauthenticated`,
  403 `permission_denied`, 404 `not_found`, 409 `aborted`, 429 `resource_exhausted`).
- The entry with `field: "code"` carries the stable code. Stable codes are snake_case and never
  renamed. Show the message for a code you don't know.
- `aborted` means the record changed since you read it: read it again, then retry.
- A record of another academy is always `not_found`, never `permission_denied`.

## Connecting an AI assistant: MCP and OAuth

> Not switched on in production yet. The MCP server and the OAuth server answer only where the
> switch-on is done (flags `ai.oauth` and `ai.mcp.server`); until then production answers 404.

Outside assistants (Claude, ChatGPT, Cursor, Codex) connect to the Academorix MCP server, not to the
REST operations below.

- **Server:** `https://mcp.academorix.com/mcp`, MCP streamable HTTP. One JSON-RPC message per
  `POST`; no server-sent stream and no sessions. Protocol versions `2025-11-25` and `2025-06-18`.
- **Discovery:** an unauthenticated request answers 401 with a `WWW-Authenticate` challenge that
  points at the protected resource metadata
  (`https://mcp.academorix.com/.well-known/oauth-protected-resource/mcp`, RFC 9728). It names the
  authorization server, `https://auth.academorix.com`, whose metadata is at
  `/.well-known/oauth-authorization-server` (RFC 8414).
- **Client:** register with dynamic client registration (`POST /oauth/register`, RFC 7591) or use a
  client ID metadata document. No key or secret goes into any configuration.
- **Authorization:** the authorization code flow with PKCE (`S256` only) and the `resource`
  parameter set to the MCP server's address (RFC 8707). The person signs in, sees the academy, and
  chooses the scopes on the consent screen. Refresh tokens rotate; a refresh token used twice ends
  its whole family.
- **Scopes:** `family.read`, `family.book`, `schedule.read`, `attendance.write`, `people.read`,
  `finance.read`, `finance.remind`, `reports.read`, `drafts.write`, `help.read` (see the
  `academorixOAuth` security scheme). Paying, refunds, permissions, exports, mass messages and
  deletes are never scopes. A tool that changes something runs only after the person approves it.
- **Tokens:** a token is issued for the MCP server only and every other part of the API refuses it.
  A grant lasts 90 days at most (an academy's AI policy can shorten it). It ends when the person
  revokes it, leaves the academy, or the academy turns AI off. Revoke a token at `POST /oauth/revoke`
  (RFC 7009).

Step-by-step setup for each assistant comes to the Help Centre with the switch-on:
https://help.academorix.com

## Compatibility

An operation listed here is not removed and does not change its method, path or authentication
without notice. New operations, optional request fields and new response fields can appear at any
time: ignore fields you don't know.
