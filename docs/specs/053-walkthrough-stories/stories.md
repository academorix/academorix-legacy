# Spec 053 — Initial story list (draft copy, English)

**Status:** draft for owner review (TASKLIST 5.6: G drafts → Y reviews → ar/ru translated).
Every line here becomes a set of i18n keys:

- `story.<id>.s<n>.title`
- `story.<id>.s<n>.body`
- `story.<id>.cta.<ctaId>`

The ids here are the final ids. The copy is a first draft.

**Rules for the copy:**

- A title is at most 40 characters and a body at most 140, written in the second person.
- Bodies are sport-agnostic: `{team}`, `{session}`, `{athlete}` and `{coach}` come from
  `terminology()`.
- Each story ends on one real first action.
- Illustrations are UI snippets of the real screen with sample props (decision O7). They are
  named `<id>.<n>`.

**Columns:**

- **Module** is the `MODULE_FLAGS` key that hides the story, or `—` for always on.
- **Audience** is empty for everyone who can open the section, otherwise the role or persona
  Variant. A coach only ever gets stories for areas `canOpenConsolePath` allows (their
  teams).

## Console — 18 sections

### 1. `console.overview` — Overview · module — · audience —

1. **Your academy at a glance**: Today's sessions, attendance, payments due and alerts, on one page.
2. **KPIs that click through**: Every number opens the list behind it, filtered to what you're looking at.
3. **Switch scope from the header**: Pick a branch or team in the header and the whole console narrows to it.
4. **Find anything with ⌘K**: Search pages, create records and run commands from the keyboard. CTA `open-command-center` (action `openCommandCenter`)

Variants:

- `console.overview.coach` (audience `coach`):
  1. **Your teams today**: The sessions you're running, who's due and registers still to take.
  2. **Take the register**: Mark present, late or absent in two taps, even on a tablet at the pitch.
  3. **Only your teams**: You see your own {team}s and their {athlete}s, nothing else in the academy.
  4. **Start with today's register**: Open the next register and mark who's here. CTA `open-registers` → `/attendance/registers`
- `console.overview.front_desk`:
  1. **Today at the desk**: Arrivals, pickups, visitors and payments to take, in order.
  2. **Check-in board**: See who's in, who's late and who's still waiting to be collected.
  3. **Start at reception**: Open today's board and check the first family in. CTA `open-reception` → `/front-desk/reception`
- `console.overview.finance`:
  1. **Money in, money due**: Collected this month, overdue invoices and failed payments.
  2. **Chase what's late**: Overdue invoices are one click from a reminder.
  3. **Start with what's overdue**: Open invoices, sorted by days late. CTA `open-invoices` → `/finance`
- `console.overview.medical`:
  1. **Clearances and injuries**: Who's cleared to play, who's injured and what's waiting for you.
  2. **Every read is logged**: Medical records show in the family's access log, so they always know who looked.
  3. **Start with what's waiting**: Open the clearances that need your sign-off. CTA `open-medical` → `/health/medical`

### 2. `console.academy` — Academy · module `structure` · audience owner, admin, branch_manager

1. **Shape your academy**: Organizations, branches and regions form the tree that everything else hangs from.
2. **Seasons keep time**: Teams, fees and registers run inside a season. Start the next one when you're ready.
3. **Your sport, your words**: Choose sports and the words they use (squad, class, group), and the whole app follows.
4. **Places to play**: Add pitches, courts and rooms so sessions can be booked without clashes. CTA `add-branch` → `/structure`

### 3. `console.people` — People · module `athletes`

1. **Every athlete, one profile**: Details, guardians, documents, teams and progress, all on one page.
2. **Families stay together**: Guardians, siblings and who can pick up are linked, so you only enter them once.
3. **Documents and forms**: Ask for consents and ID once, and see at a glance what's missing.
4. **Add your first {athlete}**: Import a spreadsheet or add one by hand. CTA `add-athlete` (action `openCreate:athletes`)

### 4. `console.teams` — Teams · module `teams`

1. **Teams, classes, groups**: Group {athlete}s by age, level or programme. A {team} has its own {coach}es and schedule.
2. **Rosters that follow eligibility**: Rosters show who's eligible, who's on trial and who needs a document.
3. **Run trials**: Invite trialists, score them and offer a place without retyping anything.
4. **Create your first {team}**: Name it, set the age band and add a {coach}. CTA `create-team` (action `openCreate:teams`)

### 5. `console.enrollment` — Enrollment · module `enrollment` · audience owner, admin, branch_manager, front_desk

1. **From enquiry to enrolled**: Registrations, waitlist and offers live in one pipeline.
2. **Fair waitlists**: When a place opens, offer it to the next family in line with a deadline.
3. **Leads you can follow up**: Track enquiries from your site, the desk or an event, and see which become members.
4. **Review new registrations**: Accept, waitlist or ask for a missing document. CTA `open-registrations` → `/enrollment/registrations`

### 6. `console.schedule` — Schedule · module `schedule`

1. **One calendar for everything**: Training, matches, private sessions and facility bookings, colour-coded by {team}.
2. **Repeat, then adjust**: Set a weekly pattern once. Move or cancel one {session} and families are told.
3. **Clashes caught early**: Double-booked pitches and {coach}es are flagged before you save.
4. **Add your first {session}**: Pick the {team}, the venue and how often it repeats. CTA `new-session` (action `openCreate:calendar`)

Variant `console.schedule.coach`:

1. **Your week**: Only your {team}s' {session}s, with the venue and kit list.
2. **Changes reach families**: Move a {session} and the families of your {team} get the update.
3. **Open your calendar**: Your next {session} is at the top. CTA `open-calendar` → `/schedule`

### 7. `console.attendance` — Attendance · module `attendance`

1. **Registers in seconds**: Present, late, absent or excused, taken on any device and synced live.
2. **Check-in at the door**: Families scan in at reception, and the register fills itself.
3. **Spot drop-off early**: Attendance analytics show who's slipping before they leave. CTA `open-registers` → `/attendance/registers`

### 8. `console.coach-studio` — Coach Studio · module `studio`

1. **Plan on a board**: Draw drills, set pieces and lineups on a real board, and save them to a {session}.
2. **Share with your team**: Attach a plan to a {session} and players see it in the app.
3. **Work together live**: Two {coach}es can edit the same board at once. You'll see each other's cursors.
4. **Draw your first board**: Start from a blank pitch or a template. CTA `open-studio` → `/studio`

### 9. `console.development` — Development · module `performance`

1. **Skill cards that grow**: Rate skills each block, and the athlete's card shows their progress over time.
2. **Assessments and tests**: Run standard tests and compare results across a {team} or a season.
3. **Goals with the athlete**: Set goals together. Athletes and families follow them in the app.
4. **Rate a {team}**: Open the skill cards and rate this block. CTA `open-progress` → `/athletes?tab=card`

### 10. `console.health` — Health & safeguarding · module `incidents` · audience owner, admin, branch_manager, medical

1. **Incidents and injuries**: Log what happened, who was there and who was told, from any device.
2. **Return to play, signed off**: Medical staff clear an athlete. Coaches see only "cleared" or "not yet", never a diagnosis.
3. **Consents and access log**: See who consented to what, and who viewed a child's record.
4. **Emergency roll-call**: One button tells every {coach} on site and tracks who's accounted for. CTA `open-incidents` → `/health/incidents`

Variant `console.health.medical`:

1. **Your medical desk**: Cards, clearances and injuries for every athlete you look after.
2. **Notes stay private**: Clinical notes are visible only to medical staff, not to owners or {coach}es.
3. **Start with what's waiting**: Open the clearances that need your sign-off. CTA `open-medical` → `/health/medical`

### 11. `console.competition` — Competition · module `competition`

1. **Run your own competitions**: Leagues and cups with groups, fixtures and standings.
2. **Fixtures in the calendar**: Every fixture is a {session} too, so registers and venues just work.
3. **Live standings**: Enter a score and the table updates for everyone. CTA `open-competitions` → `/competition`

### 12. `console.finance` — Finance · module `invoices` · audience owner, admin, finance

1. **Fees that bill themselves**: Plans and memberships raise invoices on schedule, in your currency.
2. **Paid by card or at the desk**: Families pay in the app. The desk records cash and transfers.
3. **Expenses and payroll**: Approve receipts and export the WPS file. Bank details stay masked.
4. **Set up your fee plans**: Choose a price, how often it bills and who it applies to. CTA `open-plans` → `/finance/plans`

### 13. `console.commerce` — Commerce · module `payments` · audience owner, admin, finance

1. **Orders and refunds**: Every card payment, refund and return in one list with its status.
2. **Disputes and cases**: Respond to a chargeback with the evidence the bank asks for.
3. **Wallets, discounts, plans**: Credit families, offer sibling discounts and split fees into instalments. CTA `open-orders` → `/orders`

### 14. `console.front-desk` — Front desk · module `frontDesk` · audience owner, admin, branch_manager, front_desk

1. **Reception, sorted**: Arrivals, pickups and visitors for today, in time order.
2. **Safe pickup**: Only listed people can collect a child. Codes are one-time and the release is logged.
3. **Approvals waiting**: Requests from families and staff land here for one-click decisions.
4. **Open today's board**: Check the first arrival in. CTA `open-reception` → `/front-desk/reception`

### 15. `console.communication` — Communication · module `announcements`

1. **Announcements that land**: Post to the academy, a branch or one {team}. Families get it in the app.
2. **Messages with safeguards**: A guardian is copied on every staff-to-under-18 thread, automatically.
3. **See what was delivered**: The delivery log shows what reached people, and what bounced and why. CTA `new-announcement` (action `openCreate:announcements`)

### 16. `console.marketing` — Marketing · module `marketing` · audience owner, admin

1. **Campaigns to opted-in adults**: Email, push and SMS go only to guardians and adult athletes who said yes.
2. **Automations**: Welcome new families, win back lapsed ones, remind about trials. Set it once.
3. **Know what worked**: Opens, clicks and enrolments per campaign. CTA `new-campaign` → `/marketing/campaigns`

### 17. `console.reports` — Reports & exports · module `reports`

1. **Answers, not spreadsheets**: Attendance, finance and membership reports, filtered by branch, {team} or season.
2. **Export when you need to**: CSV or PDF in one click. Exports are logged.
3. **Run your first report**: Start with attendance for this season. CTA `open-reports` → `/reports`

### 18. `console.settings` — Settings · module — · audience owner, admin

1. **Make it yours**: Logo, colours and the academy's name show on every screen and email.
2. **Who can do what**: Invite staff, pick a role and limit it to a branch or {team}.
3. **Security you control**: Require a second factor for staff and set session length.
4. **Invite your team**: Add a {coach} or admin by email. CTA `invite-staff` → `/settings/users`

**Console total:** 18 section stories plus 6 Variants (overview × 4, schedule.coach,
health.medical) = **24 stories, 85 slides**.

## Mobile — persona tabs

### Coach (`mobile:coach:*`)

#### `mobile.coach.today` — Today · module `schedule`

1. **Your day, in order**: What's on now, what's next and which registers you still need to take.
2. **Tap a session**: See the {team}, the venue, who's coming and any medical card you may need.
3. **Session safety built in**: Pickup checks and the emergency card are on the {session}, on duty only.
4. **Take your next register**: It opens on the {session} that's about to start. CTA `take-register` (action `openNextRegister`)

#### `mobile.coach.roster` — Roster · module `rosters`

1. **Your {team}s**: Every {athlete} in your {team}s, with eligibility and anything missing.
2. **One tap to the profile**: Contacts, guardians, progress and goals, without leaving the pitch.
3. **Open your first {team}**: Your {athlete}s, sorted by name. CTA `open-first-team` (action `openFirstTeam`)

#### `mobile.coach.plans` — Plans · module `studio`

1. **Plans from the Studio**: Boards and lineups you made in the console, ready on your phone.
2. **Attach to a {session}**: Players see the plan before they arrive.
3. **Open your plans**: Your latest board is at the top. CTA `open-plans` → `/coach/plans`

#### `mobile.coach.me` — Me · module —

1. **Your profile and academies**: Switch academy or role here if you work in more than one.
2. **Notifications your way**: Choose what reaches you, and set quiet hours.
3. **Tours, any time**: Replay these tours from Settings → Tours.

### Family (`mobile:family:*`)

#### `mobile.family.home` — Home · module —

1. **Everything about your children**: Next {session}, news from the academy and anything that needs you.
2. **Nothing missed**: Payments due and forms to sign show here first.
3. **Safe pickup**: Add who can collect your child, and share a one-time code.
4. **Add a pickup person**: Name, photo and relationship. Change it any time. CTA `add-pickup-person` → `/safety`

(Completing this story offers the push primer, Requirement 9.3.)

#### `mobile.family.schedule` — Schedule · module `schedule`

1. **The week ahead**: Every {session} for every child, with times and places.
2. **Can't make it?**: Tell the {coach} in one tap. It counts as excused.
3. **Add it to your calendar**: Subscribe once and changes follow automatically. CTA `subscribe-calendar` → `/calendar-subscribe`

#### `mobile.family.progress` — Progress · module —

1. **See them grow**: Skill cards, attendance and goals from their {coach}es.
2. **Celebrate together**: Awards and milestones show here as they happen.
3. **See their card**: Open your child's latest ratings. CTA `open-progress` (action `openFirstChildProgress`)

#### `mobile.family.payments` — Payments · module `invoices`

1. **What's due, what's paid**: Open invoices, memberships and your payment history.
2. **Pay in seconds**: Pay by card in the app, or split it with another guardian. (Shown only when card payments are on, spec 050 Requirement 10.3.)
3. **Check what's due**: Open invoices are at the top. CTA `open-invoices` → `/invoices`

#### `mobile.family.family` — Family · module —

1. **Your household**: Children, co-guardians and emergency contacts in one place.
2. **Consents and documents**: Sign forms and see what you agreed to, and when.
3. **Who saw what**: The access log shows which staff opened your child's records.

### Athlete (`mobile:athlete:*`)

#### `mobile.athlete.home` — Home · module —

1. **Your next {session}**: Where, when and with which {team}.
2. **Team news**: Announcements from your {coach}es land here.
3. **See your week**: Open your schedule. CTA `open-schedule` → `/athlete/schedule`

(Completing this story offers the push primer, Requirement 9.3.)

#### `mobile.athlete.schedule` — Schedule · module `schedule`

1. **Your week**: Every {session} and match, with kit and venue.
2. **Changes reach you first**: A moved or cancelled {session} shows here and on your lock screen.
3. **Never miss a change**: Subscribe in your phone's calendar. CTA `subscribe-calendar` → `/calendar-subscribe`

#### `mobile.athlete.progress` — Progress · module —

1. **Your player card**: Your skills as your {coach}es rate them, block by block.
2. **Watch it move**: Each rating adds to the chart, so you can see the trend.
3. **Open your card**: Your latest ratings and the trend. CTA `open-card` (action `openMyCard`)

#### `mobile.athlete.goals` — Goals · module `goals`

1. **Set your goals**: Agree a goal with your {coach} and track it week by week.
2. **Tick off steps**: Small steps add up. Your {coach} sees your updates.
3. **Set your first goal**: Pick what to work on and by when. CTA `new-goal` (action `openGoalForm`)

#### `mobile.athlete.me` — Me · module —

Same outline as `mobile.coach.me`, with athlete wording. A separate id, so analytics stay
separate.

**Mobile total:** 14 stories, 44 slides (coach 4, family 5, athlete 5).
