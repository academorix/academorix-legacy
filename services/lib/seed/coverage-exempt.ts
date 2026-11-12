/*
 * Tenant-owned tables the demo world leaves empty ON PURPOSE, each with the reason. The seed
 * coverage check (tenancy/demo-run.ts `demoCoverage`, services/lib/seed/coverage.test.ts) skips
 * them; every other tenant-owned table must hold demo rows. Only a table no honest demo can fill
 * belongs here (it needs a real provider, secret or network call, or is a legacy / bookkeeping
 * table) — never one that is merely unseeded. coverage.test.ts fails on an entry that is no
 * longer a tenant-owned table, so the list can't go stale.
 */
/** The academy community stays off in the demo world until the owner switches it on (C-12). */
const COMMUNITY_OFF =
  "module off by default (spec 055, flag `community`): every endpoint refuses while off; seeded when C-12 enables it";

export const COVERAGE_EXEMPT: Readonly<Record<string, string>> = {
  "commerce.connect_oauth_states":
    "a one-time Stripe Connect OAuth nonce, deleted on use within 15 minutes; minting one sends the owner to Stripe",
  "commerce.debit_notes":
    "issued only when Stripe reports a processed card refund failed; a demo card refund would call Stripe",
  "commerce.reconciliation_runs":
    "compares a live Stripe Connect balance with the ledger; the demo Connect account is under review, with no balance",
  "commerce.zatca_credentials":
    "a production CSID from ZATCA onboarding needs a Fatoora portal OTP and a network call outside local / test",
  "commerce.zatca_submissions":
    "clearance / reporting needs the onboarded ZATCA credentials (see commerce.zatca_credentials)",
  "community.athlete_facts": COMMUNITY_OFF,
  "community.blocks": COMMUNITY_OFF,
  "community.clip_uploads": COMMUNITY_OFF,
  "community.comments": COMMUNITY_OFF,
  "community.external_publications": COMMUNITY_OFF,
  "community.follows": COMMUNITY_OFF,
  "community.live_sessions": COMMUNITY_OFF,
  "community.moderation_actions": COMMUNITY_OFF,
  "community.post_versions": COMMUNITY_OFF,
  "community.posts": COMMUNITY_OFF,
  "community.reactions": COMMUNITY_OFF,
  "community.reports": COMMUNITY_OFF,
  "community.rules_acceptances": COMMUNITY_OFF,
  "community.story_views": COMMUNITY_OFF,
  "development.card_avatars":
    "no avatar provider until the owner's DPIA decision; the local fake returns placeholder bytes, not a render",
  "facilities.facility_settings":
    "legacy: an academy's row moves to the Settings service on first read and is deleted (row 2.8)",
  "notifications.email_suppressions":
    "written only by a signed Resend bounce / complaint webhook; demo-world mail is never sent",
  "notifications.test_outbox":
    "the recorded inbox of a preview's fake providers (row 14.25); written only where the fakes run, never by the seed",
  "notifications.whatsapp_contacts":
    "written only after a real WhatsApp Cloud API send (WhatsAppAccessToken); demo sends never leave",
  "tenancy.sample_records":
    "the sample-data registry of a new academy; a demo row would make purgeSample delete demo records",
  "tenancy.ai_credit_top_ups":
    "an AI top-up pack paid through platform Stripe Checkout; Elite's plan is sales-arranged with no checkout",
  "tenancy.tenant_subscriptions":
    "a Stripe Billing subscription from self-serve checkout; Elite's plan is arranged by sales (choosePlan)",
};
