/*
 * Tenant-owned tables the demo world leaves empty ON PURPOSE, each with the reason. The seed
 * coverage check (tenancy/demo-run.ts `demoCoverage`, services/platform/service-kit/seed/__tests__/coverage.test.ts) skips
 * them; every other tenant-owned table must hold demo rows. Only a table no honest demo can fill
 * belongs here (it needs a real provider, secret or network call, or is a legacy / bookkeeping
 * table) — never one that is merely unseeded. coverage.test.ts fails on an entry that is no
 * longer a tenant-owned table, so the list can't go stale.
 */
/**
 * The academy community is not part of the base run: the module is off by default in production,
 * and it opens only where an academy has a safeguarding lead. The demo TOP-UP (mode `top-up`,
 * platform/service-kit/seed/top-up.ts, tenancy/demo-topup-community.ts) fills the tables below that say so, for
 * Elite, through the community's own endpoints; its own count (`TOP_UP_FILLED_TABLES`) requires them.
 */
const COMMUNITY_TOP_UP =
  "filled only by the demo top-up (mode top-up, platform/service-kit/seed/top-up.ts), not by the base run: the community is off by default in production and opens only where an academy has a safeguarding lead; the top-up posts as the demo people";

/** The tables of match video analysis: the top-up runs one match through the local fake runner. */
const VIDEO_TOP_UP =
  "filled only by the demo top-up (mode top-up, platform/service-kit/seed/top-up.ts): one match analysed end to end by the local fake runner; the base run analyses no match";

const videoTables = (tables: readonly string[], why: string): Record<string, string> =>
  Object.fromEntries(tables.map((t) => [`video-analysis.${t}`, why]));

export const COVERAGE_EXEMPT: Readonly<Record<string, string>> = {
  "calendar-sync.calendar_prefs":
    "legacy: a member's overlay switch moved to the Settings service (user-scope key calendar.overlay.enabled, row 2.8); nothing writes this table, a leftover row is copied and deleted on first read",
  "commerce.commerce_settings":
    "legacy: an academy's numbering and policy values moved to the Settings service (row 2.8); nothing writes this table, only the one-off copy (moved_at) reads it",
  "commerce.connect_oauth_states":
    "a one-time Stripe Connect OAuth nonce, deleted on use within 15 minutes; minting one sends the owner to Stripe",
  "commerce.debit_notes":
    "issued only when Stripe reports a processed card refund failed; a demo card refund would call Stripe",
  "commerce.payment_plans":
    "creating a plan is refused until instalments are really built (money audit J-L4: dunning would still ask for the full amount); the settings say can.instalments is false",
  "commerce.reconciliation_runs":
    "compares a live Stripe Connect balance with the ledger; the demo Connect account is under review, with no balance",
  "commerce.zatca_credentials":
    "a production CSID from ZATCA onboarding needs a Fatoora portal OTP and a network call outside local / test",
  "commerce.zatca_submissions":
    "clearance / reporting needs the onboarded ZATCA credentials (see commerce.zatca_credentials)",
  "community.athlete_facts": COMMUNITY_TOP_UP,
  "community.blocks": "the top-up blocks nobody: a demo has no falling-out to show",
  "community.clip_uploads":
    "a clip needs the video provider (the Cloudflare Stream secret); the demo posts text only",
  "community.comments": COMMUNITY_TOP_UP,
  "community.external_publications":
    "a send to the academy's own Buffer channel: off by default (decision CD-22) and needs the academy's token; never sent from a demo",
  "community.follows": COMMUNITY_TOP_UP,
  "community.live_sessions":
    "a live stream needs the video provider (the Cloudflare Stream secret); not in the demo",
  "community.moderation_actions":
    "the top-up leaves its one held comment waiting in the moderator's queue; nobody acts on it",
  "community.post_versions": "an edit of a post: the top-up never edits (it never updates a row)",
  "community.posts": COMMUNITY_TOP_UP,
  "community.reactions": COMMUNITY_TOP_UP,
  "community.reports":
    "a report opens a safeguarding case; never seeded, so the demo's cases stay the care area's",
  "community.rules_acceptances": COMMUNITY_TOP_UP,
  "community.story_views": "stories need a photo or a clip; the demo posts text only",
  ...videoTables(
    [
      "video_matches",
      "video_jobs",
      "video_track_identities",
      "video_events",
      "video_player_metrics",
    ],
    VIDEO_TOP_UP,
  ),
  ...videoTables(
    ["video_track_heatmaps"],
    "filled by the demo top-up while the player-stats flag is on (on in staging), not by the base run",
  ),
  ...videoTables(
    ["video_track_paths"],
    "filled by the demo top-up while the Coach Studio moment flag is on (on in staging), not by the base run",
  ),
  ...videoTables(
    ["video_venue_calibrations"],
    "a coach's pitch calibration of a venue (flag video.analysis.calibration): a coach taps landmarks on a frame; not part of the demo",
  ),
  ...videoTables(
    ["video_highlight_reels", "video_highlight_clips", "video_highlight_people"],
    "a highlight reel is cut after an approved match from a clip provider; the top-up stops its match at review",
  ),
  ...videoTables(
    ["video_blurs"],
    "the Doha face-blur pass (ADR 0073 phase B) is made only before a GPU job reads a stored file; the demo top-up analyses its one match on the local fake runner, which never blurs or starts a GPU job",
  ),
  ...videoTables(
    ["video_match_periods", "video_period_metrics"],
    "match data from the real runner (flag video.analysis.matchData, off in production until the Vision pilot); the top-up's local fake runner result does not write it (TOP_UP_FILLED_TABLES lists what it does)",
  ),
  ...videoTables(
    ["video_tags", "video_tag_marks", "video_playlists", "video_playlist_items"],
    "a coach's own tags and playlists on an analysed match (flag video.analysis.matchData); the demo top-up makes none",
  ),
  ...videoTables(
    [
      "video_agg_player_match",
      "video_agg_player_window",
      "video_agg_season",
      "video_agg_team_match",
      "video_network_metrics",
      "video_pass_edges",
      "video_search_entries",
      "video_together_edges",
      "video_tracking_stores",
      "video_window_metrics",
    ],
    "the Vision data platform (flag video.analysis.dataPlatform, off in production): written only by a tracking job on the Doha CPU runner or by the match-data recompute behind it; the demo top-up runs the local fake runner and starts neither",
  ),
  ...videoTables(
    ["video_season_reels", "video_season_reel_consents"],
    "the season-in-review reel (flag video.seasonReel) is made for a family from approved highlight reels and a guardian's own decision; not part of the demo",
  ),
  ...videoTables(
    ["video_match_notes"],
    "a coach's spoken match note (flag video.matchNote, off everywhere): a recording in a private file slot; the demo has no audio",
  ),
  ...videoTables(
    [
      "video_trial_sessions",
      "video_trial_tracks",
      "video_trial_metrics",
      "video_trial_assessments",
      "video_trial_clips",
      "video_trial_settings",
    ],
    "trial-day assessment (flag video.trialDay) needs a trial player's own phone video; not part of the demo",
  ),
  ...videoTables(
    ["skill_challenges", "skill_attempts"],
    "a skills-challenge attempt is a phone clip scored by a GPU job; not part of the demo",
  ),
  "development.card_settings":
    "legacy: the card-number age limit moved to the Settings service (the player-card hide-age key, row 2.8); nothing writes this table any more, the move reads it once",
  "development.card_avatars":
    "no avatar provider until the owner's DPIA decision; the local fake returns placeholder bytes, not a render",
  "development.grading_candidates":
    "a grading tests belts (karate) or levels (gymnastics); the demo academies play football, swimming and tennis, so no squad has a graded card to enter (see development.grading_sessions)",
  "development.grading_sessions":
    "gradings exist only for a graded sport (a card with an ordered grade attribute: karate, gymnastics); the demo academies have no such squad",
  "facilities.facility_settings":
    "legacy: an academy's row moves to the Settings service on first read and is deleted (row 2.8)",
  "notifications.email_suppressions":
    "written only by a signed Resend bounce / complaint webhook; demo-world mail is never sent",
  "notifications.test_outbox":
    "the recorded inbox of a preview's fake providers (row 14.25); written only where the fakes run, never by the seed",
  "notifications.whatsapp_contacts":
    "written only after a real WhatsApp Cloud API send (WhatsAppAccessToken); demo sends never leave",
  "notifications.sms_contacts":
    "written only by the signed SMS provider STOP / START webhook (webhooks.ts recordSmsStop); demo SMS never leave",
  "notifications.contact_members":
    "member ↔ number-hash links written only when an SMS / WhatsApp send reaches a configured provider (ACA-2211); demo texts never leave",
  "notifications.erased_members":
    "written only by member erasure (identity account-erased, ACA-2211); a demo row would stop every send to a demo member",
  "tenancy.sample_records":
    "the sample-data registry of a new academy; a demo row would make purgeSample delete demo records",
  "tenancy.ai_credit_top_ups":
    "an AI top-up pack paid through platform Stripe Checkout; Elite's plan is sales-arranged with no checkout",
  "tenancy.video_top_ups":
    "a Video Analytics pack paid through platform Stripe Checkout (off until billing.packs.video); Elite's plan has no checkout",
  "tenancy.video_top_up_spends":
    "which video pack paid which video job; written only when a paid pack is spent (see tenancy.video_top_ups)",
  "video-allowance.video_top_ups":
    "the Video Analytics packs carved out of tenancy (ACA-2796): filled only by a paid pack or the per-academy copy, both behind carve.video_allowance.enabled (off everywhere)",
  "video-allowance.video_top_up_spends":
    "which video pack paid which video job, after the carve (ACA-2796); written only when a paid pack is spent (see video-allowance.video_top_ups)",
  "video-allowance.video_allowance_copies":
    "one bookkeeping row per academy once its packs were copied from tenancy (ACA-2796); written only with carve.video_allowance.enabled on",
  "payroll.pay_profiles":
    "pay profiles carved out of finance (ACA-2800): filled only by a saved profile or the per-academy copy, both behind carve.payroll.enabled (off everywhere)",
  "payroll.pay_runs":
    "pay runs carved out of finance (ACA-2800): written only by a prepared run or the per-academy copy, both behind carve.payroll.enabled (off everywhere)",
  "payroll.payroll_copies":
    "one bookkeeping row per academy once its pay profiles and runs were copied from finance (ACA-2800); written only with carve.payroll.enabled on",
  "payroll.payroll_idempotency":
    "durable idempotency rows of payroll's writes (ACA-2800); written only with carve.payroll.enabled on",
  "payroll.event_outbox":
    "audit events staged by payroll's writes (ACA-2800); written only with carve.payroll.enabled on",
  "payroll.ledger_postings":
    "payroll accrual and payment postings staged for commerce's ledger (ACA-2800); written only by an approved or paid run, behind carve.payroll.enabled",
  "video-allowance.video_usage":
    "the Video Analytics jobs' videos carved out of ai (ACA-2797): written only by a metered video job or the per-academy copy, both behind carve.ai_video_usage.enabled (off everywhere) and ai.video.allowance",
  "video-allowance.video_usage_alerts":
    "the Video Analytics 80% / 100% notices already sent (ACA-2797); written only when a carved academy crosses a threshold",
  "video-allowance.video_usage_copies":
    "one bookkeeping row per academy once its video jobs were copied from ai (ACA-2797); written only with carve.ai_video_usage.enabled on",
  "video-allowance.video_usage_tenants":
    "global index (ids only) of academies with carved video jobs (ACA-2797); written only with carve.ai_video_usage.enabled on",
  "tenancy.tenant_subscriptions":
    "a Stripe Billing subscription from self-serve checkout; Elite's plan is arranged by sales (choosePlan)",
  "finance.finance_settings":
    "legacy: an academy's finance settings moved to the Settings service (row 2.8); nothing writes this table, only the one-off copy reads it and deletes the row",
  "messaging.message_links":
    "written only after the unfurl worker fetches a real third-party page over the network (SSRF-guarded https GET); demo messages carry no links",
  "notifications.workflow_outbox":
    "events of the message-fallback workflow, which starts only on a transactional WhatsApp Cloud API send (WhatsAppAccessToken); demo sends never leave",
  "notifications.workflow_runs":
    "one message-fallback run per WhatsApp send (see notifications.workflow_outbox); none without a real WhatsApp send",
  "notifications.workflow_steps":
    "the steps of a message-fallback run (see notifications.workflow_runs)",
  "safety.safety_settings":
    "legacy: ratio rules, pickup policy and autonomy moved to the Settings service (row 2.8); nothing writes this table, the first read copies a leftover row and deletes it",
  "scheduling.calendar_settings":
    "legacy: the academy calendar (zone, season, breaks) moved to the Settings service (row 2.8); nothing writes this table, the first read copies a leftover row and deletes it",
  "tenancy.reply_to_verifications":
    "a six-digit code mailed to the proposed Reply-To address and kept until it is entered; the demo mailbox is never read and demo mail is never sent",
  "tenancy.scope_settings":
    "legacy: settings pages moved to the Settings service (row 2.8d); nothing writes this table, the first read copies leftover rows and deletes them",
};
