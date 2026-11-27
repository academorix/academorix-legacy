# Consent form: video analysis dry run at Oryx (DRAFT for counsel)

Status: **DRAFT, not approved, not sent.** For ACA-874. One form per child (an adult player fills
it in for themself). Counsel reads it with B12 (`docs/policies/ai-consent-texts.md`, ACA-871); once
approved it is translated into Arabic and Russian and each guardian gets it in their language.
Placeholders in [brackets]. This form is separate from the app's Consent Centre: it covers this one
test only and changes nothing in the app.

Notes for counsel (not part of the form):

- It is the "separate, explicit opt-in per child" of DPIA decision 9, for one dry run. It does not
  rely on, and does not change, any yes or no the guardian gave in the app.
- Box B (reuse for the detector evaluation, ACA-850) is a separate tick, unticked by default.
- The retention promise (30 days, written confirmation) and the two named people match
  `upload-steps.md`; the "no training" and "no sound" promises match DPIA decisions 4 and 10 and the
  worker (`ffmpeg` decodes video only, `worker/stages/frames.py`).
- Where the footage is processed: one Academorix analysis machine at [place / country]. If that is
  outside the UAE, the form says so (the bracket below) and counsel confirms the transfer basis.

---

## Testing our video analysis at Oryx: your choice for [child's first name]

**From:** Academorix, with [Oryx academy name]. **Date of the match:** [date]. **Questions:**
[name, contact].

### What we are asking

Oryx and Academorix want to test, once, how well our video analysis works on a real academy match.
We will film one match of about [duration] at [venue] on [date]. We ask whether your child may play
in it while it is filmed.

### What happens to the video

- It is copied once to **one computer** used by Academorix for this test, at [place, country]. It
  is not put in the Academorix app, on any website, in any cloud service or with any AI company.
- A program finds the players on the pitch, follows them, and reads the number on their shirt or
  bib. It measures things like distance run and speed. It **does not recognise faces** and does not
  use or listen to the sound.
- Where the program cannot read a number, an Oryx coach looks at the computer's screen with us and
  says which number that player wore. We write down numbers only, never your child's name.
- We keep only **numbers about the test** (for example "the program read 14 of 22 shirt numbers"
  and how long the computer took). No picture, clip or name is kept in those numbers.
- The video is **not used to train** any program. It is not shown to other families, published or
  sold.

### Who sees the video

Two named Academorix team members, [name] and [name], and the Oryx coach [name] while confirming
numbers. Nobody else.

### How long

The video and everything made from it are deleted when the test ends, and at the latest **30 days**
after the match. Oryx gets our written confirmation of the deletion.

### Your choice

Saying no is fine and changes nothing about your child's place, training or matches at Oryx. If you
say no or do not return this form, your child will not play in the filmed match (the coach plans it
that way) or will not be filmed.

You can change your mind at any time before the deletion by telling [Oryx contact] or [Academorix
contact]. We will then delete the video within two working days and leave your child's numbers out.

---

**A. The dry run (needed for your child to be filmed)**

[ ] **Yes**, my child may play in the filmed match and the video may be used for this test as
described above.

[ ] **No.**

**B. Also for checking our two program versions (optional, separate)**

[ ] **Yes**, the same video may also be used, on the same computer and within the same 30 days, to
compare our two program versions. Academorix may draw boxes by hand around each player on still
pictures from it, with a number but no name; only the scores are kept.

(No tick here means no. This box does not change box A.)

Child's first name: ______________________ Team / age group: __________

Guardian's name: ______________________ Relationship to the child: __________

Signature: ______________________ Date: __________

(An adult player signs for themself, in the guardian's place.)

For the academy only: form received on [date] by [name]. Shirt or bib number for the match: [__].
