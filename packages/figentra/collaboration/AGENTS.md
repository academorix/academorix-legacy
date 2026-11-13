# @academorix/collaboration — agent rules

- No UI and no platform code. Transports are injected through the socket interface.
- A presence event carries the participant display name, user id and viewing or editing state. It
  never carries record content.
- Cursors and selections are never persisted. Only the live board document is stored, and by the
  owning service with row-level security.
- Access is decided on the server (the owner's read check). This package never decides who may join
  a session.
- Keep the rules (backoff, coalescing, limits) here, not in each app.
- Never import from `services/` or `apps/`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Participant display name, user id, viewing or editing state | presence messages in memory and on the socket; cache with a 30 s TTL (`presence/p/…`) | Shown only to members admitted to the same record |
| Live board document (Yjs update) | in memory in the session; stored by `studio.board_documents` (owning service) | May hold record content, so it is treated like the record |
| Cursors and selections | in memory only | Never persisted |
| Website shared draft (Yjs update, `site-doc.ts`) and the section id a member has selected | in memory in the session; stored by marketing `site_live_documents` (owning service, RLS) | The academy's public words and chosen record refs, as the draft; the selection is a section id only, never a cursor |
