# Messaging

Messaging rules (M10) under the safeguarding rules in `safety/messaging.ts`: threads between staff
and guardians or adult athletes (`threads.ts`), chat features on top of them (reactions, replies,
edits that keep every revision as evidence, per-member pin and archive, in `chat.ts`), per-thread
mute that never hides a message and never mutes a guardian copy on a staff and minor thread
(`mute.ts`), and link previews, pure rules only (`links.ts`). The fetch lives in
`services/comms/messaging`.
