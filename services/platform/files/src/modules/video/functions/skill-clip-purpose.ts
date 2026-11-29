/**
 * The `skill_clip` purpose (skills challenges; endpoints in skill-clip.ts). Its own module so
 * api.ts and erasure.ts can seal and remove it without importing the endpoints (no cycle).
 * Stored in parts like a match video (video-storage.ts), and never downloadable.
 */
export const SKILL_CLIP_PURPOSE = "skill_clip";
