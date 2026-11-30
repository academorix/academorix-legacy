# site-sync — agent notes

- No database here: the shared draft belongs to marketing (`site_live_documents`). Never write
  marketing's tables; load, persist and re-admit through its internal endpoints, which merge.
- Load / persist / re-admit only from inside the stream handler (the member's AuthData rides
  along). Never move them onto a bare timer: it would run without a request context.
- The tenant is AuthData's (`tenantCaller()`); the document key is the tenant id. A frame never
  names a tenant or a site.
- Awareness is section level only: one section id the document has (`hasSection`), never a cursor,
  a caret or free text. Never add fields to an `aware` event.
- The site's Yjs shape lives in `@academorix/collaboration` (`site-doc.ts`); a site schema change
  that adds a per-language text property must add it to `SITE_TEXT_PROPS` there.
- Keep limits in `@academorix/collaboration` (`rules.ts`) so client and server agree.
- Logs carry the tenant id, sizes and codes only: never content, a problem text or a name.
- Everything here is behind `sites.coedit` (marketing checks it, with `sites.builder`, at open and
  every minute). Both are on everywhere from day 1 (owner, 15 Nov); an operator turns one off per
  academy or globally in Ops. With the flag off the Website editor never connects.

## PII

| Data | Where | Class | Notes |
| --- | --- | --- | --- |
| Shared draft content (the academy's public words, chosen record refs) | memory per instance; relay log (60 s) | public | the draft as 3a stores it; persisted only by marketing |
| Display name, user id, colour, selected section id | frames + relay log (60 s) | pii | admitted members of the same academy's draft only; never persisted |
