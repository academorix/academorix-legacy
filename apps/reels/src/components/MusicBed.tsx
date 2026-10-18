/**
 * Figentra file contract:
 * Purpose: the campaign music bed (public/music/bed.mp3, mastered to −20 LUFS by `voice --music`) under a whole video:
 *          0.5 s fade in, 1 s fade out. Renders nothing when the bed is absent, so a fresh checkout still renders.
 * Scope: apps/reels components.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import { Audio } from "@remotion/media";
import { getStaticFiles, interpolate, staticFile, useVideoConfig } from "remotion";

export const BED = "music/bed.mp3";

/** `level` is the gain at full: 1 = the bed's own −20 LUFS (music-only pieces), lower under a voice. */
export function MusicBed({ level = 1 }: { level?: number }) {
  const { durationInFrames: total } = useVideoConfig();
  if (!getStaticFiles().some((f) => f.name === BED)) return null;
  return (
    <Audio
      src={staticFile(BED)}
      loop
      volume={(frame) =>
        interpolate(frame, [0, 15, total - 30, total - 1], [0, level, level, 0], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      }
    />
  );
}
