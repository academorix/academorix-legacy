# DPIA note: season in review reel, live scoreboard link, reception screen (L-C1, ACA-1452)

Date: 29 Nov 2026. Status: owner decision of 28 Nov 2026 (FIG-88: every pending privacy review is
agreed); the privacy lead records the owner's sign-off. Parent documents: `dpia-video-analysis.md`
(highlight reels, section 14) and `dpia-pilot-child-data.md`. Every piece is behind its own flag,
off in every environment until an operator turns it on for one academy.

## 1. Season in review reel (`video.seasonReel`)

- **What:** a short reel of one child's season for their family: sessions attended per team, award
  names, best moments from match results, and links to that child's coach-approved highlight reels.
  The child's drawn character, never a photo.
- **Whose data, who sees it:** the child's guardians, or an adult athlete for themself. Never staff,
  never another family, never a child under 18 for themself.
- **Lawful basis and consent:** made only after a guardian agrees for this child against versioned
  words (`SEASON_REEL_CONSENT_TEXT_VERSION`); the agreement is recorded append-only (who, display
  name, role, time, words). Withdrawing deletes every reel of the child at once. The academy's family
  consent withdrawn deletes them too.
- **Video:** only from highlight reels a coach approved, and only while the child and everyone left
  visible keep their `video` and `video_analysis` consents: re-checked on every read, never only when
  the reel was made. The reel stores ids of highlight reels, never a frame, a face or a URL.
- **AI:** no model is used. The moments are chosen by fixed rules, so nothing about the child is sent
  to Academorix AI and the AI consent is never needed.
- **Sharing:** a picture with numbers only (academy, season, sessions, medals). No name, team,
  opponent, place or date of birth. Only a guardian (or the adult athlete) is offered it.
- **Retention:** deleted 60 days after the season ends (`video-season-reel-retention`); a reel stuck
  making for a day is marked failed.
- **Notification:** "Your season reel is ready": no child's name, no number.

## 2. Live scoreboard link (`match.scoreboardLink`)

- **What:** a public, unguessable link (256-bit token, only its SHA-256 stored) to one match's live
  counts, made by a coach or scorer of the team; it expires within 48 hours and can be stopped.
- **What it shows:** our team's name, the counts, phase, minute and goals by side and time; the other
  club's name only when the coach chose it. Never a child's name, id, shirt number, card,
  substitution, injury flag or note, whatever the log holds: the view is built from fields that carry
  no person. A team under 9 gets no link, and a link shows no counts if the team's age group changes.
- **Abuse:** misses (unknown, expired or stopped tokens) are rate-limited per address; every read
  re-checks the flags, the module, expiry and revocation and answers the same "unavailable" for all.
  Closing the academy deletes its global token rows.

## 3. Reception screen read (`frontDesk.receptionScreen`)

- **What:** today's sessions, scores and the academy's pinned notices for a screen in the lobby (the
  screen itself waits for its board).
- **What it shows:** sessions as team name, kind, place and times (never a title, note, roster or a
  count of children; private sessions are left out), today's counts and club names (none for a team
  under 9), and pinned announcements to families or members from the last 30 days. No person.
- **Who:** the read is for desk roles and head coaches; anyone in the lobby sees the screen, which is
  why nothing on it names a person.

## Residual risks

- A notice is the academy's own words: staff who pin an announcement to families choose to show it
  on the reception screen. The screen shows only pinned, family-wide notices.
- A screenshot of a scoreboard link travels beyond the academy; it carries no person by design.
