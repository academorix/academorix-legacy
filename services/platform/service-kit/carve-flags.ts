/*
 * The flags that switch a carve (a part of one service moved into its own service) from the old
 * service to the new one. Global capability flags, off everywhere until the carve is checked on
 * staging; each service reads them through its own `config.platformCapabilityFlag` call (a call
 * from this shared file would be attributed to the wrong service).
 *
 * All three have no copy-back yet, so they FAIL CLOSED (ACA-3161, `CARVE_FLAGS_FAIL_CLOSED` in
 * @academorix/api): config refuses to turn one on, reads it off whatever a default or override
 * says, and refuses an OFF write once it was on. A new carve flag goes in that registry or in
 * `CARVE_FLAGS_WITH_ROLLBACK`; the api package's test fails otherwise.
 */

/**
 * ACA-2796: the Video Analytics packs (`video_top_ups`, `video_top_up_spends`) run in
 * services/vision/video-allowance instead of platform/tenancy.
 */
export const VIDEO_ALLOWANCE_CARVE_FLAG = "carve.video_allowance.enabled";

/**
 * ACA-2800: pay profiles, pay runs and their exports (`pay_profiles`, `pay_runs`) run in
 * services/workforce/payroll instead of pay/finance. HIGH (money, PII): off in every environment,
 * production included.
 */
export const PAYROLL_CARVE_FLAG = "carve.payroll.enabled";

/**
 * ACA-2797: the Video Analytics usage ledger (`ai_video_usage`: reserve / settle / release, the
 * hourly expiry, the operator's footage view) runs in services/vision/video-allowance
 * (`video_usage`) instead of platform/ai. Switched on its own, after the packs' flag.
 */
export const VIDEO_USAGE_CARVE_FLAG = "carve.ai_video_usage.enabled";
