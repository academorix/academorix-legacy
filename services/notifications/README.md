# notifications

Intents → `shouldDeliver` (the recipient's preferences over the academy's defaults: channel
matrix, per-child pauses, quiet hours, instant / digest, mandatory categories) → an inbox row
(deduped on recipient + `dedupeKey`) and one delivery row per channel → sent now, at the end of
quiet hours, or in the daily digest. Failed deliveries retry on the domain's `RETRY_POLICY`
(1m → 5m → 30m → 2h, 5 attempts).

**Channels.** in-app (the inbox) · email via Resend (`ResendApiKey`; missing ⇒ logged redacted and
the delivery marked `skipped`) rendered from `@academorix/emails` (payment-due, payment-failed,
session-change, digest, announcement) · push via Expo (`ExpoAccessToken` optional; dead tokens
revoked) · SMS / WhatsApp stubs (`skipped`, unavailable in `CHANNEL_INFO`). Recipient email
addresses come from `identity.contacts` (internal, added for this service) at send time and are
never stored here.

| Endpoint                                                    | Method      | Path                                                                          | Gate                                                                |
| ----------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `notifications` / `notificationCounts`                      | GET         | `/notifications[/counts]`                                                     | self                                                                |
| `markNotifications`                                         | POST        | `/notifications/mark`                                                         | self (ids or "all")                                                 |
| `actOnNotification`                                         | POST        | `/notifications/:id/act`                                                      | self; Pay only navigates                                            |
| `notificationPreferences` / `updateNotificationPreferences` | GET / PATCH | `/notifications/preferences`                                                  | self; locked mandatory cells refuse                                 |
| `registerPushDevice`                                        | POST        | `/notifications/push-devices`                                                 | self; Expo token                                                    |
| `adminNotificationSettings` / `updateNotificationDefaults`  | GET / PATCH | `/notifications/admin/settings`                                               | console.access / notifications.settings.edit                        |
| `previewAudience` / `sendAnnouncement`                      | POST        | `/notifications/admin/audience/preview`, `/notifications/admin/announcements` | announcements.send                                                  |
| `adminDeliveryLog` / `retryDelivery`                        | GET / POST  | `/notifications/admin/deliveries[/:id/retry]`                                 | notifications.deliveries.retry                                      |
| `emitIntents`                                               | POST        | `/internal/notifications/intents`                                             | internal: safety, identity (tenant from AuthData)                   |
| `runDeliveries` / `runDigests`                              | POST        | `/internal/notifications/…`                                                   | internal (crons)                                                    |
| `sendTransactionalEmail`                                    | POST        | `/internal/notifications/transactional-email`                                 | internal: identity (verification / magic-link emails; no inbox row) |

**Events → intents.** `invoice-changed`, `refund-changed`, `wallet-credited` (commerce) →
payments; `session-changed` (scheduling) → schedule / rsvp for the athletes' guardians;
`attendance-submitted` → attendance.marked_absent; `offer-changed` (people) →
announcements.place_offer; `guardian-linked` keeps the `guardian_links` read model. Goals
(`goals.ts`): `goal-proposed` → the team's coaches; `goal-status-changed`, `goal-achieved`,
`goal-due-soon` → the athlete and guardians; `goal-cheered` → the athlete — all as
`progress.goal_updated` (a title and a link, never a number or a note). Categories
come from `@academorix/domain` (`NOTIFICATION_CATEGORIES`), so a new one (e.g. Documents & forms)
needs no change here beyond its producer.

**Announcements.** Audience = personas × scopes from iam grants (guardian / athlete grants sit on
the root), or team rosters (people) → guardians; recipients are resolved when sent or scheduled;
the deliveries cron releases scheduled ones.

Crons: `notifications-deliveries` (1 min: due / deferred / retries / scheduled announcements),
`notifications-digests` (15 min). Secrets: `ResendApiKey`, `ExpoAccessToken` (optional).
