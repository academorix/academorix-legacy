<!--
Academorix file contract:
Purpose: what the messaging module of comms/messaging is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# messaging

Threads between staff and families under the safeguarding rules (guardian copy on staff and under-18 threads, no family-to-family threads, no staff delete, 7y/2y retention purge) with broadcasts, groups, reactions, edits, read and delivery marks, voice notes, link previews, search, a real-time stream, and report message to a safety concern.

## What it holds

- actions: 5 files
- queries: 1 file
- events: 1 file
- listeners: 3 files
- services: 2 files
- functions: 1 file

## Endpoints and permissions

| Endpoint | Kind | Request | Permission |
|---|---|---|---|
| `account-export` | action |  |  |
| `demo-data` | action |  |  |
| `demo-purge` | action |  |  |
| `reports-feed` | action |  |  |
| `thread-access` | action |  |  |
| `messaging-stream` | query |  |  |

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Message bodies, attachment metadata                                               | `messages`                                                                                          | pii / **safeguarding evidence** | kept 7y (minor) / 2y; no edits                                                                                                                                                        |

| Member names, read and delivery marks                                             | `thread_members` (`last_read_at`, `delivered_at`)                                                   | pii                             |                                                                                                                                                                                       |

| Reports (+ safety concern reference)                                              | `message_reports`                                                                                   | **special** (safeguarding)      | the reporter can't read the case                                                                                                                                                      |

| Hidden-for markers                                                                | `message_hidden`                                                                                    | internal                        |                                                                                                                                                                                       |

| Edit revisions (bodies)                                                           | `message_edits`                                                                                     | pii / **safeguarding evidence** | append-only; original kept on `messages`; oversight sees all; purged with the message                                                                                                 |

| Reactions (member, emoji)                                                         | `message_reactions`                                                                                 | internal                        | thread members only; purged with the message                                                                                                                                          |

| First-read times (message, reader, time) — row 2.20                               | `message_reads`                                                                                     | internal                        | written when a member opens a thread; never the sender; purged with the message; reports get medians of seconds only (`/internal/messaging/reports/engagement`), never a body or name |

| Pin / archive marks                                                               | `thread_members`                                                                                    | internal                        | the member's own view only                                                                                                                                                            |

| Link previews (URL as typed, page title / description / site name, image file id) | `message_links`                                                                                     | pii (the URL came from a body)  | RLS ENABLE + FORCE; thread members only; purged with the message (image file too)                                                                                                     |

| Link preview text per academy + URL hash                                          | cache (`messaging/unfurl/:tenant/:hash`, 24 h)                                                      | internal                        | the page's public text and the URL; never who shared it                                                                                                                               |

| Voice notes                                                                       | `messages.attachments` + `services/platform/files` (`purpose = message`, audio, `duration_seconds`) | pii / **safeguarding evidence** | private bucket, signed URLs, scan-gated; never in a notification                                                                                                                      |

| Thread/message ids, timestamps                                                    | cache (`messaging/seq/…`, `messaging/log/…`, 60 s TTL); frames                                      | internal                        | ids only; sent only to thread members                                                                                                                                                 |

| Account data export part (spec 057 V.30)                                          | `account-export.ts` (`POST /internal/messaging/account-export`)                                     | pii / **safeguarding evidence** | identity job only; the member's own threads and messages, attachments by name / type / size only; nothing stored, no body in the audit                                                |
