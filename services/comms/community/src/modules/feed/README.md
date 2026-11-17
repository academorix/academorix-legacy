<!--
Academorix file contract:
Purpose: what the feed module of comms/community is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# feed

Posts, 24-hour stories, comments with one level of replies, emoji reactions, follows, blocks and rules acceptance for the academy's members-only community, with the read-time visibility, photo-consent, signed-media and name-masking rules, rate limits and fixed-wording notifications.

## What it holds

- models: 1 file
- services: 2 files

## Endpoints and permissions

The endpoints of this service are declared in the files at the service root (`api*.ts`, or the generated `api.ts`); see the service's `README.md` and `AGENTS.md`.

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Post / story text, author name, audience, tagged athlete ids | `posts` | pii / **safeguarding evidence** | members in the audience and the tagged child's guardians; removed items kept 7y (minor involved) / 2y; stories gone after 24 h |

| Photos (file slots), clip and replay references | `posts.media`, `live_sessions`; bytes in files / the video provider | pii (images of children) | photo consent required; derived EXIF-free copy, 5-minute signed URL; removed media purged after 30 days unless a report is open |

| Comment text, author name | `comments` | pii / **safeguarding evidence** | same audience as the item; no private replies; kept like posts |

| Reactions (member, emoji) | `reactions` | internal | counts shown, never who |

| Blocks, follows, story views, rules acceptance | `blocks`, `follows`, `story_views`, `rules_acceptances` | internal | the member's own; a story's view count to its poster only |

| Previous versions of an edited post (text, tagged athlete ids, state, who replaced it, when) | `post_versions` | pii / **safeguarding evidence** | the safeguarding lead only (oversight); a restrictive RLS policy refuses a read without `app.community_oversight` (set only by `communityOversightPost` and tenant erasure; review S4); deleted with the post, never before |

| Issued clip uploads (provider video id, uploader, issued / used, post) | `clip_uploads` | internal | binds a clip to its uploader and academy, once; unposted uploads deleted at the provider after a day and on erasure |
