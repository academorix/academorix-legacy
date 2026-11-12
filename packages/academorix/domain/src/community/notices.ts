/*
 * Community notification wording (spec 055, Requirement 8). Every title and body is a fixed
 * sentence: no caption, no comment text, no child's name and no media, so a lock screen, the
 * delivery log and an email never carry any of them. `data` on the intent carries ids only.
 */

export const COMMUNITY_NOTICE_KINDS = [
  "post_published",
  "story_published",
  "live_started",
  "comment_on_post",
  "reply_to_comment",
  "post_held",
  "post_approved",
  "post_removed",
  "consent_withdrawn",
  "moderation_needed",
  "safety_review",
  "readiness_missing",
  "external_consent_withdrawn",
  "external_take_down",
] as const;
export type CommunityNoticeKind = (typeof COMMUNITY_NOTICE_KINDS)[number];

export interface CommunityNotice {
  title: string;
  body: string;
}

const NOTICES: Record<CommunityNoticeKind, CommunityNotice> = {
  post_published: {
    title: "New post in your academy community",
    body: "Open the app to see it.",
  },
  story_published: {
    title: "New story in your academy community",
    body: "It is there for 24 hours.",
  },
  live_started: {
    title: "A live stream has started",
    body: "Open the app to watch.",
  },
  comment_on_post: {
    title: "New comment on your post",
    body: "Open the app to read it.",
  },
  reply_to_comment: {
    title: "Someone replied to your comment",
    body: "Open the app to read it.",
  },
  post_held: {
    title: "Your post is waiting for approval",
    body: "A moderator at your academy will check it before others can see it.",
  },
  post_approved: {
    title: "Your post was approved",
    body: "It is now showing in the community.",
  },
  post_removed: {
    title: "A moderator removed your post",
    body: "Open the app to see why.",
  },
  consent_withdrawn: {
    title: "A post of yours was taken down",
    body: "Photo consent changed for an athlete tagged in it. Edit or remove the post.",
  },
  moderation_needed: {
    title: "Something in the community needs a moderator",
    body: "Open the moderation queue to review it.",
  },
  // To the safeguarding lead rota on every child-safety report or escalation (mandatory, urgent).
  safety_review: {
    title: "A child-safety report in the community",
    body: "Open the community moderation queue to review it.",
  },
  // To owners / admins when the moderation contact or the safeguarding lead rota is missing.
  readiness_missing: {
    title: "The community is read-only",
    body: "Name a moderation contact and a safeguarding lead to reopen posting and live.",
  },
  // To owners / admins when consent goes for an athlete in a post sent to social channels (CD-22).
  external_consent_withdrawn: {
    title: "Take a post down from your social channels",
    body: "Consent changed for an athlete in a post shared outside. Remove it there.",
  },
  // To owners / admins when a post sent to social channels is removed, or held or reported for
  // child safety, inside the academy (CD-22).
  external_take_down: {
    title: "Take a post down from your social channels",
    body: "A post shared outside was removed or is under review in the community. Remove it there.",
  },
};

/** The fixed wording for one kind. */
export const communityNotice = (kind: CommunityNoticeKind): CommunityNotice => NOTICES[kind];
