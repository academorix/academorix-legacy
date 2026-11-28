# Mobile: what needs a look on a device (17 Nov 2026)

The sweep and the night batch changed markup, press feedback and error states without a simulator on the box. Each line is one thing to look at, in light and dark, English and Arabic (mirrored), on iOS first and Android where noted. Nothing here is a known fault: these are the places a change of markup could look or feel different.

## Form frames (FormScreen, 22 screens)
- Keyboard: a field near the bottom stays clear on iOS and Android: pay-split, refund, medical-edit, report-incident, desk register and payment, cases/[id] (100 pt offset).
- The assess sheet: the head and the Save bar stay pinned, Save rides above the keyboard.
- Short forms do not rubber-band; expense-new and cases/[id] still pull to refresh.
- The tone glow sits at the top edge behind the first block; register.glow takes the child's sport tone. Seven decorative `*.glow` test ids were dropped from the frames.

## Tab stacks and sheets
- One tab per persona: the family home header is hidden and the lockup shows; a titled tab shows the large title and the toolbar (AI mark and avatar); athlete goals: a goal opened has a blank title in the header font (also Arabic); coach today: no native header on home, "Week" without the toolbar; staff inbox: title only, staff me: toolbar.
- A sheet from each layout: forgot-password, community/comments (undimmed detent), athlete/[id], desk payment and register (small title), private-sessions/new (native header), security/add-passkey (no title).

## Press feedback (PressableScale, active:opacity-70)
- Header actions, the profile avatar and the assistant button (Android toolbar branches), the section action, the glass FAB: a press shows the dip; labels read as before.
- Messages: a long press on a bubble still opens the actions when the finger lands on an image, link card or voice button inside it; the mic starts a recording and looks disabled while pending; VoiceOver still announces busy on the play button.
- Community: rows in the audience picker, report and the compose tag list scale inside bordered cards (dividers do not jump); disabled tag rows keep a disabled look; inactive feed tabs still read as inactive while pressed; the zero-reaction summary pill looks disabled; the live card scales over its media; follow-avatar still takes taps through its hit slop.
- Calm screens (medical card contacts, signature clear, QR close, the verify radio): a pressed state, no scale.
- Shared lists: scope chip, scope list, tenant list and the field chip show the dip; the tenant list keeps its disabled look while switching.

## Failed loads (QueryState)
- Force a failed load on a pilot screen (home, today, schedule, messages, notifications, attendance, front desk, progress, staff inbox): the title names what did not load (en, ar, ru).
- No connection: the offline state shows "Check your connection, then try again." and Try again. A server failure shows "Something went wrong on our side. Try again in a moment." and Try again.
- Not allowed and not found: the "You don't have access to this." / "This is no longer available." text, no Try again, a Go back button that returns (or goes home when there is nothing to go back to).

## Video (coach)
- The review row on the fixture and the match summary; the confirm-number block (read number with its score, the by-number line, "Confirm <name>"); the reel approval row ("N people blurred", "Kept until <date>").

## Pilot-flow states, rounds 1 to 3 (offline guards are inert until the connection state is wired: force `onlineManager.setOnline(false)` in a debug build to see them)
- Failed loads: force an error on one screen per area (home, today, schedule, messages, attendance, desk, safety, payments, family and child, coach roster and notes, athlete, notifications, community, development and match, studio, facilities, help and AI, wallet, orders, medical, documents, cases) and check the title names what did not load, the description fits the kind (no connection, server, not allowed, gone), Try again appears only for the first two, and Go back works for the last two; en, ar (mirrored) and ru title lengths.
- Never an empty or normal-looking state when the read failed: career timeline, coach notes, athlete next-up and goals, awards, match log and live score ("Updated HH:mm, trying again"), lineup squad, facilities availability and bookings, AI usage and conversations, payments History, desk payment lists, pickup board, message search, moderation queue, post edit.
- Offline lines and disabled buttons (with the line): check-in rows, gate, register, payments (Pay, pay link, wallet credit, PDF, autopay, default, remove, Add card), safeguarding (stage, verify, sign-off, concern and incident Send; the emergency answers stay ENABLED), messages (attach, record, new thread, report), community (report, moderation, rules, blocked), match and development writes, studio saves, extras and packs, AI and help sends.
- 44 pt: Section action, family RSVP buttons, booking buttons, desk walk-in buttons, trial buttons, goal actions, scorer buttons, AI icon buttons, event-map and studio tool rows.
- Arabic and mixed text: member-written text in notifications, goals, notes, plans, community posts and comments, studio, wearables; report text direction in the match summary.
- Special cases: the support chat WebView error and retry; the Me screen academy placeholder; push primer Turn on while offline; iOS action menu with a disabled entry (community post menu).
