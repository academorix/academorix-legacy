/*
 * The Video Analytics pool's pure part moved to services/vision/video-allowance with the usage
 * ledger (ACA-2797). ai re-exports it for one release, while its own ledger still serves with
 * `carve.ai_video_usage.enabled` off; removed with ai's old ledger in the follow-up.
 */
export * from "../../../../../../vision/video-allowance/src/modules/video_allowance/functions/video-pool.function";
