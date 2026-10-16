---
name: academorix-brand
description: Load before making any Academorix marketing asset (reel, ad, post, caption, email, film, deck slide, landing copy). Covers colours, fonts, the 12° motion rules, logo don'ts, English tone, Gulf vs MSA Arabic, Latin digits, the claims allowed and forbidden at launch (2 Nov 2026), the children-on-camera rule, and where the brand kit and apps/reels live.
---

# Academorix brand — rules for marketing assets

Academorix is the operating system for sports academies: an owner console plus coach, family and athlete (13+)
apps, built in the UAE for GCC academies. Endorsed "by figentra_".

## Where things live

- **Brand kit (read-only source):** `/Users/akouta/Projects/.old/brand-kits/academorix/`: `README.md`,
  `book/content.{en,ar}.json` (20 chapters of rules), `social/README.md` (sizes, safe zones, grid rhythm, captions),
  `motion/` (logo animation, sweep, end cards, safe-area overlays), `assets/` (outlined logos, pictograms,
  illustrations, patterns), `ARABIC-REVIEW.md`.
- **Campaign copy:** `apps/reels/content/`, with `features/fNN-<slug>.json` (12 feature scripts), `launch-film.json`,
  `teaser.json`, `countdown.json`, `launch-day.md`, `linkedin.md`, `google-ads.md`, `email-trial.md`,
  `whatsapp.md`, and `review-for-native-speaker.md` (every Arabic line for sign-off).
- **Product story (the only source for claims):** `apps/pitch/public/index.html` and `apps/pitch/public/ar/index.html`
  (read the speaker notes too), plus `docs/LAUNCH-PLAN.md` ("hidden until wired").

## Colour and type

- **Volt `#B5FF56`** is one fill with one job per view: the primary action, the speed bar, the active tab. Never a
  page background, never body text on light, never a status. Volt on light always carries a 1.5 px graphite keyline.
- **Night `#090B08`** (dark ground) and **paper `#F9FBF5`** (light ground) alternate across a grid. Graphite is the
  ink on volt.
- No gradients, glows, blur, glass or washes. The only effect is the skewed speed bar.
- Programme colours go by **programme type** (team, individual, aquatic, combat, academic, youth, elite, community),
  never by sport, and always with a pictogram and a name.
- **Latin:** Barlow Condensed 900 italic, uppercase, for display; Barlow upright for anything people read.
  **Arabic:** Changa upright for display, Tajawal for reading. Arabic is never skewed and never fake-italic.

## Motion: the 12° lean

- A volt bar at 12° sweeps from the reading-start edge (right to left in Arabic, so the sign flips); the screen
  swaps behind it; it leaves a 4 px skewed underline. Sweep 420 ms, `cubic-bezier(0.83, 0, 0.17, 1)`.
- Enter with burst, exit with drive at 70% of the enter time; press scales to 0.97.
- The lean applies to bars only (speed bar, slash, ticks, tab underline), never to text, photos or containers.
- At most one speed bar per layout, never across a face.
- **The marks never animate:** no drawing-on, morphing or bouncing of the A or the wordmark. Nothing loops or
  auto-plays. With reduced motion, the sweep becomes a 120 ms cross-fade.
- 9:16 safe zones: nothing in the top 14% or bottom 20%. Title-safe 90%.

## Logo don'ts

- Never set the wordmark upright, never skew the Arabic wordmark, and never add extra lean to the symbol (it is
  already italic).
- Never recolour the slash in an academy colour. Never put a ball, book or trophy in the A.
- Wordmark only on night or paper, never on an academy band or white; minimum 96 px wide (Arabic 110 px). Below
  that, use the symbol. The endorsed lockup needs 180 px.
- Figentra never enters the logo; "by figentra_" is a separate signature.
- Avatars use the volt tile with the ink symbol, never a recoloured A or the wordmark.

## English tone

- Warm, plain, confident, short. British spelling (programme, colour).
- No hype: no "revolutionary", "seamless", "game-changer", no superlatives we can't prove, no stacked "!!". At most
  one emoji per caption, usually none.
- Vocabulary: academy, branch, programme, session, squad, fixture, level, family, guardian. **Never** club, school,
  customer or user (in our copy; search keywords may still use them).
- A figure carries a source and a date, or it is `[METRIC]`. Never invent customers, logos, testimonials, quotes,
  numbers or people. Leave `[Founder name]` as a placeholder.

## Arabic: Gulf vs MSA

- **Gulf** (soft white Khaleeji, the way a Saudi or Emirati marketer would say it) for reels, ads, stories,
  captions, WhatsApp and social. Use words such as الحين, مو, لين, بدون, تبي, وش, خلّك. Avoid strongly local words
  (e.g. وايد is Emirati; كثير travels better) unless the asset targets one country.
- **Light, warm MSA** for the launch film voiceover, tutorials and instructional email.
- Write each language natively from the idea. Never translate line by line.
- Voiceover is written for the ear: short phrases, dialect spelling, diacritics only where a TTS might misread
  (names, ambiguous words such as مؤسِّسة).
- **Latin digits** everywhere (15, not ١٥). Product and plan names stay Latin: Academorix, Pro, Starter, Business.
- Mark every Arabic block `"dialect": "gulf" | "msa"`. All Arabic is a draft until a native Gulf reviewer signs it
  off: add new lines to `review-for-native-speaker.md`.

## Claims at launch (2 Nov 2026)

**Allowed (live, from the deck):**

- One system: console for owner/admin/front desk/finance; coach, family and athlete (13+) apps; one audit trail.
- Owner overview: branches, divisions, squads; month schedule; today's sessions and attendance; overdue fees by
  family; safety flags (lapsed credentials, under-ratio sessions); clash warning when a session moves.
- Coach app: today (in/out/new), register in two taps, registers confirmed or open, player card and goals.
- Family app: next session, RSVP, who's collecting, one payer and many guardians, progress, invoices.
- Athlete app (13+): own card, goals, schedule. Junior card numbers can be hidden.
- Fees: invoices, recurring memberships and instalments, reminders by email and in-app, cash/transfer/terminal
  marked paid at the desk, refunds and wallet credit with an audit trail.
- Children's data: safe pickup (named people, one-time code or QR), staff credentials with expiry, lapsed checks
  block sessions, a log of who viewed a child's record, data in our own database in the region, each academy
  isolated at the database level.
- Every sport: sport-agnostic; football, swimming and tennis in the demo academy; eight programme types.
- Languages: website, family emails and notifications in Arabic and English; apps switch language and direction;
  Latin digits by default, Arabic-Indic per academy.
- Onboarding: 60-minute working session to import the spreadsheet and build the season and squads; human go-live
  help in the founding period.
- Offer: 15-day trial of every Pro feature, no card; read-only after, nothing deleted; reminders on day 10 and 14.
  Starter AED 249, Pro 449, Business 799 per month, excl. VAT; yearly = pay 10 months for 12. Founding Academy: first
  10 academies, Pro at AED 249/month for 12 months, plus import session, named onboarding contact, monthly founders'
  call; standard Pro price after 12 months. CTA: the trial at `academorix.com/pricing`.

**Say only as "coming", never as live, never dated unless the product team gives a date:**

- Online card payments (live when Stripe Connect approval completes).
- Academy branding (logo, colours, fonts across console, app and emails).
- Staff console fully in Arabic (today: shell and settings; pages screen by screen).
- Russian (apps and family emails first).

**Forbidden at launch (hidden or not built):** AI assistant; safeguarding/DSL case management; the medical card
(medical is status only); messaging threads (announcements are fine); reports and analytics beyond the dashboard;
front desk visitors and day passes; payroll, expenses, finance ops; competition and wearables; SMS or WhatsApp from
the product; push notifications (unless confirmed); Apple Pay, Google Pay, saved cards, Wallet passes; ZATCA
e-invoicing; NFC wristbands; photo blur; padel or any sport not in the registry; a completed DPIA, penetration test or
certification; app-store availability (unless confirmed); "VAT included" prices; customer logos, testimonials or
counts of academies.

## Children on camera

- **No real child's face, name or voice without written guardian consent**, for each use. Default to the demo
  academy (Elite Sports Academy, fictional people: Reem Aziz, Omar Haddad, Sara Al Mansoori, Adam, Layla, Zain Rahman)
  and say "demo academy, sample data" where screens appear.
- Without consent, shoot hands, backs, wide shots out of focus, and screens. No speed bar across a face or a child's
  identifying detail. Natural colour only; no tint over skin.
- Screens must show only demo data, never a real academy's records.
