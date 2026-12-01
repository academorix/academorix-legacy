/**
 * The `venue_recording` purpose (the venue recorder, ACA-2832; endpoints in venue-recording.ts). Its own module so
 * api.ts and erasure.ts can seal and remove it without importing the endpoints (no cycle). Stored in parts like a
 * match video (video-storage.ts) under `<tenant uuid>/video/`, owned by the recording (`vcr_`), never downloadable,
 * and purged after 30 days by facilities.
 */
export const VENUE_RECORDING_PURPOSE = "venue_recording";

/** A recording file is an MP4 (the box writes fragmented MP4 segments). */
export const VENUE_RECORDING_MIME = "video/mp4";
