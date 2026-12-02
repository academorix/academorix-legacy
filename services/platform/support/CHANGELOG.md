# platform/support

## Unreleased

- ACA-3116: account erasure removes the member's support requests in every academy, with every message and file request on them, and clears their messages on other requests (name "Deleted user", empty body, no file refs) and their assignee / sender links (`support-tickets-account-erased`, audit `support_member.erased`, counts only). Every user-id column now has an erasure rule, checked against the migrations.
- ACA-757: `GET /public/console-content` (sign-in slides) and `GET /support/whats-new` (What's new notes) read the Studio's `signInSlide` / `whatsNewNote` documents over Sanity's public CDN, behind the platform flag `console.content.sanity` (off in production).
- File added (repo layout, Window B)
