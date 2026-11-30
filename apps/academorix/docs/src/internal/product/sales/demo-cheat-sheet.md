# Demo cheat sheet

A 20-minute walkthrough of the demo academy for a prospect. Accounts and data:
`apps/academorix/docs/src/internal/standards/DEMO-ACCOUNTS.md`. The password is in Infisical (`DemoAccountPassword`) — never write it on
this sheet, in a chat or on a slide. The demo world is fictional; say so at the start.

**Before the call:** open the console (`staging.console.academorix.com`) in one browser profile and
the app (EAS preview build) on a phone. Sign in as Reem (owner) and Sara (guardian). Check that
today's sessions show — if not, ask engineering to re-seed staging (`apps/academorix/docs/src/internal/runbooks/staging.md`).

## The academy you're showing

Elite Sports Academy, Dubai: 2 branches, several squads across football, swimming and tennis,
about 40 athletes. A second academy, Ace Tennis Club, shows that one person can work at two
academies.

## Run of show

| Min | Sign in as | Show | Say |
| --- | --- | --- | --- |
| 0–2 | Reem — owner, console | Dashboard: today's sessions, attendance, overdue invoices | "This is your morning in one screen." |
| 2–5 | Reem | Athletes → Import: download the template, upload a filled one, show the dry-run report | "Send us your spreadsheet; nothing is created until every row is valid." |
| 5–8 | Omar — head coach, app | Today's U10 session: register, RSVPs, message a parent (guardian copied) | "Coaches take the register on their phone. No private chats with children." |
| 8–11 | Omar | Adam's medical card inside the session window; leave the window and show it locked | "The coach sees it only while on duty, and the family sees every opening." |
| 11–14 | Sara — guardian, app | Her two children; pickup list and one-time code; the "who viewed" log | "Only the people you named take them home." |
| 14–17 | Sara | Pay Adam's membership with Stripe test card 4242 4242 4242 4242; sign the photo-consent form | "Families pay and sign in the app. The academy is the merchant." |
| 17–19 | Karim — finance, console | Invoices by state, the refund waiting for approval | "Every money action is audited." |
| 19–20 | Reem | Settings → plan, then the pricing sheet | Founding Academy offer; book onboarding. |

Swap in for the prospect's interest:

- **Multi-branch:** Huda (branch manager) — the console limited to one branch.
- **Safeguarding lead:** Huda or Reem — the cases inbox; show Farah (admin) can't open it.
- **Teenage athletes:** Zain (15) sees his own progress; Maya (19) pays her own invoices.
- **Arabic family:** Khalid uses the app in Arabic.
- **Front desk:** Hessa — today's arrivals and check-in.

## Don't

- Don't demo anything marked "coming soon — not live" on the pricing page as working.
- Don't use a real child's name or photo, or a prospect's real roster, in the demo academy.
- Don't promise a date for a roadmap item; say "not dated".
- If something breaks, switch to the films (row 9.4) and log it for engineering after the call.

Follow-up: send the pricing sheet, the child-safety FAQ and the import template, from [Contact].
