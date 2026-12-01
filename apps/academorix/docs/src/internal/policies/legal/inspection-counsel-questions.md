# Inspection: seven legal questions for counsel (ACA-909, IN-18)

Status: **Draft for counsel review.** Not legal advice. It sets out facts and our proposed defaults; counsel confirms
or corrects them.

| | |
|---|---|
| Who reviews it | Counsel qualified in UAE law: data protection (PDPL), child protection, employment, and recording / privacy offences |
| Who sends it | The owner forwards this file to counsel |
| What we need back | For each of the seven questions: **Confirm** our default, or **Correct** it with the rule that applies and its source (law, article, regulator guidance). The answer table at the end is enough; a short memo is welcome |
| By when | TO SET |
| Where the reply goes | Filed on Linear ACA-909. The product rules change only after the reply is filed |

## Background in one page

**What this is.** Academorix Oversight is software for a sports authority (a regulator) that licenses and inspects
sports academies. An **inspector** (an authority employee) visits an academy branch with a phone or tablet, answers a
checklist, records **findings** (with a severity and a reply time), and closes the visit. The academy then answers
each finding. Repeated or serious failures can lead to enforcement steps (a warning, a fine, a measure), with an appeal.

**Kinds of visit.** Planned (the academy is told in advance), unannounced, follow-up, renewal, thematic, and a
**mystery visit**: the inspector arrives as an ordinary visitor (for example "a parent asking about a trial") to see
what a member of the public meets. A mystery visit is always unannounced.

**Where it stands.** Only a contract and a demo exist today, on invented authorities, officials and academies, with
no real personal data (`apps/academorix/docs/src/internal/policies/dpia-oversight.md`, status). The mystery visit, video answers and voice notes
are designed, not built. Nothing goes to production before an authority's letter of intent and a signed privacy
assessment. The UAE is the first jurisdiction.

**Rules already built** (code):

- Nothing about a child is on a checklist, and no field can hold one
  (`packages/academorix/oversight-api/src/contracts/field.ts`).
- Evidence photos are of places and equipment only. A photo in which a person may appear is refused and deleted on
  the device; nothing of it leaves the device (`PhotoCheck`, result `person_possible`; server code `photo_refused`).
- An inspector's notes must never name a child; the app says so beside the field
  (`contracts/quicknote.ts`, `contracts/field.ts`).
- An unannounced visit still to come is hidden from the academy and from officials who do not plan visits
  (`contracts/inspections.ts`).
- Reply times by severity in the sample checklist: critical 48 hours, major 14 days, minor 30 days
  (`packages/academorix/oversight-api/src/fixture/field-data.ts`). The appeal window is set per authority
  (`appealWindowDays` in the jurisdiction profile, ADR 0064).

**The design these questions come from:** the Hub planning file `sources/planning/INSPECTION-END-TO-END.md`
(16 Nov 2026, sections 6, 7, 9, 10 and 12) and `PRESENCE-AND-PROOF.md` (proof of who and where).

**Our protective defaults meanwhile** (CTO, 26 Nov 2026, on ACA-909): no hidden recording; a notice before any
recording; blurred video stays off; no penalty from a mystery finding alone.

---

## Q1. Voice recording

**Facts.**

- Designed, not built: a "voice note" answer type. It holds **the inspector's own spoken note** about what they saw.
- Recording another person would need that person's stated yes at the start of the recording. A child is never
  recorded.
- Dictation (speech turned into text on the phone itself) is allowed for written notes; no audio is kept.

**Our proposed default.** Voice notes hold the inspector's voice only. The app shows a notice before recording. If
another adult (for example the academy's manager) is to be recorded, the app asks them first, records their spoken
yes at the start, and stops if they say no. Never a child. Until counsel answers, the voice note stays off.

**Question for counsel.**

1. May an inspector record their own voice note on site, in a place where other people (adults and children) may be
   heard in the background? What must we do about background voices?
2. May an inspector record another adult with that adult's spoken consent at the start of the recording? Is spoken
   consent enough, or must it be written? Does it matter that the inspector is an official of a regulator?
3. Is any other notice needed (for example a sign, or telling the academy before the visit)?

## Q2. Hidden recording

**Facts.**

- No hidden recording of sound or picture of any person, ever. This applies to mystery visits too.
- On a mystery visit the phone records proof of place and time silently (location at that moment, the server's
  time). It takes no sound and no picture of people. The checklist is answered after leaving, within 30 minutes.
- The inspector carries their official card and shows it the moment they are challenged.

**Our proposed default.** As above. No feature records anyone without their knowledge.

**Question for counsel.**

1. We understand that recording a person in the UAE without their knowledge or consent is an offence. Please confirm,
   and name the law and article.
2. Does that rule change for an official of a licensing authority on an inspection? (We do not plan to rely on an
   exception; we want to know the boundary.)
3. Is the silent proof of place and time (location at one moment, no sound, no picture) acceptable on a mystery
   visit, given that the inspector is the one being located?

## Q3. Reporting duty for a child at risk

**Facts.**

- Designed: an "incident" an inspector can add on any screen of a visit. One kind is "a worry about a child's
  safety".
- It holds no child's name or picture: the child is described by role only ("a child of about nine, U10 group").
- It goes to the authority's own safeguarding officer. The record says that the report the law asks for was made,
  with no more detail than that needs.
- An immediate danger also alerts the authority's duty officer at once.

**Our proposed default.** The inspector reports at once to the authority's safeguarding officer, through the app or
by phone if urgent. The safeguarding officer makes any report the law requires. The app records that it was made,
when and by whom. TO CONFIRM: the exact wording the app shows.

**Question for counsel.**

1. Does an inspector who sees a child at risk during a visit have a personal legal duty to report it? Under which law
   (for example Federal Law No. 3 of 2016 on Child Rights, "Wadeema's Law", or an emirate rule)?
2. To whom must the report go (the authority's own officer, a child protection specialist, the police, the Ministry),
   and within what time?
3. Does reporting to the authority's own safeguarding officer meet the inspector's duty, or must the inspector also
   report directly?
4. What may the record of the report hold, and who may see it? Is "a report was made, when, by whom, to whom" enough?
5. Please give the wording the app should show the inspector.

## Q4. Monitoring employees

**Facts.** The inspectors are the authority's employees. The design records, for each visit:

- **Who and where at one moment:** Face ID or fingerprint on the inspector's own phone answers "yes, this is the
  phone's owner" to sign a one-time challenge. We store no biometric data. The phone's position is read **only at the
  moment** of an event (start, close), never as a trail.
- **Device checks:** whether the app is a genuine copy on a real device, and whether the location looks simulated.
  A failed check flags the event; it does not block.
- **Time:** the app records when each section was opened, each answer given or changed, pauses with their reason,
  and time out of the app ("out of the app 10:42 to 10:45"). The inspector sees only the time on site. Calls and
  emergency calls always work.
- **Review:** a supervisor sees flagged visits first (a start off site, very fast answers, missing evidence, a
  tampering signal, long time out of the app) and a random share of clean ones.
- **Integrity line:** at close the inspector confirms "I was offered and accepted nothing", or declares what was
  offered.
- **The academy's person:** the adult who confirms the visit by scanning a code is recorded by name and role.
- People are told all this in plain words, in their language, before first use. Location is kept with the visit for
  as long as the inspection record is kept.

**Our proposed default.** As above, with the notice before first use. Nothing is punished by the system; a person
decides. The authority, as employer, is the controller for its inspectors' data; we are its processor.

**Question for counsel.**

1. Is this level of monitoring lawful for employees in the UAE (PDPL and employment law)? Is a plain-words notice
   before first use enough, or is consent or a policy signed by the employee needed?
2. Is reading location at the moment of an event (not continuous tracking) acceptable? Is the 150 m default margin
   around the venue relevant to the answer?
3. May time out of the app and very fast answers be flagged for a supervisor's review?
4. Is the authority the controller and Academorix the processor for this data? What must the data-processing
   agreement with the authority say?
5. Is recording the academy's person by name and role at the code scan acceptable without their consent, as part of
   the inspection?

## Q5. Days to report and to reveal

**Facts.**

- The report goes to the academy "within the authority's number of days" after the visit closes. The number is not
  set yet.
- After a mystery visit, the academy is told "within the authority's number of days" that it took place and what it
  found. Mystery records are restricted until then.
- Reply times by severity come from the checklist (sample: critical 48 hours, major 14 days, minor 30 days). Appeals:
  14 days in the design; the window is set per authority (`appealWindowDays`).

**Our proposed default** (ours, not taken from any law): each number is a setting in the authority's profile.
Until an authority sets it:

- report to the academy within **10 working days** of the close;
- mystery reveal **with the report**, at most **10 working days** after the visit;
- if a mystery visit finds an immediate danger, the academy is told the same day and the reveal happens at once.

TO CONFIRM: the owner may prefer other numbers; these are placeholders for counsel to test.

**Question for counsel.**

1. Does UAE law (or the authority's own regulations, if counsel knows them) set a deadline for issuing an inspection
   report, or for telling a licensee about a covert or mystery inspection?
2. Is it lawful to keep a mystery visit from the academy until the reveal? Is there a maximum delay?
3. Are our placeholder numbers reasonable as defaults? What would counsel set?

## Q6. Does a mystery finding alone carry a penalty?

**Facts.**

- By default a mystery finding leads to an **announced follow-up visit**, not straight to a penalty.
- The authority can change that default for immediate dangers.
- Enforcement has steps (a warning, a fine, a measure), an approver who is never the person who proposed the step,
  and an appeal.

**Our proposed default.** No penalty from a mystery finding alone. A mystery finding opens a follow-up; only what the
follow-up confirms can lead to an enforcement step. Immediate danger to a child or the public is the exception: the
authority may act at once.

**Question for counsel.**

1. May a licensing authority base a penalty on a mystery visit's finding alone? What evidence standard applies?
2. Does the academy's right to be heard (or to appeal) require a follow-up before a penalty?
3. Is our default the right protective setting for a product the authority configures?

## Q7. Blurred video

**Facts.**

- Designed, not built: a "video" answer type, at most 30 seconds, of a place or a drill of equipment.
- The same rule as photos: a clip in which a person may appear is **refused and not kept**.
- Blurring is not used. A blur that fails still leaves a child's picture. An older design board that says "blurred"
  is to be corrected (`PRESENCE-AND-PROOF.md`, section 5).

**Our proposed default.** No blurred video. Video of people stays off. Only clips with no person in them are kept.

**Question for counsel.**

1. If a clip is captured and a person (possibly a child) appears before it is refused, is the brief capture on the
   device "processing" of a child's image? Is deleting it on the device, with nothing leaving the device, enough?
2. Would automatic blurring of faces make it lawful to keep video in which children appear? (We do not plan to; we want
   to know whether counsel sees any case for it.)
3. Is any notice needed at the academy when an inspector films places?

---

## Answer table (counsel fills this in)

| # | Question | Our default | Confirm / Correct | The rule and its source | Notes |
|---|---|---|---|---|---|
| Q1 | Voice recording | Inspector's own voice only; notice first; another adult only with spoken yes; never a child; off until answered | | | |
| Q2 | Hidden recording | None, ever, mystery visits included | | | |
| Q3 | Reporting duty, child at risk | Report at once to the authority's safeguarding officer; record that the legal report was made, no more detail | | | |
| Q4 | Monitoring employees | Location at events only; no biometrics stored; time and flags for review; notice before first use | | | |
| Q5 | Days to report and reveal | Settings per authority; placeholder 10 working days each; same day for immediate danger | | | |
| Q6 | Mystery finding and penalty | No penalty from a mystery finding alone; announced follow-up first; immediate danger excepted | | | |
| Q7 | Blurred video | Off; clips with a person refused and not kept | | | |

Also open in the design, not one of the seven (counsel may comment): the turn limit for one inspector at one academy
(how many visits in a row).
