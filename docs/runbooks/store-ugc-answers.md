# Store answers: academy community (user-generated content)

Spec 055, PR 874. Release-gate item 1 in `docs/specs/055-academy-community/decisions.md` (CD-9).

Use this file **before the first app release that ships with the `community` module on for any
academy in production**. Until then, the current answers in `apps/mobile/store/APP-PRIVACY.md`,
`apps/mobile/store/PLAY-CONSOLE.md` and `docs/runbooks/mobile-release.md` stand.

Every claim below was checked against the code on branch `feat/community` (2026-11-11). The
"Enforced in" column names the file. Where the code does less than a store reviewer might assume,
the "Limits" section says so. Do not add a claim to a store form that is not in the table.

Paths: `domain/…` is `packages/academorix/domain/src/community/…`; `service/…` is
`services/comms/community/…`; `mobile/…` is `apps/mobile/…`.

---

## 1. What is true (the facts every answer uses)

| # | Claim | How it works | Enforced in |
| --- | --- | --- | --- |
| F1 | Members only, nothing public | Every community endpoint needs sign-in and refuses while the `community` module is off for the academy. No public page, no share link out of the academy, no cross-academy feed. Photos are served as EXIF-free copies on 5-minute signed links; video needs a signed 15-minute token. | `service/gate.ts` (`gatedCaller`); `service/views.ts`; `domain/rules.ts` (`playbackTokenSeconds: 900`); `service/video/cloudflare.ts` (`requireSignedURLs: true`) |
| F2 | Report on every post, story, comment and live stream | Each item carries `canReport` (true for anyone who can see it and is not its author). Reasons: inappropriate, child safety, bullying, spam, other (other needs a note). | Server: `service/views.ts` (posts, stories, comments), `service/api-live.ts` (live), `service/api-moderation.ts` (`reportContent`). App: `mobile/components/community/post-menu.tsx`, `mobile/app/community/story.tsx`, `mobile/components/community/comments.tsx`, `mobile/app/community/live/[id].tsx`, `mobile/app/community/report.tsx` |
| F3 | A report hides the item from the reporter at once | The reporter no longer sees the item. Reporters are never named to moderators. | `domain/rules.ts` (`communityVisible`, `reportedByViewer`); `service/api-moderation.ts` |
| F4 | Three reports hide an item for everyone | When open reports on a post, story or comment reach the academy's threshold (default 3; the academy may set 1 to 20) it is held: hidden from members until a moderator decides. | `domain/rules.ts` (`communityReportOutcome`, `DEFAULT_COMMUNITY_SETTINGS.reportThreshold`) |
| F5 | A child-safety report acts at once | It holds the item at once, notifies the academy's safeguarding lead rota (urgent), and opens a safeguarding concern where it can. Only the lead can approve or restore it. | `service/api-moderation.ts` (`reportContent`, `decideModeration`); `service/notify.ts` (`safetyRecipients`) |
| F6 | A child-safety report pauses a live stream | Viewers and the broadcaster see "paused for review"; no new playback link is issued; comments and reactions stop; only the safeguarding lead resumes, ends or removes it. | `service/api-moderation.ts` (`reportContent`); `service/api-live.ts` (`liveSession`, `endLiveSession`); `service/api-social.ts` (comments refused while paused) |
| F7 | Members block other members | Blocking hides the blocked member's posts, stories and comments from the blocker in every list and live session, and stops them commenting on the blocker's posts. Members unblock from a list. | `service/api-social.ts` (`setBlock`); `domain/rules.ts` (`communityVisible`, `communityCanComment`); `mobile/components/community/post-menu.tsx`, `mobile/components/community/comments.tsx`, `mobile/app/community/blocked.tsx` |
| F8 | Moderators and a safeguarding lead | Academy moderators (`community.moderate` on the item's audience) approve, remove with a reason, restore or escalate. The safeguarding lead rota (restricted `community.oversee`) alone clears a child-safety hold. Nobody approves their own item. Every decision is audited with ids and the reason, never the content. | `service/api-moderation.ts` (`decideModeration`); `domain/rules.ts` (`communityDecisionRefusal`, `communityModerationChoices`) |
| F9 | A published moderation contact | The academy's `community.moderationContact` is shown on the report screen, the rules screen and the moderation screens. **The community can't be switched on for an academy without it**, and posting stops if it is cleared later. | Shown: `mobile/components/community/contact.tsx` (used by `mobile/app/community/report.tsx`, `rules.tsx`, `moderation.tsx`); console `apps/console/src/components/dashboard/community/community-view.tsx`, `moderation.tsx`. Required: `services/platform/config/internal.ts` (`communityGate`); `service/readiness.ts`; `service/api-posts.ts` (`requireReady`) |
| F10 | A safeguarding lead is required | The community can't be switched on for an academy without at least one person on the safeguarding lead rota, and never for every academy at once. If the rota empties later, posting, comments, clips and live stop, and child-safety notices fall back to moderators (logged as an error). | `services/platform/config/internal.ts` (`communityGate`); `service/readiness.ts`; `service/notify.ts` (`safetyRecipients`) |
| F11 | Filtering of objectionable text | Every post and comment is screened against a built-in list plus the academy's own blocked words (any language). A match holds the item for a moderator. Simple disguises (letter repeats, look-alike digits, accents, Arabic vowel marks) still match. | `domain/filter.ts` (`screenCommunityText`); `domain/rules.ts` (`communityPublishState`, `communityCommentState`) |
| F12 | Rules accepted first | A member accepts the community rules once before their first post or comment, and again when the rules change. | `service/api-social.ts` (`acceptRules`); `domain/rules.ts` (`communityCanPost`, `communityCanComment`) |
| F13 | No private messaging in the community | There is no direct message or private reply. Replies are one level deep and visible to the same audience. The child's guardians can always read comments on posts that tag their child. (The app's separate messaging threads are already declared; there a guardian is copied on every staff ↔ under-18 thread.) | `service/AGENTS.md`; `domain/rules.ts` (`communityCanComment`, `communityFeaturesFamily`); no such endpoint in `service/api-*.ts` |
| F14 | Under-18 posts held for approval | Athletes may post or comment only if the academy switches that on (off by default). Their posts and comments are then held for a moderator **by default**; the academy can turn the hold off (`community.minors.holdForApproval`). Under-18 authors are shown by first name and last initial. | `domain/rules.ts` (`DEFAULT_COMMUNITY_SETTINGS`, `communityPublishState`, `communityCommentState`, `communityAuthorName`); `service/settings-definitions.ts` |
| F15 | Who posts | Staff by default. Guardians and athletes only where the academy switches each on. | `domain/rules.ts` (`communityCanPost`) |
| F16 | No child shown without consent | Media needs the athletes shown tagged, or "no athletes are shown" confirmed. Each tagged athlete needs photo consent; video also needs an explicit Video "yes". Withdrawal hides the posts. | `domain/rules.ts` (`communityCheckTags`, `communityMediaConsent`); `service/lifecycle.ts` |
| F17 | Rate limits | Per member: 10 posts an hour, 30 comments and 120 reactions per 10 minutes, 20 reports an hour. | `domain/rules.ts` (`COMMUNITY_RATE_LIMITS`) |

### Limits (say nothing that goes past these)

- **Live comments on mobile have no Report or Block of their own.** The live room shows the last
  comments as an overlay with no menu (`mobile/app/community/live/[id].tsx`, the comment overlay is
  `pointerEvents="none"`). The stream itself has Report, and the console's live view has Report on
  each comment. Fix before submission, or describe it as "report the stream".
- **Ordinary reports do not hide a live stream.** The threshold in F4 applies to posts, stories and
  comments. A live stream is paused only by a child-safety report (F6); other reports go to the
  queue.
- **The built-in word list is English only.** Arabic and Russian depend on the academy's own list.
- **The filter reads text only**, never a photo or a video.
- **No response time is set in code.** It is an owner decision (section 4).
- **A video link already issued keeps working for up to 15 minutes**, including after a stream is
  paused or a post is held.
- **Block is on mobile only.** The console's post cards have no Block (staff surface).

---

## 2. App Store (App Store Connect)

### 2.1 Guideline 1.2 (user-generated content): review notes

Add this block to `apple.review.notes` in `apps/mobile/store.config.json` (keep the existing
notes). It uses only claims F1 to F17.

```text
ACADEMY COMMUNITY (user-generated content, Guideline 1.2)
The demo academy has a members-only community: a feed, 24-hour stories, comments, reactions and
live match streams. Nothing is public: only signed-in members of the same academy see it, and
there is no share link outside the academy.

- Report: every post, story and comment has Report in its "..." menu, and a live stream has a
  Report button. A reported item disappears for the person who reported it at once. Three reports
  hide it for everyone until a moderator decides. A child-safety report hides it for everyone at
  once and alerts the academy's safeguarding lead; on a live stream it pauses the stream for all
  viewers.
- Block: the "..." menu on a post, story or comment has "Block this member". The blocked
  member's posts, stories and comments disappear for you, and they can't comment on your posts.
  Community > "..." (top) > Blocked members lists them and unblocks.
- Moderation: each academy's moderators review reported and held items; the academy's
  safeguarding lead handles child-safety reports. The academy's moderation contact is shown on the
  Report screen and the community rules.
- Filtering: posts and comments that match a blocked-words list are held for a moderator.
- Rules: members accept the community rules before their first post or comment.
- No private messaging in the community: replies are public to the same audience.
- Children: staff post by default. Athletes under 18 post or comment only if their academy allows
  it, and their posts are then held for a moderator's approval. A photo or video can't be posted
  without the athletes in it being tagged or "no athletes are shown" being confirmed, and every
  tagged athlete needs their guardian's consent.
- To try it: sign in with the demo account, open the Community strip on Home, open any post's
  "..." menu.
```

Before pasting, check both paths in the build being submitted: Blocked members is in the
Community screen's top menu (`mobile/app/community/index.tsx`), and the Community strip is on Home
(CD-16).

### 2.2 Age rating questionnaire

App Store Connect → the app → App Information → Age Rating → Edit.

| Question | Answer now (`mobile-release.md`) | Answer with the community on | Why |
| --- | --- | --- | --- |
| User-generated content | No | **Yes** | Posts, stories, comments, reactions, live streams (F1 to F17). |
| Messaging and chat | No in `mobile-release.md`; Yes in `APP-PRIVACY.md` | **Yes** | Already true for messaging threads; the community adds public comments, not private chat. Fix the two files so they agree. |
| Advertising | No | No | Unchanged. |
| Parental controls | No | No | The guardian consent gate is not an Apple "parental control"; do not claim one. |
| Age assurance | No | No | Ages come from the academy's records, not an age check in the app. |
| Unrestricted web access | No | No | Unchanged. |
| Content questions (violence, sexual content, language, and so on) | None | None | The app does not provide such content. Members' content is moderated (F4, F5, F11). |

**Age-rating impact.** The rating is computed by App Store Connect from all the answers. Do not
assume it stays at the expected 4+; record what App Store Connect shows here after saving:
`Rating shown: ______ (date ______)`. The app is not in the Kids category (`kidsAgeBand: null`),
so the Kids category rules do not apply.

### 2.3 App Privacy label (`apps/mobile/store/APP-PRIVACY.md`)

| Row | Change |
| --- | --- |
| User Content → Photos or Videos | Already Yes. Add: community photos and video clips (photo library; video from the library only, `mobile/components/community/pick-clip.ts`). |
| User Content → Other User Content | Already Yes. Add: community posts, comments, reactions and reports. |
| User Content → Audio Data | Stays No (microphone permission is off; live streams are sent from a separate streaming app, not from this app). Owner to confirm that a clip's soundtrack does not change this. |
| "When to revisit" table | Add a row: `community` on → the two rows above, the age rating (section 2.2) and these review notes. |

---

## 3. Google Play (Play Console)

### 3.1 User-generated content policy

Play Console → App content does not have one UGC form; the policy is checked at review. These are
the answers if asked, and what must be true in the build:

| Play requirement | Answer | Fact |
| --- | --- | --- |
| Users accept terms that define objectionable content before creating UGC | Yes: the community rules, accepted before the first post or comment. | F12 |
| In-app way to report objectionable content | Yes: Report on every post, story, comment and live stream. | F2, and the live-comment limit in section 1 |
| In-app way to block users | Yes: Block on posts, stories and comments. | F7 |
| Ongoing moderation | Yes: academy moderators and a safeguarding lead; text filter; automatic hold at the report threshold and on any child-safety report. | F4, F5, F8, F11 |
| Members only / no public UGC | Yes. | F1 |
| Child safety | Under-18 posting off by default and held for approval when on; consent gate on media; no private messaging in the community; a child-safety report reaches the safeguarding lead. | F13, F14, F16 |

Check also whether Google's Child Safety Standards policy applies to the app's category when you
submit (it covers social apps). If it does, it needs published standards against child sexual
abuse and exploitation, an in-app feedback route (F2), and a child-safety contact.
`TODO(verify)` in Play Console at submission.

### 3.2 Data safety (`apps/mobile/store/PLAY-CONSOLE.md` section 6)

| Google data type | Change |
| --- | --- |
| Photos and videos → Photos | Already Yes. Add community photos. |
| Photos and videos → Videos | **Yes**, Optional, App functionality (community clips, uploaded straight to Cloudflare Stream as processor). |
| App activity → Other user-generated content | Already Yes. Add community posts, comments, reactions and reports. |
| Shared with third parties | Stays **No**: posts reach members of the same academy by the member's own action, and Cloudflare acts as a service provider. Owner to confirm this reading against Google's current Data safety help. |

### 3.3 Content rating (IARC questionnaire, `PLAY-CONSOLE.md` section 4)

| Question | Answer |
| --- | --- |
| Users can interact or exchange content | **Yes** (already Yes for messaging; the community adds posts, comments, photos, video and live streams). |
| Shares user's current physical location | No. |
| Digital purchases | No. |
| Unrestricted internet | No. |
| Violence, fear, sexuality, language, substances, crude humour, gambling | No. |

**Rating impact.** Expected unchanged: Everyone / PEGI 3 with the "Users Interact" element, which
is already declared. Record what the questionnaire returns: `Rating shown: ______ (date ______)`.

---

## 4. Owner decisions to fill before submitting

1. **Moderation response time.** Owner decision: ______. **Recommended: within 24 hours for any
   report, and a child-safety alert the same day.** The code sets no target (F8); the store notes
   say "moderators review", not a time, until this is filled.
2. **Who moderates the review academy** and the moderation contact shown there (required by the
   code, F9).
3. **Fix or describe the live-comment gap** (section 1, Limits).

---

## 5. Demo account

- The reviewer account is the existing guardian `review@academorix.com` in the dedicated review
  academy on **production** (`docs/runbooks/mobile-release.md`). **The owner provides the reviewer
  account and types its password into App Store Connect (Sign-In Information) and Play Console
  (App access).** The password is the secret `DemoAccountPassword`; it is never written in this
  file, `store.config.json` or any other file.
- Before submitting, the review academy needs, in this order:
  1. a moderation contact (Console → Settings → Privacy → Community) and at least one person on the
     safeguarding lead rota (Console → Settings → Safeguarding);
  2. the `community` module switched on **for the review academy only** by a Platform Operator (the
     code refuses it without step 1, and refuses a switch for every academy at once);
  3. sample content: a few posts (one with photos and "no athletes are shown", or with fictional
     athletes who have consent), a story, comments, and reactions. **No seed creates community
     content today** (`services/lib/seed/review-world.ts` has none), so the owner posts these by
     hand from a staff account, or a seed change is made first.
- The guardian can read, react, comment, report and block. It can't post unless the review academy
  switches guardian posting on (`community.posting.guardians`); leave it off and say so if asked.
- Live and clips appear only if `CloudflareStream` is set in production (see
  `docs/runbooks/cloudflare-stream-setup.md`). With it `off`, the clients hide "Go live" and clip
  upload; say so in the notes rather than promising video.
