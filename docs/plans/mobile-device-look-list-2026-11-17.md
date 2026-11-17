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
